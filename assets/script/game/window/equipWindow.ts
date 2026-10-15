import { _decorator, instantiate, isValid, Label, Layout, Node, Prefab, ScrollView, Sprite, SpriteFrame } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { EquipmentInstance } from '../../model/equipmentData';
import { ItemIcon } from '../common/itemIcon';
import type { HeroEquipWindowData } from './heroWindow';
const { ccclass } = _decorator;

/** 单个装备项的固定组件缓存 */
interface EquipmentView {
    /** 装备项根节点 */
    node: Node;
    /** 通用物品展示组件 */
    itemIcon: ItemIcon;
    /** 当前显示的独立装备编号，零为空槽 */
    uid: number;
}

@ccclass('equipWindow')
export class EquipWindow extends BaseWindow {
    /** 上一级角色界面的返回参数，空值表示返回原入口 */
    private _previousWindowData: HeroEquipWindowData = null;
    /** 是否正在切换或关闭界面，防止重复点击 */
    private _isSwitchingWindow = false;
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
        this.views['unequipAllButton'] = null;
        this.views['combat'] = null;
        this.views['heal'] = null;
        this.views['attack'] = null;
        this.views['details'] = null;
        this.views['warehouse'] = null;
        this.views['warehouseContent'] = null;
        this.views['warehouseItem'] = null;
        for (let i = 1; i <= 6; i++) {
            this.views[`equip_${i}`] = null;
        }
    }

    public initUI(data?: HeroEquipWindowData) {
        super.initUI(data);
        this.addListener(data);
    }

    /** 缓存节点、加载资源并绑定界面交互 */
    private addListener(data?: HeroEquipWindowData) {
        this.uiReady = this.initializeEquipWindow(data).then(() => true).catch((error) => {
            console.error('[EquipWindow] 界面初始化失败', error);
            return false;
        });
    }

    /** 初始化装备首屏，切页时等待角色预览与仓库准备完成 */
    private async initializeEquipWindow(data?: HeroEquipWindowData) {
        this._previousWindowData = data !== undefined && data.previous !== undefined ? data.previous : null;
        this._heroId = data !== undefined && data.heroId !== undefined ? data.heroId : app.userModel.useHeroId;
        this._content = this.views['warehouseContent'];
        this._itemTemplate = this.views['warehouseItem'];
        this._itemTemplate.active = false;
        this._content.getComponent(Layout).resizeMode = Layout.ResizeMode.CONTAINER;
        this.bindClickEvent(this.views['close'].getChildByName('btn'), this.onClickClose, true, 'close');
        await app.heroRuntimeData.ensureInitialized();
        if (!isValid(this.node, true)) {
            return;
        }
        for (let i = 0; i < 6; i++) {
            this._slots.push(this.createView(this.views[`equip_${i + 1}`]));
        }
        await this.buildHeads();
        if (!isValid(this.node, true)) {
            return;
        }
        this.bindClickEvent(this.views['equipAll'].getChildByName('normal'), () => {
            this.selectView(null);
            app.userModel.equipment.equipAll(this._heroId);
        });
        this.bindClickEvent(this.views['unequipAllButton'], () => {
            this.selectView(null);
            app.userModel.equipment.unequipAll(this._heroId);
        });
        this.bindClickEvent(this.views['details'].getChildByName('btn'), () => {
            // 已从角色页进入时退回原层级，避免两页互跳累积返回记录。
            this.switchToHeroWindow({
                heroId: this._heroId,
                previous: this._previousWindowData === null
                    ? { heroId: this._heroId, previous: null }
                    : this._previousWindowData.previous,
            });
        });
        app.notification.on(AppEventType.UPDATE_HERO_PROFILE_EVENT, this.refresh, this);
        await this.selectHero(this._heroId);
        if (!isValid(this.node, true)) {
            return;
        }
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
            this.bindClickEvent(head, () => {
                this.selectHero(hero.heroId).catch((error) => console.error('[EquipWindow] 角色预览加载失败', error));
            });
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
        return this.refreshPreview();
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
    private createView(node: Node): EquipmentView {
        /** 当前装备项缓存 */
        const view: EquipmentView = {
            node,
            itemIcon: node.getComponent(ItemIcon),
            uid: 0,
        };
        view.itemIcon.initUI({ itemId: 0 });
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
            this._items.push(this.createView(node));
        }
        for (let i = 0; i < this._items.length; i++) {
            /** 当前仓库项 */
            const view = this._items[i];
            view.node.active = i < warehouse.length;
            if (view.node.active) {
                this.renderItem(view, warehouse[i]);
            } else {
                view.itemIcon.showEmpty();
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

    /** 将装备实例转换为通用图标数据，保留详情所需实例编号 */
    private renderItem(view: EquipmentView, item: EquipmentInstance | null) {
        view.uid = item === null ? 0 : item.uid;
        view.itemIcon.setData(item === null ? { itemId: 0 } : {
            itemId: item.itemId,
            enhanceLevel: item.enhanceLevel,
        });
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
            this._selected.itemIcon.setSelected(false);
        }
        this._selected = view;
        if (view !== null) {
            view.itemIcon.setSelected(true);
        }
    }

    /** 成功打开角色页后释放当前界面，失败时保留原界面 */
    private async switchToHeroWindow(data: HeroEquipWindowData) {
        if (this._isSwitchingWindow) return;
        this._isSwitchingWindow = true;
        try {
            /** 本次打开的角色界面，空值表示打开请求已取消 */
            const window = await app.uiMgr.slideWindow(this, AppEventType.GAME_HERO_WINDOW, -1, data);
            if (window === null) {
                this._isSwitchingWindow = false;
            }
        } catch (error) {
            this._isSwitchingWindow = false;
            console.error('[EquipWindow] 切换角色界面失败', error);
        }
    }

    /** 返回上一级角色界面，无返回记录时关闭到原入口 */
    private onClickClose() {
        if (this._isSwitchingWindow) return;
        if (this._previousWindowData !== null) {
            this.switchToHeroWindow(this._previousWindowData);
        } else {
            this._isSwitchingWindow = true;
            this.closeSelf();
        }
    }
}
