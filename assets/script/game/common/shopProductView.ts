import { _decorator, Label, Node } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import { ItemIcon } from './itemIcon';

/** 组件注册装饰器 */
const { ccclass } = _decorator;

/** 克隆商品独立注册节点，避免重名节点及逐层查找 */
@ccclass('ShopProductView')
export class ShopProductView extends BaseWindow {
    /** 配置槽位编号 */
    public slotId = 0;
    /** 标准物品图标 */
    public item: ItemIcon;
    /** 商品名称 */
    public nameText: Label;
    /** 商品数量 */
    public quantity: Label;
    /** 金币价格 */
    public price: Label;
    /** 剩余限购次数 */
    public restriction: Label;
    /** 售罄遮罩 */
    public soldOut: Node;
    /** 原金币图标 */
    public goldIcon: Node;
    /** 广告恢复购买图标，与预制体一起加载 */
    public refreshIcon: Node;

    constructor() {
        super();
        this.views['item'] = null;
        this.views['shopProductName'] = null;
        this.views['shopProductQuantity'] = null;
        this.views['shopProductPrice'] = null;
        this.views['shopProductRestriction'] = null;
        this.views['soldOut'] = null;
        this.views['shopGoldIcon'] = null;
        this.views['shopRefreshIcon'] = null;
    }

    public initUI(data?: unknown) {
        super.initUI(data);
        this.addListener();
    }

    /** 初始化时缓存固定组件，商品刷新时复用 */
    private addListener() {
        this.item = this.views['item'].getComponent(ItemIcon);
        this.nameText = this.views['shopProductName'].getComponent(Label);
        this.quantity = this.views['shopProductQuantity'].getComponent(Label);
        this.price = this.views['shopProductPrice'].getComponent(Label);
        this.restriction = this.views['shopProductRestriction'].getComponent(Label);
        this.soldOut = this.views['soldOut'];
        this.goldIcon = this.views['shopGoldIcon'];
        this.refreshIcon = this.views['shopRefreshIcon'];
        this.item.initUI({ itemId: 0 });
    }
}


