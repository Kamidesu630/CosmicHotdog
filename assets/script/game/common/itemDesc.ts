import { _decorator, EventTouch, Label, UITransform, Widget } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';

/** 组件注册装饰器 */
const { ccclass } = _decorator;

/** 物品描述展示数据 */
interface ItemDescData {
    /** 物品名称 */
    name: string;
    /** 物品描述 */
    desc: string;
}

/** 公共物品描述框，直接复用已有节点并按内容增高 */
@ccclass('itemDesc')
export class ItemDesc extends BaseWindow {
    /** 固定组件和触摸事件是否已经初始化 */
    private _initialized = false;
    /** 背景尺寸组件 */
    private _background: UITransform;
    /** 物品名称文本 */
    private _nameLabel: Label;
    /** 描述内容文本 */
    private _content: Label;
    /** 描述内容尺寸 */
    private _contentTransform: UITransform;
    /** 名称顶部对齐组件 */
    private _nameWidget: Widget;
    /** 预制体原始背景高度，对应一行描述 */
    private _baseHeight = 0;
    /** 预制体一行描述的原始内容高度 */
    private _baseContentHeight = 0;

    constructor() {
        super();
        this.views['itemDescName'] = null;
        this.views['itemDescContent'] = null;
    }

    public initUI(data: ItemDescData) {
        super.initUI(data);
        this.addListener(data);
    }

    /** 固定组件和事件只初始化一次，复用时更新物品文本 */
    private addListener(data: ItemDescData) {
        if (!this._initialized) {
            this._background = this.node.getComponent(UITransform);
            this._nameLabel = this.views['itemDescName'].getComponent(Label);
            this._content = this.views['itemDescContent'].getComponent(Label);
            this._contentTransform = this.views['itemDescContent'].getComponent(UITransform);
            this._nameWidget = this.views['itemDescName'].getComponent(Widget);
            this._baseHeight = this._background.height;
            this._baseContentHeight = this._contentTransform.height;
            this._initialized = true;
        }
        this._nameLabel.string = data.name;
        this._content.string = data.desc;
        this.hide();
    }

    /** 显示时同步实际换行高度，避免重复展开累加背景 */
    public show(event?: EventTouch) {
        if (app.uiMgr.showItemDesc(this, event)) {
            this.node.active = true;
            this._content.updateRenderData(true);
            this._background.height = this._baseHeight + Math.max(0, this._contentTransform.height - this._baseContentHeight);
            this._nameWidget.updateAlignment();
        }
    }

    /** 隐藏描述并释放公共 UI 捕获监听 */
    public hide() {
        app.uiMgr.releaseItemDesc(this);
        this.node.active = false;
    }

    // /** 所属窗口或物品隐藏时同步释放监听 */
    // protected onDisable() {
    //     app.uiMgr.releaseItemDesc(this);
    // }
}
