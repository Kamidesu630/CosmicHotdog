import { _decorator, EventTouch, isValid, Label, Node, Sprite, SpriteFrame, UITransform, Vec3 } from 'cc';
import app from '../../app';
import { BaseWindow } from '../../framework/base/baseWindow';

/** 组件注册装饰器 */
const { ccclass } = _decorator;
/** 支持按编号查询的物品配置表 */
const ITEM_TABLES = ['equipmentData', 'dropItemData', 'consumableData'];
/** 装备部位图标的资源编号顺序 */
const EQUIPMENT_TYPES = ['head', 'clothing', 'legs', 'weapon', 'necklace', 'amulet'];

/** 通用物品图标展示数据 */
export interface ItemIconData {
    /** 商店商品、确认和获得窗口显式使用对应角色的军主题图。 */
    shop?: boolean;
    /** 界面指定的展示品质，不传时使用物品配置 */
    grade?: number;
    /** 物品配置编号，零表示空槽 */
    itemId: number;
    /** 显示数量，不传时隐藏 */
    count?: number;
    /** 标签文本，不传时隐藏 */
    tagText?: string;
    /** 装备强化等级，不传时隐藏 */
    enhanceLevel?: number;
    /** 是否允许显示描述，非装备默认允许，装备不显示 */
    descriptionEnabled?: boolean;
    /** 可选专用定位节点，指定时直接使用其世界坐标，否则使用图标顶部中心 */
    descriptionAnchor?: Node;
}

/** 各物品配置表共用的展示字段 */
interface ItemIconRow {
    /** 物品名称 */
    name: string;
    /** 物品描述 */
    desc: string;
    /** 当前显示副本的图片路径 */
    itemPath: string;
    /** 商店专用图的来源，未指定沿用 common。 */
    bundle?: string;
    /** 品质，无品质的物品不显示品质底图 */
    grade?: number;
    /** 装备所属部位，其他物品不使用 */
    itemType?: string;
}

/** 通用物品展示组件，非装备点击显示描述，装备点击由所属界面负责 */
@ccclass('ItemIcon')
export class ItemIcon extends BaseWindow {
    /** 仅在城市结算创建金币实例时指定，数量刷新保留该外观。 */
    public cityGold = false;
    /** 同一物品在旧用途与商店间切换也要使图片请求失效。 */
    private _shop = false;
    /** 仅为本结算实例指定的说明底板。 */
    private _coinPanel: SpriteFrame = null;

    /** 金币说明挂点与独立金属底板。 */
    public setCityGoldTip(anchor: Node, panel: SpriteFrame) {
        this._descriptionAnchor = anchor;
        this._coinPanel = panel;
    }

    /** 当前允许展示说明的物品配置，空槽及禁用描述时为空 */
    private _descriptionRow: ItemIconRow = null;
    /** 图标固定尺寸组件 */
    private _itemTransform: UITransform;
    /** 可选描述锚点，空值时使用图标顶部中心 */
    private _descriptionAnchor: Node = null;
    /** 点击时复用的世界坐标向量 */
    private _descriptionPosition = new Vec3();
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
    /** 物品标签文本组件 */
    private _tagLabel: Label;
    /** 装备部位底图组件 */
    private _typeBackground: Sprite;
    /** 装备部位图标组件 */
    private _typeIcon: Sprite;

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
        this.views['type'] = null;
        this.views['tag'] = null;
    }

    /** 初始化固定组件并显示传入的物品 */
    public initUI(data: ItemIconData = { itemId: 0 }, cityGold = false) {
        if (this._coinPanel) {
            this._coinPanel = null;
            this._descriptionAnchor = null;
        }
        if (this.cityGold !== cityGold) this._itemId = 0;
        this.cityGold = cityGold && data.itemId === 501;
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
            this._tagLabel = this.views['tag'].getChildByName('bg').getChildByName('txt').getComponent(Label);
            this._typeBackground = this.views['type'].getChildByName('bg').getComponent(Sprite);
            this._typeIcon = this.views['type'].getChildByName('bg').getChildByName('icon').getComponent(Sprite);
            this._itemTransform = this.node.getComponent(UITransform);
            this.node.on(Node.EventType.TOUCH_END, this.showDescription, this);
            this.views['lock'].active = false;
            this.setSelected(false);
            this._initialized = true;
        }
        this.setData(data);
    }

    /** 更新物品展示；数量与等级变化不重新加载图片 */
    public setData(data: ItemIconData) {
        if (this._shop !== (data.shop === true)) {
            this.hideDescription();
            this._shop = data.shop === true;
            this._itemId = 0;
        }
        if (data.descriptionAnchor !== undefined) this._descriptionAnchor = data.descriptionAnchor;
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
            if (this._shop) {
                if (data.itemId === 20001 || data.itemId === 20002) {
                    row.itemPath = data.itemId === 20001 ? 'airborne_face' : 'marine_face';
                    row.bundle = 'lobbyArt';
                } else if (data.itemId === 20005) {
                    row.itemPath = 'citySettlement/reviveCoin';
                    row.bundle = 'battleCommon';
                } else if (data.itemId === 20008) {
                    row.desc = '使用后，本局获胜时基础通关金币翻倍。同种效果不叠加。';
                }
            }
            if (this.cityGold && data.itemId === 501) {
                row.name = '金币';
                row.itemPath = 'coin';
            }
            /** 当前装备对应的部位资源编号，零表示非装备 */
            const typeIndex = config.isEquipment ? EQUIPMENT_TYPES.indexOf(row.itemType) + 1 : 0;
            if (config.isEquipment && typeIndex === 0) throw new Error(`[ItemIcon] 装备部位配置非法: itemId=${data.itemId}, itemType=${row.itemType}`);
            if (this._itemId !== data.itemId || data.descriptionEnabled === false) this.hideDescription();
            this._descriptionRow = config.isEquipment || data.descriptionEnabled === false ? null : row;
            if (data.grade !== undefined) {
                if (!Number.isInteger(data.grade) || data.grade < 1 || data.grade > 5) throw new Error(`[ItemIcon] 展示品质非法: grade=${data.grade}`);
                row.grade = data.grade;
            }
            this.views['grade'].active = row.grade !== undefined;
            this.views['icon'].active = true;
            this.views['type'].active = config.isEquipment;
            this.views['level'].active = data.enhanceLevel !== undefined;
            this.views['count'].active = data.count !== undefined;
            this.views['countText'].active = true;
            this.views['tag'].active = data.tagText !== undefined;
            this._tagLabel.string = data.tagText === undefined ? '' : data.tagText;
            this._levelLabel.string = data.enhanceLevel === undefined ? '' : `Lv.${data.enhanceLevel}`;
            this._countLabel.string = data.count === undefined ? '' : `x${data.count}`;
            if (this._itemId !== data.itemId || this._grade !== (row.grade === undefined ? 0 : row.grade) || (!this._loading && this._iconSprite.spriteFrame === null)) {
                this._itemId = data.itemId;
                this._grade = row.grade === undefined ? 0 : row.grade;
                this._loading = true;
                this._gradeSprite.spriteFrame = null;
                this._iconSprite.spriteFrame = null;
                this._typeBackground.spriteFrame = null;
                this._typeIcon.spriteFrame = null;
                /** 本次图片刷新序号 */
                const version = ++this._version;
                this.refreshImages(row, version, typeIndex).catch((error) => {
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
        this.views['type'].active = false;
        this.views['tag'].active = false;
        this._tagLabel.string = '';
        this._gradeSprite.spriteFrame = null;
        this._iconSprite.spriteFrame = null;
        this._typeBackground.spriteFrame = null;
        this._typeIcon.spriteFrame = null;
        this._levelLabel.string = '';
        this._countLabel.string = '';
        this.setSelected(false);
    }

    /** 设置选中展示，不处理界面的选择业务 */
    public setSelected(selected: boolean) {
        this.views['scele'].active = selected;
    }

    /** 主动展示说明，点击时传入手势以保持再次点击收起的行为 */
    public showDescription(event?: EventTouch) {
        if (this._descriptionRow !== null) {
            if (this._descriptionAnchor === null) {
                this._descriptionPosition.set(0, this._itemTransform.height * (1 - this._itemTransform.anchorY), 0);
                this._itemTransform.convertToWorldSpaceAR(this._descriptionPosition, this._descriptionPosition);
            } else {
                Vec3.copy(this._descriptionPosition, this._descriptionAnchor.worldPosition);
            }
            app.uiMgr.showItemDesc({
                owner: this.node,
                worldPosition: this._descriptionPosition,
                name: this._descriptionRow.name,
                desc: this._descriptionRow.desc,
                coinPanel: this._coinPanel,
                event,
            }).catch(error => {
                console.error(`[ItemIcon] 物品描述展示失败: itemId=${this._itemId}`, error);
            });
        }
    }

    /** 仅隐藏已有气泡，不回收或销毁节点 */
    private hideDescription() {
        app.uiMgr.hideItemDesc(this.node);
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
    private async refreshImages(row: ItemIconRow, version: number, typeIndex: number) {
        /** 图标与可选品质图片，资源管理器会合并并发请求 */
        const frames = await Promise.all([
            app.loadResMgr.loadAsset<SpriteFrame>(`${row.itemPath}/spriteFrame`, SpriteFrame,
                this.cityGold && this._itemId === 501 ? 'lobbyArt' : row.bundle === undefined ? 'common' : row.bundle),
            row.grade === undefined ? Promise.resolve(null) :
                app.loadResMgr.loadAsset<SpriteFrame>(`icon/img_item_grade_${row.grade}/spriteFrame`, SpriteFrame, 'common'),
            typeIndex === 0 ? Promise.resolve(null) :
                app.loadResMgr.loadAsset<SpriteFrame>(`icon/bg_item_type_${row.grade}/spriteFrame`, SpriteFrame, 'common'),
            typeIndex === 0 ? Promise.resolve(null) :
                app.loadResMgr.loadAsset<SpriteFrame>(`icon/icon_item_type_${typeIndex}/spriteFrame`, SpriteFrame, 'common'),
        ]);
        if (version === this._version && isValid(this.node, true)) {
            this._loading = false;
            this._iconSprite.spriteFrame = frames[0];
            this._gradeSprite.spriteFrame = frames[1];
            this._typeBackground.spriteFrame = frames[2];
            this._typeIcon.spriteFrame = frames[3];
        }
    }
}
