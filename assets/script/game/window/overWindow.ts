import { _decorator, Label } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { GameOverReason } from '../../model/combatData';

const { ccclass } = _decorator;

@ccclass('overWindow')
export class OverWindow extends BaseWindow {
    /**缓存金币文本组件*/
    private _goldText: Label = null;

    constructor() {
        super();
        this.views['btn_1'] = null;
        this.views['btn_2'] = null;
        this.views['btn_3'] = null;
        this.views['home'] = null;
        this.views['gold'] = null;
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
        this.refreshReviveButtonState();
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
    private reviveHero() {
        app.combatData.heroData.stats.resetStats();
        app.combatData.gameOverReason = GameOverReason.NONE;
        app.combatData.resetGameOverWarningRequested = true;
        app.commonModel.gameStatus = true;
        this.closeSelf();
    }

    /** 点击返回主页 */
    public onClickHome() {
        this.closeSelf();
        app.notification.emit(AppEventType.GAME_INIT_GAME);
    }

    /** 复活增加计时 */
    public reviveAddTime() {
        app.combatData.battleRemainTime += 30;
        app.combatData.gameOverReason = GameOverReason.NONE;
        app.combatData.resetGameOverWarningRequested = true;
        app.commonModel.gameStatus = true;
        this.closeSelf();
    }

    /** 刷新复活按钮显示状态 */
    private refreshReviveButtonState() {
        const gameOverReason = app.combatData.gameOverReason;
        this.views['btn_2'].active = gameOverReason === GameOverReason.HERO_DEAD;
        this.views['btn_3'].active = gameOverReason === GameOverReason.TIME_OUT;
    }

    /**更新持有金币*/
    public updateGold() {
        if (!this._goldText) {
            this._goldText = this.views['gold'].getChildByName('txt').getComponent(Label);
        }
        this._goldText.string = app.userModel.gold.toString();
    }


}
