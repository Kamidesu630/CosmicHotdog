import { _decorator, instantiate, Node, Prefab, Vec3 } from 'cc';
import app from '../../../../app';
import { AppEventType } from '../../../../appEventType';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import { BattleMode, GameOverReason } from '../../../../model/combatData';
import type { UnitController } from '../../../entity/unit/unitController';
import { BattleSideQuestSystem, SideQuestSaveData, SideQuestRow, SideQuestSaveEntry, ObeliskSaveEntry, SkeletonQuestSaveEntry, SideQuestRules } from '../../systems/battleSideQuestSystem';
import { BuildingController, BuildingData } from '../../../entity/building/buildingController';
import { BattleQuestItem } from './battleQuestItem';
import { BattleUnitType, type BattleUnitRuntime } from '../../systems/unitRegistrySystem';
import { OBELISK_INDICATOR_ICON_PATH, SOLDIER_INDICATOR_ICON_PATH } from './enemyWaveIndicator';
import { SummonEffect } from '../summonEffect';
import { CHUNK_SIZE } from '../../systems/mapGeneration/worldGenerationRules';
import { endlessModeRules, EndlessReferenceMap } from '../../systems/spawn/endlessModeRules';
import type { MonsterEcologyRow } from '../../systems/spawn/monsterEcology';
const { ccclass } = _decorator;

/** 傀儡任务单个士兵的当前出生实例 */
interface QuestSkeleton {
    /** 可直接写入存档的属性和转化进度 */
    state: SkeletonQuestSaveEntry;
    /** 当前出生实例，生成前或已死亡时为空 */
    runtime: BattleUnitRuntime | null;
    /** 召唤动画是否已在播放，避免重复触发 */
    pending: boolean;
}

/** 局内任务基础显示配置 */
export interface BattleQuestRow {
    /** 为true时隐藏任务列表条目，任务逻辑照常执行 */
    hideInUI?: boolean;
    /** 任务目标类型 */
    objectiveType: string;
    /** 任务所需次数 */
    targetCount: number;
    /** 任务描述 */
    description: string;
}

/** 局内主线及随机奖励任务面板 */
@ccclass('BattleQuestPanel')
export class BattleQuestPanel extends BaseWindow {
    /** 当前关卡主线任务 */
    private _mainQuest: BattleQuestRow;
    /** 主线任务显示项 */
    private _mainItem: BattleQuestItem;
    /** 主线是否已经完成 */
    private _isMainQuestCompleted = false;
    /** 夜晚Boss出现后激活的1003胜利任务 */
    private _nightBossQuest: SideQuestRow = null;
    /** 夜晚Boss任务显示项，隐藏配置下不创建 */
    private _nightBossItem: BattleQuestItem = null;
    /** 隐藏Boss任务是否完成，胜利仍等待原Boss掉落结算 */
    private _isNightBossQuestCompleted = false;
    /** 无尽主线累计击杀数，只在死亡事件及恢复时刷新。 */
    private _endlessKillCount = 0;
    /** 普通关卡与无尽共用随机奖励任务调度器。 */
    private _sideQuestSystem: BattleSideQuestSystem = null;
    /** 支线实例与显示项映射 */
    private _sideItemMap = new Map<number, BattleQuestItem>();
    /** 任务显示项递增序号 */
    private _nextItemIndex = 1;
    /** 本局有效修复任务对应的方尖碑 */
    private _obelisks = new Map<number, BuildingController>();
    /** 恢复时任务目标的位置及修复进度 */
    private _restoreObelisks = new Map<number, ObeliskSaveEntry>();
    /** 尚未完成的傀儡任务及其全部士兵 */
    private _skeletonQuests = new Map<number, QuestSkeleton[]>();
    /** 当前托管使用的支线目标，复用对象避免决策分配 */
    private readonly _autoQuestTarget = { node: null as Node, radius: 0 };
    /** 生成时的圆形区域半径 */
    private _skeletonSpawnRadius = 0;
    /** 玩家靠近后触发转化的距离平方 */
    private _skeletonConvertDistanceSq = 0;
    /** 本局支线数值配置，初始化后复用 */
    private _sideQuestRules: SideQuestRules = null;
    /** 场景退出后阻止异步建筑挂载 */
    private _disposed = false;

    constructor() {
        super();
        this.views['questLayout'] = null;
        this.views['quest_1'] = null;
    }

    public initUI(data?: unknown) {
        super.initUI(data);
        this.addListener();
    }

    /** 按当前地图初始化主线和精英奖励任务 */
    private addListener() {
        this.views['quest_1'].active = false;
        this.node.active = true;
        /** 当前地图昼夜、精英组及精英开放时间配置 */
        const mapRow = app.dataConfig.getTable<Record<string, { daytime: boolean; ecologyMonsterIds: number[]; eliteStartTime: number; waveProgressMode?: string }>>('mapData')[String(app.combatData.mapId)];
        if (typeof mapRow.daytime !== 'boolean') {
            throw new Error(`[BattleQuestPanel] 地图昼夜配置非法: mapId=${app.combatData.mapId}`);
        }
        /** 当前地图主线任务编号 */
        const questId = app.combatData.mapId === 0 ? '1004' : '1001';
        /** 本局任务配置总表 */
        const questTable = app.dataConfig.getTable<Record<string, SideQuestRow>>('questData');
        /** 独立支线任务表，不与主线任务共用来源 */
        const sideQuestTable = app.dataConfig.getTable<Record<string, SideQuestRow>>('sideQuestData');
        this._sideQuestRules = app.dataConfig.getTable<Record<string, SideQuestRules>>('sideQuestRules')['1'];
        this._skeletonSpawnRadius = this._sideQuestRules.skeletonSpawnRadius;
        this._skeletonConvertDistanceSq = this._sideQuestRules.skeletonConvertDistance ** 2;
        /** 按本关精英开放时间生成支线候选，不修改共用任务表 */
        const stageQuestTable: Record<string, SideQuestRow> = {};
        /** 逐项处理本局可使用的任务编号 */
        for (const questId in sideQuestTable) {
            /** 共用任务配置 */
            const row = sideQuestTable[questId];
            if (row.objectiveType === 'killElite' && !app.combatData.isEndlessMode) {
                if (mapRow.eliteStartTime < 0) {
                    continue;
                }
                stageQuestTable[questId] = { ...row, startTime: Math.max(row.startTime, mapRow.eliteStartTime) };
            } else {
                stageQuestTable[questId] = row;
            }
        }
        /** 新顺序模式统一击杀首领，旧第一关保留末尾精英目标。 */
        const legacyFirstStage = app.combatData.mapId === 1 && mapRow.waveProgressMode !== 'remaining';
        const objectiveType = app.combatData.mapId === 0 ? 'completeTutorial' : 'killBoss';
        if (!app.combatData.isEndlessMode && (questTable[questId].targetCount !== 1 || questTable[questId].objectiveType !== objectiveType)) {
            throw new Error(`[BattleQuestPanel] 主线任务目标配置非法: questId=${questId}`);
        }
        this._mainQuest = app.combatData.isEndlessMode
            ? { objectiveType: 'endlessKills', targetCount: 0, description: '击杀敌人' }
            : app.combatData.mapId === 0 ? questTable[questId]
            : { ...questTable[questId], objectiveType: legacyFirstStage ? 'killFinalElite' : 'killBoss',
                description: legacyFirstStage ? '击杀最后一只精英怪物' : '击杀首领' };
        this._mainItem = this.createItem(this._mainQuest, -1);
        /** 完整精英池保留给续局校验，新任务按波次读取已经解锁的子池。 */
        const elitePool = app.combatData.isEndlessMode
            ? endlessModeRules.getEliteOrder(app.dataConfig.getTable<Record<string, EndlessReferenceMap>>('mapData'),
                app.dataConfig.getTable<Record<string, MonsterEcologyRow>>('monsterEcologyData')) : mapRow.ecologyMonsterIds;
        this._sideQuestSystem = new BattleSideQuestSystem(stageQuestTable, elitePool, {
            ...(app.combatData.isEndlessMode ? {
                getEnemyIds: () => endlessModeRules.getUnlockedElitePool(app.combatData.currentBattleWave, elitePool),
            } : {}),
            spawnTarget: (data, isCurrent) => data.enemyId === 1099 ? this.spawnObelisk(data, isCurrent)
                : data.enemyId === 901 ? this.spawnSkeletonQuest(data, isCurrent)
                : app.combatData.enemySpawnSystems.spawnQuestElite(data.enemyId, data.instanceId, isCurrent, data.targetState),
            addItem: (data, row, isNewTask) => {
                /** 首关仅替换任务牌文案，仍需转化整组傀儡骷髅兵。 */
                const recruit = app.combatData.useCityRifle && row.objectiveType === 'recruitSkeleton';
                /** 城市维修任务仅变更显示副本，保留原目标和进度。 */
                const beacon = app.combatData.useCityRifle && row.objectiveType === 'repairObelisk';
                this._sideItemMap.set(data.instanceId, this.createItem(
                    recruit ? { ...row, description: '靠近全部骷髅兵' } : beacon ? { ...row, description: '修复应急信标' } : row, data.remainSeconds));
                if (isNewTask) {
                    if (row.objectiveType === 'repairObelisk') {
                        app.combatData.commonBattleHUD.showEventNotice(beacon ? '发现受损应急信标' : '存在破损方尖碑');
                    } else if (row.objectiveType === 'recruitSkeleton') {
                        app.combatData.commonBattleHUD.showEventNotice(recruit ? '靠近骷髅兵可转化' : '发现傀儡骷髅兵');
                    } else if (!app.combatData.isEndlessMode) {
                        app.combatData.commonBattleHUD.showEnemyWaveWarning(false, '精英怪物来袭');
                    }
                }
            },
            refreshItem: (instanceId, remainSeconds) => {
                /** 隐藏任务以null记录，缺失实例仍直接暴露错误 */
                const item = this._sideItemMap.get(instanceId);
                if (item !== null) item.refreshProgress(0, remainSeconds);
            },
            isCountdownPaused: data => data.enemyId === 1099 && this._obelisks.has(data.instanceId)
                && this._obelisks.get(data.instanceId).capturePoint.isPlayerInRange,
            expireTarget: data => {
                if (data.enemyId === 1099) {
                    this.expireObelisk(data.instanceId);
                } else if (data.enemyId === 901) {
                    this.clearSkeletonQuest(data.instanceId);
                }
            },
            removeItem: instanceId => {
                /** 隐藏任务没有需要销毁的显示节点 */
                const item = this._sideItemMap.get(instanceId);
                if (item !== null) item.node.destroy();
                this._sideItemMap.delete(instanceId);
            },
            grantReward: () => app.notification.emit(AppEventType.TRIGGER_REWARD_THREE_EVENT, '支线奖励'),
            reportError: error => console.error('[BattleQuestPanel] 支线任务生成失败', error),
        }, this._sideQuestRules);
        app.notification.on(AppEventType.ENEMY_DEAD_EVENT, this.onEnemyDead, this);
        app.notification.on(AppEventType.BATTLE_QUEST_TARGET_RECYCLED, this.onQuestTargetRecycled, this);
        app.notification.on(AppEventType.BATTLE_OBELISK_REPAIRED, this.onObeliskRepaired, this);
    }

    /** 在Boss生成半径之外的最近空地选点，整个任务区域均保留在圈外及地块内 */
    private async findSideQuestSpawnPosition(radius: number, isCurrent: () => boolean) {
        /** 避免任务区域越过空地地块边界 */
        const halfSize = CHUNK_SIZE * 0.5 - radius;
        while (isCurrent()) {
            /** 本轮玩家位置与容纳完整任务区域所需的最小中心距离 */
            const playerPosition = app.combatData.heroData.node.worldPosition;
            const minDistance = app.combatData.enemySpawnSystems.getOuterCircleRadius(true) + radius;
            /** Boss范围外仍有可用位置的最近已生成空地 */
            const center = app.combatData.chunkStreamingWorld.findNearestOpenChunkWorldPosition(playerPosition, minDistance, radius);
            if (center !== null) {
                for (let attempt = 0; attempt < 64; attempt++) {
                    /** 当前候选区域中心，独立持有坐标 */
                    const position = new Vec3(center.x + (Math.random() * 2 - 1) * halfSize,
                        center.y + (Math.random() * 2 - 1) * halfSize, center.z);
                    if ((position.x - playerPosition.x) ** 2 + (position.y - playerPosition.y) ** 2 <= minDistance * minDistance) continue;
                    if (app.combatData.playerCollisionSystem.isWorldPositionWalkable(position, 25)) return position;
                }
            }
            await new Promise<void>(resolve => this.scheduleOnce(resolve, 0.1));
        }
        return null;
    }

    /** 最近空地内选中心，按配置数量范围等概率取整并在圆内选择出生点 */
    private async spawnSkeletonQuest(data: SideQuestSaveEntry, isCurrent: () => boolean) {
        await app.combatData.enemySpawnSystems.waitUntilReady();
        if (!isCurrent()) return;
        if (data.skeletons === undefined) {
            /** 当前任务出生区域中心 */
            const center = await this.findSideQuestSpawnPosition(this._skeletonSpawnRadius + 25, isCurrent);
            if (!isCurrent()) return;
            /** 按触发时的玩家属性锁定本次全部士兵数值 */
            const hero = app.combatData.heroData.stats;
            /** 本次随机生成的士兵数量 */
            const count = this._sideQuestRules.skeletonCountMin
                + Math.floor(Math.random() * (this._sideQuestRules.skeletonCountMax - this._sideQuestRules.skeletonCountMin + 1));
            /** 完整选点后才写入任务，避免跨帧存到半组士兵 */
            const states: SkeletonQuestSaveEntry[] = [];
            for (let index = 0; index < count; index++) {
                /** 当前士兵的独立出生点 */
                let position: Vec3 = null;
                while (isCurrent() && position === null) {
                    for (let attempt = 0; attempt < 32; attempt++) {
                        /** 均匀圆采样的角度和半径 */
                        const angle = Math.random() * Math.PI * 2;
                        const radius = Math.sqrt(Math.random()) * this._skeletonSpawnRadius;
                        /** 避免生成在障碍内部或与本任务其他士兵重叠 */
                        const candidate = new Vec3(center.x + Math.cos(angle) * radius, center.y + Math.sin(angle) * radius, center.z);
                        if (app.combatData.playerCollisionSystem.isWorldPositionWalkable(candidate, 25)
                            && states.every(soldier => Vec3.squaredDistance(candidate, soldier.position as Vec3) >= this._sideQuestRules.skeletonMinSpacing ** 2)) {
                            position = candidate;
                            break;
                        }
                    }
                    if (position === null) await new Promise<void>(resolve => this.scheduleOnce(resolve, 0));
                }
                if (!isCurrent()) return;
                states.push({ position: { x: position.x, y: position.y, z: position.z }, converted: false,
                    hp: hero.maxHealth * this._sideQuestRules.skeletonHealthMultiplier,
                    health: hero.maxHealth * this._sideQuestRules.skeletonHealthMultiplier, attack: hero.attack, armor: hero.armor,
                    speed: hero.speed, naturalHpRegen: hero.naturalHpRegen });
            }
            data.skeletons = states;
        }
        /** 正在创建的整组士兵，先登记以便超时和退出能够取消 */
        const soldiers: QuestSkeleton[] = data.skeletons.map(state => ({ state, runtime: null, pending: false }));
        this._skeletonQuests.set(data.instanceId, soldiers);
        try {
            for (const soldier of soldiers) {
                if (!isCurrent()) return;
                if (soldier.state.converted && soldier.state.hp === 0) continue;
                /** 本次生成沿用存档中的位置与出生属性 */
                const state = soldier.state;
                // 旧支线存档未记录移动速度，恢复时补记当前角色移速。
                if (state.speed === undefined) state.speed = app.combatData.heroData.stats.speed;
                // 旧支线存档未记录回血量，恢复时补记当前角色的自然回血量。
                if (state.naturalHpRegen === undefined) state.naturalHpRegen = app.combatData.heroData.stats.naturalHpRegen;
                const position = new Vec3(state.position.x, state.position.y, state.position.z);
                soldier.runtime = await app.combatData.enemySpawnSystems.spawnQuestSkeleton(position, {
                    health: state.health, attack: state.attack, armor: state.armor, speed: state.speed, naturalHpRegen: state.naturalHpRegen,
                    runtimeCampId: state.converted ? 1 : 3, brainTypeOverride: state.converted ? 'summon' : 'neutral',
                    untargetable: !state.converted,
                }, isCurrent);
                if (!isCurrent()) return;
                /** 已完成生成的士兵控制器 */
                const controller = soldier.runtime.controller as UnitController;
                controller.unitStats.currentHp = state.hp;
                if (!state.converted) {
                    await app.combatData.commonBattleHUD.showTargetIndicator({ targetNode: controller.node,
                        inScreenTargetNode: controller.node.getChildByName('hpPos'),
                        iconPath: app.combatData.mapId !== 0 || app.combatData.isEndlessMode ? 'img/hud/recruit/spriteFrame' : SOLDIER_INDICATOR_ICON_PATH,
                        isCurrent: () => isCurrent() && !state.converted && soldier.runtime !== null
                            && app.combatData.unitRegistrySystem.getUnit(soldier.runtime.unitId) === soldier.runtime });
                }
            }
        } catch (error) {
            this.clearSkeletonQuest(data.instanceId);
            throw error;
        }
    }

    /** 检查距离并在召唤动画事件帧转化，每个士兵只触发一次 */
    private updateSkeletonQuests() {
        /** 当前玩家位置与出生索引 */
        const position = app.combatData.heroData.node.worldPosition;
        const registry = app.combatData.unitRegistrySystem;
        for (const [instanceId, soldiers] of this._skeletonQuests) {
            for (const soldier of soldiers) {
                if (soldier.state.converted || soldier.pending || soldier.runtime === null) continue;
                // GM清场和对象池回收属于跨帧生命周期变化，取消失效任务。
                if (registry.getUnit(soldier.runtime.unitId) !== soldier.runtime) {
                    this._sideQuestSystem.failTarget(instanceId);
                    this.clearSkeletonQuest(instanceId);
                    break;
                }
                if (Vec3.squaredDistance(position, soldier.runtime.node.worldPosition) > this._skeletonConvertDistanceSq) continue;
                soldier.pending = true;
                SummonEffect.play(soldier.runtime.node.worldPosition.clone(), async () => {
                    if (this._disposed || this._skeletonQuests.get(instanceId) !== soldiers
                        || registry !== app.combatData.unitRegistrySystem
                        || registry.getUnit(soldier.runtime.unitId) !== soldier.runtime) return;
                    /** 转化完成的位置同时作为最终任务宝箱掉落点 */
                    const dropPosition = soldier.runtime.node.worldPosition.clone();
                    const controller = soldier.runtime.controller as UnitController;
                    try {
                        controller.convertToPlayerSummon();
                        soldier.runtime = registry.getUnitByNode(controller.node);
                        soldier.state.converted = true;
                        soldier.pending = false;
                        app.combatData.commonBattleHUD.removeTargetIndicator(controller.node);
                        if (soldiers.every(value => value.state.converted)) {
                            this._skeletonQuests.delete(instanceId);
                            if (this._sideQuestSystem.completeTarget(instanceId, app.combatData.battleTimeSystem.elapsedSeconds)) {
                                app.combatData.dropRegistrySystem.spawnDroppedTreasureBox(dropPosition, false, dropPosition);
                            }
                        }
                    } catch (error) {
                        this._sideQuestSystem.failTarget(instanceId);
                        this.clearSkeletonQuest(instanceId);
                        throw error;
                    }
                }).catch(error => {
                    this._sideQuestSystem.failTarget(instanceId);
                    this.clearSkeletonQuest(instanceId);
                    console.error('[BattleQuestPanel] 傀儡转化特效失败', error);
                });
            }
        }
    }

    /** 失败或超时只清理中立士兵，已经招募的友军继续参战 */
    private clearSkeletonQuest(instanceId: number) {
        /** 尚未生成完毕或仍在转化中的任务 */
        const soldiers = this._skeletonQuests.get(instanceId);
        this._skeletonQuests.delete(instanceId);
        if (soldiers === undefined) return;
        for (const soldier of soldiers) {
            if (soldier.runtime !== null && !soldier.state.converted
                && app.combatData.unitRegistrySystem.getUnit(soldier.runtime.unitId) === soldier.runtime) {
                app.combatData.commonBattleHUD.removeTargetIndicator(soldier.runtime.node);
                (soldier.runtime.controller as UnitController).recycle();
            }
        }
    }

    /** 托管选最近的非精英任务目标，已到达的占领圈保持目标稳定 */
    public getAutoPlaySideQuestTarget(position: Vec3, out: Vec3) {
        /** 当前最佳目标距离平方 */
        let nearestSq = Infinity;
        this._autoQuestTarget.node = null;
        for (const controller of this._obelisks.values()) {
            if (controller.capturePoint.isFinished) continue;
            /** 以圈内为已到达，优先继续完成当前占点 */
            const distanceSq = controller.capturePoint.isPlayerInRange ? -1 : Vec3.squaredDistance(position, controller.node.worldPosition);
            if (distanceSq < nearestSq) {
                nearestSq = distanceSq;
                this._autoQuestTarget.node = controller.node;
                this._autoQuestTarget.radius = Number(controller.buildingData.ring);
            }
        }
        for (const soldiers of this._skeletonQuests.values()) {
            for (const soldier of soldiers) {
                if (soldier.state.converted || soldier.runtime === null
                    || app.combatData.unitRegistrySystem.getUnit(soldier.runtime.unitId) !== soldier.runtime) continue;
                /** 最近的尚未转化士兵距离 */
                const distanceSq = Vec3.squaredDistance(position, soldier.runtime.node.worldPosition);
                if (distanceSq < nearestSq) {
                    nearestSq = distanceSq;
                    this._autoQuestTarget.node = soldier.runtime.node;
                    this._autoQuestTarget.radius = 0;
                }
            }
        }
        if (this._autoQuestTarget.node === null) return null;
        this._autoQuestTarget.node.getWorldPosition(out);
        return this._autoQuestTarget;
    }

    /** 方尖碑在玩家最近的空地内生成，保留读档坐标和修复进度 */
    private async spawnObelisk(data: SideQuestSaveEntry, isCurrent: () => boolean) {
        // 新事件在异步加载前锁定半场；旧存档缺失该字段时按恢复时的游戏进度迁移。
        if (data.obeliskSecondWaveClusters === undefined) {
            data.obeliskSecondWaveClusters = app.combatData.enemySpawnSystems.getObeliskSecondWaveClusters();
        }
        if (!Number.isSafeInteger(data.obeliskSecondWaveClusters) || data.obeliskSecondWaveClusters < 0) {
            throw new Error(`[BattleQuestPanel] 方尖碑敌群数量存档非法: instanceId=${data.instanceId}, count=${data.obeliskSecondWaveClusters}`);
        }
        /** 方尖碑建筑配置 */
        const row = app.dataConfig.getTable<Record<string, BuildingData>>('buildingData')['1099'];
        await app.combatData.enemySpawnSystems.waitUntilReady();
        await app.loadResMgr.loadBundle(row.bundle);
        /** 已加载的占点圈预制体 */
        const prefab = await app.loadResMgr.loadAsset<Prefab>(row.prefab, Prefab, row.bundle);
        if (!isCurrent()) {
            return;
        }
        /** 该目标恢复时保存的状态 */
        const saved = this._restoreObelisks.get(data.instanceId);
        /** 本次独立出生点，不持有生成器共用坐标缓存 */
        let position: Vec3;
        if (saved !== undefined) {
            position = new Vec3(saved.position.x, saved.position.y, saved.position.z);
            /** 续局时已激活的方尖碑跟随当前城市道路。 */
            const roads = app.combatData.playerCollisionSystem.cityRoads;
            if (roads) roads.snapToWalkable(position.x, position.y, 25, position);
        } else {
            position = await this.findSideQuestSpawnPosition(Number(row.ring), isCurrent);
            if (!isCurrent()) {
                return;
            }
        }
        /** 本次生成的建筑节点 */
        const node = instantiate(prefab);
        node.parent = app.combatData.worldRoot.mapLightRoot;
        node.setWorldPosition(position);
        /** 方尖碑控制器 */
        const controller = node.addComponent(BuildingController);
        controller.initUI({ buildingId: 1099, battleQuestInstanceId: data.instanceId, captureSeconds: saved === undefined ? 0 : saved.captureSeconds,
            repairWaveStage: saved === undefined ? 0 : saved.repairWaveStage,
            repairSecondWaveClusters: data.obeliskSecondWaveClusters });
        this._obelisks.set(data.instanceId, controller);
        await app.combatData.commonBattleHUD.showTargetIndicator({
            targetNode: node,
            iconPath: app.combatData.useCityRifle ? 'cityBeacon/marker/spriteFrame' : OBELISK_INDICATOR_ICON_PATH,
            isCurrent: () => !this._disposed && !controller.capturePoint.isFinished,
        });
    }

    /** 超时取消修复并销毁目标，异步生成尚未结束时无需清理节点 */
    private expireObelisk(instanceId: number) {
        /** 已经生成的方尖碑控制器 */
        const controller = this._obelisks.get(instanceId);
        if (controller === undefined) {
            return;
        }
        app.combatData.commonBattleHUD.removeTargetIndicator(controller.node);
        this._obelisks.delete(instanceId);
        controller.capturePoint.expireCapture();
    }

    /** 限时内修复只发一次词条奖励，并在方尖碑中心掉落常规宝箱 */
    private onObeliskRepaired(instanceId: number | undefined) {
        if (instanceId === undefined) {
            return;
        }
        /** 完成本次修复的建筑及独立掉落位置 */
        const controller = this._obelisks.get(instanceId);
        const position = controller.node.worldPosition.clone();
        if (!app.combatData.isTargetRangeActive && app.combatData.gameOverReason === GameOverReason.NONE) {
            if (this._sideQuestSystem.completeTarget(instanceId, app.combatData.battleTimeSystem.elapsedSeconds)) {
                app.combatData.dropRegistrySystem.spawnDroppedTreasureBox(position, false, position);
            }
        }
        app.combatData.commonBattleHUD.removeTargetIndicator(controller.node);
        this._obelisks.delete(instanceId);
    }

    /** 克隆任务模板，初始化描述、进度和独立倒计时 */
    private createItem(row: BattleQuestRow, remainSeconds: number) {
        if (row.hideInUI === true) return null;
        /** 本次任务克隆节点 */
        const itemNode = instantiate(this.views['quest_1']);
        itemNode.name = `questItem_${this._nextItemIndex++}`;
        itemNode.parent = this.views['questLayout'];
        itemNode.active = true;
        /** 当前任务显示脚本 */
        const item = itemNode.addComponent(BattleQuestItem);
        item.initUI({ quest: row, count: 0, remainSeconds });
        return item;
    }

    /** 在已有 HUD 更新中推进任务，暂停、靶场及主线完成后不再抽取 */
    public tick() {
        if (app.combatData.mapId === 0) return;
        if (!app.commonModel.gameStatus
            || app.combatData.isBattleTransitionPlaying || app.combatData.isTargetRangeActive
            || this._isMainQuestCompleted || this._isNightBossQuestCompleted) {
            return;
        }
        this._sideQuestSystem.tick(app.combatData.battleTimeSystem.elapsedSeconds);
        this.updateSkeletonQuests();
    }

    /** 波次固定事件直接触发傀儡任务，不参与随机任务抽取 */
    public async triggerFirstStageSkeletonQuest() {
        await this._sideQuestSystem.triggerFirstStageSkeletonQuest(app.combatData.battleTimeSystem.elapsedSeconds);
    }

    /** GM强制生成支线，普通关卡结算及靶场期间不可触发 */
    public async triggerSideQuestByGm() {
        if (app.combatData.isTargetRangeActive
            || this._isMainQuestCompleted || this._isNightBossQuestCompleted || app.combatData.gameOverReason !== GameOverReason.NONE) {
            return 'unavailable' as const;
        }
        return await this._sideQuestSystem.triggerByGm(app.combatData.battleTimeSystem.elapsedSeconds);
    }

    /** 保存支线任务及概率判定进度 */
    public getSideQuestSaveData() {
        /** 任务倒计时与概率进度存档 */
        const data = this._sideQuestSystem.getSaveData(app.combatData.battleTimeSystem.elapsedSeconds);
        if (app.combatData.isEndlessMode) data.endlessKillCount = this._endlessKillCount;
        // 任务运行时可能继承上次存档数据，每次保存都以当前场上目标为准。
        for (const entry of data.entries) {
            delete entry.targetState;
            if (this._skeletonQuests.has(entry.instanceId)) {
                entry.skeletons = this._skeletonQuests.get(entry.instanceId).map(soldier => {
                    /** 仅使用仍对应本次出生的士兵状态，避免读到回池后其他单位 */
                    const runtime = soldier.runtime;
                    if (runtime !== null && app.combatData.unitRegistrySystem.getUnit(runtime.unitId) === runtime) {
                        /** 存档使用独立坐标对象 */
                        const position = runtime.node.worldPosition;
                        return { ...soldier.state, position: { x: position.x, y: position.y, z: position.z }, hp: runtime.stats.currentHp };
                    }
                    return { ...soldier.state, hp: soldier.state.converted ? 0 : soldier.state.hp };
                });
            }
        }
        for (const runtime of app.combatData.unitRegistrySystem.getUnitsByType(BattleUnitType.ENEMY)) {
            /** 当前敌方目标控制器 */
            const controller = runtime.controller as UnitController;
            if (controller.unitData.unitType === 'elites' && controller.unitStats.currentHp > 0
                && controller.unitData.battleQuestInstanceId !== undefined) {
                /** 对应的有效支线任务条目 */
                const entry = data.entries.find(value => value.instanceId === controller.unitData.battleQuestInstanceId);
                if (entry !== undefined) {
                    entry.targetState = app.combatData.enemySpawnSystems.getEnemySaveState(controller);
                }
            }
        }
        data.obelisks = [];
        /** 逐座保存未完成方尖碑及其任务实例编号 */
        for (const [instanceId, controller] of this._obelisks) {
            if (controller.node.isValid && !controller.capturePoint.isFinished) {
                /** 建筑当前世界坐标 */
                const position = controller.node.worldPosition;
                data.obelisks.push({ instanceId, position: { x: position.x, y: position.y, z: position.z }, captureSeconds: controller.capturePoint.captureSeconds,
                    repairWaveStage: controller.capturePoint.repairWaveStage });
            }
        }
        return data;
    }

    /** 继续战斗时恢复任务目标及剩余时间 */
    public async restoreSideQuests(data: SideQuestSaveData | undefined, elapsedSeconds: number) {
        if (app.combatData.battleMode === BattleMode.NORMAL || app.combatData.battleMode === BattleMode.ENDLESS) {
            if (app.combatData.isEndlessMode) {
                /** 旧存档没有击杀统计时从零继续，非法统计明确报错。 */
                const count = data === undefined || data.endlessKillCount === undefined ? 0 : data.endlessKillCount;
                if (!Number.isSafeInteger(count) || count < 0) throw new Error('[BattleQuestPanel] 无尽击杀数量非法');
                this._endlessKillCount = count;
                this._mainItem.refreshProgress(count);
            }
            // 旧存档可能保留超时目标，本次只恢复仍有有效任务的方尖碑。
            if (data !== undefined && data.obelisks !== undefined) {
                /** 验证每座方尖碑的位置与累计修复秒数 */
                for (const entry of data.obelisks) {
                    if (!Number.isInteger(entry.instanceId) || entry.instanceId <= 0 || entry.instanceId >= data.nextInstanceId
                        || this._restoreObelisks.has(entry.instanceId) || !Number.isFinite(entry.captureSeconds) || entry.captureSeconds < 0
                        || entry.captureSeconds >= app.dataConfig.getTable<Record<string, BuildingData>>('buildingData')['1099'].captureDuration
                        || (entry.repairWaveStage !== undefined && (!Number.isInteger(entry.repairWaveStage) || entry.repairWaveStage < 0 || entry.repairWaveStage > 2))
                        || !Number.isFinite(entry.position.x) || !Number.isFinite(entry.position.y) || !Number.isFinite(entry.position.z)) {
                        throw new Error(`[BattleQuestPanel] 方尖碑存档非法: instanceId=${entry.instanceId}`);
                    }
                    this._restoreObelisks.set(entry.instanceId, entry);
                }
                /** 同一实例编号只能对应一种任务目标 */
                for (const entry of data.entries) {
                    if (entry.enemyId !== 1099 && this._restoreObelisks.has(entry.instanceId)) {
                        throw new Error(`[BattleQuestPanel] 方尖碑与精英任务实例冲突: instanceId=${entry.instanceId}`);
                    }
                }
            }
            try {
                await this._sideQuestSystem.restore(data, elapsedSeconds);
            } finally {
                this._restoreObelisks.clear();
            }
        }
    }

    /** 只完成本次任务生成的目标，普通精英死亡不发任务奖励 */
    private onEnemyDead(enemyNode: Node) {
        /** 死亡事件发出时尚未注销的单位运行时 */
        const runtime = app.combatData.unitRegistrySystem.getUnitByNode(enemyNode);
        /** 本次死亡控制器，复用引用避免逐次创建类型列表。 */
        const controller = runtime.controller as UnitController;
        if (app.combatData.isEndlessMode && !app.combatData.isTargetRangeActive
            && controller.campId === 2
            && (controller.unitData.unitType === 'enemy' || controller.unitData.unitType === 'elites' || controller.unitData.unitType === 'boss')
            && controller.unitData.summonerUnitId === undefined) {
            this._endlessKillCount += 1;
            this._mainItem.refreshProgress(this._endlessKillCount);
        }
        /** 任务精英携带的实例编号，普通怪物没有此标记 */
        const instanceId = controller.unitData.battleQuestInstanceId;
        if (instanceId !== undefined) {
            app.combatData.commonBattleHUD.removeTargetIndicator(enemyNode);
        }
        if (instanceId !== undefined && !app.combatData.isTargetRangeActive && app.combatData.gameOverReason === GameOverReason.NONE) {
            this._sideQuestSystem.completeTarget(instanceId, app.combatData.battleTimeSystem.elapsedSeconds);
        }
    }

    /** 目标非击杀回收时按任务失败移除 */
    private onQuestTargetRecycled(instanceId: number) {
        this._sideQuestSystem.failTarget(instanceId);
    }

    protected onDestroy() {
        this._disposed = true;
        this._skeletonQuests.clear();
        this._obelisks.clear();
        this._restoreObelisks.clear();
        // 初始化失败时只清理已创建的调度器。
        if (this._sideQuestSystem !== null) {
            this._sideQuestSystem.dispose();
        }
        super.onDestroy();
    }

    /** 当前主线完成后不再触发时间失败 */
    public get isMainQuestCompleted() {
        return this._isMainQuestCompleted;
    }

    /** 夜晚Boss正式出现时激活胜利任务，按配置控制列表显示 */
    public activateNightBossQuest() {
        if (app.combatData.battleMode !== BattleMode.NORMAL || app.combatData.isTargetRangeActive
            || this._mainQuest.objectiveType !== 'surviveUntilEnd' || this._nightBossQuest !== null) return;
        this._nightBossQuest = app.dataConfig.getTable<Record<string, SideQuestRow>>('questData')['1003'];
        if (this._nightBossQuest.objectiveType !== 'killBoss' || this._nightBossQuest.targetCount !== 1
            || this._nightBossQuest.completionAction !== 'win') {
            throw new Error('[BattleQuestPanel] 夜晚隐藏Boss任务1003配置非法');
        }
        this._nightBossItem = this.createItem(this._nightBossQuest, -1);
    }

    public get isNightBossQuestCompleted() {
        return this._isNightBossQuestCompleted;
    }

    /** Boss击杀完成白天主线或夜晚隐藏任务，胜利沿用掉落拾取结算 */
    public recordBossKilled(isFinalElite = false) {
        if (app.combatData.battleMode !== BattleMode.NORMAL || app.combatData.isTargetRangeActive
            || app.combatData.gameOverReason !== GameOverReason.NONE) {
            return;
        }
        if (this._mainQuest.objectiveType === 'killBoss'
            || (this._mainQuest.objectiveType === 'killFinalElite' && isFinalElite)) {
            this.completeMainQuest();
        } else if (this._nightBossQuest !== null) {
            this._isNightBossQuestCompleted = true;
            if (this._nightBossQuest.hideInUI !== true) this._nightBossItem.refreshProgress(this._nightBossQuest.targetCount);
        } else {
            return;
        }
        if (!app.combatData.isEnemyRetreating) {
            app.combatData.isEnemyRetreating = true;
            /** 胜利拾取期间让残余敌人停止攻击并远离玩家 */
            for (const runtime of app.combatData.unitRegistrySystem.getUnitsByType(BattleUnitType.ENEMY)) {
                (runtime.controller as UnitController).fleeFromHero();
            }
        }
    }

    /** 倒计时结束时完成黑夜存活主线 */
    public completeSurvivalQuest() {
        if (app.combatData.battleMode !== BattleMode.NORMAL || this._mainQuest.objectiveType !== 'surviveUntilEnd') {
            return false;
        }
        this.completeMainQuest();
        return true;
    }

    /** 首次释放教程技能后更新本局主线，不修改共用任务配置 */
    public startNoviceWolfQuest() {
        this._mainQuest = { ...this._mainQuest, description: '消灭狼群' };
        if (this._mainQuest.hideInUI !== true) this._mainItem.setQuest(this._mainQuest);
    }

    /** 完成主线并更新任务进度 */
    public completeMainQuest() {
        if (this._isMainQuestCompleted) {
            return;
        }
        this._isMainQuestCompleted = true;
        if (this._mainQuest.hideInUI !== true) this._mainItem.refreshProgress(this._mainQuest.targetCount);
    }
}
