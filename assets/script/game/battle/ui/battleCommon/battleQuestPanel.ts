import { _decorator, instantiate, Node, Prefab, Vec3 } from 'cc';
import app from '../../../../app';
import { AppEventType } from '../../../../appEventType';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import { BattleMode, GameOverReason } from '../../../../model/combatData';
import type { UnitController } from '../../../entity/unit/unitController';
import { BattleSideQuestSystem, SideQuestSaveData, SideQuestRow, SideQuestSaveEntry, ObeliskSaveEntry } from '../../systems/battleSideQuestSystem';
import { BuildingController, BuildingData } from '../../../entity/building/buildingController';
import { BattleQuestItem } from './battleQuestItem';
import { BattleUnitType } from '../../systems/unitRegistrySystem';
import { OBELISK_INDICATOR_ICON_PATH } from './enemyWaveIndicator';
const { ccclass } = _decorator;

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
    /** 随机奖励任务调度器，无尽模式不创建 */
    private _sideQuestSystem: BattleSideQuestSystem = null;
    /** 支线实例与显示项映射 */
    private _sideItemMap = new Map<number, BattleQuestItem>();
    /** 任务显示项递增序号 */
    private _nextItemIndex = 1;
    /** 本局有效修复任务对应的方尖碑 */
    private _obelisks = new Map<number, BuildingController>();
    /** 恢复时任务目标的位置及修复进度 */
    private _restoreObelisks = new Map<number, ObeliskSaveEntry>();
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
        this.node.active = app.combatData.battleMode === BattleMode.NORMAL;
        if (app.combatData.battleMode !== BattleMode.NORMAL) {
            return;
        }
        /** 当前地图昼夜、精英组及精英开放时间配置 */
        const mapRow = app.dataConfig.getTable<Record<string, { daytime: boolean; ecologyMonsterIds: number[]; eliteStartTime: number; waveProgressMode?: string }>>('mapData')[String(app.combatData.mapId)];
        if (typeof mapRow.daytime !== 'boolean') {
            throw new Error(`[BattleQuestPanel] 地图昼夜配置非法: mapId=${app.combatData.mapId}`);
        }
        /** 当前地图主线任务编号 */
        const questId = app.combatData.mapId === 0 ? '1004' : '1001';
        /** 本局任务配置总表 */
        const questTable = app.dataConfig.getTable<Record<string, SideQuestRow>>('questData');
        /** 按本关精英开放时间生成支线候选，不修改共用任务表 */
        const stageQuestTable: Record<string, SideQuestRow> = {};
        /** 逐项处理本局可使用的任务编号 */
        for (const questId in questTable) {
            /** 共用任务配置 */
            const row = questTable[questId];
            if (row.objectiveType === 'killElite') {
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
        if (questTable[questId].targetCount !== 1 || questTable[questId].objectiveType !== objectiveType) {
            throw new Error(`[BattleQuestPanel] 主线任务目标配置非法: questId=${questId}`);
        }
        this._mainQuest = app.combatData.mapId === 0 ? questTable[questId]
            : { ...questTable[questId], objectiveType: legacyFirstStage ? 'killFinalElite' : 'killBoss',
                description: legacyFirstStage ? '击杀最后一只精英怪物' : '击杀首领' };
        this._mainItem = this.createItem(this._mainQuest, -1);
        this._sideQuestSystem = new BattleSideQuestSystem(stageQuestTable, mapRow.ecologyMonsterIds, {
            spawnTarget: (data, isCurrent) => data.enemyId === 1099 ? this.spawnObelisk(data, isCurrent)
                : app.combatData.enemySpawnSystems.spawnQuestElite(data.enemyId, data.instanceId, isCurrent, data.targetState),
            addItem: (data, row, isNewTask) => {
                this._sideItemMap.set(data.instanceId, this.createItem(row, data.remainSeconds));
                if (isNewTask) {
                    if (row.objectiveType === 'repairObelisk') {
                        app.combatData.commonBattleHUD.showEventNotice('存在破损方尖碑');
                    } else {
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
        });
        app.notification.on(AppEventType.ENEMY_DEAD_EVENT, this.onEnemyDead, this);
        app.notification.on(AppEventType.BATTLE_QUEST_TARGET_RECYCLED, this.onQuestTargetRecycled, this);
        app.notification.on(AppEventType.BATTLE_OBELISK_REPAIRED, this.onObeliskRepaired, this);
    }

    /** 方尖碑沿用 Boss 外圆可行走点生成，独立于波次事件生命周期 */
    private async spawnObelisk(data: SideQuestSaveEntry, isCurrent: () => boolean) {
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
        } else {
            // 找不到可行走点时跨帧重试，同时检查任务是否已经结束。
            while (isCurrent()) {
                /** 本帧候选出生位置 */
                const candidate = app.combatData.enemySpawnSystems.findOuterCircleWalkableWorldPosition(app.combatData.enemySpawnSystems.getOuterCircleRadius(true));
                if (candidate !== null) {
                    position = candidate.clone();
                    break;
                }
                await new Promise<void>(resolve => this.scheduleOnce(resolve, 0));
            }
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
            repairWaveStage: saved === undefined ? 0 : saved.repairWaveStage });
        this._obelisks.set(data.instanceId, controller);
        await app.combatData.commonBattleHUD.showTargetIndicator({
            targetNode: node,
            iconPath: OBELISK_INDICATOR_ICON_PATH,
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
        if (app.combatData.battleMode !== BattleMode.NORMAL || !app.commonModel.gameStatus
            || app.combatData.isBattleTransitionPlaying || app.combatData.isTargetRangeActive
            || this._isMainQuestCompleted || this._isNightBossQuestCompleted) {
            return;
        }
        this._sideQuestSystem.tick(app.combatData.battleTimeSystem.elapsedSeconds);
    }

    /** GM强制生成支线，普通关卡结算及靶场期间不可触发 */
    public async triggerSideQuestByGm() {
        if (app.combatData.battleMode !== BattleMode.NORMAL || app.combatData.isTargetRangeActive
            || this._isMainQuestCompleted || this._isNightBossQuestCompleted || app.combatData.gameOverReason !== GameOverReason.NONE) {
            return 'unavailable' as const;
        }
        return await this._sideQuestSystem.triggerByGm(app.combatData.battleTimeSystem.elapsedSeconds);
    }

    /** 保存支线任务及概率判定进度 */
    public getSideQuestSaveData() {
        if (app.combatData.battleMode !== BattleMode.NORMAL) {
            return undefined;
        }
        /** 任务倒计时与概率进度存档 */
        const data = this._sideQuestSystem.getSaveData(app.combatData.battleTimeSystem.elapsedSeconds);
        // 任务运行时可能继承上次存档数据，每次保存都以当前场上目标为准。
        for (const entry of data.entries) {
            delete entry.targetState;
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
        if (app.combatData.battleMode === BattleMode.NORMAL) {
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
        /** 任务精英携带的实例编号，普通怪物没有此标记 */
        const instanceId = (runtime.controller as UnitController).unitData.battleQuestInstanceId;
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
        this._obelisks.clear();
        this._restoreObelisks.clear();
        // 初始化失败或无尽模式下没有创建任务系统，销毁时只清理已创建的调度器。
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
