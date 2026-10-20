import { _decorator, Animation, instantiate, Layout, ParticleSystem2D } from 'cc';
import app from '../../app';
import { BaseWindow } from '../../framework/base/baseWindow';
import { ItemIcon, ItemIconData } from '../common/itemIcon';

/** 组件注册装饰器 */
const { ccclass } = _decorator;

/** 获得物品弹窗数据，商城可在窗口完全关闭后展示售罄反馈 */
export interface GetItemWindowData {
    /** 本次实际获得的全部物品及各自数量 */
    items: ItemIconData[];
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
        this.views['layout'] = null;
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
        /** 物品展示布局 */
        const layout = this.views['layout'];
        /** 标准物品图标模板 */
        const template = layout.getChildByName('item_1');
        for (let index = 0; index < data.items.length; index++) {
            /** 当前奖励图标，首项直接使用模板，其余按条目克隆 */
            const item = index === 0 ? template : instantiate(template);
            if (index > 0) layout.addChild(item);
            item.getComponent(ItemIcon).initUI(data.items[index]);
        }
        layout.getComponent(Layout).updateLayout();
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

