import { _decorator, Color, isValid, Label, Node, RichText } from 'cc';
import type { ShopPresentation } from './equipPopWindow';
import { LobbyEquipmentSkin } from './equipPopWindow';
import { BaseWindow } from '../../framework/base/baseWindow';
import { ItemIcon } from '../common/itemIcon';

/** 组件注册装饰器 */
const { ccclass } = _decorator;

/** 物品购买或使用确认弹窗初始化数据 */
export interface ItemPopWindowData {
    /** 仅购买确认携带，背包使用仍显示原样。 */
    shop?: ShopPresentation;
    /** 待确认物品编号 */
    itemId: number;
    /** 待确认物品名称 */
    name: string;
    /** 本次购买或使用数量 */
    quantity: number;
    /** 自定义标题，未传入时展示购买确认 */
    title?: string;
    /** 仅背包使用消耗品时，入场后自动显示物品说明标签 */
    autoShowDescription?: boolean;
    /** 确认后执行购买或使用，取消时不执行 */
    onConfirm: () => void;
}

/** 物品购买或使用确认弹窗 */
@ccclass('itemPopWindow')
export class ItemPopWindow extends BaseWindow {
    /** 当前物品确认数据 */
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
        this.views['titleTxt'].getComponent(Label).string = data.title === undefined ? '确认购买' : data.title;
        // 招财猫的局中说明也沿用商店对基础通关金币的准确描述。
        this.views['item'].getComponent(ItemIcon).initUI({ itemId: data.itemId, descriptionEnabled: true, shop: !!data.shop || data.itemId === 20008 });
        if (data.shop) this.decorate(data.shop.skin, data.shop);
        this.views['content'].getComponent(RichText).string = `<b><outline color=#000000 width=2><color=#FFFFFF>${data.name}</color><color=#FFC200>x${data.quantity}</color></outline></b>`;
        this.bindClickEvent(this.views['close'].getChildByName('btn'), this.onClickCancel, true, 'close');
        this.bindClickEvent(this.views['touch'], this.onClickCancel, true, 'close');
        this.bindClickEvent(this.views['btn_1'], this.onClickCancel, true);
        this.bindClickEvent(this.views['btn_2'], this.onClickConfirm, true);
    }

    /** 局中道具的说明在入场后自动展开，先准备说明锚点与底板。 */
    public async showPopUpAnimation() {
        if (!this._data.shop) {
            this.node.setScale(0, 0, 0);
            /** 仅加载使用确认所需图素。 */
            const skin = new LobbyEquipmentSkin();
            try {
                await skin.load(['panel', 'title', 'btn_gold', 'btn_dark']);
            } catch (error) {
                console.error('[ItemPopWindow] 使用确认图加载失败', error);
                if (isValid(this.node, true) && !this.isClosing) this.closeImmediately();
                return;
            }
            if (!isValid(this.node, true) || this.isClosing || this._handled) return;
            this.decorate(skin);
        }
        super.showPopUpAnimation();
    }

    /** 两种弹窗共享框体，仅购买展示真实价格。 */
    private decorate(skin: LobbyEquipmentSkin, shop?: ShopPresentation) {
        this.node.getChildByName('bg_2').active = false;
        skin.background(this.node, 546);
        /** 标题与九宫格底板独立 */
        const title = this.views.titleTxt.getComponent(Label);
        title.node.parent.setPosition(0, 255);
        title.fontSize = 34;
        title.color = new Color(255, 219, 101);
        skin.image(title.node.parent, 'title', 420, 100);
        this.views.item.setPosition(0, 108);
        this.views.content.setPosition(0, -10);
        this.views.btn_1.setPosition(-120, -183);
        this.views.btn_2.setPosition(120, -183);
        if (shop) {
            skin.purchase(this.node, shop.price, -82, this.views.btn_1, this.views.btn_2);
        } else {
            skin.button(this.views.btn_1, 'btn_dark');
            skin.button(this.views.btn_2, 'btn_gold');
            this.views.btn_1.getComponentInChildren(Label).string = '取消';
            this.views.btn_2.getComponentInChildren(Label).string = '确认使用';
        }
        /** 说明锚点 */
        const anchor = new Node('shopDescription');
        anchor.layer = this.node.layer;
        this.node.addChild(anchor);
        anchor.setPosition(0, 310);
        this.views.item.getComponent(ItemIcon).setCityGoldTip(anchor, skin.frame('panel'));
    }

    /** 仅背包消耗品使用确认，在入场完成后自动展示说明标签 */
    public notifyWindowShowFinished() {
        super.notifyWindowShowFinished();
        if (!this._handled && this._data.autoShowDescription === true) {
            this.views['item'].getComponent(ItemIcon).showDescription();
        }
    }

    /** 确认一次后关闭弹窗并执行物品操作 */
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

