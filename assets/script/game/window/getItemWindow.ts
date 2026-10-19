import { _decorator, Animation, ParticleSystem2D } from 'cc';
import app from '../../app';
import { BaseWindow } from '../../framework/base/baseWindow';
import { ItemIcon, ItemIconData } from '../common/itemIcon';

/** 组件注册装饰器 */
const { ccclass } = _decorator;

/** 获得物品弹窗数据，商城可在窗口完全关闭后展示售罄反馈 */
export interface GetItemWindowData extends ItemIconData {
    /** 窗口实际销毁后执行的可选回调 */
    onClosed?: () => void;
}

/** 获得物品展示弹窗，复用通用物品图标数据 */
@ccclass('getItemWindow')
export class GetItemWindow extends BaseWindow {
    /** 当前弹窗关闭后的业务通知，签到等普通奖励可不传 */
    private _onClosed: (() => void) | undefined;

    constructor() {
        super();
        this.views['item'] = null;
        this.views['touch'] = null;
        this.views['startParticle'] = null;
    }

    public initUI(data: GetItemWindowData) {
        super.initUI(data);
        this.addListener(data);
    }

    /** 显示实际获得物品和数量，点击触摸层关闭弹窗 */
    private addListener(data: GetItemWindowData) {
        this._onClosed = data.onClosed;
        this.views['item'].getComponent(ItemIcon).initUI(data);
        this.bindClickEvent(this.views['touch'], this.closeSelf, true, 'close');
        this.node.getComponent(Animation).play();
        this.views['startParticle'].getComponent(ParticleSystem2D).resetSystem();
        app.audioMgr.playGetItemClip();
    }

    /** 关闭动画结束并销毁后通知调用方，不在点击时提前展示反馈 */
    protected onDestroy() {
        super.onDestroy();
        if (this._onClosed !== undefined) this._onClosed();
    }
}

