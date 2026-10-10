import { _decorator, instantiate, Node } from 'cc';
import app from '../../../../app';
import { AppEventType } from '../../../../appEventType';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import { BattleMode, GameOverReason } from '../../../../model/combatData';
import type { UnitController } from '../../../entity/unit/unitController';
import { BattleSideQuestSystem, SideQuestSaveData, SideQuestRow } from '../../systems/battleSideQuestSystem';
import { BattleQuestItem } from './battleQuestItem';
const { ccclass } = _decorator;

/** 局内任务基础显示配置 */
export interface BattleQuestRow {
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
    /** 随机奖励任务调度器，无尽模式不创建 */
    private _sideQuestSystem: BattleSideQuestSystem = null;
    /** 支线实例与显示项映射 */
    private _sideItemMap = new Map<number, BattleQuestItem>();
    /** 任务显示项递增序号 */
    private _nextItemIndex = 1;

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
        /** 当前地图昼夜及精英组配置 */
        const mapRow = app.dataConfig.getTable<Record<string, { daytime: boolean; ecologyMonsterIds: number[] }>>('mapData')[String(app.combatData.mapId)];
        if (typeof mapRow.daytime !== 'boolean') {
            throw new Error(`[BattleQuestPanel] 地图昼夜配置非法: mapId=${app.combatData.mapId}`);
        }
        /** 当前地图主线任务编号 */
        const questId = mapRow.daytime ? '1001' : '1002';
        /** 本局任务配置总表 */
        const questTable = app.dataConfig.getTable<Record<string, SideQuestRow>>('questData');
        this._mainQuest = questTable[questId];
        if (this._mainQuest.targetCount !== 1 || this._mainQuest.objectiveType !== (mapRow.daytime ? 'killBoss' : 'surviveUntilEnd')) {
            throw new Error(`[BattleQuestPanel] 主线任务目标配置非法: questId=${questId}`);
        }
        this._mainItem = this.createItem(this._mainQuest, -1);
        this._sideQuestSystem = new BattleSideQuestSystem(questTable, mapRow.ecologyMonsterIds, {
            spawnTarget: (data, isCurrent) => app.combatData.enemySpawnSystems.spawnQuestElite(data.enemyId, data.instanceId, isCurrent),
            addItem: (data, row) => this._sideItemMap.set(data.instanceId, this.createItem(row, data.remainSeconds)),
            refreshItem: (instanceId, remainSeconds) => this._sideItemMap.get(instanceId).refreshProgress(0, remainSeconds),
            removeItem: instanceId => {
                this._sideItemMap.get(instanceId).node.destroy();
                this._sideItemMap.delete(instanceId);
            },
            grantReward: () => app.notification.emit(AppEventType.TRIGGER_REWARD_THREE_EVENT, '精英任务奖励'),
            reportError: error => console.error('[BattleQuestPanel] 精英任务生成失败', error),
        });
        app.notification.on(AppEventType.ENEMY_DEAD_EVENT, this.onEnemyDead, this);
        app.notification.on(AppEventType.BATTLE_QUEST_TARGET_RECYCLED, this.onQuestTargetRecycled, this);
    }

    /** 克隆任务模板，初始化描述、进度和独立倒计时 */
    private createItem(row: BattleQuestRow, remainSeconds: number) {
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
        if (app.combatData.battleMode !== BattleMode.NORMAL || !app.commonModel.gameStatus
            || app.combatData.isBattleTransitionPlaying || app.combatData.isTargetRangeActive || this._isMainQuestCompleted) {
            return;
        }
        this._sideQuestSystem.tick(app.combatData.battleTimeSystem.elapsedSeconds);
    }

    /** GM强制生成支线，普通关卡结算及靶场期间不可触发 */
    public async triggerSideQuestByGm() {
        if (app.combatData.battleMode !== BattleMode.NORMAL || app.combatData.isTargetRangeActive
            || this._isMainQuestCompleted || app.combatData.gameOverReason !== GameOverReason.NONE) {
            return 'unavailable' as const;
        }
        return await this._sideQuestSystem.triggerByGm(app.combatData.battleTimeSystem.elapsedSeconds);
    }

    /** 保存支线任务及概率判定进度 */
    public getSideQuestSaveData() {
        if (app.combatData.battleMode !== BattleMode.NORMAL) {
            return undefined;
        }
        return this._sideQuestSystem.getSaveData(app.combatData.battleTimeSystem.elapsedSeconds);
    }

    /** 继续战斗时恢复任务目标及剩余时间 */
    public async restoreSideQuests(data: SideQuestSaveData | undefined, elapsedSeconds: number) {
        if (app.combatData.battleMode === BattleMode.NORMAL) {
            await this._sideQuestSystem.restore(data, elapsedSeconds);
        }
    }

    /** 只完成本次任务生成的目标，普通精英死亡不发任务奖励 */
    private onEnemyDead(enemyNode: Node) {
        /** 死亡事件发出时尚未注销的单位运行时 */
        const runtime = app.combatData.unitRegistrySystem.getUnitByNode(enemyNode);
        /** 任务精英携带的实例编号，普通怪物没有此标记 */
        const instanceId = (runtime.controller as UnitController).unitData.battleQuestInstanceId;
        if (instanceId !== undefined && !app.combatData.isTargetRangeActive && app.combatData.gameOverReason === GameOverReason.NONE) {
            this._sideQuestSystem.completeTarget(instanceId, app.combatData.battleTimeSystem.elapsedSeconds);
        }
    }

    /** 目标非击杀回收时按任务失败移除 */
    private onQuestTargetRecycled(instanceId: number) {
        this._sideQuestSystem.failTarget(instanceId);
    }

    protected onDestroy() {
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

    /** 白天击杀 Boss 后记录主线完成，胜利沿用掉落拾取结算 */
    public recordBossKilled() {
        if (app.combatData.battleMode !== BattleMode.NORMAL || app.combatData.isTargetRangeActive) {
            return;
        }
        if (this._mainQuest.objectiveType === 'killBoss' && app.combatData.gameOverReason === GameOverReason.NONE) {
            this.completeMainQuest();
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

    /** 完成主线并更新任务进度 */
    private completeMainQuest() {
        if (this._isMainQuestCompleted) {
            return;
        }
        this._isMainQuestCompleted = true;
        this._mainItem.refreshProgress(this._mainQuest.targetCount);
    }
}
