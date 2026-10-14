import { _decorator, Label, RichText } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import { ItemIcon } from '../common/itemIcon';

/** 组件注册装饰器 */
const { ccclass } = _decorator;

/** 商品购买确认弹窗初始化数据 */
export interface ItemPopWindowData {
    /** 待购买物品编号 */
    itemId: number;
    /** 待购买物品名称 */
    name: string;
    /** 本次购买数量 */
    quantity: number;
    /** 确认后执行购买，取消时不执行 */
    onConfirm: () => void;
}

/** 商品购买确认弹窗 */
@ccclass('itemPopWindow')
export class ItemPopWindow extends BaseWindow {
    /** 当前购买确认数据 */
    private _data: ItemPopWindowData;
    /** 是否已确认或取消，避免关闭动画期间重复执行 */
    private _handled = false;

    constructor() {
        super();
        this.views['item'] = null;
        this.views['content'] = null;
        this.views['titleTxt'] = null;
        this.views['close'] = null;
        this.views['touch'] = null;
        this.views['btn_1'] = null;
        this.views['btn_2'] = null;
    }

    public initUI(data: ItemPopWindowData) {
        super.initUI(data);
        this.addListener(data);
    }

    /** 初始化物品展示并绑定确认、取消和关闭操作 */
    private addListener(data: ItemPopWindowData) {
        this._data = data;
        this.views['titleTxt'].getComponent(Label).string = '确认购买';
        this.views['item'].getComponent(ItemIcon).initUI({ itemId: data.itemId });
        this.views['content'].getComponent(RichText).string = `<b><outline color=#000000 width=2><color=#FFFFFF>${data.name}</color><color=#FFC200>x${data.quantity}</color></outline></b>`;
        this.bindClickEvent(this.views['close'].getChildByName('btn'), this.onClickCancel, true, 'close');
        this.bindClickEvent(this.views['touch'], this.onClickCancel, true, 'close');
        this.bindClickEvent(this.views['btn_1'], this.onClickCancel, true);
        this.bindClickEvent(this.views['btn_2'], this.onClickConfirm, true);
    }

    /** 确认一次后关闭弹窗并执行购买 */
    private onClickConfirm() {
        if (this._handled) return;
        this._handled = true;
        this.closeSelf();
        this._data.onConfirm();
    }

    /** 取消或关闭只退出弹窗，不扣费或发放物品 */
    private onClickCancel() {
        if (this._handled) return;
        this._handled = true;
        this.closeSelf();
    }
}

