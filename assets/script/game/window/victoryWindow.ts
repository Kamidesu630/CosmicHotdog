import { _decorator, instantiate, Label, Node, RichText, tween, UIOpacity, UITransform, Vec3, v3, ParticleSystem2D } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
const { ccclass } = _decorator;

@ccclass('victoryWindow')
export class VictoryWindow extends BaseWindow {
    constructor(){
        super();
        this.views['btn_1'] = null;
        this.views['btn_2'] = null;
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }
    
    public addListener(){
        this.bindClickEvent(this.views['btn_1'].getChildByName('btn'), this.nextLevel);
        this.bindClickEvent(this.views['btn_2'].getChildByName('btn'), this.doubleReward);
        this.bindClickEvent(this.views['home'].getChildByName('btn'), this.onClickHome);
    }

    // 触发下一关关卡
    private nextLevel(){
    }

    // 双倍奖励
    private doubleReward(){
    }

    /** 点击返回主页 */
    public onClickHome() {
        this.closeSelf();
        app.uiMgr.showResidenWindow(AppEventType.GAME_INIT_GAME);
    }

}

