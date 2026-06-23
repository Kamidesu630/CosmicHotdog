import { _decorator, instantiate, Label, Node, RichText, Sprite } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';

const { ccclass } = _decorator;

@ccclass('shopUpgradeWindow')
export class ShopUpgradeWindow extends BaseWindow {
    /**缓存金币文本组件*/
    private _goldText: Label = null;
    constructor() {
        super();
        this.views['home'] = null;
        this.views['gold'] = null;
        this.views['content'] = null;
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }

    public addListener() {
        this.bindClickEvent(this.views["home"].getChildByName('btn'),this.onClickHome);
    }

    /**更新持有金币*/
    public updateGold() {
        if (!this._goldText) {
            this._goldText = this.views['gold'].getChildByName('txt').getComponent(Label);
        }
        this._goldText.string = app.userModel.gold.toString();
    }

    /**返回界面*/
    public onClickHome() {
        this.closeSelf();
    }

    /**克隆购买列表节点*/
    public clonePurchaseListNode() {
        const node = this.views['content'].getChildByName('stats');
        const newNode = instantiate(node);
        this.initAttributeBar(newNode);
    }

    /**初始化属性栏*/
    public initAttributeBar(node:Node) {
        const icon = node.getChildByName('icon').getComponent(Sprite);
        const txt = node.getChildByName('txt_1').getComponent(RichText);
        const gold = node.getChildByName('btn').getChildByName('txr_1').getComponent(Label);
    }
}
