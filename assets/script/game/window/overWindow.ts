import { _decorator, Button, Color, isValid, Label, Node, RichText, Sprite, SpriteFrame, UITransform, Vec3 } from 'cc';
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
        this.views['revivePlayAd'] = null;
    }

    public initUI(data?: any) {
        super.initUI(data);
        this.addListener();
        if (app.combatData.mapId > 0 || app.combatData.isEndlessMode) {
            this.uiReady = this.showCityRevive().catch(error => {
                console.error('[OverWindow] 复活面板加载失败', error);
                if (!isValid(this.node, true) || this.isClosing) return false;
                this.views['btn_1'].parent.active = true;
                this.views['title2'].active = true;
                return true;
            });
        }
    }

    private addListener() {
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

    /** 在原复活窗口内换装，按钮、广告图标和点击事件仍由原节点负责。 */
    private async showCityRevive() {
        /** 弹窗始终位于战场遮罩之上，素材加载期间不露旧按钮。 */
        const layout = this.views['btn_1'].parent;
        const title = this.views['title2'];
        layout.active = title.active = false;
        /** 两个按钮底板和独立徽章。 */
        const [panel, dark, gold, badge, coin] = await Promise.all([
            app.loadResMgr.loadAsset<SpriteFrame>('panel/spriteFrame', SpriteFrame, 'lobbyArt'),
            app.loadResMgr.loadAsset<SpriteFrame>('btn_dark/spriteFrame', SpriteFrame, 'lobbyArt'),
            app.loadResMgr.loadAsset<SpriteFrame>('btn_gold/spriteFrame', SpriteFrame, 'lobbyArt'),
            app.loadResMgr.loadAsset<SpriteFrame>('citySettlement/evacLoss/spriteFrame', SpriteFrame, 'battleCommon'),
            this.views['reviveText'].getChildByName('icon').active ?
                app.loadResMgr.loadAsset<SpriteFrame>('citySettlement/reviveCoin/spriteFrame', SpriteFrame, 'battleCommon') : null,
        ]);
        if (!isValid(this.node, true) || this.isClosing) return false;
        /** 显示尺寸与触区独立，徽章等比，金属件按源图边距拉伸。 */
        const skin = (node: Node, frame: SpriteFrame, width: number, height: number) => {
            /** 当前底图。 */
            const sprite = node.getComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.type = frame.insetLeft ? Sprite.Type.SLICED : Sprite.Type.SIMPLE;
            sprite.spriteFrame = frame;
            sprite.color = Color.WHITE;
            node.getComponent(UITransform).setContentSize(width, height);
        };
        /** 复用未启用的装饰节点，不改共享预制体。 */
        const plate = this.node.getChildByName('bg_1');
        plate.getComponent(UITransform).setAnchorPoint(0.5, 0.5);
        plate.setPosition(0, 0);
        skin(plate, panel, 674, 610);
        plate.active = true;
        /** 独立徽章不参与标题及按钮排版。 */
        const emblem = new Node('evacLoss');
        emblem.layer = plate.layer;
        plate.addChild(emblem);
        emblem.addComponent(Sprite);
        emblem.setPosition(0, 189);
        skin(emblem, badge, 272, 170);
        /** 动态标题依照实际复活资格展示。 */
        const prompt = title.getComponent(Label);
        prompt.fontSize = 48;
        prompt.lineHeight = 60;
        prompt.outlineWidth = 3;
        if (!app.combatData.isEnemyRampage && app.combatData.gameOverReason === GameOverReason.HERO_DEAD) {
            prompt.string = this.views['btn_2'].active ? '是否复活？' : app.combatData.isEndlessMode ? '挑战结束' : '任务失败';
        }
        title.setPosition(0, 46);
        layout.setPosition(0, -102);
        /** 原按钮文字、独立广告或复活币图标。 */
        const back = this.views['btn_1'].getChildByPath('btn/bg');
        const revive = this.views['btn_2'].getChildByPath('btn/bg');
        skin(back, dark, 260, 76);
        skin(revive, gold, 266, 76);
        if (coin) skin(this.views['reviveText'].getChildByName('icon'), coin, 72, 72);
        back.getChildByName('txt').getComponent(Label).string = this.views['btn_2'].active ? '放弃复活'
            : app.combatData.isEndlessMode ? '查看结算' : '返回大厅';
        for (const text of [this.views['reviveText'], this.views['reviveFreeText']]) {
            /** 高对比按钮字。 */
            const label = text.getComponent(Label);
            label.color = new Color('#382005');
            label.outlineWidth = 0;
        }
        this.views['reviveTips'].setPosition(-170, -96);
        this.views['reviveTips'].getComponent(RichText).fontSize = 26;
        layout.active = title.active = true;
        return true;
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

        /** 道具和广告独立计次，无尽复活币每局只允许一次。 */
        const useReviveCoin = app.userModel.reviveCoinCount > 0
            && (!app.combatData.isEndlessMode || app.combatData.reviveCoinUseCount < 1);
        /** 无尽固定两次广告复活，主线沿用原配置。 */
        const maxAdRevives = app.combatData.isEndlessMode ? 2 : app.gameRulesConfig.maxReviveCount;
        if (app.combatData.isEnemyRampage || app.combatData.gameOverReason !== GameOverReason.HERO_DEAD ||
            (!useReviveCoin && app.combatData.reviveCount >= maxAdRevives)) {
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
            if (app.combatData.isEndlessMode) {
                if (useReviveCoin) app.combatData.addReviveCoinUseCount();
                app.battleSaveSystem.saveCurrentBattle();
            }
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
        if (app.combatData.isEndlessMode) return;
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
        const remainReviveCount = Math.max(0, (app.combatData.isEndlessMode ? 2 : app.gameRulesConfig.maxReviveCount) - app.combatData.reviveCount);
        /** 当前复活币库存 */
        const reviveCoinCount = app.userModel.reviveCoinCount;
        /** 是否优先使用复活币 */
        const hasReviveCoin = reviveCoinCount > 0
            && (!app.combatData.isEndlessMode || app.combatData.reviveCoinUseCount < 1);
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
        // 复活币图标与广告图标使用预制体固定节点，只切换显隐。
        this.views['reviveText'].getChildByName('icon').active = hasReviveCoin;
        this.views['revivePlayAd'].active = !hasReviveCoin && !isGmNoAdMode;
        this.views['addTimeText'].active = !isGmNoAdMode;
        this.views['addTimeFreeText'].active = isGmNoAdMode;
        this.views['reviveText'].getComponent(Label).string = '复活';
        /** 剩余复活次数提示文本 */
        const reviveTipsText = hasReviveCoin
            ? `<b><outline color=#000000 width=2><color=#FFFFFF>（复活币:</color><color=#FF3131>${reviveCoinCount}</color><color=#FFFFFF>，本次消耗1枚${app.combatData.isEndlessMode ? '，本局限1次' : ''}）</color></outline></b>`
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
