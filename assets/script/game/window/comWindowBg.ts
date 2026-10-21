import { _decorator, Label } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';

const { ccclass } = _decorator;

/** 通用弹窗背景初始化参数 */
interface ComWindowBgInitData {
    /** 弹窗标题，明确传空表示使用不含标题节点的背景 */
    title: string | null;
    /** 关闭弹窗回调 */
    closeCallback: () => void;
}

@ccclass('ComWindowBg')
export class ComWindowBg extends BaseWindow {
    /** 关闭弹窗回调 */
    private _closeCallback: () => void = null;

    constructor() {
        super();
        this.views['titleTxt'] = null;
        this.views['close'] = null;
        this.views['touch'] = null;
    }

    public initUI(data: ComWindowBgInitData) {
        super.initUI();
        this.addListener(data);
    }

    private addListener(data: ComWindowBgInitData) {
        if (data.title !== null) this.views['titleTxt'].getComponent(Label).string = data.title;
        this._closeCallback = data.closeCallback;
        this.bindClickEvent(this.views['close'].getChildByName('btn'), this.onClickClose, true, 'close');
        this.bindClickEvent(this.views['touch'], this.onClickClose, true, 'close');
    }

    /** 点击关闭窗口 */
    private onClickClose() {
        this._closeCallback();
    }
}
