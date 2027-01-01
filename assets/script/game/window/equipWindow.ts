import { _decorator, Canvas, Color, director, EventTouch, instantiate, isValid, Label, Layout, Node, Prefab, ScrollView, Sprite, SpriteFrame, UITransform } from 'cc';
import { LobbyPage } from './lobbyPage';
import { LobbyPortrait } from './lobbyPortrait';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { EquipmentInstance } from '../../model/equipmentData';
import { ItemIcon } from '../common/itemIcon';
import type { HeroEquipWindowData } from './heroWindow';
import { HERO_MAX_STAR } from '../../cfg/heroStarGrowthData';
import { BattlePauseReason, BattlePauseSystem } from '../battle/systems/battlePauseSystem';
import type { ItemPopWindowData } from './itemPopWindow';
import { VerticalVirtualList } from '../../framework/base/verticalVirtualList';

/** 局内复用装备页，关闭时只释放本页持有的暂停来源 */
export interface EquipWindowData extends HeroEquipWindowData {
    /** 是否展示当前对局装备与道具 */
    battle?: boolean;
    /** 本次窗口所属对局，异步加载结束后也不操作其他对局 */
    pauseSystem?: BattlePauseSystem;
}
/** 组件注册装饰器 */
const { ccclass } = _decorator;
/** 默认排序使用的固定部位顺序 */
const EQUIPMENT_PARTS = ['head', 'clothing', 'legs', 'weapon', 'necklace', 'amulet'];
/** 装备品质从一级灰色开始 */
const SLOT_FRAMES = ['slot_gray', 'slot_green', 'slot_blue', 'slot_purple', 'slot_gold'];

/** 单个装备项的固定组件缓存 */
interface EquipmentView {
    /** 装备项根节点 */
    node: Node;
    /** 通用物品展示组件 */
    itemIcon: ItemIcon;
    /** 当前显示的独立装备编号，零为空槽 */
    uid: number;
    /** 固定前排道具编号，装备项为零 */
    itemId: number;
}

/** 仓库统一展示装备实例与局内道具 */
type WarehouseItem = EquipmentInstance | { itemId: number; count: number };

@ccclass('equipWindow')
export class EquipWindow extends BaseWindow {
    /** 局外大厅图层，局内沿用原对局背包 */
    private _page: LobbyPage;
    /** 本局仓库的物品气泡底板，独立于大厅和共享预制体。 */
    private _battlePanel: SpriteFrame;
    /** 与角色页共用的持枪立绘 */
    private _portrait: LobbyPortrait;
    /** 当前界面是否服务于局内装备 */
    private _isBattle = false;
    /** 本窗口持有的暂停管理器 */
    private _pauseSystem: BattlePauseSystem = null;

    /** 局内装备与账号装备分离，所有列表和操作使用同一入口 */
    private get equipment() {
        return this._isBattle ? app.combatData.battleEquipment : app.userModel.equipment;
    }
    /** 是否正在切换或关闭界面，防止重复点击 */
    private _isSwitchingWindow = false;
    /** 当前浏览角色 */
    private _heroId = 0;
    /** 角色预览请求序号 */
    private _heroVersion = 0;
    /** 六个固定装备槽 */
    private _slots: EquipmentView[] = [];
    /** 仅缓存可视行与缓冲行内的仓库组件 */
    private _itemViews = new Map<Node, EquipmentView>();
    /** 仓库按行复用的虚拟列表 */
    private _warehouseList: VerticalVirtualList<WarehouseItem[]>;
    /** 从预制体宽度和间距计算的仓库列数 */
    private _warehouseColumnCount = 0;
    /** 当前唯一选中项 */
    private _selected: EquipmentView = null;
    /** 仓库项模板 */
    private _itemTemplate: Node = null;
    /** 仓库内容容器 */
    private _content: Node = null;
    /** 英雄头像节点索引 */
    private _heads: Map<number, Node> = new Map();
    /** 按头像排列顺序缓存的可出战角色编号，用于左右循环切换 */
    private _heroIds: number[] = [];
    /** 大厅批量操作的按下目标，刷新或切换角色立即作废。 */
    private _batchPress: { index: number; heroId: number } = null;
    /** 避免快速点击重复打开详情弹窗 */
    private _openingDetails = false;
    /** 角色名称文本 */
    private _heroName: Label;
    /** 五颗星星的点亮节点 */
    private _starImages: Node[] = [];
    /** 当前筛选类别：全部、武器、防具、饰品 */
    private _filterType = 1;
    /** 四个类别按钮的选中图片 */
    private _filterImages: Node[] = [];
    /** 当前排序模式：等级、品级、默认部位 */
    private _sortMode = 3;
    /** 当前排序是否升序 */
    private _sortAscending = true;
    /** 排序按钮，包含下拉列表 */
    private _sortButton: Node;
    /** 排序下拉列表 */
    private _sortList: Node;
    /** 排序模式文本 */
    private _sortLabel: Label;
    /** 排序展开箭头 */
    private _sortArrow: Node;
    /** 展开期间监听外部触摸的画布节点 */
    private _sortTouchRoot: Node = null;

    constructor(){
        super();
        this.views['close'] = null;
        this.views['left'] = null;
        this.views['right'] = null;
        this.views['heroSpine'] = null;
        this.views['heroHead'] = null;
        this.views['sceleHeroRoot'] = null;
        this.views['equipAll'] = null;
        this.views['unequipAllButton'] = null;
        this.views['combat'] = null;
        this.views['heal'] = null;
        this.views['attack'] = null;
        this.views['details'] = null;
        this.views['warehouse'] = null;
        this.views['warehouseContent'] = null;
        this.views['warehouseItem'] = null;
        this.views['name'] = null;
        this.views['mainContent_2'] = null;
        for (let i = 1; i <= 6; i++) {
            this.views[`equip_${i}`] = null;
        }
    }

    public initUI(data?: EquipWindowData) {
        super.initUI(data);
        this.addListener(data);
    }

    /** 缓存节点、加载资源并绑定界面交互 */
    private addListener(data?: EquipWindowData) {
        this._isBattle = data !== undefined && data.battle === true;
        if (this._isBattle) {
            this._pauseSystem = data.pauseSystem;
            app.notification.on(AppEventType.HERO_DEAD_EVENT, this.onHeroDead, this);
        }
        this.uiReady = this.initializeEquipWindow(data).then(() => true).catch((error) => {
            console.error('[EquipWindow] 界面初始化失败', error);
            return false;
        });
    }

    /** 初始化装备首屏，切页时等待角色预览与仓库准备完成 */
    private async initializeEquipWindow(data?: EquipWindowData) {
        this._heroId = data !== undefined && data.heroId !== undefined ? data.heroId : app.userModel.useHeroId;
        if (this._isBattle) this._heroId = app.userModel.useHeroId;
        this._content = this.views['warehouseContent'];
        this._itemTemplate = this.views['warehouseItem'];
        await app.heroRuntimeData.ensureInitialized();
        if (!isValid(this.node, true)) return;
        if (!this._isBattle) {
            this._page = await LobbyPage.mount(this, '02_Equipment');
            if (!isValid(this.node, true)) return;
            if ((!data || data.heroId === undefined) && LobbyPage.heroId !== 0) this._heroId = LobbyPage.heroId;
            return this.initializeLobbyEquipment();
        }
        await this.applyBattleSkin();
        if (!isValid(this.node, true)) return;
        this.initializeWarehouseList();
        this.bindClickEvent(this.views['close'].getChildByName('btn'), this.onClickClose, true, 'close');
        this.initializeWarehouseControls();
        for (let i = 0; i < 6; i++) {
            this._slots.push(this.createView(this.views[`equip_${i + 1}`]));
        }
        this.views['sceleHeroRoot'].getChildByName('left').active = false;
        this.views['sceleHeroRoot'].getChildByName('right').active = false;
        this.views['details'].active = false;
        /** 无尽模式禁止一键穿脱 */
        const canChangeEquipment = !app.combatData.isEndlessMode;
        this.views['equipAll'].active = canChangeEquipment;
        this.views['unequipAllButton'].active = canChangeEquipment;
        this.bindClickEvent(this.views['equipAll'].getChildByName('normal'), () => {
            if (!canChangeEquipment) return;
            this.selectView(null);
            this.equipment.equipAll(this._heroId);
            app.combatData.refreshBattleEquipment();
        });
        this.bindClickEvent(this.views['unequipAllButton'], () => {
            if (!canChangeEquipment) return;
            this.selectView(null);
            this.equipment.unequipAll(this._heroId);
            app.combatData.refreshBattleEquipment();
        });
        app.notification.on(AppEventType.UPDATE_HERO_PROFILE_EVENT, this.refresh, this);
        app.notification.on(AppEventType.GAME_UPDATE_GOLD, this.refreshWarehouse, this);
        await this.selectHero(this._heroId);
        if (!isValid(this.node, true)) {
            return;
        }
        // 首次打开时列表已完成布局，立即定位顶部；后续装备刷新保留滚动位置。
        this.views['warehouse'].getComponent(ScrollView).scrollToTop(0);
        this._warehouseList.refreshVisibleItems();
    }

    /** 局中专用皮肤。沿用原暂停流程、装备组件、品质和战斗角色预览。 */
    private async applyBattleSkin() {
        /** 当前窗口用到的大厅切图，与真实出战头像并行准备。 */
        const frames = new Map<string, SpriteFrame>();
        /** 军械库、控制台和标签图层 */
        const keys = ['hangar', 'title', 'tag_bg', 'stage', 'star', 'star_off', 'attack', 'avatar', 'pulse',
            'panel', 'slot_gray', 'tab_on', 'tab_off', 'btn_dark', 'btn_gold', 'back', 'bar'];
        await Promise.all([this.buildHeads(), ...keys.map(async key => {
            frames.set(key, await app.loadResMgr.loadAsset<SpriteFrame>(key + '/spriteFrame', SpriteFrame, 'lobbyArt'));
        })]);
        if (!isValid(this.node, true)) return;
        this._battlePanel = frames.get('panel');
        /** 只绘制本窗口实例，保留预制体原触摸节点。 */
        const paint = (node: Node, key: string, width: number, height: number) => {
            /** 九宫图按原切边延展，其余图片保持单图渲染。 */
            const sprite = node.getComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.spriteFrame = frames.get(key);
            sprite.type = sprite.spriteFrame.insetLeft > 0 ? Sprite.Type.SLICED : Sprite.Type.SIMPLE;
            sprite.color = Color.WHITE;
            node.getComponent(UITransform).setContentSize(width, height);
        };
        /** 原机库图等比例覆盖长屏。 */
        const bg = this.node.getChildByName('bg');
        paint(bg, 'hangar', 1200, 1800);
        bg.getComponent(Sprite).color = new Color(168, 181, 198);
        /** 原标题左侧锚点跟随屏幕安全区。 */
        const title = this.node.getChildByName('title');
        paint(title.getChildByName('bg'), 'title', 302, 72);
        title.getChildByName('bg').setPosition(158, 12);
        title.getChildByName('txt').setPosition(158, 12);
        title.getChildByName('txt').getComponent(Label).color = new Color(255, 218, 89);
        /** 出战名牌与星级，星星从模板展开。 */
        const name = this.views['name'];
        name.getChildByName('img').active = false;
        for (const image of name.getChildByName('txt').children) image.active = false;
        paint(name.getChildByName('bg'), 'tag_bg', 298, 56);
        name.getChildByName('txt').getComponent(Label).color = Color.WHITE;
        paint(name.getChildByPath('layout/star_1/img_1'), 'star_off', 28, 28);
        paint(name.getChildByPath('layout/star_1/img_2'), 'star', 28, 28);
        /** 地台对准角色足底，战力保留原动态数字。 */
        const stage = this.views['heroSpine'].parent.getChildByName('light');
        paint(stage, 'stage', 378, 95);
        stage.setPosition(5, -43);
        paint(this.views['combat'].getChildByName('bg'), 'tag_bg', 285, 52);
        this.views['combat'].getChildByName('bg').setPosition(13, 0);
        paint(this.views['combat'].getChildByPath('num/title/icon'), 'attack', 34, 34);
        for (const head of this._heads.values()) {
            paint(head.getChildByName('bg'), 'pulse', 132, 132);
            paint(head.getChildByName('scele'), 'avatar', 104, 104);
            head.getChildByName('scele').setPosition(0, 0);
            paint(head.getChildByName('stats'), 'tag_bg', 105, 32);
        }
        /** 装备槽保留原部位轮廓。仓库行实例化前统一装饰模板。 */
        for (const item of [this._itemTemplate, ...EQUIPMENT_PARTS.map((_, i) => this.views[`equip_${i + 1}`])]) {
            for (const layer of item.children) {
                if (layer.name === 'bg') paint(layer.getChildByName('bg'), 'slot_gray', 100, 100);
            }
            /** 右上角标避开左侧部位图和底部数量。 */
            const tag = item.getChildByPath('tag/bg');
            paint(tag, 'tag_bg', 56, 30);
            tag.setPosition(16, 36);
            tag.getChildByName('txt').getComponent(Label).color = new Color(255, 222, 100);
        }
        /** 列表、筛选和排序弹层，保留原网格和滚动范围。 */
        const main = this.views['mainContent_2'];
        main.getChildByName('bg').setScale(1, 1, 1);
        paint(main.getChildByName('bg'), 'panel', 750, 434);
        this.views['warehouse'].getComponent(Sprite).enabled = false;
        main.getChildByPath('title/bg').active = false;
        for (const tab of main.getChildByPath('title/layout').children) {
            /** 原页签选中层由筛选刷新控制。 */
            const sort = tab.name === 'type_5';
            paint(tab.getChildByPath('btn/img_dis'), sort ? 'btn_dark' : 'tab_off', sort ? 155 : 126, 53);
            paint(tab.getChildByPath('btn/img_nor'), 'tab_on', 126, 53);
        }
        /** 排序菜单保留原伸缩锚点和选项位置。 */
        const sortRoot = main.getChildByPath('title/layout/type_5/btn');
        /** 图标与文字使用独立渲染节点。 */
        const arrowRoot = sortRoot.getChildByName('arrow');
        arrowRoot.getComponent(Sprite).enabled = false;
        /** 展开方向文字 */
        const arrowNode = new Node('direction');
        arrowNode.layer = arrowRoot.layer;
        arrowRoot.addChild(arrowNode);
        /** 原箭头翻转仍表示展开状态。 */
        const arrow = arrowNode.addComponent(Label);
        arrow.fontSize = 21;
        arrow.string = '▼';
        this.paintSortingOptions(sortRoot.getChildByName('list'), frames.get('bar'));
        /** 返回图和穿脱按钮保持预制体原触区。 */
        const back = this.views['close'].getChildByName('btn');
        paint(back, 'btn_dark', 125, 98);
        paint(back.getChildByName('img'), 'back', 48, 52);
        back.getChildByName('img').setPosition(56, 0);
        paint(this.views['unequipAllButton'].getChildByName('img'), 'btn_dark', 223, 79);
        paint(this.views['equipAll'].getChildByPath('normal/img'), 'btn_gold', 223, 79);
        /** 黄色主按钮使用深色文字。 */
        const equip = this.views['equipAll'].getChildByPath('normal/img/txt').getComponent(Label);
        equip.enableOutline = false;
        equip.color = new Color(39, 26, 7);
    }

    /** 将原背包滚动组件、物品组件接入交付图层，示例物品不参与游戏。 */
    private initializeLobbyEquipment() {
        /** 装备布局的固定图层顺序 */
        const page = this._page, layers = page.layers;
        this._portrait = new LobbyPortrait(page, 19);
        /** 战力两旁说明装备用途与查看方式。 */
        for (const side of [-1, 1]) {
            /** 固定提示不遮挡仓库和角色切换。 */
            const hint = new Node('equipmentScope');
            hint.layer = page.root.layer;
            hint.setParent(page.root);
            hint.setPosition(side * 250, 40);
            /** 文字描边保证在仓库背景上可读。 */
            const label = hint.addComponent(Label);
            label.fontSize = 22;
            label.lineHeight = 26;
            label.enableOutline = true;
            label.outlineWidth = 3;
            label.string = side < 0 ? '装备提供属性' : '点击装备\n查看详情';
        }
        this._heroIds = [1, 2];
        for (const id of this._heroIds) page.click(id === 1 ? 55 : 57, () => this.selectHero(id));
        page.click(60, () => this.cycleHero(-1));
        page.click(61, () => this.cycleHero(1));
        /** 两个按钮共用提交锁，防止保存及刷新事件中再次操作。 */
        let applying = false;
        for (const index of [111, 113]) {
            /** 沿用大厅抬手距离和点击音效，另在按下时绑定当前角色。 */
            const button = layers[index];
            button.on(Node.EventType.TOUCH_START, () => {
                // 拖动抬手不会触发点击，新触摸即使被拦截也必须覆盖旧目标。
                this._batchPress = applying || !button.active || this.isClosing || page.isSwitching || app.userModel.trainingWriteBlocked
                    ? null : { index, heroId: this._heroId };
            });
            button.on(Node.EventType.TOUCH_CANCEL, () => { this._batchPress = null; });
            page.click(index, () => {
                /** 一次按下最多提交一次，切换角色后不能操作下一人。 */
                const press = this._batchPress;
                this._batchPress = null;
                if (!press || press.index !== index || press.heroId !== this._heroId || !this._heroIds.includes(press.heroId)
                    || applying || !button.active || this.isClosing || page.isSwitching || app.userModel.trainingWriteBlocked) return;
                // 锁定角色只能交回已穿装备，不能继续穿戴。
                if (index === 113 && !app.heroDataSystem.canDeployHero(press.heroId)) return;
                applying = true;
                try {
                    if (index === 111) this.equipment.unequipAll(press.heroId);
                    else this.equipment.equipAll(press.heroId);
                } finally {
                    applying = false;
                }
            });
        }
        for (let slot = 0; slot < 6; slot++) {
            /** 每槽由底图、物品、等级、部位底图和部位图组成 */
            const base = 20 + slot * 5;
            layers[base + 1].active = layers[base + 2].active = false;
            /** 保留预制体的物品详情点击和图标加载 */
            const item = this.views[`equip_${slot + 1}`];
            item.setParent(layers[base]);
            item.active = true;
            item.setPosition(0, 0);
            item.setScale(1, 1);
            item.getChildByName('bg').active = false;
            this._slots.push(this.createView(item));
        }
        for (let index = 73; index <= 108; index++) layers[index].active = false;
        /** 交付包背包区域，六列两行，图标为原始尺寸的九成 */
        const warehouse = this.views['warehouse'];
        warehouse.setParent(page.root);
        warehouse.setPosition(-3, -271);
        warehouse.getComponent(Sprite).enabled = false;
        warehouse.getComponent(UITransform).setContentSize(650, 186);
        warehouse.getChildByName('view').getComponent(UITransform).setContentSize(650, 186);
        this._content.getComponent(UITransform).setContentSize(650, 186);
        this._itemTemplate.setScale(0.9, 0.9);
        /** 六列各宽九十，列间距二十，行间距三 */
        const layout = this._content.getComponent(Layout);
        layout.enabled = false;
        layout.paddingLeft = layout.paddingRight = 0;
        layout.spacingX = 20;
        layout.spacingY = 3;
        layout.paddingTop = layout.paddingBottom = 1.5;
        this.initializeWarehouseList();
        warehouse.on(ScrollView.EventType.SCROLLING, this.updateScrollIndicator, this);
        for (let type = 1; type <= 4; type++) {
            page.click(61 + 2 * type, () => {
                this._filterType = type;
                this.renderFilters();
                this.resetWarehouse();
            });
        }
        this.renderFilters();
        /** 复用原项目的等级、品级和部位排序菜单，展开时覆盖滚动区 */
        const sort = this.views['mainContent_2'].getChildByName('title').getChildByName('layout').getChildByName('type_5');
        this._sortButton = layers[71];
        this._sortButton.setSiblingIndex(page.root.children.length - 1);
        layers[72].setSiblingIndex(page.root.children.length - 1);
        this._sortList = sort.getChildByName('btn').getChildByName('list');
        this._sortList.setParent(this._sortButton);
        this.paintSortingOptions(this._sortList, page.frame('bar'));
        this._sortLabel = layers[72].getComponent(Label);
        this.initializeSorting();
        app.notification.on(AppEventType.UPDATE_HERO_PROFILE_EVENT, this.refresh, this);
        return this.selectHero(this._heroId);
    }

    /** 当前分类使用金色底图和深色文字 */
    private renderFilters() {
        for (let type = 1; type <= 4; type++) {
            /** 每个分类占底图和文字两层 */
            const index = 61 + type * 2;
            /** 是否正在浏览本类别 */
            const selected = this._filterType === type;
            this._page.sprite(index, selected ? 'tab_on' : 'tab_off');
            /** 分类标题 */
            const label = this._page.layers[index + 1].getComponent(Label);
            label.color = selected ? new Color(32, 22, 7) : new Color(255, 249, 232);
            label.enableOutline = !selected;
            label.outlineWidth = selected ? 0 : 1.5;
        }
    }

    /** 滚动条随实际行数和偏移更新 */
    private updateScrollIndicator() {
        /** 可滚动的最大距离 */
        const scroll = this.views['warehouse'].getComponent(ScrollView);
        /** 内容多出视口的高度 */
        const max = scroll.getMaxScrollOffset().y;
        /** 进度条及底槽 */
        const track = this._page.layers[109], fill = this._page.layers[110];
        track.active = fill.active = max > 0;
        if (max <= 0) return;
        /** 按可视比例计算滑块长度 */
        const height = track.getComponent(UITransform).height;
        /** 当前可见窗口占总高度的比例 */
        const size = Math.max(12, height * 186 / (max + 186));
        fill.getComponent(UITransform).height = size;
        fill.setPosition(track.position.x, track.position.y + (height - size) *
            (0.5 - Math.max(0, Math.min(1, scroll.getScrollOffset().y / max))));
    }

    /** 筛选或排序时停止惯性并回到首行 */
    private resetWarehouse() {
        /** 仓库滚动组件 */
        const scroll = this.views['warehouse'].getComponent(ScrollView);
        scroll.stopAutoScroll();
        scroll.scrollToTop(0);
        this.refreshWarehouse();
    }

    /** 沿用预制体网格尺寸，仅创建可视行与缓冲行 */
    private initializeWarehouseList() {
        /** 仓库滚动组件 */
        const scrollView = this.views['warehouse'].getComponent(ScrollView);
        /** 原网格布局参数 */
        const layout = this._content.getComponent(Layout);
        /** 内容容器尺寸 */
        const contentTransform = this._content.getComponent(UITransform);
        /** 单个物品尺寸 */
        const itemSize = this._page ? { width: 90, height: 90 } : this._itemTemplate.getComponent(UITransform).contentSize;
        /** 每行物品数量 */
        const columnCount = Math.floor((contentTransform.width - layout.paddingLeft - layout.paddingRight + layout.spacingX)
            / (itemSize.width + layout.spacingX));
        this._warehouseColumnCount = columnCount;
        /** 相邻两行的纵向距离 */
        const stepHeight = itemSize.height + layout.spacingY;
        /** 可复用整行模板 */
        const rowNode = new Node('warehouseRow');
        rowNode.layer = this._itemTemplate.layer;
        rowNode.addComponent(UITransform).setContentSize(contentTransform.width, stepHeight);
        rowNode.addChild(this._itemTemplate);
        this._itemTemplate.active = true;
        for (let column = 0; column < columnCount; column++) {
            /** 当前列的图标节点 */
            const iconNode = column === 0 ? this._itemTemplate : instantiate(this._itemTemplate);
            if (column > 0) rowNode.addChild(iconNode);
            iconNode.setPosition(-contentTransform.width / 2 + layout.paddingLeft + itemSize.width / 2
                + column * (itemSize.width + layout.spacingX), layout.spacingY / 2);
        }
        layout.enabled = false;
        contentTransform.setAnchorPoint(0.5, 1);
        this._content.setPosition(0, scrollView.view.getComponent(UITransform).height / 2);
        this._content.addChild(rowNode);
        this._warehouseList = new VerticalVirtualList<WarehouseItem[]>(this, {
            scrollView,
            contentNode: this._content,
            templateNode: rowNode,
            itemStepHeight: stepHeight,
            paddingTop: layout.paddingTop,
            paddingBottom: layout.paddingBottom - layout.spacingY,
            itemLocalX: 0,
            bufferCount: 2,
            initItemNode: row => {
                for (const iconNode of row.children) this._itemViews.set(iconNode, this.createView(iconNode));
            },
            renderItem: (row, items) => {
                for (let column = 0; column < columnCount; column++) {
                    /** 本列复用的组件缓存 */
                    const view = this._itemViews.get(row.children[column]);
                    /** 最后一行允许不足整行 */
                    const item = items[column];
                    app.uiMgr.hideItemDesc(view.node);
                    view.node.active = item !== undefined;
                    if (item === undefined) {
                        view.uid = 0;
                        view.itemId = 0;
                        view.itemIcon.showEmpty();
                    } else if ('uid' in item) {
                        this.renderItem(view, item);
                    } else {
                        view.uid = 0;
                        view.itemId = item.itemId;
                        view.itemIcon.cityGold = item.itemId === 501;
                        view.itemIcon.setData({ itemId: item.itemId, count: item.count, shop: true,
                            descriptionEnabled: ![20006, 20008, 20009, 20010, 20011, 20012].includes(item.itemId),
                            tagText: item.itemId === 501 ? '临时' : undefined });
                    }
                }
            },
        });
        scrollView.node.on(ScrollView.EventType.SCROLL_BEGAN, this.hideWarehouseDescriptions, this);
    }

    /** 滚动及数据刷新时关闭旧图标说明，避免说明跟随复用节点跳转 */
    private hideWarehouseDescriptions() {
        for (const view of this._itemViews.values()) app.uiMgr.hideItemDesc(view.node);
    }

    /** 缓存角色信息与列表按钮，保持预制体节点名称 */
    private initializeWarehouseControls() {
        this._heroName = this.views['name'].getChildByName('txt').getComponent(Label);
        /** 角色星级布局 */
        const starLayout = this.views['name'].getChildByName('layout');
        /** 预制体已有的第一颗星星 */
        const starTemplate = starLayout.getChildByName('star_1');
        for (let index = 0; index < HERO_MAX_STAR; index++) {
            /** 当前星星节点，第一颗复用模板 */
            const star = index === 0 ? starTemplate : instantiate(starTemplate);
            if (index > 0) starLayout.addChild(star);
            this._starImages.push(star.getChildByName('img_2'));
        }
        /** 仓库筛选及排序按钮布局 */
        const layout = this.views['mainContent_2'].getChildByName('title').getChildByName('layout');
        for (let index = 1; index <= 4; index++) {
            /** 当前类别按钮 */
            const button = layout.getChildByName(`type_${index}`);
            /** 当前类别图片容器 */
            const images = button.getChildByName('btn');
            images.getChildByName('img_dis').active = true;
            this._filterImages.push(images.getChildByName('img_nor'));
            this._filterImages[index - 1].active = index === this._filterType;
            this.bindClickEvent(button, () => {
                this._filterType = index;
                for (let imageIndex = 0; imageIndex < this._filterImages.length; imageIndex++) {
                    this._filterImages[imageIndex].active = imageIndex === index - 1;
                }
                this.resetWarehouse();
            });
        }
        this._sortButton = layout.getChildByName('type_5');
        /** 排序按钮内容容器 */
        const sortContent = this._sortButton.getChildByName('btn');
        this._sortList = sortContent.getChildByName('list');
        this._sortLabel = sortContent.getChildByName('txt').getComponent(Label);
        this._sortArrow = sortContent.getChildByName('arrow');
        this._sortArrow.setScale(1, 1, this._sortArrow.scale.z);
        sortContent.getChildByName('img_dis').active = true;
        sortContent.getChildByName('img_nor').active = false;
        this.initializeSorting();
    }

    /** 大厅和战斗背包复用同一战术底板，保留预制体中的选项尺寸与触区。 */
    private paintSortingOptions(list: Node, frame: SpriteFrame) {
        for (const option of list.children) {
            /** 只替换底图，文字与按钮仍使用原节点。 */
            const sprite = option.getChildByName('btn').getChildByName('img_dis').getComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.spriteFrame = frame;
            sprite.type = frame.insetLeft > 0 ? Sprite.Type.SLICED : Sprite.Type.SIMPLE;
            sprite.color = Color.WHITE;
        }
    }

    /** 局内外共用排序选项 */
    private initializeSorting() {
        this._sortList.active = false;
        for (let mode = 1; mode <= 3; mode++) {
            /** 当前排序选项按钮 */
            const option = this._sortList.getChildByName(`type_${mode}`);
            /** 沿用预制体的排序选项文字 */
            const label = option.getChildByName('btn').getChildByName('txt').getComponent(Label).string;
            if (mode === this._sortMode) this._sortLabel.string = this._page ? label + ' ▾' : label;
            this.bindClickEvent(option, () => {
                this._sortAscending = mode === this._sortMode ? !this._sortAscending : true;
                this._sortMode = mode;
                this._sortLabel.string = this._page ? label + (this._sortAscending ? ' ▾' : ' ▴') : label;
                this.setSortExpanded(false);
                this.resetWarehouse();
            });
        }
        this._sortButton.on(Node.EventType.TOUCH_END, this.onSortButtonTouch, this);
    }

    /** 排序选项的触摸即使冒泡，也不重新展开列表 */
    private onSortButtonTouch(event: EventTouch) {
        /** 本次触摸的原始节点 */
        const target = event.target as Node;
        if (target !== this._sortList && !target.isChildOf(this._sortList)) {
            this.setSortExpanded(!this._sortList.active);
            app.audioMgr.playClickClip();
        }
    }

    /** 仅在下拉列表展开时捕获画布触摸，不拦截原有按钮事件 */
    private setSortExpanded(expanded: boolean) {
        this._sortList.active = expanded;
        if (!this._page) this._sortArrow.setScale(1, expanded ? -1 : 1, this._sortArrow.scale.z);
        if (this._sortTouchRoot !== null) {
            this._sortTouchRoot.off(Node.EventType.TOUCH_START, this.onSortOutsideTouch, this, true);
            this._sortTouchRoot = null;
        }
        if (expanded) {
            this._sortTouchRoot = director.getScene().getComponentInChildren(Canvas).node;
            this._sortTouchRoot.on(Node.EventType.TOUCH_START, this.onSortOutsideTouch, this, true);
        }
    }

    /** 点击排序按钮及列表之外的节点时收起列表 */
    private onSortOutsideTouch(event: EventTouch) {
        /** 本次触摸的原始节点 */
        const target = event.target as Node;
        if (target !== this._sortButton && !target.isChildOf(this._sortButton)) this.setSortExpanded(false);
    }

    /** 创建角色头像，复用角色选择界面的资源 */
    private async buildHeads() {
        /** 角色头像项预制体 */
        const prefab = await app.loadResMgr.loadAsset<Prefab>('prefab/heroHead', Prefab, 'common');
        if (!isValid(this.node, true)) {
            return;
        }
        this.views['heroHead'].destroyAllChildren();
        /** 按编号排序的可出战角色列表 */
        const heroes = Array.from(app.heroRuntimeData.heroRuntimeMap.values())
            .filter(hero => app.heroDataSystem.canDeployHero(hero.heroId) && (!this._isBattle || hero.heroId === this._heroId))
            .sort((left, right) => left.heroId - right.heroId);
        this._heroIds = heroes.map(hero => hero.heroId);
        await Promise.all(heroes.map(async (hero) => {
            /** 当前头像项 */
            const head = instantiate(prefab);
            this.views['heroHead'].addChild(head);
            this._heads.set(hero.heroId, head);
            this.bindClickEvent(head, () => {
                this.selectHero(hero.heroId).catch((error) => console.error('[EquipWindow] 角色预览加载失败', error));
            });
            /** 当前角色头像图片 */
            const frame = await app.loadResMgr.loadAsset<SpriteFrame>(
                (hero.heroId === 1 ? 'airborne_face' : 'marine_face') + '/spriteFrame', SpriteFrame, 'lobbyArt');
            if (isValid(head, true)) {
                /** 与出战环匹配的头像尺寸，避免原图超出单个头像的滚动遮罩。 */
                const face = head.getChildByName('head');
                face.getComponent(Sprite).sizeMode = Sprite.SizeMode.CUSTOM;
                face.getComponent(UITransform).setContentSize(87, 87);
                face.getComponent(Sprite).spriteFrame = frame;
            }
        }));
    }

    /** 按头像顺序切换相邻角色，首尾循环并沿用角色展示刷新 */
    private cycleHero(direction: number) {
        /** 当前角色在头像列表中的位置 */
        const index = this._heroIds.indexOf(this._heroId);
        /** 首尾循环后的目标角色位置 */
        const nextIndex = (index + direction + this._heroIds.length) % this._heroIds.length;
        this.selectHero(this._heroIds[nextIndex]).catch((error) => console.error('[EquipWindow] 角色预览加载失败', error));
    }

    /** 切换浏览角色并刷新独立装备 */
    private async selectHero(heroId: number) {
        this._heroId = heroId;
        if (!this._isBattle) {
            LobbyPage.heroId = heroId;
            this.refresh();
            return;
        }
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
            itemId: 0,
        };
        view.itemIcon.initUI({ itemId: 0 });
        if (this._isBattle) {
            /** 首末列向内收，避免共享气泡的正文超出屏幕。 */
            const anchor = new Node('battleItemTip');
            anchor.layer = node.layer;
            node.addChild(anchor);
            anchor.setPosition(Math.max(-230, Math.min(230, node.position.x)) - node.position.x, 55);
            view.itemIcon.setCityGoldTip(anchor, this._battlePanel);
        }
        this.bindClickEvent(node, () => this.onItemClick(view));
        return view;
    }

    /** 按事件刷新装备与仓库，只渲染仓库可视行 */
    private refresh() {
        this.selectView(null);
        /** 当前角色已进阶的星级 */
        const heroData = app.heroDataSystem.getHeroData(this._heroId);
        /** 当前角色装备槽 */
        const slots = this.equipment.getSlotInstances(this._heroId);
        for (let i = 0; i < slots.length; i++) this.renderItem(this._slots[i], slots[i]);
        this.refreshWarehouse();
        /** 直接评分最终角色属性，不重复汇总装备战力 */
        const combat = app.heroDataSystem.getHeroPower(this._heroId, this.equipment).totalPower;
        if (this._page) {
            this._batchPress = null;
            /** 浏览光圈和出战标签分别跟随独立状态 */
            const page = this._page, layers = page.layers;
            this._portrait.refresh(this._heroId);
            page.text(8, app.heroRuntimeData.getHeroRuntime(this._heroId).name);
            page.text(52, `战力  ${combat}`);
            for (const id of this._heroIds) layers[id === 1 ? 54 : 56].getComponent(Sprite).grayscale = !app.heroDataSystem.canDeployHero(id);
            for (let i = 0; i < HERO_MAX_STAR; i++) page.sprite(9 + i, i < heroData.outGameLevel ? 'star' : 'star_off');
            layers[53].setPosition(layers[this._heroId === 1 ? 55 : 57].position);
            for (const index of [58, 59]) layers[index].setPosition(layers[app.userModel.useHeroId === 1 ? 55 : 57].position.x, layers[index].position.y);
            /** 开发试用也可操作已有装备，不改变角色归属。 */
            const canEquip = app.heroDataSystem.canDeployHero(this._heroId);
            layers[111].active = layers[112].active = canEquip || slots.some(item => item !== null);
            layers[113].active = layers[114].active = canEquip;
            return;
        }
        this._heroName.string = app.heroRuntimeData.getHeroRuntime(this._heroId).name;
        for (let index = 0; index < this._starImages.length; index++) {
            this._starImages[index].active = index < heroData.outGameLevel;
        }
        /** 角色基础属性与现有局外养成后的最终属性 */
        const attributes = app.heroDataSystem.getHeroPreviewAttributes(this._heroId);
        this.views['combat'].getChildByName('num').getComponent(Label).string = `${combat}`;
        this.views['heal'].getChildByName('num').getComponent(Label).string = `${this._isBattle ? app.combatData.heroData.stats.maxHealth : attributes.health}`;
        this.views['attack'].getChildByName('num').getComponent(Label).string = `${this._isBattle ? app.combatData.heroData.stats.attack : attributes.attack}`;
        for (const [id, head] of this._heads) {
            head.getChildByName('stats').active = id === app.userModel.useHeroId;
        }
    }

    /** 筛选和排序只处理仓库快照，预先读取配置避免比较时重复查询 */
    private refreshWarehouse() {
        this.selectView(null);
        /** 当前筛选后的仓库条目，缓存部位和品级 */
        const warehouse = this.equipment.getWarehouseInstances().map(item => {
            /** 当前装备配置 */
            const row = this.equipment.getRow(item.itemId);
            return { item, grade: row.grade, part: EQUIPMENT_PARTS.indexOf(row.itemType) };
        }).filter(entry => this._filterType === 1 ||
            (this._filterType === 2 && entry.part === 3) ||
            (this._filterType === 3 && entry.part < 3) ||
            (this._filterType === 4 && entry.part >= 4));
        /** 当前数值排序方向，默认模式保持部位顺序不变 */
        const direction = this._sortAscending ? 1 : -1;
        warehouse.sort((left, right) => {
            /** 选定模式下的比较结果 */
            const difference = this._sortMode === 1 ? (left.item.enhanceLevel - right.item.enhanceLevel) * direction :
                this._sortMode === 2 ? (left.grade - right.grade) * direction :
                    left.part - right.part || (left.grade - right.grade) * direction;
            return difference || left.item.uid - right.item.uid;
        });
        /** 局内道具固定占据前排，不参与装备筛选和排序 */
        const consumables = this._isBattle ? app.combatData.getBattleConsumableItems() : [];
        /** 道具固定在前，装备保持现有筛选和排序结果 */
        const items: WarehouseItem[] = [...consumables, ...warehouse.map(entry => entry.item)];
        /** 按预制体列数组织虚拟行 */
        const rows: WarehouseItem[][] = [];
        for (let index = 0; index < items.length; index += this._warehouseColumnCount) {
            rows.push(items.slice(index, index + this._warehouseColumnCount));
        }
        this.hideWarehouseDescriptions();
        this._warehouseList.setDataList(rows);
        if (this._page) this.updateScrollIndicator();
    }

    /** 将装备实例转换为通用图标数据，保留详情所需实例编号 */
    private renderItem(view: EquipmentView, item: EquipmentInstance | null) {
        view.uid = item === null ? 0 : item.uid;
        view.itemId = 0;
        view.itemIcon.setData(item === null ? { itemId: 0 } : {
            itemId: item.itemId,
            enhanceLevel: item.enhanceLevel,
            tagText: item.temporary === true ? '临时' : undefined,
        });
        if (this._page) {
            /** 使用交付的品质框，保留真实物品图标与强化等级 */
            const grade = item === null ? 1 : this.equipment.getRow(item.itemId).grade;
            /** 六个装备槽自带部位标记，仓库只展示物品 */
            const slot = this._slots.indexOf(view);
            view.node.getChildByName('grade').active = false;
            view.node.getChildByName('type').active = false;
            if (slot >= 0) this._page.sprite(20 + 5 * slot, SLOT_FRAMES[grade - 1]);
            else view.node.getChildByName('bg').getChildByName('bg').getComponent(Sprite).spriteFrame = this._page.frame(SLOT_FRAMES[grade - 1]);
        }
    }

    /** 点击已穿戴或仓库装备直接打开详情，空槽没有详情 */
    private onItemClick(view: EquipmentView) {
        if (this._isBattle && view.itemId > 0) {
            this.useConsumable(view.itemId);
            return;
        }
        if (view.uid !== 0 && !this._openingDetails) {
            /** 锁定角色身上的实例不能经详情强化或分解，仓库物品仍可查看。 */
            const hideEquip = !this._isBattle && !app.heroDataSystem.canDeployHero(this._heroId);
            if (hideEquip && this.equipment.getSlotInstances(this._heroId).some(item => item !== null && item.uid === view.uid)) {
                app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '请点击「全部卸下」取回装备');
                return;
            }
            this._openingDetails = true;
            app.uiMgr.showWindow(AppEventType.GAME_EQUIP_POP_WINDOW, {
                heroId: this._heroId,
                uid: view.uid,
                battle: this._isBattle,
                hideEquip,
            }).catch((error) => {
                console.error('[EquipWindow] 打开装备详情失败', error);
            }).finally(() => {
                this._openingDetails = false;
            });
        }
    }

    /** 确认后对本局使用道具，重复使用同种增益照常扣库存且效果不叠加 */
    private useConsumable(itemId: number) {
        if (![20006, 20008, 20009, 20010, 20011, 20012].includes(itemId)) return;
        /** 当前道具说明与确认参数 */
        const row = app.dataConfig.getTable<Record<string, { name: string }>>('consumableData')[itemId];
        /** 确认窗口关闭后仍通过当前对局服务核对库存 */
        const data: ItemPopWindowData = { itemId, name: row.name, quantity: 1, title: '是否使用', autoShowDescription: true,
            onConfirm: () => {
                // 确认弹窗是异步流程，原装备页关闭或切换对局后不再执行旧请求。
                if (!isValid(this.node, true) || this._pauseSystem !== app.combatData.battlePauseSystem) return;
                if (itemId === 20012) {
                    this.closeSelf();
                    app.notification.emit(AppEventType.BATTLE_EVACUATE_REQUEST);
                } else {
                    /** 业务预期失败只提示玩家，不打印异常日志 */
                    const result = app.combatData.useBattleItem(itemId);
                    if (result !== 'success') app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW,
                        result === 'empty' ? '道具数量不足' : '该道具不可使用');
                    this.refreshWarehouse();
                }
            } };
        app.uiMgr.showUniqueWindow(AppEventType.GAME_ITEM_POP_WINDOW, data)
            .catch(error => console.error('[EquipWindow] 局内道具确认窗口打开失败', error));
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

    /** 死亡时立即隐藏整页及遮罩，不等待关闭动画。 */
    private onHeroDead() {
        this._isSwitchingWindow = true;
        this.node.parent.active = false;
        this.closeImmediately();
    }

    /** 关闭装备界面，返回启动界面 */
    private onClickClose() {
        if (this._isSwitchingWindow) return;
        this._isSwitchingWindow = true;
        this.closeSelf();
    }

    /** 窗口销毁时释放画布上的捕获监听 */
    protected onDestroy() {
        if (this._isBattle) {
            this._pauseSystem.resume(BattlePauseReason.BACKPACK);
            if (this._pauseSystem === app.combatData.battlePauseSystem && app.combatData.mapId === 0
                && app.combatData.isBattleFlowActive) app.combatData.commonBattleHUD.onNoviceBackpackClosed();
        }
        if (this._sortTouchRoot !== null) {
            this._sortTouchRoot.off(Node.EventType.TOUCH_START, this.onSortOutsideTouch, this, true);
        }
        super.onDestroy();
    }
}
