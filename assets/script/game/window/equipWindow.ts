import { _decorator, instantiate, isValid, Label, Layout, Node, Prefab, ScrollView, Sprite, SpriteFrame } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { EquipmentInstance } from '../../model/equipmentData';
const { ccclass } = _decorator;

/** 装备界面初始化参数 */
interface EquipWindowData {
    /** 初始浏览角色，不传时采用出战角色 */
    heroId?: number;
}

/** 单个装备项的固定组件缓存 */
interface EquipmentView {
    /** 装备项根节点 */
    node: Node;
    /** 品质容器 */
    grade: Node;
    /** 品质底图 */
    gradeSprite: Sprite;
    /** 图标容器 */
    icon: Node;
    /** 物品图标 */
    iconSprite: Sprite;
    /** 等级容器 */
    level: Node;
    /** 等级文本 */
    levelLabel: Label;
    /** 选中框 */
    selected: Node;
    /** 装备槽索引，仓库项为 -1 */
    slotIndex: number;
    /** 仓库索引，装备槽为 -1 */
    warehouseIndex: number;
    /** 图标异步刷新序号 */
    version: number;
    /** 当前显示的独立装备编号，零为空槽 */
    uid: number;
}

@ccclass('equipWindow')
export class EquipWindow extends BaseWindow {
    /** 当前浏览角色 */
    private _heroId = 0;
    /** 角色预览请求序号 */
    private _heroVersion = 0;
    /** 六个固定装备槽 */
    private _slots: EquipmentView[] = [];
    /** 仓库展示项复用池 */
    private _items: EquipmentView[] = [];
    /** 当前唯一选中项 */
    private _selected: EquipmentView = null;
    /** 仓库项模板 */
    private _itemTemplate: Node = null;
    /** 仓库内容容器 */
    private _content: Node = null;
    /** 品质图片缓存 */
    private _grades: SpriteFrame[] = [];
    /** 物品图片加载任务缓存 */
    private _icons: Map<number, Promise<SpriteFrame>> = new Map();
    /** 英雄头像节点索引 */
    private _heads: Map<number, Node> = new Map();
    /** 避免快速点击重复打开详情弹窗 */
    private _openingDetails = false;

    constructor(){
        super();
        this.views['close'] = null;
        this.views['left'] = null;
        this.views['right'] = null;
        this.views['heroSpine'] = null;
        this.views['heroHead'] = null;
        this.views['equipAll'] = null;
        this.views['combat'] = null;
        this.views['heal'] = null;
        this.views['attack'] = null;
        this.views['details'] = null;
        this.views['warehouse'] = null;
    }

    public initUI(data?: EquipWindowData) {
        super.initUI(data);
        this.addListener(data).catch((error) => console.error('[EquipWindow] 界面初始化失败', error));
    }

    /** 缓存节点、加载资源并绑定界面交互 */
    private async addListener(data?: EquipWindowData) {
        this._heroId = data !== undefined && data.heroId !== undefined ? data.heroId : app.userModel.useHeroId;
        this._content = this.views['warehouse'].getChildByName('view').getChildByName('content');
        this._itemTemplate = this._content.getChildByName('item');
        this._itemTemplate.active = false;
        this._content.getComponent(Layout).resizeMode = Layout.ResizeMode.CONTAINER;
        this.bindClickEvent(this.views['close'].getChildByName('btn'), this.onClickClose, true, 'close');
        await app.heroRuntimeData.ensureInitialized();
        /** 品质资源并行加载任务 */
        const gradeTasks: Promise<SpriteFrame>[] = [];
        for (let i = 1; i <= 5; i++) {
            gradeTasks.push(app.loadResMgr.loadAsset<SpriteFrame>(`item/img_item_grade_${i}/spriteFrame`, SpriteFrame, 'common'));
        }
        this._grades = await Promise.all(gradeTasks);
        if (!isValid(this.node, true)) {
            return;
        }
        for (let i = 0; i < 6; i++) {
            /** 固定装备槽，不修改预制体节点名称 */
            const node = this.views[i < 3 ? 'left' : 'right'].getChildByName(`equip_${i + 1}`);
            this._slots.push(this.createView(node, i));
        }
        await this.buildHeads();
        if (!isValid(this.node, true)) {
            return;
        }
        this.bindClickEvent(this.views['equipAll'].getChildByName('normal'), () => {
            this.selectView(null);
            app.userModel.equipment.equipAll(this._heroId);
        });
        this.bindClickEvent(this.views['details'].getChildByName('btn'), () => {
            app.uiMgr.showWindow(AppEventType.GAME_HERO_WINDOW, { heroId: this._heroId }).catch((error) => {
                console.error('[EquipWindow] 打开角色详情失败', error);
            });
            this.onClickClose();
        });
        app.notification.on(AppEventType.UPDATE_HERO_PROFILE_EVENT, this.refresh, this);
        this.selectHero(this._heroId);
        // 首次打开时列表已完成布局，立即定位顶部；后续装备刷新保留滚动位置。
        this.views['warehouse'].getComponent(ScrollView).scrollToTop(0);
    }

    /** 创建角色头像，复用角色选择界面的资源 */
    private async buildHeads() {
        /** 角色头像项预制体 */
        const prefab = await app.loadResMgr.loadAsset<Prefab>('prefab/heroHead', Prefab, 'common');
        if (!isValid(this.node, true)) {
            return;
        }
        this.views['heroHead'].destroyAllChildren();
        /** 按编号排序的角色列表 */
        const heroes = Array.from(app.heroRuntimeData.heroRuntimeMap.values()).sort((left, right) => left.heroId - right.heroId);
        await Promise.all(heroes.map(async (hero) => {
            /** 当前头像项 */
            const head = instantiate(prefab);
            this.views['heroHead'].addChild(head);
            this._heads.set(hero.heroId, head);
            this.bindClickEvent(head, () => this.selectHero(hero.heroId));
            /** 当前角色头像图片 */
            const frame = await app.loadResMgr.loadAsset<SpriteFrame>(`${hero.headPath}/spriteFrame`, SpriteFrame, hero.bundle);
            if (isValid(head, true)) {
                head.getChildByName('head').getComponent(Sprite).spriteFrame = frame;
            }
        }));
    }

    /** 切换浏览角色并刷新独立装备 */
    private selectHero(heroId: number) {
        this._heroId = heroId;
        this.selectView(null);
        for (const [id, head] of this._heads) {
            head.getChildByName('scele').active = id === heroId;
        }
        this.refresh();
        this.refreshPreview().catch((error) => console.error('[EquipWindow] 角色预览加载失败', error));
    }

    /** 刷新角色预览，过期异步请求不得覆盖新选择 */
    private async refreshPreview() {
        /** 本次预览请求序号 */
        const version = ++this._heroVersion;
        /** 当前角色配置 */
        const hero = app.heroRuntimeData.getHeroRuntime(this._heroId);
        /** 战斗角色预览预制体 */
        const prefab = await app.loadResMgr.loadAsset<Prefab>(hero.battlePreviewPath, Prefab, hero.bundle);
        if (version !== this._heroVersion || !isValid(this.node, true)) {
            return;
        }
        this.views['heroSpine'].destroyAllChildren();
        this.views['heroSpine'].addChild(instantiate(prefab));
    }

    /** 缓存固定组件并只绑定一次点击事件 */
    private createView(node: Node, slotIndex: number): EquipmentView {
        /** 当前装备项缓存 */
        const view: EquipmentView = {
            node,
            grade: node.getChildByName('grade'),
            gradeSprite: node.getChildByName('grade').getChildByName('img').getComponent(Sprite),
            icon: node.getChildByName('icon'),
            iconSprite: node.getChildByName('icon').getChildByName('img').getComponent(Sprite),
            level: node.getChildByName('level'),
            levelLabel: node.getChildByName('level').getChildByName('txt').getComponent(Label),
            selected: node.getChildByName('scele'),
            slotIndex,
            warehouseIndex: -1,
            version: 0,
            uid: 0,
        };
        view.selected.active = false;
        node.getChildByName('lock').active = false;
        this.bindClickEvent(node, () => this.onItemClick(view));
        return view;
    }

    /** 按事件刷新装备与仓库，仓库项只扩容并复用 */
    private refresh() {
        this.selectView(null);
        /** 当前角色装备槽 */
        const slots = app.userModel.equipment.getSlotInstances(this._heroId);
        for (let i = 0; i < slots.length; i++) {
            this.renderItem(this._slots[i], slots[i]);
        }
        /** 当前仓库列表 */
        const warehouse = app.userModel.equipment.getWarehouseInstances();
        for (let i = this._items.length; i < warehouse.length; i++) {
            /** 新增的仓库展示项 */
            const node = instantiate(this._itemTemplate);
            this._content.addChild(node);
            this._items.push(this.createView(node, -1));
        }
        for (let i = 0; i < this._items.length; i++) {
            /** 当前仓库项 */
            const view = this._items[i];
            view.node.active = i < warehouse.length;
            view.warehouseIndex = i;
            if (view.node.active) {
                this.renderItem(view, warehouse[i]);
            } else {
                ++view.version;
            }
        }
        this._content.getComponent(Layout).updateLayout();
        /** 角色基础属性与现有局外养成后的最终属性 */
        const attributes = app.heroDataSystem.getHeroPreviewAttributes(this._heroId);
        /** 直接评分最终角色属性，不重复汇总装备战力 */
        const combat = app.combatPowerWeightData.calculate(attributes.powerAttributes).totalPower;
        this.views['combat'].getChildByName('num').getComponent(Label).string = `${combat}`;
        this.views['heal'].getChildByName('num').getComponent(Label).string = `${attributes.health}`;
        this.views['attack'].getChildByName('num').getComponent(Label).string = `${attributes.attack}`;
        for (const [id, head] of this._heads) {
            head.getChildByName('stats').active = id === app.userModel.useHeroId;
        }
    }

    /** 按物品表刷新品质、等级和图标，空槽隐藏装备内容 */
    private renderItem(view: EquipmentView, item: EquipmentInstance | null) {
        /** 当前实例对应的静态装备编号 */
        const itemId = item === null ? 0 : item.itemId;
        view.uid = item === null ? 0 : item.uid;
        /** 本次图标请求序号 */
        const version = ++view.version;
        view.grade.active = itemId !== 0;
        view.icon.active = itemId !== 0;
        view.level.active = itemId !== 0;
        if (itemId !== 0) {
            /** 当前装备配置 */
            const row = app.userModel.equipment.getRow(itemId);
            view.gradeSprite.spriteFrame = this._grades[row.grade - 1];
            view.levelLabel.string = `Lv.${item.enhanceLevel}`;
            view.iconSprite.spriteFrame = null;
            if (!this._icons.has(itemId)) {
                this._icons.set(itemId, app.loadResMgr.loadAsset<SpriteFrame>(`${row.itemPath}/spriteFrame`, SpriteFrame, 'common'));
            }
            this._icons.get(itemId).then((frame) => {
                if (version === view.version && isValid(view.node, true)) {
                    view.iconSprite.spriteFrame = frame;
                }
            }).catch((error) => console.error(`[EquipWindow] 装备图标加载失败: itemId=${itemId}`, error));
        }
    }

    /** 点击已穿戴或仓库装备直接打开详情，空槽没有详情 */
    private onItemClick(view: EquipmentView) {
        if (view.uid !== 0 && !this._openingDetails) {
            this._openingDetails = true;
            app.uiMgr.showWindow(AppEventType.GAME_EQUIP_POP_WINDOW, {
                heroId: this._heroId,
                uid: view.uid,
            }).catch((error) => {
                console.error('[EquipWindow] 打开装备详情失败', error);
            }).finally(() => {
                this._openingDetails = false;
            });
        }
    }

    /** 更新唯一选中框，空值表示正常取消选中 */
    private selectView(view: EquipmentView) {
        if (this._selected !== null) {
            this._selected.selected.active = false;
        }
        this._selected = view;
        if (view !== null) {
            view.selected.active = true;
        }
    }

    /** 关闭装备窗口 */
    private onClickClose() {
        this.closeSelf();
    }
}
