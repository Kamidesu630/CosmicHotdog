import { _decorator, Camera, Layers, Node, Sprite, SpriteFrame, tween, Tween, UITransform, Vec3 } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { DropItem, DropRewardPayload, DropItemInitData, getDropItemPoolKey } from '../common/dropItem';
import { BattleSpatialHashChannel, BattleSpatialHashSystem } from './battleSpatialHashSystem';
import type { CityRoadLayout } from './mapGeneration/cityRoadLayout';
import type { TreasureBoxSystem } from './treasureBoxSystem';
import { TreasureLocationSystem } from './treasureLocationSystem';

const { ccclass } = _decorator;

/** 场上可拾取掉落物全局上限 */
const MAX_ACTIVE_DROP_COUNT = 100;

/** 当前托管目标死亡后需要完成的一批掉落 */
export interface TargetLootCollection {
    /** 本批掉落及开箱后追加的奖励 */
    entries: TargetLootEntry[];
}

/** 与表现节点生命周期隔离的单份收取记录 */
export interface TargetLootEntry {
    /** 实际散落目标位置 */
    position: Vec3;
    /** 已入账或已完成装备、宝箱拾取 */
    isCollected: boolean;
    /** 普通奖励账本编号，装备与宝箱为零 */
    rewardId: number;
}

/** 续局保存的聚合怪物奖励，位置采用组内首个真实掉落点。 */
export interface LogicalDropSave extends DropRewardPayload {
    /** 原始世界坐标，不使用玩家位置补造掉落。 */
    position: { x: number; y: number; z: number };
}

/**
 * 掉落运行时缓存
 * 用途
 * - 表示一个已经进入掉落注册系统管理的单个地面掉落物；
 * - 供拾取检测、回收、动画回调等链路复用。
 */
export interface DropRuntime {
    /** 当前托管目标的掉落收取记录，普通掉落不附加 */
    targetLoot?: TargetLootEntry;
    /** 怪物、地图或宝箱来源，用于结算筛选。 */
    source: 'monster' | 'map' | 'chest';
    /** 掉落唯一编号 */
    dropId: number;
    /** 物品编号 */
    itemId: number;
    /** 物品数量 */
    count: number;
    /** 经验拾取倍率 */
    experienceMultiplier: number;
    /** 自动回收时长，0 表示永不自动回收 */
    autoRecycleDelaySec: number;
    /** 是否计入全局活跃掉落物上限 */
    countsTowardGlobalActiveLimit: boolean;
    /** 掉落节点 */
    node: Node;
    /** 掉落脚本 */
    dropItem: DropItem;
    /** 落地后的世界坐标缓存 */
    worldPosition: Vec3;
    /** 是否正在被拾取 */
    isPicking: boolean;
    /** 是否由 Boss 死亡生成 */
    isBossDrop: boolean;
    /** 已存在时间 */
    elapsedLifetime: number;
}

@ccclass('DropRegistrySystem')
export class DropRegistrySystem extends BaseWindow {
    /** 本局共用的城市经验帧，地面和飞行代理复用同一张图。 */
    public cityExpFrame: SpriteFrame = null;
    /** 城市世界层 501 的金币帧，物品表和其他模式仍保留原图。 */
    public cityGoldFrame: SpriteFrame = null;

    /** 与掉落池同时预载，避免拾取时异步改写已回收的节点。 */
    public async preloadCityExp() {
        [this.cityExpFrame, this.cityGoldFrame] = await Promise.all([
            app.loadResMgr.loadAsset<SpriteFrame>('cityFeedback/xpToken/spriteFrame', SpriteFrame, 'battleCommon'),
            app.loadResMgr.loadAsset<SpriteFrame>('coin/spriteFrame', SpriteFrame, 'lobbyArt'),
        ]);
    }

    /** 奖励从生成请求开始计账，不受对象池排队、满载和出生动画影响。 */
    private _logicalRewards = new Map<number, DropRewardPayload & { position: Vec3 }>();
    /** 本局自增逻辑编号，领取后即删除，重入不能重复发放。 */
    private _nextLogicalRewardId = 1;

    /** 在异步生成表现之前登记奖励。 */
    public trackLogicalReward(reward: DropRewardPayload, position: Vec3) {
        /** 本次独立奖励编号。 */
        const id = this._nextLogicalRewardId++;
        this._logicalRewards.set(id, { ...reward, position: position.clone() });
        if (reward.targetLoot !== undefined) reward.targetLoot.rewardId = id;
        return id;
    }

    /** 只为正在收取的目标记录真实落点，不登记全场怪物 */
    public trackTargetLoot(collection: TargetLootCollection, position: Vec3) {
        /** 本次收取与节点回收、复用无关 */
        const entry: TargetLootEntry = { position: position.clone(), isCollected: false, rewardId: 0 };
        collection.entries.push(entry);
        return entry;
    }

    /** 接近目标掉落时复用正常拾取；尚未出池或已满池回收的奖励按账本收取 */
    public tryPickupTargetLoot(entry: TargetLootEntry, heroPosition: Vec3, experienceRadius: number) {
        if (entry.rewardId === 0 || this._hudPickupRewardIds.has(entry.rewardId)) return;
        /** 原掉落可能已进入拾取动画，等待原完成入口更新记录 */
        const reward = this._logicalRewards.get(entry.rewardId);
        if (reward === undefined) return;
        /** 与正常拾取相同的经验、普通物品半径 */
        const radius = this.isExpDrop(reward.itemId) ? experienceRadius : app.gameRulesConfig.itemPickupRadius;
        if (Vec3.squaredDistance(heroPosition, entry.position) > radius * radius) return;
        for (const runtime of this._dropMap.values()) {
            if (runtime.dropItem.logicalRewardId === entry.rewardId) {
                this.pickupDrop(runtime, app.combatData.heroData.node);
                return;
            }
        }
        for (const drop of this._pendingSpawnDrops) {
            if (drop.logicalRewardId === entry.rewardId) {
                // 已出池但仍在散落动画中的奖励沿用原落地注册与拾取流程。
                drop.finishPendingSpawn();
                return;
            }
        }
        this.collectLogicalRewards(false, entry.rewardId);
    }
    /** 迟到的视觉节点只检查已有账本，不重新创建奖励。 */
    public hasLogicalReward(id: number) { return this._logicalRewards.has(id); }
    /** 已由 HUD 领取的经验不再生成迟到的地面表现，账本仍保留至入账 */
    public canSpawnLogicalReward(id: number) {
        return this._logicalRewards.has(id) && !this._hudPickupRewardIds.has(id);
    }
    /** 单个视觉节点领取时先撤销逻辑账本，重复回调无效。 */
    private claimLogicalReward(id: number, completeTargetLoot = true) {
        /** 账本领取与收取记录共用唯一完成入口 */
        const reward = this._logicalRewards.get(id);
        if (reward === undefined) return false;
        this._logicalRewards.delete(id);
        if (completeTargetLoot && reward.targetLoot !== undefined) reward.targetLoot.isCollected = true;
        return true;
    }

    /** 保存未领取账本，包括尚在对象池队列中的奖励；已领取项已删除。 */
    public getLogicalRewardSaveData() {
        /** 按来源与倍率压缩续局数据，避免恢复时重建数千个节点。 */
        const groups = new Map<string, LogicalDropSave>();
        for (const reward of this._logicalRewards.values()) {
            /** 保留来源与倍率的奖励聚合键。 */
            const key = this.rewardKey(reward);
            /** 已有的同类奖励批次。 */
            const previous = groups.get(key);
            if (previous === undefined) groups.set(key, { itemId: reward.itemId, count: reward.count, source: reward.source,
                experienceMultiplier: reward.experienceMultiplier, position: { x: reward.position.x, y: reward.position.y, z: reward.position.z } });
            else previous.count += reward.count;
        }
        return Array.from(groups.values());
    }

    /** 恢复未领取怪物奖励，旧存档没有字段时维持原行为。 */
    public async restoreLogicalRewards(rows: LogicalDropSave[], cityRoads: CityRoadLayout | null = null) {
        if (!Array.isArray(rows)) throw new Error('[DropRegistrySystem] 奖励账本存档不是数组');
        /** 先完整校验再生成，损坏快照不能部分入场。 */
        for (const row of rows) {
            if (row === null || row.source !== 'monster' || ![501, 502, 504].includes(row.itemId)
                || !Number.isSafeInteger(row.count) || row.count <= 0 || !Number.isFinite(row.experienceMultiplier) || row.experienceMultiplier <= 0
                || row.position === null || typeof row.position !== 'object'
                || ![row.position.x, row.position.y, row.position.z].every(Number.isFinite)) throw new Error('[DropRegistrySystem] 奖励账本存档非法');
        }
        await Promise.all(rows.map(async row => {
            /** 存档记录的原始世界坐标。 */
            const position = new Vec3(row.position.x, row.position.y, row.position.z);
            if (cityRoads !== null) cityRoads.snapToWalkable(position.x, position.y, 25, position);
            /** 本批奖励对应的正式物品运行时。 */
            const item = app.itemRuntimeData.getItemRuntime(row.itemId);
            /** 当前操作的初始化参数。 */
            const data: DropItemInitData = { ...row, logicalRewardId: this.trackLogicalReward(row, position), spawnWorldPosition: position,
                targetWorldPosition: position, spawnDelaySec: 0, autoRecycleDelaySec: 0, isBossDrop: false };
            await app.objectPoolManager.spawnAndInit(getDropItemPoolKey(item), data, app.combatData.worldRoot.entityRoot, position);
        }));
    }

    /** 磁吸补收对象池队列中的奖励，经验仍等待 HUD 飞抵后入账 */
    private collectLogicalRewards(experienceOnly: boolean, onlyRewardId = 0) {
        /** 同来源、同倍率成批发奖，保持原单件取整语义。 */
        const groups = new Map<string, DropRewardPayload & { position: Vec3; rewardIds: number[] }>();
        /** 单份目标奖励直接按编号读取，避免扫描全场尚未领取的账本 */
        const rewards = onlyRewardId > 0 ? [[onlyRewardId, this._logicalRewards.get(onlyRewardId)] as const] : this._logicalRewards;
        for (const [id, reward] of rewards) {
            // 已有 HUD 代理的经验等待飞抵结算，磁吸不能提前重复入账。
            if (this._hudPickupRewardIds.has(id)) continue;
            if (onlyRewardId > 0 ? id !== onlyRewardId
                : experienceOnly ? !this.isExpDrop(reward.itemId) : reward.source !== 'monster' || (reward.itemId !== 501 && !this.isExpDrop(reward.itemId))) continue;
            /** 保留来源与倍率的奖励聚合键。 */
            const key = this.rewardKey(reward);
            /** 已有的同类奖励批次。 */
            const previous = groups.get(key);
            if (previous === undefined) groups.set(key, { ...reward, rewardIds: [id] });
            else {
                previous.count += reward.count;
                previous.rewardIds.push(id);
            }
            if (!this.isExpDrop(reward.itemId)) this.claimLogicalReward(id);
        }
        for (const reward of groups.values()) {
            if (this.isExpDrop(reward.itemId)) {
                this.startExpHudPickup(reward, reward.position, reward.rewardIds);
                continue;
            }
            /** 本批奖励对应的正式物品运行时。 */
            const item = app.itemRuntimeData.getItemRuntime(reward.itemId);
            app.combatData.battleItemSystem.applyItemRuntime(item, app.combatData.heroData.node, reward.experienceMultiplier, reward.count);
            app.audioMgr.playPickUpClip();
            app.taskSystem.recordTaskProgressByAdd('pickupItem', item.itemType === 'exp' ? 'exp' : item.key, reward.count);
            app.notification.emit(AppEventType.HERO_PICKUP_ITEM_EVENT, reward.itemId, reward.count);
        }
    }
    /** 正在播放出生动画的掉落，结算不能漏掉尚未落地节点。 */
    private _pendingSpawnDrops = new Set<DropItem>();
    /** 同物品、同来源、同倍率聚合的未拾取奖励，容量与奖励种类相关。 */
    private _reservedRewards = new Map<string, DropRewardPayload & { position: Vec3 }>();
    /** 精英磁吸仅在事件处理期间生效，不影响后续普通拾取。 */
    private _isPickingAllExperience = false;

    /** 出生开始即登记，避免最后一秒的异步落地遗漏。 */
    public trackPendingDrop(drop: DropItem) { this._pendingSpawnDrops.add(drop); }
    /** 正常落地和提前回收共用注销。 */
    public untrackPendingDrop(drop: DropItem) { this._pendingSpawnDrops.delete(drop); }
    /** 聚合键完整保留来源与经验倍率，不能混入地图自然金币。 */
    private rewardKey(reward: DropRewardPayload) { return `${reward.itemId}:${reward.source}:${reward.experienceMultiplier}`; }

    /** 补收满池回收的聚合奖励，经验仍通过 HUD 抵达后结算 */
    private collectReservedRewards(experienceOnly: boolean) {
        for (const [key, reward] of this._reservedRewards) {
            if (experienceOnly ? !this.isExpDrop(reward.itemId) : reward.source !== 'monster' || (reward.itemId !== 501 && !this.isExpDrop(reward.itemId))) continue;
            if (this.isExpDrop(reward.itemId)) {
                this._reservedRewards.delete(key);
                this.startExpHudPickup(reward, reward.position, []);
                continue;
            }
            /** 缓存正式运行时，逐件应用保留现有取整语义。 */
            const item = app.itemRuntimeData.getItemRuntime(reward.itemId);
            app.combatData.battleItemSystem.applyItemRuntime(item, app.combatData.heroData.node, reward.experienceMultiplier, reward.count);
            app.audioMgr.playPickUpClip();
            app.taskSystem.recordTaskProgressByAdd('pickupItem', item.itemType === 'exp' ? 'exp' : item.key, reward.count);
            app.notification.emit(AppEventType.HERO_PICKUP_ITEM_EVENT, reward.itemId, reward.count);
            this._reservedRewards.delete(key);
        }
    }

    /** 磁吸前纳入尚未落地的节点，保持真实世界位置。 */
    private finishPendingDrops(experienceOnly: boolean) {
        /** 注册过程会修改待落地集合，先复制本次事件快照。 */
        const pending = Array.from(this._pendingSpawnDrops);
        for (const drop of pending) {
            /** 待处理节点尚未领取的奖励。 */
            const reward = drop.rewardPayload;
            if (experienceOnly ? drop.equipmentItemId === 0 && this.isExpDrop(reward.itemId)
                : this.isBossMagnetEligible(reward)) drop.finishPendingSpawn();
        }
    }
    /** 宝箱定位与各来源的被动冷却 */
    public treasureLocation: TreasureLocationSystem;
    /** 当前战斗的宝箱系统，使用同一次玩家坐标采样检测近身交互 */
    private _treasureBoxSystem: TreasureBoxSystem = null;

    /** 在地图生成前绑定地块宝箱系统 */
    public bindTreasureBoxSystem(system: TreasureBoxSystem) {
        this._treasureBoxSystem = system;
        this.treasureLocation = new TreasureLocationSystem(system);
    }

    /** 获取本局已知地块的宝箱存档 */
    public getTreasureBoxSaveData() {
        return this._treasureBoxSystem.getSaveData();
    }

    /** 获取需要参与现有视觉裁剪的宝箱 */
    public getTreasureBoxes() {
        return this._treasureBoxSystem.getActiveBoxes();
    }

    /** GM立即刷新宝箱，并覆盖本局后续新地块的生成概率 */
    public spawnTreasureBoxesByGm() {
        this._treasureBoxSystem.spawnByGm();
    }

    /** 掉落物宝箱复用地图宝箱的奖励与地块生命周期 */
    public spawnDroppedTreasureBox(position: Vec3, isBossDrop: boolean, spawnWorldPosition: Vec3, isBossEquipment: boolean = isBossDrop,
        targetLootCollection: TargetLootCollection = null) {
        this._treasureBoxSystem.spawnDroppedBox(position, isBossDrop, spawnWorldPosition, isBossEquipment ? 'boss' : 'elite', targetLootCollection);
    }

    /** 精英与首领死亡直接散落装备，沿用当前关卡品质池与装备对象池 */
    public spawnMonsterEquipment(position: Vec3, isBoss: boolean, targetLootCollection: TargetLootCollection = null,
        /** 首关通关精英使用本关首领的必掉概率，仍保留真实装备来源。 */
        isStageVictoryElite = false) {
        return this._treasureBoxSystem.spawnMonsterEquipment(position, isBoss, targetLootCollection, isStageVictoryElite);
    }

    /** Boss 宝箱及其奖励是否仍在完成过程中 */
    public get hasPendingBossBoxes() {
        return this._treasureBoxSystem.hasPendingBossDrops;
    }

    /** 提前结束要等待合资格奖励及手拾宝箱；视觉尚未生成的奖励也计入。 */
    public get hasPendingBossPickup() {
        if (this.hasPendingBossBoxes || this._activePickupCount > 0) return true;
        for (const reward of this._logicalRewards.values()) if (this.isBossMagnetEligible(reward)) return true;
        for (const reward of this._reservedRewards.values()) if (this.isBossMagnetEligible(reward)) return true;
        for (const runtime of this._dropMap.values()) if (this.isBossMagnetEligible(runtime)) return true;
        for (const drop of this._pendingSpawnDrops) if (this.isBossMagnetEligible(drop.rewardPayload)) return true;
        return false;
    }

    /** 开箱动画与奖励生成完成后检查全场收取 */
    public finishTreasureBoxPickup() {
        this.tryFinishPickupAllDrops();
    }
    /** 本局通用空间哈希，销毁阶段不能再依赖已重置的 CombatData */
    private _battleSpatialHashSystem: BattleSpatialHashSystem = null;

    /** 自增掉落编号 */
    private _nextDropId: number = 1;

    /** 全量掉落表 */
    private _dropMap: Map<number, DropRuntime> = new Map();

    /** 节点 uuid 到掉落编号映射 */
    private _nodeDropIdMap: Map<string, number> = new Map();

    /** 当前计入全局活跃上限的掉落数量 */
    private _activeLimitDropCount: number = 0;

    /** 需要自动回收计时的掉落物集合 */
    private _autoRecycleDropSet: Set<DropRuntime> = new Set();

    /** 玩家世界坐标缓存 */
    private _heroWorldPosition: Vec3 = new Vec3();

    /** 超时待回收掉落缓存 */
    private _expiredDropList: DropRuntime[] = [];

    /** 拾取范围内掉落物候选缓存 */
    private _pickupCandidateDropList: DropRuntime[] = [];
    /** 托管经验搜索复用缓存，与拾取回调的候选列表隔离 */
    private readonly _autoPlayExperienceCandidates: DropRuntime[] = [];

    /** 当前正在播放完成流程的掉落物数量 */
    private _activePickupCount: number = 0;
    /** HUD 拾取生命周期，清场后禁止旧异步任务更新新一局 */
    private _hudPickupVersion = 0;
    /** 正在飞行的经验代理节点，清场时统一停止并回收 */
    private _hudPickupNodes = new Set<Node>();
    /** 飞行中仍保留在奖励账本的经验编号，供存档及磁吸去重 */
    private _hudPickupRewardIds = new Set<number>();
    /** 已启动经验拾取的唯一完成入口，Boss 截止时无需等待动画即可补齐 */
    private _hudPickupCompletions = new Set<() => void>();

    /** 是否正在执行全场掉落收取 */
    private _isPickingAllDrops: boolean = false;

    /** 全场掉落收取完成回调 */
    private _pickupAllFinishedCallback: (() => void) | null = null;

    /** HUD 代理拾取起点本地坐标缓存 */
    private _hudPickupStartLocalPosition: Vec3 = new Vec3();

    /** HUD 代理拾取终点本地坐标缓存 */
    private _hudPickupEndLocalPosition: Vec3 = new Vec3();

    /** HUD 代理拾取终点世界坐标缓存 */
    private _hudPickupEndWorldPosition: Vec3 = new Vec3();

    /** HUD 代理父节点尺寸组件缓存 */
    private _hudEffectParentTransform: UITransform = null;

    /** HUD 代理拾取缩放起点缓存 */
    private _hudPickupStartScale: Vec3 = new Vec3(1, 1, 1);

    /** HUD 代理拾取缩放终点缓存 */
    private _hudPickupEndScale: Vec3 = new Vec3(0.45, 0.45, 1);

    /** 主相机缓存 */
    private _mainCamera: Camera = null;

    /** 对象池满载时回收掉落物的处理器 */
    private _fullPoolRecycleHandler = this.recycleOldestActiveDropItem.bind(this);

    public initUI(data?: any) {
        super.initUI(data);
        const battleSpatialHashSystem = app.combatData.battleSpatialHashSystem;
        if (battleSpatialHashSystem === null) {
            throw new Error('[DropRegistrySystem] 初始化失败：战斗空间哈希系统不存在');
        }
        this._battleSpatialHashSystem = battleSpatialHashSystem;
        app.objectPoolManager.registerFullPoolRecycleHandler(this._fullPoolRecycleHandler);
    }

    /**
     * 回收指定掉落池中最早出池的节点
     *
     * 掉落物可能仍处于出生动画，尚未注册到掉落表；
     * 因此必须以对象池提供的活跃节点为准，不能只遍历已注册掉落物。
     */
    private recycleOldestActiveDropItem(poolKey: string, oldestActiveNode: Node) {
        if (poolKey !== 'dropItem' && poolKey !== 'dropExp' && !poolKey.startsWith('dropItem_special_')) {
            return false;
        }
        const dropItem = oldestActiveNode.getComponent(DropItem);
        if (dropItem === null) {
            throw new Error(`[DropRegistrySystem] 掉落对象池节点缺少 DropItem 组件: node=${oldestActiveNode.name}`);
        }
        if (dropItem.finishActivePickup()) return true;
        /** 正在交接给 HUD 的地面经验，奖励已由独立飞行任务持有 */
        const pickingDrop = this._dropMap.get(this._nodeDropIdMap.get(oldestActiveNode.uuid));
        if (pickingDrop !== undefined && pickingDrop.isPicking && this.isExpDrop(pickingDrop.itemId)) {
            dropItem.recycleSelf();
            return true;
        }
        if (dropItem.logicalRewardId > 0) {
            // 只回收表现，未领取奖励仍由逻辑账本管理。
            dropItem.recycleSelf();
            return true;
        }
        /** 未拾取的奖励先转移账本，再回收视觉节点。 */
        const reward = dropItem.rewardPayload;
        /** 保留来源与倍率的奖励聚合键。 */
        const key = this.rewardKey(reward);
        /** 已有的同类奖励批次。 */
        const previous = this._reservedRewards.get(key);
        if (previous === undefined) this._reservedRewards.set(key, { ...reward, position: oldestActiveNode.worldPosition.clone() });
        else previous.count += reward.count;
        dropItem.recycleSelf();
        return true;
    }

    update(dt: number) {
        if (!app.commonModel.gameStatus) {
            return;
        }
        this.treasureLocation.tick();
        if (this._dropMap.size <= 0) {
            return;
        }

        this.recycleExpiredDrops(dt);
    }

    /**
     * 注册一个可拾取掉落物
     * @param node 掉落物节点，通常是挂了 DropItem 的地面物体
     * @param itemId 物品编号，对应 dropItemData 表主键
     * @param count 物品数量，表示这一个掉落节点拾取后发放几次该物品
     * @param dropItem 掉落表现脚本，用于绑定 dropId 和回收动画
     * @returns DropRuntime 掉落运行时结构
     * - `dropId`：掉落唯一编号
     * - `itemId`：物品编号
     * - `count`：物品数量
     * - `worldPosition`：当前掉落物落地后的世界坐标缓存
     * - `isPicking`：是否已经进入拾取流程
     */
    public registerDrop(
        node: Node,
        itemId: number,
        count: number,
        dropItem: DropItem,
    ) {
        this._pendingSpawnDrops.delete(dropItem);
        /** 满池聚合数量并入后续同类节点，源和倍率不一致时不合并。 */
        const key = this.rewardKey(dropItem.rewardPayload);
        /** 对象池回收后保留的同类奖励。 */
        const reserved = this._reservedRewards.get(key);
        if (reserved !== undefined) {
            count += reserved.count;
            dropItem.addRewardCount(reserved.count);
            this._reservedRewards.delete(key);
        }
        const nodeUuid = node.uuid;
        const oldDropId = this._nodeDropIdMap.get(nodeUuid);
        if (oldDropId !== undefined) {
            this.unregisterDrop(oldDropId);
        }

        const dropId = this._nextDropId;
        this._nextDropId += 1;

        /** 掉落世界坐标缓存 */
        const worldPosition = node.getWorldPosition(new Vec3());
        /** 掉落运行时缓存 */
        const runtime: DropRuntime = {
            targetLoot: dropItem.targetLoot,
            dropId: dropId,
            itemId: itemId,
            count: count,
            experienceMultiplier: dropItem.experienceMultiplier,
            autoRecycleDelaySec: dropItem.autoRecycleDelaySec,
            countsTowardGlobalActiveLimit: dropItem.countsTowardGlobalActiveLimit,
            node: node,
            dropItem: dropItem,
            worldPosition: worldPosition,
            isPicking: false,
            isBossDrop: dropItem.isBossDrop,
            source: dropItem.source,
            elapsedLifetime: 0,
        };

        this._dropMap.set(dropId, runtime);
        this._nodeDropIdMap.set(nodeUuid, dropId);
        this._battleSpatialHashSystem.register(
            BattleSpatialHashChannel.DROP,
            runtime.dropId,
            runtime,
            runtime.worldPosition,
        );
        if (runtime.countsTowardGlobalActiveLimit) {
            this._activeLimitDropCount += 1;
        }
        if (runtime.autoRecycleDelaySec > 0) {
            this._autoRecycleDropSet.add(runtime);
        }
        dropItem.bindDropId(dropId);
        if (app.combatData.mapId === 0 && itemId === 20011) {
            this.pickupDrop(runtime, app.combatData.heroData.node);
        } else if ((this._isPickingAllDrops && this.isBossMagnetEligible(runtime)) || (this._isPickingAllExperience && dropItem.equipmentItemId === 0 && this.isExpDrop(itemId))) {
            this.pickupDrop(runtime, app.combatData.heroData.node);
        } else {
            this.recycleExcessDrops();
            this.tryPickupNearbyByHero();
        }
        return runtime;
    }

    /**
     * 注销一个掉落物
     * @param dropId 掉落唯一编号，对应 DropRuntime.dropId
     */
    public unregisterDrop(dropId: number) {
        const runtime = this._dropMap.get(dropId);
        if (runtime === undefined) {
            return;
        }

        this._dropMap.delete(dropId);
        this._nodeDropIdMap.delete(runtime.node.uuid);
        this._battleSpatialHashSystem.unregister(BattleSpatialHashChannel.DROP, runtime.dropId);
        this._autoRecycleDropSet.delete(runtime);
        if (runtime.countsTowardGlobalActiveLimit) {
            this._activeLimitDropCount -= 1;
        }
    }

    /**
     * 按节点注销掉落物
     * @param node 掉落物节点
     */
    public unregisterDropByNode(node: Node) {
        const dropId = this._nodeDropIdMap.get(node.uuid);
        if (dropId === undefined) {
            return;
        }

        this.unregisterDrop(dropId);
    }

    /**
     * 获取当前掉落总数
     * @returns number 当前已经注册、可参与拾取检测的掉落物数量
     */
    public get dropCount() {
        return this._dropMap.size;
    }

    /** 获取当前全部已落地掉落物运行时数据 */
    public getAllDrops() {
        return Array.from(this._dropMap.values());
    }

    /** 通过空间索引寻找范围内最近的可拾取经验，不包含飞行中或尚未落地的奖励 */
    public findNearestExperience(center: Vec3, radius: number) {
        this._battleSpatialHashSystem.queryWorldBounds(
            BattleSpatialHashChannel.DROP,
            center.x - radius, center.y - radius,
            center.x + radius, center.y + radius,
            this._autoPlayExperienceCandidates,
        );
        /** 当前最近的经验及距离平方 */
        let nearest: DropRuntime = null;
        let nearestDistanceSq = radius * radius;
        for (const runtime of this._autoPlayExperienceCandidates) {
            if (runtime.isPicking || runtime.dropItem.equipmentItemId !== 0 || !this.isExpDrop(runtime.itemId)) continue;
            /** 经验与角色的实际距离平方，排除矩形查询的边角 */
            const distanceSq = Vec3.squaredDistance(center, runtime.worldPosition);
            if (distanceSq <= nearestDistanceSq) {
                nearestDistanceSq = distanceSq;
                nearest = runtime;
            }
        }
        return nearest;
    }

    /**
     * 玩家移动后主动尝试拾取附近掉落
     * @param heroNode 玩家节点；不传时默认读取 `app.combatData.heroData.node`
     * @param heroWorldPosition 玩家世界坐标缓存；不传时会从单位注册系统实时读取
     */
    public tryPickupNearbyByHero(heroNode?: Node, heroWorldPosition?: Vec3) {
        if (!app.commonModel.gameStatus) {
            return;
        }
        let targetHeroNode = heroNode;
        if (!targetHeroNode) {
            targetHeroNode = app.combatData.heroData.node;
        }
        if (!targetHeroNode) {
            return;
        }

        if (heroWorldPosition) {
            this._heroWorldPosition.set(heroWorldPosition);
        } else {
            app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(targetHeroNode, this._heroWorldPosition);
        }
        /** 玩家当前拾取半径 */
        const heroPickupRadius = app.combatData.heroData.stats.pickupRadius;
        /** 非经验掉落物统一读取游戏基础参数的拾取范围 */
        const itemPickupRadius = app.gameRulesConfig.itemPickupRadius;

        const maxPickupRadius = Math.max(heroPickupRadius, itemPickupRadius);
        this._battleSpatialHashSystem.queryWorldBounds(
            BattleSpatialHashChannel.DROP,
            this._heroWorldPosition.x - maxPickupRadius,
            this._heroWorldPosition.y - maxPickupRadius,
            this._heroWorldPosition.x + maxPickupRadius,
            this._heroWorldPosition.y + maxPickupRadius,
            this._pickupCandidateDropList,
        );
        for (let i = 0; i < this._pickupCandidateDropList.length; i++) {
            const runtime = this._pickupCandidateDropList[i];
            if (runtime.isPicking) {
                continue;
            }
            /** 仅经验掉落使用角色吸收范围，其余掉落保持近身拾取 */
            const pickupRadius = runtime.dropItem.equipmentItemId === 0 && this.isExpDrop(runtime.itemId) ? heroPickupRadius : itemPickupRadius;
            const distance = Vec3.distance(this._heroWorldPosition, runtime.worldPosition);
            if (distance > pickupRadius) {
                continue;
            }
            this.pickupDrop(runtime, targetHeroNode);
        }
        if (app.commonModel.gameStatus) {
            this._treasureBoxSystem.tryPickupNearby(this._heroWorldPosition);
            this.treasureLocation.tick();
        }
    }

    /** 触发场上全部掉落物拾取，并在全部效果完成后回调 */
    public pickupAllDropsByHero(finishedCallback: () => void) {
        this._isPickingAllDrops = true;
        this._pickupAllFinishedCallback = finishedCallback;
        this.finishPendingDrops(false);
        this.collectReservedRewards(false);
        /** 本次全场收取开始时的掉落物列表 */
        const dropRuntimeList = Array.from(this._dropMap.values());
        /** 当前玩家节点 */
        const heroNode = app.combatData.heroData.node;
        for (let i = 0; i < dropRuntimeList.length; i++) {
            if (this.isBossMagnetEligible(dropRuntimeList[i])) this.pickupDrop(dropRuntimeList[i], heroNode);
        }
        this.collectLogicalRewards(false);
        this.tryFinishPickupAllDrops();
    }

    /** Boss 只吸怪物来源经验与勾玉，宝箱、探索资源和开箱奖励不参与。 */
    private isBossMagnetEligible(runtime: Pick<DropRuntime, 'source' | 'itemId'>) {
        // 与怪物奖励账本的三个允许编号一致，装备编号不能送入普通物品读表入口。
        return runtime.source === 'monster' && (runtime.itemId === 501 || runtime.itemId === 502 || runtime.itemId === 504);
    }

    /** 精英立即吸全图经验，其他奖励保持原位置。 */
    public pickupAllExperienceByHero() {
        this._isPickingAllExperience = true;
        this.finishPendingDrops(true);
        this.collectReservedRewards(true);
        /** 拾取会注销节点，先隔离本次遍历集合。 */
        const drops = Array.from(this._dropMap.values());
        for (const runtime of drops) {
            if (runtime.dropItem.equipmentItemId === 0 && this.isExpDrop(runtime.itemId)) this.pickupDrop(runtime, app.combatData.heroData.node);
        }
        this.collectLogicalRewards(true);
        this._isPickingAllExperience = false;
    }

    /** 第十一秒保底补齐磁吸奖励，不再等待仍未完成的经验动画 */
    public finishBossMagnet() {
        this.finishPendingDrops(false);
        this.collectReservedRewards(false);
        /** 本帧仍未开始收取的怪物奖励。 */
        const drops = Array.from(this._dropMap.values());
        for (const runtime of drops) {
            if (this.isBossMagnetEligible(runtime)) this.pickupDrop(runtime, app.combatData.heroData.node);
        }
        this.collectLogicalRewards(false);
        this.stopPickupAllDrops();
        /** 截止时同步完成所有经验入账，包括仍在等待对象池的代理 */
        for (const complete of this._hudPickupCompletions) complete();
        this.clearHudPickups();
    }

    /** 结束全场掉落收取状态，不影响已经开始的拾取动画 */
    public stopPickupAllDrops() {
        this._isPickingAllDrops = false;
        this._pickupAllFinishedCallback = null;
    }

    /** 清空整局掉落缓存 */
    public clearAllDrops(shouldClearSpatialHash: boolean = true) {
        this.clearHudPickups();
        this._pendingSpawnDrops.clear();
        this._logicalRewards.clear();
        this._reservedRewards.clear();
        this._isPickingAllExperience = false;
        this._dropMap.clear();
        this._nodeDropIdMap.clear();
        this._activeLimitDropCount = 0;
        if (shouldClearSpatialHash) {
            this._battleSpatialHashSystem.clearChannel(BattleSpatialHashChannel.DROP);
        }
        this._autoRecycleDropSet.clear();
        this._pickupCandidateDropList.length = 0;
        this._autoPlayExperienceCandidates.length = 0;
        this._expiredDropList.length = 0;
        this._activePickupCount = 0;
        this._isPickingAllDrops = false;
        this._pickupAllFinishedCallback = null;
    }

    protected onDestroy() {
        this.clearHudPickups();
        app.objectPoolManager.unregisterFullPoolRecycleHandler(this._fullPoolRecycleHandler);
    }

    /** 执行一次掉落拾取 */
    private pickupDrop(runtime: DropRuntime, heroNode: Node) {
        // 同一个注册实例只能进入一次拾取流程，经验在 HUD 抵达时领取账本。
        if (runtime.isPicking) return;
        runtime.isPicking = true;
        if (runtime.dropItem.equipmentItemId === 0 && this.isExpDrop(runtime.itemId)) {
            /** 飞行前缓存奖励编号，地面节点回池后不能再读取其载荷 */
            const rewardId = runtime.dropItem.logicalRewardId;
            /** 仅未领取且未进入其他飞行的奖励可以在抵达后入账 */
            const shouldApply = rewardId === 0 || (this.hasLogicalReward(rewardId) && !this._hudPickupRewardIds.has(rewardId));
            // 保留地面表现，等 HUD 代理准备完成后在同一帧交接。
            this.startExpHudPickup(runtime, runtime.worldPosition, rewardId > 0 && shouldApply ? [rewardId] : [], runtime.isBossDrop, shouldApply, runtime);
            return;
        }
        this.unregisterDrop(runtime.dropId);
        this._activePickupCount += 1;
        if (runtime.dropItem.logicalRewardId > 0 && !this.claimLogicalReward(runtime.dropItem.logicalRewardId, false)) {
            // 全场磁吸已完成逻辑结算，迟到表现只播放飞行，不再重复发奖。
            runtime.dropItem.playPickupAnimation(heroNode, () => {}, () => {
                runtime.dropItem.recycleSelf();
                this.finishDropPickup(runtime);
            });
            return;
        }
        if (runtime.dropItem.equipmentItemId > 0) {
            runtime.dropItem.playPickupAnimation(heroNode, () => {
                /** 暂存的装备逐件显示战力与图标，胜利后才入库 */
                const items = app.combatData.addBattleEquipment(runtime.dropItem.equipmentItemId, runtime.count, runtime.source === 'monster' ? 'monster' : 'chest');
                app.combatData.commonBattleHUD.showEquipmentPickupNotice(items);
            }, () => {
                runtime.dropItem.recycleSelf();
                this.finishDropPickup(runtime);
            });
            return;
        }
        /** 当前拾取物品配置 */
        const itemRuntime = app.itemRuntimeData.getItemRuntime(runtime.itemId);
        app.notification.emit(AppEventType.HERO_PICKUP_ITEM_EVENT, runtime.itemId, runtime.count);
        /** 任务拾取分类键，普通与大经验共用经验灵魂进度 */
        const taskPickupKey = itemRuntime.itemType === 'exp' ? 'exp' : itemRuntime.key;
        app.taskSystem.recordTaskProgressByAdd('pickupItem', taskPickupKey, runtime.count);
        if (runtime.dropItem.isSpecialHealDrop) {
            app.audioMgr.playHealthPackHealClip();
            app.combatData.battleItemSystem.applyItemRuntime(itemRuntime, heroNode, runtime.experienceMultiplier, runtime.count);
            runtime.dropItem.playSpecialHealPickupAnimation(() => {
                runtime.dropItem.recycleSelf();
                this.finishDropPickup(runtime);
            });
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(heroNode, this._heroWorldPosition);
        app.combatData.battleItemSystem.applyItemRuntime(itemRuntime, heroNode, runtime.experienceMultiplier, runtime.count);
        runtime.dropItem.playPickupAnimation(heroNode, () => {}, () => {
            runtime.dropItem.recycleSelf();
            this.finishDropPickup(runtime);
        });
    }

    /** 记录单个掉落物完成拾取动画与效果结算 */
    private finishDropPickup(runtime: Pick<DropRuntime, 'itemId' | 'isBossDrop' | 'targetLoot'>, completeTargetLoot = true) {
        if (this._activePickupCount <= 0) {
            throw new Error('[DropRegistrySystem] 掉落拾取完成计数异常');
        }
        this._activePickupCount -= 1;
        if (completeTargetLoot && runtime.targetLoot !== undefined) runtime.targetLoot.isCollected = true;
        app.audioMgr.playPickUpClip();
        if (app.combatData.mapId === 0 && runtime.itemId === 20011) app.combatData.noviceTutorial.onTutorialItemPicked();
        if (runtime.isBossDrop) {
            app.notification.emit(AppEventType.BOSS_DROP_PICKUP_FINISHED_EVENT);
        }
        this.tryFinishPickupAllDrops();
    }

    /** 检查全场掉落物是否已经全部拾取完成 */
    private tryFinishPickupAllDrops() {
        if (!this._isPickingAllDrops || this.hasPendingBossPickup) {
            return;
        }
        this._isPickingAllDrops = false;
        /** 本次全场掉落收取完成回调 */
        const finishedCallback = this._pickupAllFinishedCallback;
        this._pickupAllFinishedCallback = null;
        finishedCallback();
    }

    /** 回收超时未拾取的掉落物 */
    private recycleExpiredDrops(dt: number) {
        this._expiredDropList.length = 0;

        const runtimeIterator = this._autoRecycleDropSet.values();
        for (const runtime of runtimeIterator) {
            runtime.elapsedLifetime += dt;
            if (runtime.autoRecycleDelaySec <= 0 || runtime.elapsedLifetime < runtime.autoRecycleDelaySec) {
                continue;
            }

            this._expiredDropList.push(runtime);
        }

        for (let i = 0; i < this._expiredDropList.length; i++) {
            this._expiredDropList[i].dropItem.recycleSelf();
        }
    }

    /** 超出全局上限时，按注册顺序立即回收最早的掉落物 */
    private recycleExcessDrops() {
        while (this._activeLimitDropCount > MAX_ACTIVE_DROP_COUNT) {
            let oldestDropRuntime: DropRuntime = null;
            for (const runtime of this._dropMap.values()) {
                if (!runtime.countsTowardGlobalActiveLimit) {
                    continue;
                }
                oldestDropRuntime = runtime;
                break;
            }
            if (oldestDropRuntime === null) {
                throw new Error('[DropRegistrySystem] 活跃掉落计数异常：未找到可计入上限的掉落物');
            }
            oldestDropRuntime.dropItem.recycleSelf();
        }
    }


    /** 停止并回收当前 HUD 代理，跨帧取池任务由生命周期校验取消 */
    private clearHudPickups() {
        ++this._hudPickupVersion;
        for (const node of this._hudPickupNodes) {
            Tween.stopAllByTarget(node);
            app.objectPoolManager.recycle('dropItemHud', node);
        }
        this._hudPickupNodes.clear();
        this._hudPickupRewardIds.clear();
        this._hudPickupCompletions.clear();
    }

    /** 地面经验、磁吸及聚合经验共用抵达后入账流程 */
    private startExpHudPickup(reward: DropRewardPayload, position: Vec3, rewardIds: number[], isBossDrop = false, shouldApply = true,
        /** 存在地面表现时，等代理准备完成再回收 */
        groundDrop: DropRuntime = null) {
        /** 本次拾取所属的 HUD 生命周期 */
        const version = this._hudPickupVersion;
        /** 本批经验绑定的角色，不能在异步抵达后读取新一局的角色 */
        const heroNode = app.combatData.heroData.node;
        /** 完成计数所需的独立信息 */
        const completion = { itemId: reward.itemId, isBossDrop, targetLoot: reward.targetLoot };
        this._activePickupCount++;
        /** 本批飞行绑定的全部逻辑奖励编号 */
        for (const id of rewardIds) this._hudPickupRewardIds.add(id);
        /** 动画抵达与 Boss 截止补领共用的幂等完成回调 */
        const onArrive = () => {
            if (!this._hudPickupCompletions.delete(onArrive)) return;
            this.recycleExpGroundDrop(groundDrop);
            if (shouldApply) {
                /** 抵达时同步领取本批账本，避免之后磁吸重复发放 */
                for (const id of rewardIds) {
                    this.claimLogicalReward(id);
                    this._hudPickupRewardIds.delete(id);
                }
                /** 本批经验对应的正式物品运行时 */
                const itemRuntime = app.itemRuntimeData.getItemRuntime(reward.itemId);
                app.combatData.battleItemSystem.applyItemRuntime(itemRuntime, heroNode, reward.experienceMultiplier, reward.count);
                app.notification.emit(AppEventType.HERO_PICKUP_ITEM_EVENT, reward.itemId, reward.count);
                app.taskSystem.recordTaskProgressByAdd('pickupItem', 'exp', reward.count);
            }
            this.finishDropPickup(completion);
        };
        this._hudPickupCompletions.add(onArrive);
        this.playExpHudPickup(reward, position, onArrive, groundDrop).catch(error => {
            if (version === this._hudPickupVersion && this._hudPickupCompletions.delete(onArrive)) {
                /** 本次地面表现是否仍可重试，节点可能已被满池回收并复用 */
                const hasGroundDrop = groundDrop !== null && this._dropMap.get(groundDrop.dropId) === groundDrop;
                // 代理失败时保留仍属于本次拾取的地面经验，允许再次收取。
                if (hasGroundDrop) groundDrop.isPicking = false;
                /** 失败时释放飞行标记，已登记的奖励仍保留在账本中 */
                for (const id of rewardIds) this._hudPickupRewardIds.delete(id);
                if (shouldApply && rewardIds.length === 0 && !hasGroundDrop) {
                    /** 无逻辑编号的旧掉落或聚合奖励回存，等待下一次收取 */
                    const key = this.rewardKey(reward);
                    /** 已有的同类待收取奖励 */
                    const previous = this._reservedRewards.get(key);
                    if (previous === undefined) this._reservedRewards.set(key, { ...reward, position });
                    else previous.count += reward.count;
                }
                this.finishDropPickup(completion, false);
            }
            console.error(`[DropRegistrySystem] 经验 HUD 拾取动画失败: itemId=${reward.itemId}`, error);
        });
    }

    /** 异步交接只回收仍属于本次拾取的地面节点，避免误回收满池复用后的新掉落 */
    private recycleExpGroundDrop(runtime: DropRuntime) {
        if (runtime !== null && this._dropMap.get(runtime.dropId) === runtime) {
            this.unregisterDrop(runtime.dropId);
            runtime.dropItem.recycleSelf();
        }
    }

    /** 复用 HUD 代理，从掉落屏幕位置飞往经验条，抵达后执行结算 */
    private async playExpHudPickup(reward: DropRewardPayload, position: Vec3, onArrive: () => void, groundDrop: DropRuntime) {
        /** 本次代理生成所属的 HUD 生命周期 */
        const version = this._hudPickupVersion;
        /** HUD 特效父节点 */
        const hudEffectParent = app.combatData.commonBattleHUD.getHudEffectParent;
        /** HUD 经验飞行代理节点 */
        const hudProxyNode = await app.objectPoolManager.spawnAndInit(
            'dropItemHud',
            undefined,
            hudEffectParent,
        );
        if (version !== this._hudPickupVersion) {
            app.objectPoolManager.recycle('dropItemHud', hudProxyNode);
            return;
        }
        this._hudPickupNodes.add(hudProxyNode);
        try {
            this.initExpHudProxyNode(hudProxyNode, reward.itemId, position);
            this.recycleExpGroundDrop(groundDrop);
            this.playHudProxyFlightAnimation(hudProxyNode, () => {
                // 清场会取消旧代理，迟到回调不再影响拾取计数或复用后的节点。
                if (version !== this._hudPickupVersion || !this._hudPickupNodes.delete(hudProxyNode)) return;
                app.objectPoolManager.recycle('dropItemHud', hudProxyNode);
                onArrive();
                app.combatData.commonBattleHUD.playExpArriveEffect();
            });
        } catch (error) {
            this._hudPickupNodes.delete(hudProxyNode);
            app.objectPoolManager.recycle('dropItemHud', hudProxyNode);
            throw error;
        }
    }

    /** 初始化经验 HUD 飞行代理节点 */
    private initExpHudProxyNode(hudProxyNode: Node, itemId: number, startWorldPosition: Vec3) {
        /** 当前物品运行时数据 */
        const itemRuntime = app.itemRuntimeData.getItemRuntime(itemId);
        this.ensureMainCameraReady();
        hudProxyNode.active = false;
        this.setNodeLayerRecursively(hudProxyNode, Layers.Enum.UI_2D);
        hudProxyNode.setScale(this._hudPickupStartScale);
        hudProxyNode.setRotationFromEuler(0, 0, 0);
        this.convertWorldPositionToHudLocal(startWorldPosition, hudProxyNode.parent, this._hudPickupStartLocalPosition);
        hudProxyNode.setPosition(this._hudPickupStartLocalPosition);
        hudProxyNode.getChildByName('img').getComponent(Sprite).spriteFrame =
            itemRuntime.itemType === 'exp' && itemRuntime.key === 'exp' && app.combatData.useCityRifle ? this.cityExpFrame : itemRuntime.spriteFrame;
        hudProxyNode.active = true;
    }

    /** 播放 HUD 代理飞行动画 */
    private playHudProxyFlightAnimation(hudProxyNode: Node, finishCallback: () => void) {
        /** HUD 特效父节点 */
        const hudEffectParent = app.combatData.commonBattleHUD.getHudEffectParent;
        /** 经验飞入目标节点 */
        const expFlyTargetNode = app.combatData.commonBattleHUD.getExpFlyTarget;
        /** 飞行起点横坐标 */
        const startPositionX = hudProxyNode.position.x;
        /** 飞行起点纵坐标 */
        const startPositionY = hudProxyNode.position.y;
        /** 飞行起点纵深坐标 */
        const startPositionZ = hudProxyNode.position.z;

        Tween.stopAllByTarget(hudProxyNode);
        tween(hudProxyNode)
            .to(0.5, {}, {
                easing: 'quartIn',
                onUpdate: (target: Node, ratio: number) => {
                    this.convertUiNodeToHudLocal(expFlyTargetNode, hudEffectParent, this._hudPickupEndLocalPosition);
                    const positionX = startPositionX + (this._hudPickupEndLocalPosition.x - startPositionX) * ratio;
                    const positionY = startPositionY + (this._hudPickupEndLocalPosition.y - startPositionY) * ratio;
                    target.setPosition(positionX, positionY, startPositionZ);
                },
            })
            .call(() => {
                this.convertUiNodeToHudLocal(expFlyTargetNode, hudEffectParent, this._hudPickupEndLocalPosition);
                hudProxyNode.setPosition(this._hudPickupEndLocalPosition);
                hudProxyNode.setScale(this._hudPickupEndScale);
                finishCallback();
            })
            .start();
    }

    /** 是否为经验掉落 */
    private isExpDrop(itemId: number) {
        /** 当前物品运行时数据 */
        const itemRuntime = app.itemRuntimeData.getItemRuntime(itemId);
        return itemRuntime.itemType === 'exp';
    }

    /** 确保主相机已就绪 */
    private ensureMainCameraReady() {
        if (this._mainCamera !== null) {
            return;
        }

        /** 英雄节点 */
        const heroNode = app.combatData.heroData.node;
        /** 主相机节点 */
        const cameraNode = heroNode.getChildByName('mainCamera');
        this._mainCamera = cameraNode.getComponent(Camera);
    }

    /** 把世界坐标转换为 HUD 父节点下的本地坐标 */
    private convertWorldPositionToHudLocal(worldPosition: Vec3, targetParent: Node, outLocalPosition: Vec3) {
        this._mainCamera.convertToUINode(worldPosition, targetParent, outLocalPosition);
    }

    /** 把 HUD 节点中心点转换为目标 HUD 父节点下的本地坐标 */
    private convertUiNodeToHudLocal(sourceNode: Node, targetParent: Node, outLocalPosition: Vec3) {
        sourceNode.getComponent(UITransform).convertToWorldSpaceAR(Vec3.ZERO, this._hudPickupEndWorldPosition);
        this.getHudEffectParentTransform(targetParent).convertToNodeSpaceAR(this._hudPickupEndWorldPosition, outLocalPosition);
    }

    /** 获取 HUD 特效父节点尺寸组件 */
    private getHudEffectParentTransform(targetParent: Node) {
        if (this._hudEffectParentTransform !== null) {
            return this._hudEffectParentTransform;
        }

        this._hudEffectParentTransform = targetParent.getComponent(UITransform);
        return this._hudEffectParentTransform;
    }

    /** 递归设置节点层级 */
    private setNodeLayerRecursively(targetNode: Node, layer: number) {
        targetNode.layer = layer;
        const childList = targetNode.children;
        for (let i = 0; i < childList.length; i++) {
            this.setNodeLayerRecursively(childList[i], layer);
        }
    }
}
