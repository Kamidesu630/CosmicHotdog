import { _decorator, instantiate } from 'cc';
import app from '../../../../app';
import { BattleQuestItem } from './battleQuestItem';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import { BattleMode, GameOverReason } from '../../../../model/combatData';
const { ccclass } = _decorator;

/** 局内主线任务配置 */
export interface BattleQuestRow {
    /** 任务目标类型 */
    objectiveType: 'killBoss' | 'surviveUntilEnd';
    /** 任务所需次数 */
    targetCount: number;
    /** 任务描述 */
    description: string;
}

/** 局内昼夜主线任务面板 */
@ccclass('BattleQuestPanel')
export class BattleQuestPanel extends BaseWindow {
    /** 当前关卡主线任务 */
    private _mainQuest: BattleQuestRow;
    /** 已生成的任务列表项 */
    private _itemList: BattleQuestItem[] = [];
    /** 主线是否已经完成 */
    private _isMainQuestCompleted = false;

    constructor() {
        super();
        this.views['questLayout'] = null;
        this.views['quest_1'] = null;
    }

    public initUI(data?: unknown) {
        super.initUI(data);
        this.addListener();
    }

    /** 按当前地图昼夜配置生成任务列表 */
    private addListener() {
        for (let i = 0; i < this._itemList.length; i++) {
            this._itemList[i].node.destroy();
        }
        this._itemList.length = 0;
        this._isMainQuestCompleted = false;
        this.views['quest_1'].active = false;
        this.node.active = app.combatData.battleMode === BattleMode.NORMAL;
        if (app.combatData.battleMode !== BattleMode.NORMAL) {
            return;
        }
        /** 当前地图配置 */
        const mapRow = app.dataConfig.getTable<Record<string, { daytime: boolean }>>('mapData')[String(app.combatData.mapId)];
        if (typeof mapRow.daytime !== 'boolean') {
            throw new Error(`[BattleQuestPanel] 地图昼夜配置非法: mapId=${app.combatData.mapId}`);
        }
        /** 当前地图主线任务编号 */
        const questId = mapRow.daytime ? '1001' : '1002';
        this._mainQuest = app.dataConfig.getTable<Record<string, BattleQuestRow>>('questData')[questId];
        if (this._mainQuest.targetCount !== 1 || this._mainQuest.objectiveType !== (mapRow.daytime ? 'killBoss' : 'surviveUntilEnd')) {
            throw new Error(`[BattleQuestPanel] 主线任务目标配置非法: questId=${questId}`);
        }
        /** 当前关卡任务配置列表，后续新增任务时统一扩展此列表 */
        const questList = [this._mainQuest];
        for (let i = 0; i < questList.length; i++) {
            /** 克隆的任务节点 */
            const itemNode = instantiate(this.views['quest_1']);
            itemNode.name = `questItem_${i + 1}`;
            itemNode.parent = this.views['questLayout'];
            itemNode.active = true;
            /** 单条任务显示脚本 */
            const item = itemNode.addComponent(BattleQuestItem);
            item.initUI({ quest: questList[i], count: 0 });
            this._itemList.push(item);
        }
    }

    /** 当前主线完成后不再触发时间失败 */
    public get isMainQuestCompleted() {
        return this._isMainQuestCompleted;
    }

    /** 白天击杀 Boss 时记录任务完成，胜利沿用掉落拾取结算 */
    public recordBossKilled() {
        if (app.combatData.battleMode !== BattleMode.NORMAL || app.combatData.isTargetRangeActive) {
            return;
        }
        if (this._mainQuest.objectiveType === 'killBoss' && app.combatData.gameOverReason === GameOverReason.NONE) {
            this.completeMainQuest();
        }
    }

    /** 倒计时结束时判断是否完成黑夜存活任务 */
    public completeSurvivalQuest() {
        if (app.combatData.battleMode !== BattleMode.NORMAL || this._mainQuest.objectiveType !== 'surviveUntilEnd') {
            return false;
        }
        this.completeMainQuest();
        return true;
    }

    /** 完成主线并更新对应任务进度 */
    private completeMainQuest() {
        if (this._isMainQuestCompleted) {
            return;
        }
        this._isMainQuestCompleted = true;
        this._itemList[0].refreshProgress(this._mainQuest.targetCount);
    }
}
