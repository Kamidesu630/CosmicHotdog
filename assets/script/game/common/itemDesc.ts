import { _decorator, Label, RichText, Sprite, SpriteFrame, UITransform } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';

/** 组件注册装饰器 */
const { ccclass } = _decorator;

/** 物品描述展示数据 */
export interface ItemDescData {
    /** 物品名称 */
    name: string;
    /** 物品描述 */
    desc: string;
    /** 城市金币说明专用底板。 */
    coinPanel?: SpriteFrame;
}

/** 公共物品描述框，直接复用已有节点并按内容增高 */
@ccclass('itemDesc')
export class ItemDesc extends BaseWindow {
    /** 固定组件是否已经初始化 */
    private _initialized = false;
    /** 共享节点切回普通物品时还原最初的背景帧。 */
    private _originalFrame: SpriteFrame = null;
    /** 背景尺寸组件 */
    private _background: UITransform;
    /** 物品名称文本 */
    private _nameLabel: Label;
    /** 描述内容文本 */
    private _content: RichText;
    /** 描述内容尺寸 */
    private _contentTransform: UITransform;
    /** 名称在单行描述时的原始纵坐标 */
    private _baseNameY = 0;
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

    /** 固定组件只初始化一次，复用时更新物品文本 */
    private addListener(data: ItemDescData) {
        if (!this._initialized) {
            this._background = this.node.getComponent(UITransform);
            this._nameLabel = this.views['itemDescName'].getComponent(Label);
            this._content = this.views['itemDescContent'].getComponent(RichText);
            this._contentTransform = this.views['itemDescContent'].getComponent(UITransform);
            this._baseNameY = this.views['itemDescName'].position.y;
            this._baseHeight = this._background.height;
            this._baseContentHeight = this._contentTransform.height;
            this._initialized = true;
        }
        if (data.coinPanel || this._originalFrame) {
            /** 仅城市结算请求临时换帧，不修改原图。 */
            const bg = this.node.getComponent(Sprite);
            if (!this._originalFrame) this._originalFrame = bg.spriteFrame;
            bg.spriteFrame = data.coinPanel ? data.coinPanel : this._originalFrame;
        }
        this._nameLabel.string = data.name;
        this._content.string = `<color=${data.coinPanel ? "#DCECF8" : "#1D0D27"}><b>${data.desc.replace(/\d+(?:\.\d+)?%?/g, '<color=#CA5100>$&</color>')}</b></color>`;
        this.hide();
    }

    /** 只负责文本布局及显示，位置和交互由 UI 管理器统一处理 */
    public show() {
        this.node.setScale(1, 1, 1);
        this.node.active = true;
        /** 按实际排版高度计算新增行数，排除字体基线产生的小数偏差 */
        const extraLines = Math.max(0, Math.round((this._contentTransform.height - this._baseContentHeight) / this._content.lineHeight));
        /** 每增加一行，背景和名称位置使用同一个高度增量 */
        const extraHeight = extraLines * this._content.lineHeight;
        this._background.height = this._baseHeight + extraHeight;
        /** 名称保留预制体横向位置，只按正文新增行数上移 */
        const nameNode = this.views['itemDescName'];
        nameNode.setPosition(nameNode.position.x, this._baseNameY + extraHeight, nameNode.position.z);
    }

    /** 隐藏共用描述节点，保留供下一物品复用 */
    public hide() {
        this.node.active = false;
    }
}
