import { Node, SpriteFrame, Vec3 } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import type { EquipmentRow } from '../../../model/equipmentData';
import { DropItem, DropItemInitData, getDropItemPoolKey, TREASURE_EQUIPMENT_DROP_POOL_KEY } from '../common/dropItem';
import { TreasureBox, TREASURE_BOX_POOL_KEY, TreasureBoxInitData } from '../common/treasureBox';
import { BattleSpatialHashChannel } from './battleSpatialHashSystem';
import type { ChunkCoordinate, ChunkStreamingWorld } from './mapGeneration/chunkStreamingWorld';
import type { CityRoadLayout } from './mapGeneration/cityRoadLayout';
import { CHUNK_SIZE } from './mapGeneration/worldGenerationRules';
import { EquipmentDropSource, TreasureBoxMapData, TreasureBoxReward, TreasureBoxRewardData, TreasureBoxRewardGroup } from './treasureBoxRewardData';
import type { TreasureLocationTarget } from './treasureLocationData';
import type { TargetLootCollection, TargetLootEntry } from './dropRegistrySystem';

/** 已探索地块的宝箱记录，不预生成未知地块 */
export interface TreasureBoxSaveEntry {
    /** 实际装备来源，与是否参与胜利结算的标记分开保存。 */
    equipmentSource?: EquipmentDropSource;
    /** 地块坐标键 */
    chunkKey: string;
    /** 宝箱位置，空表示该地块已抽取但没有宝箱 */
    position: { x: number; y: number; z: number } | null;
    /** 是否已经开启 */
    opened: boolean;
    /** 追加宝箱的独立编号，旧记录及随机地块宝箱没有此字段 */
    boxId?: number;
    /** 是否为 Boss 死亡追加的宝箱 */
    isBossDrop?: boolean;
    /** 怪物死亡来源，区分精英宝箱与手动追加宝箱 */
    isMonsterDrop?: boolean;
}

/** 当前地面宝箱的空间与地块索引 */
export interface TreasureBoxRuntime {
    /** 真实来源用于恢复精英与首领各自的饰品概率。 */
    equipmentSource?: EquipmentDropSource;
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
    /** 追加宝箱记录编号，随机地块宝箱没有此字段 */
    extraBoxId?: number;
    /** 是否参加 Boss 结算自动开箱 */
    isBossDrop: boolean;
    /** 怪物宝箱装备允许低于属性基准 */
    isMonsterDrop: boolean;
}

/** 事件驱动的宝箱生成、近身拾取与奖励系统 */
export class TreasureBoxSystem {
    /** 仅当前托管目标的死亡宝箱保留批次，不进入存档 */
    private readonly _targetLootByBoxId = new Map<number, { entry: TargetLootEntry; collection: TargetLootCollection }>();
    /** 宝箱记录变化编号，定位就绪时按需重新查询 */
    public locationRevision = 0;

    /** 查询已知地块中的最近宝箱，包括已经卸载的地块 */
    public findLocationTargets(x: number, y: number, maxDistance: number, maxTargets: number, result: TreasureLocationTarget[]) {
        result.length = 0;
        /** 当前探测距离平方 */
        const maxSquared = maxDistance * maxDistance;
        /** 最近已知宝箱距离，用于定位范围外的移动剪枝 */
        let nearestDistanceSquared = Number.POSITIVE_INFINITY;
        /** 将候选按距离插入有限长度的复用列表 */
        const insert = (chunkKey: string, extraBoxId: number, targetX: number, targetY: number) => {
            /** 候选与玩家的横向距离 */
            const dx = targetX - x;
            /** 候选与玩家的纵向距离 */
            const dy = targetY - y;
            /** 候选距离平方 */
            const distanceSquared = dx * dx + dy * dy;
            nearestDistanceSquared = Math.min(nearestDistanceSquared, distanceSquared);
            if (distanceSquared === 0 || distanceSquared > maxSquared) return;
            /** 候选的距离排序位置 */
            let index = 0;
            while (index < result.length && result[index].distanceSquared <= distanceSquared) index++;
            if (index < maxTargets) {
                result.splice(index, 0, { chunkKey, extraBoxId, x: targetX, y: targetY, distanceSquared });
                if (result.length > maxTargets) result.pop();
            }
        };
        for (const [chunkKey, position] of this._chunkRollMap) {
            if (position !== null && !this._openedChunkSet.has(chunkKey)) insert(chunkKey, 0, position.x, position.y);
        }
        for (const entry of this._extraBoxMap.values()) {
            if (!entry.opened) insert(entry.chunkKey, entry.boxId, entry.position.x, entry.position.y);
        }
        return nearestDistanceSquared;
    }

    /** 开始播放前确认宝箱没有在资源加载期间被开启 */
    public isLocationTargetAvailable(target: TreasureLocationTarget) {
        if (target.extraBoxId === 0) return this._chunkRollMap.has(target.chunkKey) && !this._openedChunkSet.has(target.chunkKey);
        /** 已知追加宝箱的记录 */
        const entry = this._extraBoxMap.get(target.extraBoxId);
        return entry !== undefined && !entry.opened;
    }
    /** 当前关卡奖励抽取配置 */
    private readonly _rewardData: TreasureBoxRewardData;
    /** 无尽仅缓存当前主线档位的掉落数据。 */
    private _endlessRewardData: TreasureBoxRewardData = null;
    /** 已缓存的无尽奖励关卡编号。 */
    private _endlessRewardMapId = 0;

    /** 在掉落、开箱或生成地块时按需切换档位，不增加逐帧刷新。 */
    private getRewardData() {
        if (this._endlessRewardMapId !== app.combatData.endlessRewardMapId) {
            this._endlessRewardData = new TreasureBoxRewardData(
                app.dataConfig.getTable<Record<string, TreasureBoxMapData>>('mapData')[String(app.combatData.endlessRewardMapId)],
                app.dataConfig.getTable<Record<string, TreasureBoxRewardGroup>>('globalDropData'),
                app.dataConfig.getTable<Record<string, EquipmentRow>>('equipmentData'),
                itemId => { app.itemRuntimeData.getItemRuntime(itemId); }, 0.8,
            );
            this._endlessRewardMapId = app.combatData.endlessRewardMapId;
        }
        return this._endlessRewardData;
    }
    /** 本局固定宝箱所属的出生地块 */
    private readonly _startingChunkKey: string;
    /** 同局每个地块的概率结果与出生位置，防止重新加载重复抽取 */
    private readonly _chunkRollMap = new Map<string, Vec3 | null>();
    /** 本局已经开启宝箱的地块 */
    private readonly _openedChunkSet = new Set<string>();
    /** 怪物掉落及GM追加的独立宝箱记录 */
    private readonly _extraBoxMap = new Map<number, TreasureBoxSaveEntry>();
    /** 按地块索引追加宝箱，重载时只访问当前地块 */
    private readonly _extraBoxesByChunk = new Map<string, TreasureBoxSaveEntry[]>();
    /** 当前已有实体的追加宝箱编号 */
    private readonly _activeExtraBoxIds = new Set<number>();
    /** 本局追加宝箱编号种子 */
    private _nextExtraBoxId = 1;
    /** Boss 宝箱正在生成奖励或播放开箱动画的数量 */
    private _pendingBossBoxRewards = 0;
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
        /** 本局实际出生地块，旧调用沿用原点 */
        spawnChunk: ChunkCoordinate = { x: 0, y: 0 },
    ) {
        this._startingChunkKey = `${spawnChunk.x},${spawnChunk.y}`;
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
        // 教程地块不生成宝箱，避免干扰固定掉落与背包教学。
        if (app.combatData.mapId === 0) return;
        /** 同局地块键 */
        const key = `${coordinate.x},${coordinate.y}`;
        /** 当前地块独立追加的宝箱 */
        const extraBoxes = this._extraBoxesByChunk.get(key);
        if (extraBoxes !== undefined) {
            for (const entry of extraBoxes) {
                if (!entry.opened && !this._activeExtraBoxIds.has(entry.boxId)) {
                    this.spawnBox(key, instanceId, new Vec3(entry.position.x, entry.position.y, entry.position.z), entry.boxId);
                }
            }
        }
        if (this._openedChunkSet.has(key)) {
            return;
        }
        if (!this._chunkRollMap.has(key)) {
            // 起始地块固定生成一个宝箱，沿用地块记录防止重载后重复抽取。
            this._chunkRollMap.set(key, key === this._startingChunkKey || this._isGmGuaranteedSpawn
                || (app.combatData.isEndlessMode ? this.getRewardData() : this._rewardData).shouldSpawn()
                ? this.findSpawnPosition(coordinate) : null);
            this.locationRevision++;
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
        for (const entry of this._extraBoxMap.values()) {
            entries.push({ ...entry, position: { ...entry.position } });
        }
        return entries;
    }

    /** 在地块生成前恢复已知宝箱，防止重抽和重复开箱 */
    public restoreSaveData(entries: TreasureBoxSaveEntry[] | undefined, cityRoads?: CityRoadLayout) {
        // 旧存档没有宝箱记录，保留原有按地块抽取流程。
        if (entries !== undefined) {
            for (const entry of entries) {
                if (typeof entry.chunkKey !== 'string' || !/^-?\d+,-?\d+$/.test(entry.chunkKey)
                    || typeof entry.opened !== 'boolean'
                    || (entry.position !== null && (!Number.isFinite(entry.position.x)
                        || !Number.isFinite(entry.position.y) || !Number.isFinite(entry.position.z)))) {
                    throw new Error('[TreasureBoxSystem] 宝箱存档记录非法');
                }
                /** 保留旧箱子的归属地块，路网变化时只校正位置。 */
                const position = entry.position === null ? null : { ...entry.position };
                if (cityRoads !== undefined && position !== null) {
                    cityRoads.snapToWalkable(position.x, position.y, 50, position);
                }
                if (entry.boxId !== undefined) {
                    if (!Number.isSafeInteger(entry.boxId) || entry.boxId <= 0 || entry.position === null
                        || this._extraBoxMap.has(entry.boxId)
                        || (entry.isBossDrop !== undefined && typeof entry.isBossDrop !== 'boolean')
                        || (entry.isMonsterDrop !== undefined && typeof entry.isMonsterDrop !== 'boolean')
                        || (entry.equipmentSource !== undefined && !['chest', 'elite', 'boss'].includes(entry.equipmentSource))) {
                        throw new Error('[TreasureBoxSystem] 追加宝箱存档非法');
                    }
                    this.addExtraBoxRecord({ ...entry, position });
                    this._nextExtraBoxId = Math.max(this._nextExtraBoxId, entry.boxId + 1);
                    continue;
                }
                if (this._chunkRollMap.has(entry.chunkKey)) {
                    throw new Error('[TreasureBoxSystem] 宝箱存档记录非法：重复地块抽取记录');
                }
                this._chunkRollMap.set(entry.chunkKey, position === null ? null
                    : new Vec3(position.x, position.y, position.z));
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
            /** 本次GM追加的独立宝箱 */
            const entry: TreasureBoxSaveEntry = { chunkKey: key, position: { x: position.x, y: position.y, z: position.z },
                opened: false, boxId: this._nextExtraBoxId++, isBossDrop: false };
            this.addExtraBoxRecord(entry);
            this.spawnBox(key, instanceId, position, entry.boxId);
        });
    }

    /** 记录独立宝箱，并建立所在地图地块索引 */
    private addExtraBoxRecord(entry: TreasureBoxSaveEntry) {
        this.locationRevision++;
        this._extraBoxMap.set(entry.boxId, entry);
        /** 当前地块追加宝箱列表 */
        let entries = this._extraBoxesByChunk.get(entry.chunkKey);
        if (entries === undefined) {
            entries = [];
            this._extraBoxesByChunk.set(entry.chunkKey, entries);
        }
        entries.push(entry);
    }

    /** 物品506在掉落位置生成宝箱，未加载地块只保存记录 */
    public spawnDroppedBox(position: Vec3, isBossDrop: boolean, spawnWorldPosition?: Vec3,
        equipmentSource: EquipmentDropSource = isBossDrop ? 'boss' : 'elite', targetLootCollection: TargetLootCollection = null) {
        /** 掉落位置所属地块 */
        const coordinate = this._streamingWorld.worldToChunk(position.x, position.y);
        /** 当前目标地块实例，远处掉落没有实体 */
        const instanceId = this._streamingWorld.getLoadedChunkInstanceId(coordinate);
        /** 避免散落点嵌入地图障碍，必要时在该地块重新选点 */
        const spawnPosition = instanceId !== null && !app.combatData.playerCollisionSystem.isWorldPositionWalkable(position, 50)
            ? this.findSpawnPosition(coordinate) : position;
        /** 当前掉落宝箱的独立记录 */
        const entry: TreasureBoxSaveEntry = {
            boxId: this._nextExtraBoxId++, chunkKey: `${coordinate.x},${coordinate.y}`, opened: false, isBossDrop, isMonsterDrop: true, equipmentSource,
            position: { x: spawnPosition.x, y: spawnPosition.y, z: spawnPosition.z },
        };
        this.addExtraBoxRecord(entry);
        if (targetLootCollection !== null) {
            this._targetLootByBoxId.set(entry.boxId, {
                entry: app.combatData.dropRegistrySystem.trackTargetLoot(targetLootCollection, spawnPosition),
                collection: targetLootCollection,
            });
        }
        if (instanceId !== null) {
            /** 新掉落宝箱实体，读档与地块重载不重播掉落动画 */
            const box = this.spawnBox(entry.chunkKey, instanceId, spawnPosition, entry.boxId);
            if (spawnWorldPosition !== undefined) {
                box.playSpawnAnimation(spawnWorldPosition);
            }
        }
    }

    /** Boss 结算时只自动打开 Boss 死亡掉落的宝箱 */
    public pickupBossDrops() {
        for (const entry of this._extraBoxMap.values()) {
            if (entry.isBossDrop && !entry.opened && !this._activeExtraBoxIds.has(entry.boxId)) {
                // 结算收取允许远处宝箱临时创建，独立于已经卸载的地图地块。
                this.spawnBox(entry.chunkKey, -1, new Vec3(entry.position.x, entry.position.y, entry.position.z), entry.boxId);
            }
        }
        for (const runtime of Array.from(this._runtimeByBox.values())) {
            if (runtime.isBossDrop) {
                runtime.box.pickup(true);
            }
        }
    }

    /** 已生成的 Boss 宝箱和开箱奖励是否仍在等待完成 */
    public get hasPendingBossDrops() {
        if (this._pendingBossBoxRewards > 0) {
            return true;
        }
        for (const entry of this._extraBoxMap.values()) {
            if (entry.isBossDrop && !entry.opened) {
                return true;
            }
        }
        for (const runtime of this._runtimeByBox.values()) {
            if (runtime.isBossDrop) {
                return true;
            }
        }
        return false;
    }

    /** 共用宝箱取池、地块引用与空间注册流程 */
    private spawnBox(key: string, instanceId: number, worldPosition: Vec3, extraBoxId?: number) {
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
        const runtime: TreasureBoxRuntime = { id: this._nextBoxId++, chunkInstanceId: instanceId, chunkKey: key,
            worldPosition: worldPosition, box: box, extraBoxId,
            equipmentSource: extraBoxId === undefined ? 'chest' : this._extraBoxMap.get(extraBoxId).equipmentSource,
            isBossDrop: extraBoxId !== undefined && this._extraBoxMap.get(extraBoxId).isBossDrop === true,
            isMonsterDrop: extraBoxId !== undefined && (this._extraBoxMap.get(extraBoxId).isMonsterDrop === true
                || this._extraBoxMap.get(extraBoxId).isBossDrop === true) };
        if (extraBoxId !== undefined) {
            this._activeExtraBoxIds.add(extraBoxId);
        }
        this._runtimeByBox.set(box, runtime);
        /** 当前地块全部未开启宝箱，允许GM重复追加 */
        let boxes = this._boxByChunkInstance.get(instanceId);
        if (boxes === undefined) {
            boxes = new Set<TreasureBox>();
            this._boxByChunkInstance.set(instanceId, boxes);
        }
        boxes.add(box);
        app.combatData.battleSpatialHashSystem.register(BattleSpatialHashChannel.TREASURE_BOX, runtime.id, runtime, worldPosition);
        return box;
    }

    /** 在完整地形中查找不与障碍重叠的随机位置 */
    private findSpawnPosition(coordinate: ChunkCoordinate) {
        /** 宝箱占地半径 */
        const radius = 50;
        /** 地块内允许采样的半宽 */
        const halfSize = CHUNK_SIZE * 0.5 - radius;
        const roads = app.combatData.playerCollisionSystem.cityRoads;
        if (roads) {
            /** 直道沿自身方向取点，地基地块的结果移到邻近道路。 */
            const vertical = roads.hasVerticalRoad(coordinate.x);
            const horizontal = roads.hasHorizontalRoad(coordinate.y);
            const offset = (Math.random() * 2 - 1) * halfSize;
            const alongY = vertical && (!horizontal || Math.random() < 0.5);
            const position = new Vec3(coordinate.x * CHUNK_SIZE + (alongY ? 0 : offset),
                coordinate.y * CHUNK_SIZE + (alongY ? offset : 0), 0);
            roads.snapToWalkable(position.x, position.y, radius, position);
            return position;
        }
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
        /** 与非经验掉落物共用游戏基础参数的拾取范围 */
        const itemPickupRadius = app.gameRulesConfig.itemPickupRadius;
        app.combatData.battleSpatialHashSystem.queryWorldBounds(
            BattleSpatialHashChannel.TREASURE_BOX,
            worldPosition.x - itemPickupRadius, worldPosition.y - itemPickupRadius,
            worldPosition.x + itemPickupRadius, worldPosition.y + itemPickupRadius,
            this._candidateBoxes,
        );
        for (const runtime of this._candidateBoxes) {
            if (Vec3.squaredDistance(worldPosition, runtime.worldPosition) <= itemPickupRadius * itemPickupRadius) {
                runtime.box.pickup();
            }
        }
    }

    /** 注销可拾取状态并同时启动奖励掉落 */
    private pickupBox(box: TreasureBox) {
        this.locationRevision++;
        /** 已注册的宝箱运行时 */
        const runtime = this._runtimeByBox.get(box);
        /** 已绑定的目标宝箱批次，随机地块宝箱没有此记录 */
        const targetLoot = runtime.extraBoxId === undefined ? undefined : this._targetLootByBoxId.get(runtime.extraBoxId);
        if (runtime.extraBoxId === undefined) {
            this._openedChunkSet.add(runtime.chunkKey);
        } else {
            this._extraBoxMap.get(runtime.extraBoxId).opened = true;
        }
        this.removeChunkBox(runtime);
        app.combatData.battleSpatialHashSystem.unregister(BattleSpatialHashChannel.TREASURE_BOX, runtime.id);
        /** 旧存档未记录来源时仅沿用旧标记，新存档不将胜利精英误判为首领。 */
        const equipmentSource = runtime.equipmentSource === undefined
            ? runtime.isMonsterDrop ? (runtime.isBossDrop ? 'boss' : 'elite') : 'chest' : runtime.equipmentSource;
        /** 精英和首领按真实来源抽取各自宝箱奖励，胜利收取标记不改变概率。 */
        const rewards = (app.combatData.isEndlessMode ? this.getRewardData() : this._rewardData).rollReward(Math.random,
            runtime.extraBoxId === undefined && runtime.chunkKey === this._startingChunkKey, runtime.isBossDrop, equipmentSource);
        app.taskSystem.recordTaskProgressByAdd('openChest', 'inGame', 1);
        /** 本次开箱异步生成的奖励，Boss 收取需要等待这些节点 */
        const rewardTasks: Promise<void>[] = [];
        if (runtime.isBossDrop) {
            this._pendingBossBoxRewards += 1;
        }
        for (const reward of rewards) {
            if (reward.kind !== 'entry') {
                rewardTasks.push(this.spawnRewardDrop(reward, runtime.worldPosition, runtime.isMonsterDrop ? 'monster' : 'chest',
                    targetLoot === undefined ? null : targetLoot.collection).catch(error => {
                    console.error('[TreasureBoxSystem] 宝箱奖励掉落生成失败', error);
                }));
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
            if (targetLoot !== undefined) {
                targetLoot.entry.isCollected = true;
                this._targetLootByBoxId.delete(runtime.extraBoxId);
            }
            if (runtime.isBossDrop) {
                Promise.all(rewardTasks).then(() => {
                    this._pendingBossBoxRewards -= 1;
                    if (!this._isShutdown) {
                        app.combatData.dropRegistrySystem.finishTreasureBoxPickup();
                    }
                }).catch(error => console.error('[TreasureBoxSystem] Boss宝箱收取完成通知失败', error));
            }
        };
    }

    /** 普通物品与装备复用怪物死亡散落动画，并显示奖励光柱 */
    private async spawnRewardDrop(reward: Exclude<TreasureBoxReward, { kind: 'entry' }>, origin: Vec3, source: 'monster' | 'chest' = 'chest',
        targetLootCollection: TargetLootCollection = null) {
        if (reward.kind === 'item' && app.itemRuntimeData.getItemRuntime(reward.itemId).itemType === 'box') {
            for (let index = 0; index < reward.count; index++) {
                this.spawnDroppedBox(origin, false, origin, 'elite', targetLootCollection);
            }
            return;
        }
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
            source: reward.kind === 'equipment' ? source : 'chest',
        };
        if (targetLootCollection !== null) {
            data.targetLoot = app.combatData.dropRegistrySystem.trackTargetLoot(targetLootCollection, data.targetWorldPosition);
        }
        /** 本次奖励使用的掉落对象池键 */
        let poolKey = 'dropItem';
        if (reward.kind === 'equipment') {
            poolKey = TREASURE_EQUIPMENT_DROP_POOL_KEY;
            data.equipmentReward = { itemId: reward.equipmentId, spriteFrame: this._equipmentSpriteMap.get(reward.equipmentId) };
        } else {
            poolKey = getDropItemPoolKey(app.itemRuntimeData.getItemRuntime(reward.itemId));
        }
        try {
            /** 已生成的奖励掉落节点 */
            const node = await app.objectPoolManager.spawnAndInit(poolKey, data, app.combatData.worldRoot.entityRoot, origin);
            if (this._isShutdown && node.isValid) {
                app.objectPoolManager.getCachedScript<DropItem>(node).recycleSelf();
            }
        } catch (error) {
            // 生成失败没有可拾取实体，撤销本条等待并向原调用方暴露错误。
            if (data.targetLoot !== undefined) {
                targetLootCollection.entries.splice(targetLootCollection.entries.indexOf(data.targetLoot), 1);
            }
            throw error;
        }
    }

    /** 每次击杀独立抽取数量与装备，额外保留原死亡宝箱及其他掉落 */
    public async spawnMonsterEquipment(position: Vec3, isBoss: boolean, targetLootCollection: TargetLootCollection = null,
        /** 首关通关精英只切换数量判定，不把精英饰品概率改成首领概率。 */
        isStageVictoryElite = false) {
        /** 首关通关目标使用首领概率保底一件，其他目标按本关配置抽取。 */
        /** 同次死亡锁定同一奖励档位，跨帧生成期间不重新读档位。 */
        const rewardData = app.combatData.isEndlessMode ? this.getRewardData() : this._rewardData;
        const count = rewardData.rollMonsterEquipmentCount(isBoss || isStageVictoryElite);
        /** 低频死亡事件并行生成少量掉落，不新增逐帧调度 */
        const tasks: Promise<void>[] = [];
        for (let index = 0; index < count; index++) {
            /** 复用现有品质与部位抽取结果 */
            const reward = rewardData.rollEquipmentReward(Math.random, isBoss ? 'boss' : 'elite');
            if (reward.kind !== 'equipment') throw new Error('[TreasureBoxSystem] 装备池返回了非装备奖励');
            tasks.push(this.spawnRewardDrop(reward, position, 'monster', targetLootCollection));
        }
        await Promise.all(tasks);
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
        if (runtime.extraBoxId !== undefined) {
            this._activeExtraBoxIds.delete(runtime.extraBoxId);
        }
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
        this._extraBoxMap.clear();
        this._targetLootByBoxId.clear();
        this._extraBoxesByChunk.clear();
        this._activeExtraBoxIds.clear();
        this._candidateBoxes.length = 0;
    }
}
