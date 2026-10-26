import { _decorator, Button, isValid, Label, RichText, Sprite, SpriteFrame, Vec3 } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { GameOverReason } from '../../model/combatData';
import { BattleUnitType } from '../battle/systems/unitRegistrySystem';
import { HeroController } from '../entity/hero/heroController';
import { UnitController } from '../entity/unit/unitController';
import { BattlePauseReason } from '../battle/systems/battlePauseSystem';
import { RewardedVideoAdPlacement } from '../../framework/manager/sdkMgr';
import { REVIVE_COIN_ITEM_ID } from '../../model/userModel';

const { ccclass } = _decorator;

/** 复活清场半径 */
const REVIVE_EXECUTE_RADIUS = 400;

@ccclass('overWindow')
export class OverWindow extends BaseWindow {
    /**缓存金币文本组件*/
    private _goldText: Label = null;

    /** 是否正在处理结算按钮操作 */
    private _isActionProcessing: boolean = false;

    /** 销毁时是否通知复活弹窗已关闭 */
    private _shouldNotifyReviveWindowClosed: boolean = false;

    /** 复活入口原始广告图标 */
    private _reviveAdIcon: SpriteFrame = null;

    constructor() {
        super();
        this.views['btn_1'] = null;
        this.views['btn_2'] = null;
        this.views['btn_3'] = null;
        this.views['home'] = null;
        this.views['gold'] = null;
        this.views['timeText'] = null;
        this.views['title2'] = null;
        this.views['reviveText'] = null;
        this.views['reviveFreeText'] = null;
        this.views['reviveTips'] = null;
        this.views['addTimeReviveTips'] = null;
        this.views['addTimeText'] = null;
        this.views['addTimeFreeText'] = null;
        this.views['revivePlayAd'] = null;
    }

    public initUI(data?: any) {
        super.initUI(data);
        this.addListener();
    }

    private addListener() {
        this._reviveAdIcon = this.views['revivePlayAd'].getComponent(Sprite).spriteFrame;
        this.refreshReviveButtonState();
        this.updateTime(app.commonModel.battleElapsedSecond);
        // this.bindClickEvent(this.views['btn_1'].getChildByName('btn'), this.retryGame);
        this.bindClickEvent(this.views['btn_2'].getChildByName('btn'), this.reviveHero);
        // 暂停使用超时加时复活入口，保留供后续其他模式复用。
        // this.bindClickEvent(this.views['btn_3'].getChildByName('btn'), this.reviveAddTime);
        this.bindClickEvent(this.views['btn_1'].getChildByName('btn'), this.onClickHome);
        // app.notification.on(AppEventType.GAME_UPDATE_GOLD, this.updateGold, this);
        // this.updateGold();
    }

    /** 重试游戏 */
    private retryGame() {
        this.closeSelf();
        app.notification.emit(AppEventType.GAME_RESTART_EVENT);
    }

    /** 复活角色 */
    private async reviveHero() {
        if (this._isActionProcessing) {
            return;
        }

        /** 有复活币时优先使用，不受广告复活次数限制 */
        const useReviveCoin = app.userModel.reviveCoinCount > 0;
        if (app.combatData.isEnemyRampage || app.combatData.gameOverReason !== GameOverReason.HERO_DEAD ||
            (!useReviveCoin && app.combatData.reviveCount >= app.gameRulesConfig.maxReviveCount)) {
            return;
        }

        this._isActionProcessing = true;
        this.setActionButtonInteractable(false);
        /** 复活流程是否已完成 */
        let hasCompletedRevive = false;
        try {
            if (!useReviveCoin) {
                /** 是否完整观看激励视频 */
                const isRewarded = await app.sdkMgr.playRewardedVideo(RewardedVideoAdPlacement.REVIVE);
                if (!isRewarded) return;
            }
            const heroController = app.combatData.heroData.node.getComponent(HeroController);
            if (!(heroController instanceof HeroController)) {
                throw new Error('[OverWindow] 当前英雄控制器不存在，无法执行复活传送');
            }
            /** 玩家死亡世界坐标 */
            const heroDeathWorldPosition = app.combatData.heroDeathWorldPosition;
            if (useReviveCoin && !app.userModel.consumeReviveCoin()) {
                this.refreshReviveButtonState();
                return;
            }
            heroController.heroMoveScript.teleportToWorldPosition(heroDeathWorldPosition);
            heroController.reviveWithInvincible();
            this.executeReviveCleanup();
            app.combatData.gameOverReason = GameOverReason.NONE;
            app.combatData.resetGameOverWarningRequested = true;
            app.combatData.battlePauseSystem.resume(BattlePauseReason.GAME_OVER);
            app.audioMgr.resumeTargetBgm();
            if (!useReviveCoin) app.combatData.addReviveCount();
            this._shouldNotifyReviveWindowClosed = true;
            this.closeSelf();
            hasCompletedRevive = true;
        }
        finally {
            if (!hasCompletedRevive) {
                this._isActionProcessing = false;
                this.setActionButtonInteractable(true);
            }
        }
    }

    /** 点击返回主页 */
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
        this.closeSelf();
        app.notification.emit(AppEventType.GAME_CONFIRM_FAILURE_EVENT);
        app.notification.emit(AppEventType.GAME_INIT_GAME);
    }

    // 暂停使用超时加时复活流程，保留供后续其他模式复用。
    //     /** 复活增加计时 */
    //     public async reviveAddTime() {
    //         if (this._isActionProcessing) {
    //             return;
    //         }
    // 
    //         this._isActionProcessing = true;
    //         this.setActionButtonInteractable(false);
    //         /** 加时复活流程是否已完成 */
    //         let hasCompletedRevive = false;
    //         try {
    //             /** 是否完整观看激励视频 */
    //             const isRewarded = await app.sdkMgr.playRewardedVideo(RewardedVideoAdPlacement.ADD_TIME);
    //             if (!isRewarded) {
    //                 return;
    //             }
    //             app.combatData.battleRemainTime += 30;
    //             /** 当前英雄控制器 */
    //             const heroController = app.combatData.heroData.node.getComponent(HeroController);
    //             heroController.startReviveInvincibility();
    //             app.combatData.gameOverReason = GameOverReason.NONE;
    //             app.combatData.resetGameOverWarningRequested = true;
    //             app.combatData.battlePauseSystem.resume(BattlePauseReason.GAME_OVER);
    //             app.audioMgr.resumeTargetBgm();
    //             app.combatData.addReviveCount();
    //             this.closeSelf();
    //             hasCompletedRevive = true;
    //         }
    //         finally {
    //             if (!hasCompletedRevive) {
    //                 this._isActionProcessing = false;
    //                 this.setActionButtonInteractable(true);
    //             }
    //         }
    //     }

    /** 设置结算操作按钮是否可点击 */
    private setActionButtonInteractable(interactable: boolean) {
        this.views['btn_1'].getChildByName('btn').getComponent(Button).interactable = interactable;
        this.views['btn_2'].getChildByName('btn').getComponent(Button).interactable = interactable;
        this.views['btn_3'].getChildByName('btn').getComponent(Button).interactable = interactable;
    }

    protected onDestroy() {
        super.onDestroy();
        if (this._shouldNotifyReviveWindowClosed) {
            app.notification.emit(AppEventType.HERO_REVIVE_WINDOW_CLOSED_EVENT);
        }
    }

    /** 刷新复活按钮显示状态 */
    private refreshReviveButtonState() {
        const gameOverReason = app.combatData.gameOverReason;
        /** 本局剩余复活次数 */
        const remainReviveCount = app.gameRulesConfig.maxReviveCount - app.combatData.reviveCount;
        /** 当前复活币库存 */
        const reviveCoinCount = app.userModel.reviveCoinCount;
        /** 是否优先使用复活币 */
        const hasReviveCoin = reviveCoinCount > 0;
        /** 有道具或剩余广告次数时允许复活 */
        const canRevive = !app.combatData.isEnemyRampage && (hasReviveCoin || remainReviveCount > 0);
        const isHeroDead = gameOverReason === GameOverReason.HERO_DEAD;
        // const isTimeOut = gameOverReason === GameOverReason.TIME_OUT;
        this.views['title2'].getComponent(Label).string = app.combatData.isEnemyRampage ? '挑战失败' : isHeroDead ? '是否复活？' : '时间耗尽';
        this.views['btn_1'].active = true;
        this.views['btn_2'].active = canRevive && isHeroDead;
        // 暂停显示超时加时复活按钮。
        // this.views['btn_3'].active = canRevive && isTimeOut;
        this.views['btn_3'].active = false;
        /** 是否显示无广告免费文本 */
        const isGmNoAdMode = app.sdkMgr.isGmNoAdMode;
        this.views['reviveText'].active = hasReviveCoin || !isGmNoAdMode;
        this.views['reviveFreeText'].active = !hasReviveCoin && isGmNoAdMode;
        this.views['revivePlayAd'].active = hasReviveCoin || !isGmNoAdMode;
        this.refreshReviveIcon(hasReviveCoin).catch(error => {
            console.error('[OverWindow] 复活币图标加载失败', error);
        });
        this.views['addTimeText'].active = !isGmNoAdMode;
        this.views['addTimeFreeText'].active = isGmNoAdMode;
        this.views['reviveText'].getComponent(Label).string = '复活';
        /** 剩余复活次数提示文本 */
        const reviveTipsText = hasReviveCoin
            ? `<b><outline color=#000000 width=2><color=#FFFFFF>（复活币:</color><color=#FF3131>${reviveCoinCount}</color><color=#FFFFFF>，本次消耗1枚）</color></outline></b>`
            : `<b><outline color=#000000 width=2><color=#FFFFFF>（剩余复活次数:</color><color=#FF3131>${remainReviveCount}</color><color=#FFFFFF>）</color></outline></b>`;
        this.views['reviveTips'].getComponent(RichText).string = reviveTipsText;
        this.views['addTimeReviveTips'].getComponent(RichText).string = reviveTipsText;
        this.views['addTimeText'].getComponent(Label).string = remainReviveCount > 1 ? `复活(${remainReviveCount})` : '复活';
        if (!hasReviveCoin && canRevive && isHeroDead) {
            app.sdkMgr.trackRewardedVideoAdPlacementShow(RewardedVideoAdPlacement.REVIVE);
            return;
        }
        // 暂停上报已停用的加时复活广告入口曝光。
        // if (canRevive && isTimeOut) {
        //     app.sdkMgr.trackRewardedVideoAdPlacementShow(RewardedVideoAdPlacement.ADD_TIME);
        // }
    }

    /** 按实际库存替换复活图标，异步结束时确认窗口仍有效 */
    private async refreshReviveIcon(hasReviveCoin: boolean) {
        /** 复活入口图像组件 */
        const sprite = this.views['revivePlayAd'].getComponent(Sprite);
        sprite.spriteFrame = this._reviveAdIcon;
        if (hasReviveCoin) {
            /** 复活币配置的通用物品图标路径 */
            const row = app.dataConfig.getTable<Record<string, { itemPath: string }>>('consumableData')[String(REVIVE_COIN_ITEM_ID)];
            /** 加载中的复活币图片 */
            const frame = await app.loadResMgr.loadAsset<SpriteFrame>(`${row.itemPath}/spriteFrame`, SpriteFrame, 'common');
            if (isValid(this.node, true) && app.userModel.reviveCoinCount > 0) sprite.spriteFrame = frame;
        }
    }

    /**更新持有金币*/
    public updateGold() {
        if (!this._goldText) {
            this._goldText = this.views['gold'].getChildByName('txt').getComponent(Label);
        }
        this._goldText.string = app.userModel.gold.toString();
    }

    /**更新通关时间*/
    public updateTime(time: number) {
        /** 通关耗时整秒数 */
        const clearSecond = Math.max(0, time | 0);
        const timeText = this.views['timeText'].getComponent(RichText);
        timeText.string = `<b><color=#ffffff>通关时间：</color><color=#ff0000>${clearSecond}秒</color></b>`;
    }

    /** 复活时清理可被秒杀的场上敌人 */
    private executeReviveCleanup() {
        /** 玩家复活中心世界坐标 */
        const reviveCenterWorldPosition = app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(app.combatData.heroData.node, new Vec3());
        /** 当前场上敌人列表 */
        const enemyRuntimeList = app.combatData.unitRegistrySystem.getUnitsByType(BattleUnitType.ENEMY);
        for (let i = 0; i < enemyRuntimeList.length; i++) {
            /** 当前敌人运行时 */
            const enemyRuntime = enemyRuntimeList[i];
            /** 当前敌人控制器 */
            const unitController = enemyRuntime.controller;
            if (!(unitController instanceof UnitController)) {
                throw new Error('[OverWindow] 敌人运行时控制器类型非法，无法执行复活清场');
            }
            if (unitController.unitData.canBeExecuted !== true) {
                continue;
            }
            /** 当前敌人世界坐标 */
            const enemyWorldPosition = app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(enemyRuntime.node, new Vec3());
            if (Vec3.distance(reviveCenterWorldPosition, enemyWorldPosition) > REVIVE_EXECUTE_RADIUS) {
                continue;
            }
            enemyRuntime.stats.currentHp = 0;
        }
    }

}
