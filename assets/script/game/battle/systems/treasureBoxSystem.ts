import { Node, SpriteFrame, Vec3 } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import type { EquipmentRow } from '../../../model/equipmentData';
import { DropItem, DropItemInitData, getDropItemPoolKey, TREASURE_EQUIPMENT_DROP_POOL_KEY } from '../common/dropItem';
import { CLOSE_PICKUP_RADIUS } from '../common/dropPickupRules';
import { TreasureBox, TREASURE_BOX_POOL_KEY, TreasureBoxInitData } from '../common/treasureBox';
import { BattleSpatialHashChannel } from './battleSpatialHashSystem';
import type { ChunkCoordinate, ChunkStreamingWorld } from './mapGeneration/chunkStreamingWorld';
import { CHUNK_SIZE } from './mapGeneration/worldGenerationRules';
import { TreasureBoxMapData, TreasureBoxReward, TreasureBoxRewardData, TreasureBoxRewardGroup } from './treasureBoxRewardData';

/** 已探索地块的宝箱记录，不预生成未知地块 */
export interface TreasureBoxSaveEntry {
    /** 地块坐标键 */
    chunkKey: string;
    /** 宝箱位置，空表示该地块已抽取但没有宝箱 */
    position: { x: number; y: number; z: number } | null;
    /** 是否已经开启 */
    opened: boolean;
}

/** 当前地面宝箱的空间与地块索引 */
export interface TreasureBoxRuntime {
    /** 空间哈希编号 */
    id: number;
    /** 当前地块实例编号 */
    chunkInstanceId: number;
    /** 同局地块坐标键 */
    chunkKey: string;
    /** 世界坐标缓存 */
    worldPosition: Vec3;
    /** 宝箱交互组件 */
    box: TreasureBox;
}

/** 事件驱动的宝箱生成、近身拾取与奖励系统 */
export class TreasureBoxSystem {
    /** 当前关卡奖励抽取配置 */
    private readonly _rewardData: TreasureBoxRewardData;
    /** 同局每个地块的概率结果与出生位置，防止重新加载重复抽取 */
    private readonly _chunkRollMap = new Map<string, Vec3 | null>();
    /** 本局已经开启宝箱的地块 */
    private readonly _openedChunkSet = new Set<string>();
    /** 当前地块实例对应的未开启宝箱 */
    private readonly _boxByChunkInstance = new Map<number, Set<TreasureBox>>();
    /** 本局GM是否将新地块宝箱概率设为100% */
    private _isGmGuaranteedSpawn = false;
    /** 当前战斗地块世界，供GM立即刷新已加载地块 */
    private _streamingWorld: ChunkStreamingWorld = null;
    /** 存活宝箱，包括播放开启动画的宝箱 */
    private readonly _runtimeByBox = new Map<TreasureBox, TreasureBoxRuntime>();
    /** 可抽取装备的图标缓存 */
    private readonly _equipmentSpriteMap = new Map<number, SpriteFrame>();
    /** 近身范围候选宝箱复用缓存 */
    private readonly _candidateBoxes: TreasureBoxRuntime[] = [];
    /** 宝箱空间编号种子 */
    private _nextBoxId = 1;
    /** 是否已经关闭本局系统 */
    private _isShutdown = false;

    constructor(
        /** 当前地图宝箱配置 */
        mapData: TreasureBoxMapData,
    ) {
        this._rewardData = new TreasureBoxRewardData(
            mapData,
            app.dataConfig.getTable<Record<string, TreasureBoxRewardGroup>>('globalDropData'),
            app.dataConfig.getTable<Record<string, EquipmentRow>>('equipmentData'),
            itemId => { app.itemRuntimeData.getItemRuntime(itemId); },
        );
    }

    /** 在地块生成前注册宝箱池并预加载可抽装备图标 */
    public async prepare() {
        await app.objectPoolManager.registerConfigByPath(
            TREASURE_BOX_POOL_KEY, 'prefab/item/dropBox', 2, 16, 'battleCommon', 'TreasureBox',
        );
        await app.objectPoolManager.registerConfigByPath(
            TREASURE_EQUIPMENT_DROP_POOL_KEY, 'prefab/common/dropItem', 2, 32, 'battleCommon', 'DropItem',
        );
        await Promise.all(this._rewardData.getEquipmentIds().map(async itemId => {
            /** 已校验的装备静态配置 */
            const row = app.userModel.equipment.getRow(itemId);
            /** 装备掉落图标 */
            const spriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(`${row.itemPath}/spriteFrame`, SpriteFrame, 'common');
            this._equipmentSpriteMap.set(itemId, spriteFrame);
        }));
    }

    /** 地形完成后独立抽取宝箱，重载同一地块沿用本局结果 */
    public onChunkGenerated(coordinate: ChunkCoordinate, instanceId: number) {
        /** 同局地块键 */
        const key = `${coordinate.x},${coordinate.y}`;
        if (this._openedChunkSet.has(key)) {
            return;
        }
        if (!this._chunkRollMap.has(key)) {
            this._chunkRollMap.set(key, this._isGmGuaranteedSpawn || this._rewardData.shouldSpawn() ? this.findSpawnPosition(coordinate) : null);
        }
        /** 当前地块的宝箱概率结果 */
        const worldPosition = this._chunkRollMap.get(key);
        if (worldPosition === null) {
            return;
        }
        this.spawnBox(key, instanceId, worldPosition);
    }

    /** 地图初始化时绑定完整地块世界 */
    public bindStreamingWorld(world: ChunkStreamingWorld) {
        this._streamingWorld = world;
    }

    /** 只保存本局已知地块的抽取结果与开启状态 */
    public getSaveData(): TreasureBoxSaveEntry[] {
        /** 已探索地块的宝箱存档列表 */
        const entries: TreasureBoxSaveEntry[] = [];
        for (const [chunkKey, position] of this._chunkRollMap) {
            entries.push({ chunkKey, opened: this._openedChunkSet.has(chunkKey),
                position: position === null ? null : { x: position.x, y: position.y, z: position.z } });
        }
        return entries;
    }

    /** 在地块生成前恢复已知宝箱，防止重抽和重复开箱 */
    public restoreSaveData(entries: TreasureBoxSaveEntry[] | undefined) {
        // 旧存档没有宝箱记录，保留原有按地块抽取流程。
        if (entries !== undefined) {
            for (const entry of entries) {
                if (typeof entry.chunkKey !== 'string' || !/^-?\d+,-?\d+$/.test(entry.chunkKey)
                    || this._chunkRollMap.has(entry.chunkKey) || typeof entry.opened !== 'boolean'
                    || (entry.position !== null && (!Number.isFinite(entry.position.x)
                        || !Number.isFinite(entry.position.y) || !Number.isFinite(entry.position.z)))) {
                    throw new Error('[TreasureBoxSystem] 宝箱存档记录非法');
                }
                this._chunkRollMap.set(entry.chunkKey, entry.position === null ? null
                    : new Vec3(entry.position.x, entry.position.y, entry.position.z));
                if (entry.opened) {
                    this._openedChunkSet.add(entry.chunkKey);
                }
            }
        }
    }

    /** GM每次点击各地块追加一个宝箱，并让后续新地块必定生成 */
    public spawnByGm() {
        if (this._isShutdown) {
            throw new Error('[TreasureBoxSystem] 战斗已关闭，不能执行GM宝箱刷新');
        }
        this._streamingWorld.completePendingGenerationByGm();
        this._isGmGuaranteedSpawn = true;
        this._streamingWorld.forEachLoadedChunk((coordinate, instanceId) => {
            /** 本次刷新使用新的非种子随机位置 */
            const position = this.findSpawnPosition(coordinate);
            /** 当前地块坐标键 */
            const key = `${coordinate.x},${coordinate.y}`;
            this._chunkRollMap.set(key, position);
            this._openedChunkSet.delete(key);
            this.spawnBox(key, instanceId, position);
        });
    }

    /** 共用宝箱取池、地块引用与空间注册流程 */
    private spawnBox(key: string, instanceId: number, worldPosition: Vec3) {
        /** 本次宝箱初始化数据 */
        const data: TreasureBoxInitData = {
            worldPosition: worldPosition,
            onPickup: box => this.pickupBox(box),
            onRecycle: box => this.unregisterBox(box),
        };
        /** 当前地块宝箱节点 */
        const node = app.objectPoolManager.spawnImmediately(TREASURE_BOX_POOL_KEY, app.combatData.worldRoot.entityRoot, data);
        /** 当前宝箱交互组件 */
        const box = app.objectPoolManager.getCachedScript<TreasureBox>(node);
        /** 当前宝箱运行时 */
        const runtime: TreasureBoxRuntime = { id: this._nextBoxId++, chunkInstanceId: instanceId, chunkKey: key, worldPosition: worldPosition, box: box };
        this._runtimeByBox.set(box, runtime);
        /** 当前地块全部未开启宝箱，允许GM重复追加 */
        let boxes = this._boxByChunkInstance.get(instanceId);
        if (boxes === undefined) {
            boxes = new Set<TreasureBox>();
            this._boxByChunkInstance.set(instanceId, boxes);
        }
        boxes.add(box);
        app.combatData.battleSpatialHashSystem.register(BattleSpatialHashChannel.TREASURE_BOX, runtime.id, runtime, worldPosition);
    }

    /** 在完整地形中查找不与障碍重叠的随机位置 */
    private findSpawnPosition(coordinate: ChunkCoordinate) {
        /** 宝箱占地半径 */
        const radius = 50;
        /** 地块内允许采样的半宽 */
        const halfSize = CHUNK_SIZE * 0.5 - radius;
        for (let attempt = 0; attempt < 64; attempt++) {
            /** 当前非种子随机世界坐标 */
            const position = new Vec3(
                coordinate.x * CHUNK_SIZE + (Math.random() * 2 - 1) * halfSize,
                coordinate.y * CHUNK_SIZE + (Math.random() * 2 - 1) * halfSize,
                0,
            );
            if (app.combatData.playerCollisionSystem.isWorldPositionWalkable(position, radius)) {
                return position;
            }
        }
        throw new Error(`[TreasureBoxSystem] 地块内未找到宝箱可用位置: chunk=${coordinate.x},${coordinate.y}`);
    }

    /** 地块真正开始卸载时回收未开启宝箱，折返宽限期不重复抽取 */
    public onChunkUnloading(instanceId: number) {
        /** 当前地块存在的未开启宝箱 */
        const boxes = this._boxByChunkInstance.get(instanceId);
        if (boxes !== undefined) {
            for (const box of Array.from(boxes)) {
                box.recycleSelf();
            }
        }
    }

    /** 玩家移动时使用空间哈希检测近身宝箱 */
    public tryPickupNearby(worldPosition: Vec3) {
        app.combatData.battleSpatialHashSystem.queryWorldBounds(
            BattleSpatialHashChannel.TREASURE_BOX,
            worldPosition.x - CLOSE_PICKUP_RADIUS, worldPosition.y - CLOSE_PICKUP_RADIUS,
            worldPosition.x + CLOSE_PICKUP_RADIUS, worldPosition.y + CLOSE_PICKUP_RADIUS,
            this._candidateBoxes,
        );
        for (const runtime of this._candidateBoxes) {
            if (Vec3.squaredDistance(worldPosition, runtime.worldPosition) <= CLOSE_PICKUP_RADIUS * CLOSE_PICKUP_RADIUS) {
                runtime.box.pickup();
            }
        }
    }

    /** 注销可拾取状态并同时启动奖励掉落 */
    private pickupBox(box: TreasureBox) {
        /** 已注册的宝箱运行时 */
        const runtime = this._runtimeByBox.get(box);
        this._openedChunkSet.add(runtime.chunkKey);
        this.removeChunkBox(runtime);
        app.combatData.battleSpatialHashSystem.unregister(BattleSpatialHashChannel.TREASURE_BOX, runtime.id);
        /** 奖励类型抽一次，每件装备分别抽品质和装备 */
        const rewards = this._rewardData.rollReward();
        for (const reward of rewards) {
            if (reward.kind !== 'entry') {
                this.spawnRewardDrop(reward, runtime.worldPosition).catch(error => {
                    console.error('[TreasureBoxSystem] 宝箱奖励掉落生成失败', error);
                });
            }
        }
        return () => {
            for (const reward of rewards) {
                if (reward.kind === 'entry') {
                    for (let index = 0; index < reward.count; index++) {
                        app.notification.emit(AppEventType.TRIGGER_REWARD_THREE_EVENT, '宝箱词条奖励');
                    }
                }
            }
        };
    }

    /** 普通物品与装备复用怪物死亡散落动画，并显示奖励光柱 */
    private async spawnRewardDrop(reward: Exclude<TreasureBoxReward, { kind: 'entry' }>, origin: Vec3) {
        /** 奖励散落角度 */
        const angle = Math.random() * Math.PI * 2;
        /** 与普通怪物掉落相同的散落半径 */
        const radius = 28 + Math.random() * 70;
        /** 本次掉落初始化参数 */
        const data: DropItemInitData = {
            itemId: reward.kind === 'item' ? reward.itemId : reward.equipmentId,
            count: reward.kind === 'item' ? reward.count : 1,
            spawnWorldPosition: origin.clone(),
            targetWorldPosition: new Vec3(origin.x + Math.cos(angle) * radius, origin.y + Math.sin(angle) * radius, origin.z),
            spawnDelaySec: 0,
            experienceMultiplier: 1,
            autoRecycleDelaySec: 0,
            countsTowardGlobalActiveLimit: false,
            isBossDrop: false,
            showGoldLine: true,
        };
        /** 本次奖励使用的掉落对象池键 */
        let poolKey = 'dropItem';
        if (reward.kind === 'equipment') {
            poolKey = TREASURE_EQUIPMENT_DROP_POOL_KEY;
            data.equipmentReward = { itemId: reward.equipmentId, spriteFrame: this._equipmentSpriteMap.get(reward.equipmentId) };
        } else {
            poolKey = getDropItemPoolKey(app.itemRuntimeData.getItemRuntime(reward.itemId));
        }
        /** 已生成的奖励掉落节点 */
        const node = await app.objectPoolManager.spawnAndInit(poolKey, data, app.combatData.worldRoot.entityRoot, origin);
        if (this._isShutdown && node.isValid) {
            app.objectPoolManager.getCachedScript<DropItem>(node).recycleSelf();
        }
    }

    /** 宝箱回收时清理地块和空间哈希引用 */
    private unregisterBox(box: TreasureBox) {
        /** 正在回收的宝箱运行时 */
        const runtime = this._runtimeByBox.get(box);
        // 开启动画中的宝箱已经从地块拾取集合移除。
        if (this._boxByChunkInstance.has(runtime.chunkInstanceId)) {
            this.removeChunkBox(runtime);
        }
        app.combatData.battleSpatialHashSystem.unregister(BattleSpatialHashChannel.TREASURE_BOX, runtime.id);
        this._runtimeByBox.delete(box);
    }

    /** 供现有视觉裁剪系统刷新宝箱表现 */
    public getActiveBoxes() {
        return this._runtimeByBox.values();
    }

    /** 移除单个宝箱，保留同一地块其他GM追加的宝箱 */
    private removeChunkBox(runtime: TreasureBoxRuntime) {
        /** 当前地块尚未开启的宝箱集合 */
        const boxes = this._boxByChunkInstance.get(runtime.chunkInstanceId);
        boxes.delete(runtime.box);
        if (boxes.size === 0) {
            this._boxByChunkInstance.delete(runtime.chunkInstanceId);
        }
    }

    /** 切换战斗前取消开箱缓动并回收所有宝箱 */
    public shutdown() {
        this._isShutdown = true;
        for (const runtime of Array.from(this._runtimeByBox.values())) {
            runtime.box.recycleSelf();
        }
        this._chunkRollMap.clear();
        this._openedChunkSet.clear();
        this._candidateBoxes.length = 0;
    }
}
