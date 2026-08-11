import { _decorator } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';

const { ccclass } = _decorator;

/** 英雄选择窗口 */
@ccclass('heroWindow')
export class HeroWindow extends BaseWindow {
    constructor() {
        super();
        this.views['close'] = null;
    }

    public initUI(data?: any) {
        super.initUI(data);
        this.addListener();
    }

    /** 绑定窗口交互 */
    private addListener() {
        this.bindClickEvent(this.views["close"].getChildByName('btn'), this.onClickClose);
    }

    /** 关闭英雄选择窗口 */
    private onClickClose() {
        this.closeSelf();
    }
}