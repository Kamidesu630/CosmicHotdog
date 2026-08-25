import { _decorator, Camera, Color, Component, instantiate, Label, Node, Prefab, ProgressBar, tween, UIOpacity, UITransform, Vec3 } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
const { ccclass, property } = _decorator;

/** GM 窗口初始化参数 */
interface ContentInfoData {
    title: string;
    content: string;
}

@ccclass('TipsPopUpWindow')
export class TipsPopUpWindow extends BaseWindow {
    constructor(){
        super();
        this.views['content'] = null;
        this.views['close'] = null;
        this.views['btn_1'] = null;
        this.views['btn_2'] = null;
        this.views['titleTxt'] = null;
    }

    public initUI(data?: ContentInfoData) {
        super.initUI();
        this.addListener(data);
    }
    
    public addListener(data?:ContentInfoData){
        this.initWindow(data);
        this.bindClickEvent(this.views['close'], this.onClickClose,true);
        this.bindClickEvent(this.views['btn_1'], this.onClickCancel,true);
        this.bindClickEvent(this.views['btn_2'], this.onClickConfirm,true);
    }

    /**初始化窗口*/
    public initWindow(data?: ContentInfoData) {
        this.views['titleTxt'].getComponent(Label).string = data?.title || '';
        this.views['content'].getComponent(Label).string = data?.content || '';
    }

    /**点击确认*/
    private onClickConfirm() {
        
    }
    /**点击取消*/
    private onClickCancel() {
        
    }

    /** 点击关闭窗口 */
    private onClickClose() {
        this.closeSelf();
    }


}
