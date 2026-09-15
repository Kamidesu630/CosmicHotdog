import { _decorator, Button, instantiate, isValid, Label, RichText, Sprite } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { RewardedVideoAdPlacement } from '../../framework/manager/sdkMgr';
import { BattleMode } from '../../model/combatData';
const { ccclass } = _decorator;

/** 金币物品编号 */
const GOLD_ITEM_ID = 501;

interface MapDataRow {
    /** 地图稳定键 */
    mapKey: string;
    /** 通关额外奖励物品编号列表 */
    reward?: number[];
    /** 通关额外奖励物品数量列表 */
    rewardNum?: number[];
}

@ccclass('victoryWindow')
export class VictoryWindow extends BaseWindow {
    /**缓存金币文本组件*/
    private _goldText: Label = null;
    /** 本局金币奖励数量文本组件 */
    private _battleGoldRewardCountText: Label = null;
    /** 关卡额外奖励数量文本列表 */
    private _mapRewardCountTextList: Label[] = [];
    /** 关卡额外奖励基础数量列表 */
    private _mapRewardCountList: number[] = [];
    /** 是否正在处理结算按钮操作 */
    private _isActionProcessing: boolean = false;
    constructor() {
        super();
        this.views['btn_1'] = null;
        this.views['btn_2'] = null;
        this.views['home'] = null;
        this.views['gold'] = null;
        this.views['timeText'] = null;
        this.views['rewardList'] = null;
    }

    public initUI() {
        super.initUI();
        this.addListener();
    }

    private addListener() {
        this.bindClickEvent(this.views['btn_2'].getChildByName('btn'), this.doubleReward);
        this.bindClickEvent(this.views['btn_1'].getChildByName('btn'), this.onClickHome);
        this.views['btn_2'].getChildByName('btn').getComponent(Button).interactable = false;
        this.views['btn_2'].active = !app.directPlayMgr.isActive;
        this.updateTime(app.commonModel.battleElapsedSecond);
        this.refreshMapReward();
        if (!app.directPlayMgr.isActive) {
            app.sdkMgr.trackRewardedVideoAdPlacementShow(RewardedVideoAdPlacement.GOLD);
        }
        // app.notification.on(AppEventType.GAME_UPDATE_GOLD, this.updateGold, this);
        // this.updateGold();
    }

    /** 触发下一关关卡 */
    private nextLevel() {
        /** 可直接进入的下一关编号 */
        const nextMapId = this.getPlayableNextMapId();
        if (nextMapId === null) {
            this.views['btn_1'].active = false;
            return;
        }

        app.combatData.mapId = nextMapId;
        this.closeSelf();
        app.notification.emit(AppEventType.GAME_RESTART_EVENT);
    }

    /** 刷新下一关按钮显示状态 */
    private refreshNextLevelButtonState() {
        this.views['btn_2'].active = this.getPlayableNextMapId() !== null;
    }

    /** 获取已结算且可进入的下一关编号 */
    private getPlayableNextMapId() {
        /** 地图配置表 */
        const mapDataTable = app.dataConfig.getTable<Record<string, MapDataRow>>('mapData');
        /** 当前地图编号 */
        const currentMapId = app.combatData.mapId;
        /** 当前地图配置 */
        const currentMapData = mapDataTable[String(currentMapId)];
        /** 同地图编号列表 */
        const sameMapIdList = Object.keys(mapDataTable)
            .map((mapIdKey) => Number(mapIdKey))
            .filter((mapId) => mapDataTable[String(mapId)].mapKey === currentMapData.mapKey)
            .sort((leftMapId, rightMapId) => leftMapId - rightMapId);

        for (let i = 0; i < sameMapIdList.length; i++) {
            /** 当前候选地图编号 */
            const candidateMapId = sameMapIdList[i];
            if (candidateMapId <= currentMapId) {
                continue;
            }
            /** 当前地图最高已解锁难度 */
            const highestUnlockedLevel = app.userModel.getMapHighestUnlockedLevel(currentMapData.mapKey);
            if (candidateMapId <= highestUnlockedLevel) {
                return candidateMapId;
            }
            return null;
        }

        return null;
    }

    /** 双倍奖励 */
    private async doubleReward() {
        if (this._isActionProcessing) {
            return;
        }

        this._isActionProcessing = true;
        /** 双倍奖励是否已完整处理 */
        let hasCompletedDoubleReward = false;
        try {
            const isRewarded = await app.sdkMgr.playRewardedVideo(RewardedVideoAdPlacement.GOLD);
            if (!isRewarded) {
                return;
            }
            /** 本局已结算的基础金币奖励 */
            const battleGoldReward = app.combatData.settledBattleGoldReward;
            /** 先关闭按钮，阻止连续点击重复发奖 */
            this.views['btn_2'].active = false;
            app.userModel.addGold(battleGoldReward, '结算界面双倍奖励');
            this._battleGoldRewardCountText.string = (battleGoldReward * 2).toString();
            app.notification.emit(AppEventType.GAME_DOUBLE_MAP_REWARD_EVENT);
            this.refreshDoubleMapRewardCount();
            hasCompletedDoubleReward = true;
        }
        finally {
            this._isActionProcessing = false;
            if (!hasCompletedDoubleReward) {
                this.setActionButtonInteractable(true);
            }
        }
    }

    /** 点击确认并离开胜利界面 */
    public async onClickHome() {
        if (this._isActionProcessing) {
            return;
        }

        this._isActionProcessing = true;
        this.setActionButtonInteractable(false);
        if (app.directPlayMgr.isActive) {
            app.uiMgr.showLoadingGameWindow();
            await app.exitDirectPlayMode();
            this.closeSelf();
            app.notification.emit(AppEventType.GAME_INIT_GAME);
            return;
        }
        /** 结算窗口挂在全局窗口层，需要先主动关闭，再完成战斗清理 */
        this.closeSelf();
        if (app.combatData.battleMode === BattleMode.ENDLESS) {
            app.notification.emit(AppEventType.GAME_INIT_GAME);
            return;
        }
        app.notification.emit(AppEventType.GAME_OPEN_BATTLE_PREP_EVENT);
    }

    /** 设置结算操作按钮是否可点击 */
    private setActionButtonInteractable(interactable: boolean) {
        this.views['btn_1'].getChildByName('btn').getComponent(Button).interactable = interactable;
        this.views['btn_2'].getChildByName('btn').getComponent(Button).interactable = interactable;
    }

    /**更新持有金币*/
    public updateGold() {
        if (!this._goldText) {
            this._goldText = this.views['gold'].getChildByName('txt').getComponent(Label);
        }
        this._goldText.string = app.userModel.gold.toString();
    }

    /** 刷新当前关卡额外奖励展示 */
    private async refreshMapReward() {
        await app.itemRuntimeData.ensureInitialized();
        if (!isValid(this.node, true)) {
            return;
        }
        /** 奖励模板节点 */
        const rewardItemNode = this.views['rewardList'].getChildByName('item');
        rewardItemNode.active = false;
        /** 金币物品运行时数据 */
        const goldItemRuntime = app.itemRuntimeData.getItemRuntime(GOLD_ITEM_ID);
        /** 本局金币奖励展示节点 */
        const goldRewardItem = instantiate(rewardItemNode);
        /** 本局金币奖励图标 */
        const goldRewardIcon = goldRewardItem.getChildByName('icon').getComponent(Sprite);
        this._battleGoldRewardCountText = goldRewardItem.getChildByName('count').getComponent(Label);
        goldRewardItem.active = true;
        this._battleGoldRewardCountText.string = app.combatData.settledBattleGoldReward.toString();
        goldRewardIcon.spriteFrame = goldItemRuntime.spriteFrame;
        this.views['rewardList'].addChild(goldRewardItem);
        if (app.combatData.battleMode === BattleMode.ENDLESS) {
            this.views['btn_2'].getChildByName('btn').getComponent(Button).interactable = true;
            return;
        }
        /** 地图配置表 */
        const mapDataTable = app.dataConfig.getTable<Record<string, MapDataRow>>('mapData');
        /** 当前地图配置 */
        const mapData = mapDataTable[String(app.combatData.mapId)];
        /** 当前关卡额外奖励物品编号列表 */
        const rewardItemIdList = mapData.reward;
        /** 当前关卡额外奖励物品数量列表 */
        const rewardCountList = mapData.rewardNum;
        if (rewardItemIdList === undefined || rewardCountList === undefined) {
            /** 无额外奖励时也需解除下一关按钮的加载锁定 */
            this.views['btn_2'].getChildByName('btn').getComponent(Button).interactable = true;
            return;
        }
        if (rewardItemIdList.length !== rewardCountList.length) {
            throw new Error(`[VictoryWindow] 关卡奖励配置长度不一致: mapId=${app.combatData.mapId}, reward=${rewardItemIdList.length}, rewardNum=${rewardCountList.length}`);
        }
        this._mapRewardCountTextList.length = 0;
        this._mapRewardCountList.length = 0;
        for (let i = 0; i < rewardItemIdList.length; i++) {
            /** 当前奖励物品运行时数据 */
            const itemRuntime = app.itemRuntimeData.getItemRuntime(rewardItemIdList[i]);
            /** 当前奖励物品数量 */
            const rewardCount = rewardCountList[i];
            if (!Number.isInteger(rewardCount) || rewardCount <= 0) {
                throw new Error(`[VictoryWindow] 关卡奖励数量非法: mapId=${app.combatData.mapId}, itemId=${itemRuntime.itemId}, rewardNum=${rewardCount}`);
            }
            /** 当前奖励展示节点 */
            const rewardItem = instantiate(rewardItemNode);
            /** 当前奖励数量文本 */
            const rewardCountText = rewardItem.getChildByName('count').getComponent(Label);
            /** 当前奖励图标 */
            const rewardIcon = rewardItem.getChildByName('icon').getComponent(Sprite);
            rewardItem.active = true;
            rewardCountText.string = rewardCount.toString();
            rewardIcon.spriteFrame = itemRuntime.spriteFrame;
            this._mapRewardCountTextList.push(rewardCountText);
            this._mapRewardCountList.push(rewardCount);
            this.views['rewardList'].addChild(rewardItem);
        }
        this.views['btn_2'].getChildByName('btn').getComponent(Button).interactable = true;
    }

    /** 刷新关卡额外奖励的双倍数量展示 */
    private refreshDoubleMapRewardCount() {
        for (let i = 0; i < this._mapRewardCountTextList.length; i++) {
            this._mapRewardCountTextList[i].string = (this._mapRewardCountList[i] * 2).toString();
        }
    }

    /**更新通关时间*/
    public updateTime(time: number) {
        /** 通关耗时整秒数 */
        const clearSecond = Math.max(0, time | 0);
        const timeText = this.views['timeText'].getComponent(RichText);
        timeText.string = `<b><color=#ffffff>通关时间：</color><color=#ff0000>${clearSecond}秒</color></b>`;
    }
}
