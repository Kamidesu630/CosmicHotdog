import { _decorator, Label, RichText } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
const { ccclass } = _decorator;

@ccclass('victoryWindow')
export class VictoryWindow extends BaseWindow {
    /**缓存金币文本组件*/
    private _goldText: Label = null;
    constructor() {
        super();
        this.views['btn_1'] = null;
        this.views['btn_2'] = null;
        this.views['home'] = null;
        this.views['gold'] = null;
        this.views['timeText'] = null;
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
        this.updateTime(app.commonModel.battleElapsedSecond);
    }

    public addListener() {
        // this.bindClickEvent(this.views['btn_1'].getChildByName('btn'), this.nextLevel);
        // this.bindClickEvent(this.views['btn_2'].getChildByName('btn'), this.doubleReward);
        this.bindClickEvent(this.views['home'].getChildByName('btn'), this.onClickHome);
        // app.notification.on(AppEventType.GAME_UPDATE_GOLD, this.updateGold, this);
        // this.updateGold();
    }

    /** 触发下一关关卡 */
    private nextLevel() {
    }

    /** 双倍奖励 */
    private doubleReward() {
    }

    /** 点击返回主页 */
    public onClickHome() {
        /** 结算窗口挂在全局窗口层，需要先主动关闭，再返回主页 */
        this.closeSelf();
        app.notification.emit(AppEventType.GAME_INIT_GAME);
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
}
