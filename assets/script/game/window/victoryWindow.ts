import { _decorator, Button, instantiate, Label, Layout, Node, RichText } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { CitySettlement } from './citySettlement';
import { AppEventType } from '../../appEventType';
import { RewardedVideoAdPlacement } from '../../framework/manager/sdkMgr';
import { ItemIcon, ItemIconData } from '../common/itemIcon';
const { ccclass } = _decorator;

/** 金币物品编号 */
const GOLD_ITEM_ID = 501;

@ccclass('victoryWindow')
export class VictoryWindow extends BaseWindow {
    /**缓存金币文本组件*/
    private _goldText: Label = null;
    /** 本局拾取金币图标，仅有拾取收益时创建 */
    private _battleGoldRewardIcon: ItemIcon = null;
    /** 仅正常通关创建的奖励图标。 */
    private _mapGoldRewardIcon: ItemIcon = null;
    /** 是否正在处理结算按钮操作 */
    private _isActionProcessing: boolean = false;
    /** 奖励与离开操作只对打开窗口时的对局有效。 */
    private _clock: typeof app.combatData.battleTimeSystem;

    constructor() {
        super();
        this.views['btnLayout'] = null;
        this.views['home'] = null;
        this.views['home_1'] = null;
        this.views['time'] = null;
        this.views['gold'] = null;
        this.views['timeText'] = null;
        this.views['reward'] = null;
    }

    public initUI() {
        super.initUI();
        this.addListener();
    }

    private addListener() {
        this.views['btnLayout'].getChildByName('btn_1').active = false;
        this.views['home_1'].active = false;
        if (!CitySettlement.ready) {
            this.closeSelf();
            return;
        }
        this._clock = app.combatData.battleTimeSystem;
        this.bindClickEvent(this.views['home'].getChildByName('btn_1').getChildByName('btn'), this.onClickHome);
        this.views['home'].active = this.views['time'].active = true;
        /** 撤离只能带走拾取物，不弹通关奖励广告。 */
        const bonus = this.views['btnLayout'].getChildByName('btn_2');
        bonus.active = this.canDoubleReward;
        if (bonus.active) this.bindClickEvent(bonus.getChildByName('btn'), this.doubleReward);
        this.updateTime(app.commonModel.battleElapsedSecond);
        this.refreshMapReward();
        if (bonus.active) app.sdkMgr.trackRewardedVideoAdPlacementShow(RewardedVideoAdPlacement.GOLD);
        this.uiReady = new CitySettlement().show(this.node, false);
    }

    /** 只允许仍处于本次正常通关结算的用户请求奖励。 */
    private get canDoubleReward() {
        return this.isValid && !this.isClosing && this._clock === app.combatData.battleTimeSystem
            && CitySettlement.ready && !app.combatData.isEvacuated && !app.directPlayMgr.isActive
            && !app.userModel.trainingWriteBlocked
            && (app.combatData.settledMapGoldReward > 0 || app.combatData.settledBattleGoldReward > 0);
    }

    /** 完整观看后复核本局与按钮状态，拒绝迟到或重复的请求。 */
    private async doubleReward() {
        if (this._isActionProcessing || !this.canDoubleReward) return;
        /** 本次发奖只消费一次按钮。 */
        const bonus = this.views['btnLayout'].getChildByName('btn_2');
        if (!bonus.active) return;
        this._isActionProcessing = true;
        try {
            const isRewarded = await app.sdkMgr.playRewardedVideo(RewardedVideoAdPlacement.GOLD);
            if (isRewarded !== true || !this.canDoubleReward || !bonus.active) return;
            /** 本局已结算的拾取金币奖励 */
            const battleGoldReward = app.combatData.settledBattleGoldReward;
            /** 先关闭按钮，阻止连续点击重复发奖 */
            bonus.active = false;
            if (battleGoldReward > 0) {
                app.userModel.addGold(battleGoldReward, '结算界面双倍奖励');
                this._battleGoldRewardIcon.setData({ itemId: GOLD_ITEM_ID, count: battleGoldReward * 2 });
            }
            app.notification.emit(AppEventType.GAME_DOUBLE_MAP_REWARD_EVENT);
            if (app.combatData.settledMapGoldReward > 0) {
                this._mapGoldRewardIcon.setData({ itemId: GOLD_ITEM_ID, count: app.combatData.settledMapGoldReward, tagText: '关卡奖励' });
            }
        } finally {
            this._isActionProcessing = false;
        }
    }

    /** 点击确认并离开胜利界面 */
    public async onClickHome() {
        if (this._isActionProcessing || !CitySettlement.ready || this._clock !== app.combatData.battleTimeSystem) {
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
        app.notification.emit(AppEventType.GAME_INIT_GAME);
    }

    /** 设置结算操作按钮是否可点击 */
    private setActionButtonInteractable(interactable: boolean) {
        this.views['btnLayout'].getChildByName('btn_2').getChildByName('btn').getComponent(Button).interactable = interactable;
        this.views['home'].getChildByName('btn_1').getChildByName('btn').getComponent(Button).interactable = interactable;
    }

    /**更新持有金币*/
    public updateGold() {
        if (!this._goldText) {
            this._goldText = this.views['gold'].getChildByName('txt').getComponent(Label);
        }
        this._goldText.string = app.userModel.gold.toString();
    }

    /** 分开展示通关金币与实际带出的局内物品，零拾取金币不创建图标 */
    private refreshMapReward() {
        /** 奖励横向滚动内容节点 */
        const rewardList = this.views['reward'].getChildByName('list').getChildByName('view').getChildByName('rewardList');
        /** 通用物品图标模板 */
        const template = rewardList.getChildByName('item');
        template.active = false;
        if (!app.combatData.isEvacuated && app.combatData.settledMapGoldReward > 0) {
            this._mapGoldRewardIcon = this.addRewardItem(rewardList, template, {
                itemId: GOLD_ITEM_ID,
                count: app.combatData.settledMapGoldReward,
                tagText: '关卡奖励',
            });
        }
        if (!app.directPlayMgr.isActive) {
            /** 背包快照仅含本局拾取，金币使用实际结算数量 */
            const items = app.combatData.getBattleBackpackItems();
            for (const item of items) {
                if (item.itemId === GOLD_ITEM_ID) {
                    if (app.combatData.settledBattleGoldReward > 0) {
                        this._battleGoldRewardIcon = this.addRewardItem(rewardList, template, {
                            itemId: GOLD_ITEM_ID,
                            count: app.combatData.settledBattleGoldReward,
                        });
                    }
                } else {
                    this.addRewardItem(rewardList, template, item);
                }
            }
            if (!app.combatData.isSweep) {
                // 临时装备独立存储，按实例逐件展示。
                for (const item of app.combatData.battleEquipment.getAllInstances()) {
                    if (item.temporary === true) {
                        this.addRewardItem(rewardList, template, { ...item, count: 1 });
                    }
                }
            }
        }
        rewardList.getComponent(Layout).updateLayout();
    }

    /** 克隆现有通用图标，保留数量、品质与装备强化等级展示 */
    private addRewardItem(rewardList: Node, template: Node, data: ItemIconData) {
        /** 当前奖励节点 */
        const item = instantiate(template);
        rewardList.addChild(item);
        item.active = true;
        /** 当前奖励通用展示组件 */
        const icon = item.getComponent(ItemIcon);
        /** 仅本格复用商店的角色碎片与复活币映射，不改背包或物品表。 */
        const display = [20001, 20002, 20005].includes(data.itemId) ? { ...data, shop: true } : data;
        icon.initUI(display, data.itemId === GOLD_ITEM_ID);
        return icon;
    }

    /**更新通关时间*/
    public updateTime(time: number) {
        /** 通关耗时整秒数 */
        const clearSecond = Math.max(0, time | 0);
        const timeText = this.views['timeText'].getComponent(RichText);
        /** 撤离与通关分开表述。 */
        const caption = app.combatData.isEvacuated ? '撤离用时' : '通关用时';
        timeText.string = `<b><color=#E5EFFF>${caption}　</color><color=#FFD758>${clearSecond} 秒</color></b>`;
    }
}
