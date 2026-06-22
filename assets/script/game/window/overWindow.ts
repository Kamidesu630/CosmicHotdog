import { _decorator, Label, RichText } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';

const { ccclass } = _decorator;

@ccclass('overWindow')
export class OverWindow extends BaseWindow {

    constructor() {
        super();
        this.views['btn_1'] = null;
        this.views['btn_2'] = null;
        this.views['home'] = null;
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }

    public addListener() {
        this.bindClickEvent(this.views['btn_1'].getChildByName('btn'), this.retryGame);
        this.bindClickEvent(this.views['btn_2'].getChildByName('btn'), this.reviveHero);
        this.bindClickEvent(this.views['home'].getChildByName('btn'), this.onClickHome);
    }

    // 重试游戏
    private retryGame() {
    }

    // 复活角色
    private reviveHero() {
    }

    /** 点击返回主页 */
    public onClickHome() {
        this.closeSelf();
        app.uiMgr.showResidenWindow(AppEventType.GAME_INIT_GAME);
    }

}



