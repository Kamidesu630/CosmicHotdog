import { _decorator, Button, Label, RichText, Vec3 } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { GameOverReason } from '../../model/combatData';
import { BattleUnitType } from '../battle/systems/unitRegistrySystem';
import { HeroController } from '../entity/hero/heroController';
import { UnitController } from '../entity/unit/unitController';
import { BattlePauseReason } from '../battle/systems/battlePauseSystem';
import { RewardedVideoAdPlacement } from '../../framework/manager/sdkMgr';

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
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
        this.refreshReviveButtonState();
        this.updateTime(app.commonModel.battleElapsedSecond);
    }

    public addListener() {
        // this.bindClickEvent(this.views['btn_1'].getChildByName('btn'), this.retryGame);
        this.bindClickEvent(this.views['btn_2'].getChildByName('btn'), this.reviveHero);
        this.bindClickEvent(this.views['btn_3'].getChildByName('btn'), this.reviveAddTime);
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

        this._isActionProcessing = true;
        this.setActionButtonInteractable(false);
        /** 复活流程是否已完成 */
        let hasCompletedRevive = false;
        try {
            /** 是否完整观看激励视频 */
            const isRewarded = await app.sdkMgr.playRewardedVideo(RewardedVideoAdPlacement.REVIVE);
            if (!isRewarded) {
                return;
            }
            const heroController = app.combatData.heroData.node.getComponent(HeroController);
            if (!(heroController instanceof HeroController)) {
                throw new Error('[OverWindow] 当前英雄控制器不存在，无法执行复活传送');
            }
            /** 玩家死亡世界坐标 */
            const heroDeathWorldPosition = app.combatData.heroDeathWorldPosition;
            heroController.heroMoveScript.teleportToWorldPosition(heroDeathWorldPosition);
            heroController.reviveWithInvincible();
            this.executeReviveCleanup();
            app.combatData.gameOverReason = GameOverReason.NONE;
            app.combatData.resetGameOverWarningRequested = true;
            app.combatData.battlePauseSystem.resume(BattlePauseReason.GAME_OVER);
            app.audioMgr.resumeTargetBgm();
            app.combatData.addReviveCount();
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

    /** 复活增加计时 */
    public async reviveAddTime() {
        if (this._isActionProcessing) {
            return;
        }

        this._isActionProcessing = true;
        this.setActionButtonInteractable(false);
        /** 加时复活流程是否已完成 */
        let hasCompletedRevive = false;
        try {
            /** 是否完整观看激励视频 */
            const isRewarded = await app.sdkMgr.playRewardedVideo(RewardedVideoAdPlacement.ADD_TIME);
            if (!isRewarded) {
                return;
            }
            app.combatData.battleRemainTime += 30;
            /** 当前英雄控制器 */
            const heroController = app.combatData.heroData.node.getComponent(HeroController);
            heroController.startReviveInvincibility();
            app.combatData.gameOverReason = GameOverReason.NONE;
            app.combatData.resetGameOverWarningRequested = true;
            app.combatData.battlePauseSystem.resume(BattlePauseReason.GAME_OVER);
            app.audioMgr.resumeTargetBgm();
            app.combatData.addReviveCount();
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
        /** 是否仍可复活 */
        const canRevive = remainReviveCount > 0;
        const isHeroDead = gameOverReason === GameOverReason.HERO_DEAD;
        const isTimeOut = gameOverReason === GameOverReason.TIME_OUT;
        this.views['title2'].getComponent(Label).string = isHeroDead ? '是否复活？' : '时间耗尽';
        this.views['btn_1'].active = true;
        this.views['btn_2'].active = canRevive && isHeroDead;
        this.views['btn_3'].active = canRevive && isTimeOut;
        /** 是否显示无广告免费文本 */
        const isGmNoAdMode = app.sdkMgr.isGmNoAdMode;
        this.views['reviveText'].active = !isGmNoAdMode;
        this.views['reviveFreeText'].active = isGmNoAdMode;
        this.views['addTimeText'].active = !isGmNoAdMode;
        this.views['addTimeFreeText'].active = isGmNoAdMode;
        this.views['reviveText'].getComponent(Label).string = '复活';
        /** 剩余复活次数提示文本 */
        const reviveTipsText = `<b><outline color=#000000 width=2><color=#FFFFFF>（剩余复活次数:</color><color=#FF3131>${remainReviveCount}</color><color=#FFFFFF>）</color></outline></b>`;
        this.views['reviveTips'].getComponent(RichText).string = reviveTipsText;
        this.views['addTimeReviveTips'].getComponent(RichText).string = reviveTipsText;
        this.views['addTimeText'].getComponent(Label).string = remainReviveCount > 1 ? `复活(${remainReviveCount})` : '复活';
        if (canRevive && isHeroDead) {
            app.sdkMgr.trackRewardedVideoAdPlacementShow(RewardedVideoAdPlacement.REVIVE);
            return;
        }
        if (canRevive && isTimeOut) {
            app.sdkMgr.trackRewardedVideoAdPlacementShow(RewardedVideoAdPlacement.ADD_TIME);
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

    /** 查找距离死亡点最近的复活点 */
    // private findNearestRespawnWorldPosition() {
    //     /** 复活点世界坐标列表 */
    //     const respawnWorldPositionList = app.combatData.respawnWorldPositionList;
    //     if (respawnWorldPositionList.length <= 0) {
    //         throw new Error('[OverWindow] 当前关卡没有可用复活点');
    //     }

    //     /** 玩家死亡世界坐标 */
    //     const heroDeathWorldPosition = app.combatData.heroDeathWorldPosition;
    //     /** 最近复活点 */
    //     let nearestRespawnWorldPosition = respawnWorldPositionList[0];
    //     /** 最近距离平方 */
    //     let nearestDistanceSq = Vec3.squaredDistance(heroDeathWorldPosition, nearestRespawnWorldPosition);
    //     for (let i = 1; i < respawnWorldPositionList.length; i++) {
    //         /** 当前复活点世界坐标 */
    //         const currentRespawnWorldPosition = respawnWorldPositionList[i];
    //         /** 当前距离平方 */
    //         const currentDistanceSq = Vec3.squaredDistance(heroDeathWorldPosition, currentRespawnWorldPosition);
    //         if (currentDistanceSq >= nearestDistanceSq) {
    //             continue;
    //         }
    //         nearestDistanceSq = currentDistanceSq;
    //         nearestRespawnWorldPosition = currentRespawnWorldPosition;
    //     }
    //     return nearestRespawnWorldPosition;
    // }
}
