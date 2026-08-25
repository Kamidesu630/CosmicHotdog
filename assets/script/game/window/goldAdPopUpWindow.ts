import { _decorator, Label } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
const { ccclass } = _decorator;

@ccclass('GoldAdPopUpWindow')
export class GoldAdPopUpWindow extends BaseWindow {
    /**基础金币数*/
    private baseGold:number = 100;

    constructor(){
        super();
        this.views['btn_1'] = null;
        this.views['btn_2'] = null;
        this.views['close'] = null;
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }
    
    /** 初始化弹窗并绑定交互 */
    private addListener() {
        this.bindClickEvent(this.views['btn_1'], this.tripleReward,true);
        this.bindClickEvent(this.views['btn_2'], this.shareReward,true);
        this.bindClickEvent(this.views['close'].getChildByName('btn'), this.closeWindow,true);
    }

    /** 点击分享获得奖励 */
    private shareReward() {
    }

    /** 点击看广告三倍奖励 */
    private tripleReward() {
    }

    /** 关闭弹窗 */
    public closeWindow() {
        this.closeSelf();
    }


}
