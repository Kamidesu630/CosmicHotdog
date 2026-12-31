import { _decorator, Button, instantiate, Label, Layout, Node, RichText } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import { Color } from 'cc';
import app from '../../app';
import { CitySettlement } from './citySettlement';
import { AppEventType } from '../../appEventType';
import { RewardedVideoAdPlacement } from '../../framework/manager/sdkMgr';
import { BattleMode } from '../../model/combatData';
import { ItemIcon, ItemIconData } from '../common/itemIcon';
import { TipsPopUpConfirmType, TipsPopUpWindowData } from './tipsPopUpWindow';
const { ccclass } = _decorator;

/** 金币物品编号 */
const GOLD_ITEM_ID = 501;

interface MapDataRow {
    /** 下一关推荐的局外养成战力。 */
    recommendedPower: number;
    /** 地图稳定键 */
    mapKey: string;
}

@ccclass('victoryWindow')
export class VictoryWindow extends BaseWindow {
    /**缓存金币文本组件*/
    private _goldText: Label = null;
    /** 本局拾取金币图标，仅有拾取收益时创建 */
    private _battleGoldRewardIcon: ItemIcon = null;
    /** 基础通关奖励图标，无尽使用对标主线的一点二五倍奖励。 */
    private _mapGoldRewardIcon: ItemIcon = null;
    /** 是否正在处理结算按钮操作 */
    private _isActionProcessing: boolean = false;
    /** 本次结算是否仅有不可追加的无尽固定奖励。 */
    private _emptyEndlessBonus = false;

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
        if (CitySettlement.active || CitySettlement.otherMode) this.uiReady = new CitySettlement().show(this.node, false);
    }

    private addListener() {
        this.bindClickEvent(this.views['btnLayout'].getChildByName('btn_2').getChildByName('btn'), this.doubleReward);
        this.bindClickEvent(this.views['btnLayout'].getChildByName('btn_1').getChildByName('btn'), this.nextLevel);
        this.bindClickEvent(this.views['home'].getChildByName('btn_1').getChildByName('btn'), this.onClickHome);
        this.bindClickEvent(this.views['home_1'].getChildByName('btn_1').getChildByName('btn'), this.closeSweepSettlement);
        this.views['home'].active = !app.combatData.isSweep;
        this.views['home_1'].active = app.combatData.isSweep;
        this.views['time'].active = !app.combatData.isSweep;
        this.refreshNextLevelButtonState();
        this.views['btnLayout'].getChildByName('btn_2').active = !app.directPlayMgr.isActive
            && (app.combatData.settledMapGoldReward > 0 || app.combatData.settledBattleGoldReward > 0);
        this._emptyEndlessBonus = app.combatData.isEndlessMode && app.combatData.settledBattleGoldReward === 0;
        if (this._emptyEndlessBonus) {
            this.views['btnLayout'].getChildByName('btn_2').getChildByName('btn').getComponent(Button).interactable = false;
        }
        this.updateTime(app.commonModel.battleElapsedSecond);
        this.refreshMapReward();
        if (this.views['btnLayout'].getChildByName('btn_2').active) {
            app.sdkMgr.trackRewardedVideoAdPlacementShow(RewardedVideoAdPlacement.GOLD);
        }
        // app.notification.on(AppEventType.GAME_UPDATE_GOLD, this.updateGold, this);
        // this.updateGold();
    }

    /** 体力充足时进入下一关，入场流程统一扣除体力 */
    private async nextLevel() {
        if (this._isActionProcessing) {
            return;
        }
        /** 可直接进入的下一关编号 */
        const nextMapId = this.getPlayableNextMapId();
        if (nextMapId === null) {
            this.refreshNextLevelButtonState();
            return;
        }
        /** 下一关入场所需体力 */
        const physicalCost = app.dataConfig.getTable<Record<string, { physical: number }>>('mapData')[String(nextMapId)].physical;
        if (app.userModel.physical.physical < physicalCost) {
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '体力不足');
            return;
        }

        /** 下一关推荐战力，使用账号局外养成，与准备界面保持一致。 */
        const recommendedPower = app.dataConfig.getTable<Record<string, MapDataRow>>('mapData')[String(nextMapId)].recommendedPower;
        if (app.heroDataSystem.getHeroPower(app.userModel.useHeroId).totalPower < recommendedPower) {
            /** 仅确认后进入下一关，取消或关闭提示保留结算界面。 */
            const confirmData: TipsPopUpWindowData = {
                title: '提示',
                content: '当前<color=#FF0000>战力低于关卡推荐值</color> 是否确定进入？',
                confirmType: TipsPopUpConfirmType.NORMAL,
                showPowerTips: true,
                onConfirm: () => this.enterNextLevel(nextMapId),
                onCancel: () => {},
            };
            await app.uiMgr.showUniqueWindow(AppEventType.GAME_TIPS_POP_UP_WINDOW, confirmData);
            return;
        }
        this.enterNextLevel(nextMapId);
    }

    /** 确认入场后才切换关卡，重复确认不再次启动。 */
    private enterNextLevel(nextMapId: number) {
        if (this._isActionProcessing) {
            return;
        }
        this._isActionProcessing = true;
        this.setActionButtonInteractable(false);
        app.combatData.mapId = nextMapId;
        this.closeSelf();
        app.notification.emit(AppEventType.GAME_RESTART_EVENT);
    }

    /** 刷新下一关按钮显示状态 */
    private refreshNextLevelButtonState() {
        /** 可进入的下一关，无下一关时隐藏整个按钮。 */
        const nextMapId = this.getPlayableNextMapId();
        /** 下一关按钮容器。 */
        const nextLevelNode = this.views['btnLayout'].getChildByName('btn_1');
        nextLevelNode.active = nextMapId !== null;
        if (nextMapId !== null) {
            /** 下一关推荐战力。 */
            const recommendedPower = app.dataConfig.getTable<Record<string, MapDataRow>>('mapData')[String(nextMapId)].recommendedPower;
            /** 下一关战力文本，直接赋值对应推荐值与颜色。 */
            const combatLabel = nextLevelNode.getChildByName('combat').getChildByName('num').getComponent(Label);
            combatLabel.string = String(recommendedPower);
            combatLabel.color = app.heroDataSystem.getHeroPower(app.userModel.useHeroId).totalPower >= recommendedPower
                ? new Color(255, 204, 0, 255) : new Color(255, 0, 0, 255);
        }
    }

    /** 获取已结算且可进入的下一关编号 */
    private getPlayableNextMapId() {
        if (app.combatData.isSweep || app.directPlayMgr.isActive || app.combatData.battleMode === BattleMode.ENDLESS) {
            return null;
        }
        // 新手教程结算后直接进入正式第一关，体力仍由统一入场流程扣除。
        if (app.combatData.mapId === 0) return 1;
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
            /** 当前地图最高已解锁关卡 */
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
        if (this._isActionProcessing || this._emptyEndlessBonus) {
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
            /** 本局已结算的拾取金币奖励 */
            const battleGoldReward = app.combatData.settledBattleGoldReward;
            /** 先关闭按钮，阻止连续点击重复发奖 */
            this.views['btnLayout'].getChildByName('btn_2').active = false;
            if (battleGoldReward > 0) {
                app.userModel.addGold(battleGoldReward, '结算界面双倍奖励');
                this._battleGoldRewardIcon.setData({ itemId: GOLD_ITEM_ID, count: battleGoldReward * 2 });
            }
            app.notification.emit(AppEventType.GAME_DOUBLE_MAP_REWARD_EVENT);
            if (app.combatData.settledMapGoldReward > 0) {
                this._mapGoldRewardIcon.setData({ itemId: GOLD_ITEM_ID, count: app.combatData.settledMapGoldReward, tagText: '关卡奖励' });
            }
            hasCompletedDoubleReward = true;
        }
        finally {
            this._isActionProcessing = false;
            if (!hasCompletedDoubleReward) {
                this.setActionButtonInteractable(true);
            }
        }
    }

    /** 关闭扫荡结算并释放扫荡流程状态，保留当前底层界面。 */
    private closeSweepSettlement() {
        if (this._isActionProcessing) return;
        this._isActionProcessing = true;
        this.setActionButtonInteractable(false);
        app.combatData.resetBattleRuntimeState();
        this.closeSelf();
        // 扫荡返回保留的准备界面时，恢复大厅循环音乐。
        app.audioMgr.playStartAudio_2();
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
        app.notification.emit(AppEventType.GAME_INIT_GAME);
    }

    /** 设置结算操作按钮是否可点击 */
    private setActionButtonInteractable(interactable: boolean) {
        this.views['btnLayout'].getChildByName('btn_1').getChildByName('btn').getComponent(Button).interactable = interactable;
        this.views['btnLayout'].getChildByName('btn_2').getChildByName('btn').getComponent(Button).interactable = interactable && !this._emptyEndlessBonus;
        this.views['home'].getChildByName('btn_1').getChildByName('btn').getComponent(Button).interactable = interactable;
        this.views['home_1'].getChildByName('btn_1').getChildByName('btn').getComponent(Button).interactable = interactable;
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
        if (app.combatData.settledMapGoldReward > 0) {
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
                // 普通与无尽的临时装备独立存储，逐件展示；扫荡已在奖励快照中展示。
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
        const themed = CitySettlement.active || CitySettlement.otherMode;
        const display = themed && [20001, 20002, 20005].includes(data.itemId) ? { ...data, shop: true } : data;
        icon.initUI(display, data.itemId === GOLD_ITEM_ID && themed);
        return icon;
    }

    /**更新通关时间*/
    public updateTime(time: number) {
        /** 通关耗时整秒数 */
        const clearSecond = Math.max(0, time | 0);
        const timeText = this.views['timeText'].getComponent(RichText);
        if (CitySettlement.active || CitySettlement.otherMode) {
            /** 无尽保留真实存活时间，避免退出时显示通关。 */
            const caption = app.combatData.isEndlessMode ? '本局用时' : app.combatData.isEvacuated ? '撤离用时' : '通关用时';
            timeText.string = `<b><color=#E5EFFF>${caption}　</color><color=#FFD758>${clearSecond} 秒</color></b>`;
            return;
        }
        timeText.string = `<b><color=#ffffff>${app.combatData.isEvacuated ? '撤离时间' : '通关时间'}：</color><color=#ff0000>${clearSecond}秒</color></b>`;
    }
}
