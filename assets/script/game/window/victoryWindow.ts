import { _decorator, Button, isValid, Label, RichText, Sprite, SpriteFrame } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { RewardedVideoAdPlacement } from '../../framework/manager/sdkMgr';
const { ccclass } = _decorator;

interface MapDataRow {
    /** 地图稳定键 */
    mapKey: string;
}

@ccclass('victoryWindow')
export class VictoryWindow extends BaseWindow {
    /**缓存金币文本组件*/
    private _goldText: Label = null;
    /** 金币奖励图标资源路径 */
    private readonly _goldRewardIconPath: string = 'item/icon_common_item_gold/spriteFrame';
    /** 金币奖励图标所属分包 */
    private readonly _goldRewardIconBundle: string = 'common';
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
        this.updateTime(app.commonModel.battleElapsedSecond);
        this.refreshGoldReward();
        app.sdkMgr.trackRewardedVideoAdPlacementShow(RewardedVideoAdPlacement.GOLD);
    }

    private addListener() {
        this.bindClickEvent(this.views['btn_2'].getChildByName('btn'), this.doubleReward);
        this.bindClickEvent(this.views['btn_1'].getChildByName('btn'), this.onClickHome);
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
            const battleGoldGain = app.combatData.battleGoldGain;
            /** 双倍后的金币奖励数量 */
            const doubleBattleGoldGain = battleGoldGain * 2;
            /** 先关闭按钮，阻止连续点击重复发奖 */
            this.views['btn_2'].active = false;
            app.userModel.gold = app.userModel.gold + battleGoldGain;
            /** 奖励数量文本 */
            const rewardCountText = this.views['rewardList'].getChildByName('item').getChildByName('count').getComponent(Label);
            rewardCountText.string = doubleBattleGoldGain.toString();
            hasCompletedDoubleReward = true;
        }
        finally {
            this._isActionProcessing = false;
            if (!hasCompletedDoubleReward) {
                this.setActionButtonInteractable(true);
            }
        }
    }

    /** 点击返回战斗准备界面 */
    public onClickHome() {
        if (this._isActionProcessing) {
            return;
        }

        this._isActionProcessing = true;
        this.setActionButtonInteractable(false);
        /** 结算窗口挂在全局窗口层，需要先主动关闭，再完成战斗清理 */
        this.closeSelf();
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

    /** 刷新本局金币奖励展示 */
    private async refreshGoldReward() {
        /** 奖励模板节点 */
        const rewardItemNode = this.views['rewardList'].getChildByName('item');
        /** 奖励数量文本 */
        const rewardCountText = rewardItemNode.getChildByName('count').getComponent(Label);
        /** 奖励图标 */
        const rewardIcon = rewardItemNode.getChildByName('icon').getComponent(Sprite);
        rewardCountText.string = app.combatData.battleGoldGain.toString();

        /** 金币奖励图标资源 */
        const goldRewardIconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            this._goldRewardIconPath,
            SpriteFrame,
            this._goldRewardIconBundle,
        );
        if (!isValid(this.node, true)) {
            return;
        }
        rewardIcon.spriteFrame = goldRewardIconSpriteFrame;
    }

    /**更新通关时间*/
    public updateTime(time: number) {
        /** 通关耗时整秒数 */
        const clearSecond = Math.max(0, time | 0);
        const timeText = this.views['timeText'].getComponent(RichText);
        timeText.string = `<b><color=#ffffff>通关时间：</color><color=#ff0000>${clearSecond}秒</color></b>`;
    }
}
