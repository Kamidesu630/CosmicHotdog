import { _decorator, isValid, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import app from '../../app';
import { BaseWindow } from '../../framework/base/baseWindow';
import { ItemDesc } from './itemDesc';

/** 组件注册装饰器 */
const { ccclass } = _decorator;
/** 支持按编号查询的物品配置表 */
const ITEM_TABLES = ['equipmentData', 'dropItemData', 'consumableData'];

/** 通用物品图标展示数据 */
export interface ItemIconData {
    /** 界面指定的展示品质，不传时使用物品配置 */
    grade?: number;
    /** 物品配置编号，零表示空槽 */
    itemId: number;
    /** 显示数量，不传时隐藏 */
    count?: number;
    /** 装备强化等级，不传时隐藏 */
    enhanceLevel?: number;
    /** 是否允许点击显示描述，默认允许，商店列表关闭 */
    descriptionEnabled?: boolean;
}

/** 各物品配置表共用的展示字段 */
interface ItemIconRow {
    /** 物品名称 */
    name: string;
    /** 物品描述 */
    desc: string;
    /** 物品图片路径，固定来自 common 分包 */
    itemPath: string;
    /** 品质，无品质的物品不显示品质底图 */
    grade?: number;
}

/** 通用物品展示组件，非装备点击显示描述，装备点击由所属界面负责 */
@ccclass('ItemIcon')
export class ItemIcon extends BaseWindow {
    /** 全局当前显示描述的图标，空值表示没有气泡 */
    private static _descriptionOwner: ItemIcon = null;
    /** 当前非装备物品配置，装备和空槽不显示气泡 */
    private _descriptionRow: ItemIconRow = null;
    /** 预制体上已绑定的共用物品描述组件 */
    private _description: ItemDesc;
    /** 是否已经缓存固定组件 */
    private _initialized = false;
    /** 当前展示的物品编号 */
    private _itemId = 0;
    /** 当前实际展示品质，零表示无品质底图 */
    private _grade = 0;
    /** 图片请求序号，防止复用或清空后被旧请求覆盖 */
    private _version = 0;
    /** 当前物品图片是否仍在加载 */
    private _loading = false;
    /** 品质底图组件 */
    private _gradeSprite: Sprite;
    /** 物品图标组件 */
    private _iconSprite: Sprite;
    /** 强化等级文本组件 */
    private _levelLabel: Label;
    /** 数量文本组件 */
    private _countLabel: Label;

    constructor() {
        super();
        this.views['grade'] = null;
        this.views['gradeImage'] = null;
        this.views['icon'] = null;
        this.views['iconImage'] = null;
        this.views['level'] = null;
        this.views['levelText'] = null;
        this.views['count'] = null;
        this.views['countText'] = null;
        this.views['lock'] = null;
        this.views['scele'] = null;
        this.views['itemDesc'] = null;
    }

    /** 初始化固定组件并显示传入的物品 */
    public initUI(data: ItemIconData = { itemId: 0 }) {
        super.initUI(data);
        this.addListener(data);
    }

    /** 缓存组件及初始化展示，重复初始化不会重复绑定事件 */
    private addListener(data: ItemIconData) {
        if (!this._initialized) {
            this._gradeSprite = this.views['gradeImage'].getComponent(Sprite);
            this._iconSprite = this.views['iconImage'].getComponent(Sprite);
            this._levelLabel = this.views['levelText'].getComponent(Label);
            this._countLabel = this.views['countText'].getComponent(Label);
            this._description = this.views['itemDesc'].getComponent(ItemDesc);
            this._description.node.active = false;
            this.node.on(Node.EventType.TOUCH_END, this.showDescription, this);
            this.views['lock'].active = false;
            this.setSelected(false);
            this._initialized = true;
        }
        this.setData(data);
    }

    /** 更新物品展示；数量与等级变化不重新加载图片 */
    public setData(data: ItemIconData) {
        if (!Number.isSafeInteger(data.itemId) || data.itemId < 0) {
            throw new Error(`[ItemIcon] 物品编号非法: itemId=${data.itemId}`);
        }
        if (data.itemId === 0) {
            this.showEmpty();
        } else {
            /** 配置及其所属物品类别 */
            const config = this.getRow(data.itemId);
            /** 当前物品的静态展示配置 */
            const row = { ...config.row };
            if (this._itemId !== data.itemId || data.descriptionEnabled === false) this.hideDescription();
            this._descriptionRow = config.isEquipment || data.descriptionEnabled === false ? null : row;
            if (data.grade !== undefined) {
                if (!Number.isInteger(data.grade) || data.grade < 1 || data.grade > 5) throw new Error(`[ItemIcon] 展示品质非法: grade=${data.grade}`);
                row.grade = data.grade;
            }
            this.views['grade'].active = row.grade !== undefined;
            this.views['icon'].active = true;
            this.views['level'].active = data.enhanceLevel !== undefined;
            this.views['count'].active = data.count !== undefined;
            this.views['countText'].active = true;
            this._levelLabel.string = data.enhanceLevel === undefined ? '' : `Lv.${data.enhanceLevel}`;
            this._countLabel.string = data.count === undefined ? '' : `x${data.count}`;
            if (this._itemId !== data.itemId || this._grade !== (row.grade === undefined ? 0 : row.grade) || (!this._loading && this._iconSprite.spriteFrame === null)) {
                this._itemId = data.itemId;
                this._grade = row.grade === undefined ? 0 : row.grade;
                this._loading = true;
                this._gradeSprite.spriteFrame = null;
                this._iconSprite.spriteFrame = null;
                /** 本次图片刷新序号 */
                const version = ++this._version;
                this.refreshImages(row, version).catch((error) => {
                    if (version === this._version) {
                        this._loading = false;
                    }
                    console.error(`[ItemIcon] 物品图片加载失败: itemId=${data.itemId}`, error);
                });
            }
        }
    }

    /** 清空展示并使尚未完成的图片请求失效 */
    public showEmpty() {
        this.hideDescription();
        this._descriptionRow = null;
        this._itemId = 0;
        this._grade = 0;
        this._loading = false;
        ++this._version;
        this.views['grade'].active = false;
        this.views['icon'].active = false;
        this.views['level'].active = false;
        this.views['count'].active = false;
        this._gradeSprite.spriteFrame = null;
        this._iconSprite.spriteFrame = null;
        this._levelLabel.string = '';
        this._countLabel.string = '';
        this.setSelected(false);
    }

    /** 设置选中展示，不处理界面的选择业务 */
    public setSelected(selected: boolean) {
        this.views['scele'].active = selected;
    }

    /** 点击当前展开物品时隐藏，点击其他非装备时切换描述 */
    private showDescription() {
        /** 本次点击前是否已经展开当前物品 */
        const wasShown = ItemIcon._descriptionOwner === this && this._description.node.active;
        if (ItemIcon._descriptionOwner !== null) {
            ItemIcon._descriptionOwner.hideDescription();
        }
        if (!wasShown && this._descriptionRow !== null) {
            this._description.initUI(this._descriptionRow);
            this._description.node.setPosition(0, this.node.getComponent(UITransform).height / 2, 0);
            this._description.show();
            ItemIcon._descriptionOwner = this;
        }
    }

    /** 仅隐藏已有气泡，不回收或销毁节点 */
    private hideDescription() {
        if (ItemIcon._descriptionOwner === this) {
            this._description.node.active = false;
            ItemIcon._descriptionOwner = null;
        }
    }

    /** 图标或所属界面隐藏时清理全局显示状态 */
    protected onDisable() {
        this.hideDescription();
    }

    /** 按物品编号读取装备、掉落物或消耗品配置，未知编号直接报错 */
    private getRow(itemId: number) {
        for (let i = 0; i < ITEM_TABLES.length; i++) {
            /** 当前表中的目标物品配置 */
            const row = app.dataConfig.getTable<Record<string, ItemIconRow>>(ITEM_TABLES[i])[String(itemId)];
            if (row !== undefined) {
                if (typeof row.itemPath !== 'string' || row.itemPath.trim().length === 0 ||
                    (row.grade !== undefined && (!Number.isInteger(row.grade) || row.grade < 1 || row.grade > 5))) {
                    throw new Error(`[ItemIcon] 物品展示配置非法: table=${ITEM_TABLES[i]}, itemId=${itemId}`);
                }
                return { row, isEquipment: i === 0 };
            }
        }
        throw new Error(`[ItemIcon] 物品配置不存在: itemId=${itemId}`);
    }

    /** 使用资源管理器共享缓存并行加载，跨帧销毁及过期请求只做必要判断 */
    private async refreshImages(row: ItemIconRow, version: number) {
        /** 图标与可选品质图片，资源管理器会合并并发请求 */
        const frames = await Promise.all([
            app.loadResMgr.loadAsset<SpriteFrame>(`${row.itemPath}/spriteFrame`, SpriteFrame, 'common'),
            row.grade === undefined ? Promise.resolve(null) :
                app.loadResMgr.loadAsset<SpriteFrame>(`item/img_item_grade_${row.grade}/spriteFrame`, SpriteFrame, 'common'),
        ]);
        if (version === this._version && isValid(this.node, true)) {
            this._loading = false;
            this._iconSprite.spriteFrame = frames[0];
            this._gradeSprite.spriteFrame = frames[1];
        }
    }
}
