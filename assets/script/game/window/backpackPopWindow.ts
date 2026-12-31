import { _decorator, Canvas, director, EventTouch, instantiate, Layout, Label, Node, ScrollView, UITransform } from 'cc';
import { Color, isValid, Sprite, SpriteFrame } from 'cc';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { CommonPopupWindow } from './commonPopupWindow';
import { ItemIcon } from '../common/itemIcon';
import { BattleBackpackItem } from '../../model/combatData';
import { BattlePauseReason, BattlePauseSystem } from '../battle/systems/battlePauseSystem';
import type { VerticalVirtualList } from '../../framework/base/verticalVirtualList';
import { ComWindowBg } from './comWindowBg';
import { TREASURE_MAP_ITEM_ID } from '../../model/userModel';
import { ItemPopWindowData } from './itemPopWindow';

/** 组件注册装饰器 */
const { ccclass } = _decorator;
/** 默认排序沿用装备界面的部位顺序 */
const EQUIPMENT_PARTS = ['head', 'clothing', 'legs', 'weapon', 'necklace', 'amulet'];

/** 背包窗口初始化参数 */
interface BattleBackpackWindowData {
    /** 打开窗口时所属战斗的暂停管理器 */
    pauseSystem: BattlePauseSystem;
}

/** 局外背包初始化参数 */
interface HomeBackpackWindowData {
    /** 使用玩家实际库存，不接入战斗暂停 */
    mode: 'home';
}

/** 局内暂存或局外库存背包参数 */
export type BackpackWindowData = BattleBackpackWindowData | HomeBackpackWindowData;

/** 共用图标条目，局外装备保留真实实例编号 */
interface BackpackItem extends BattleBackpackItem {
    /** 局外装备唯一编号，局内暂存装备没有该字段 */
    uid?: number;
}

/** 局内外背包弹窗，按可见行复用图标节点 */
@ccclass('backpackPopWindow')
export class BackpackPopWindow extends CommonPopupWindow {
    /** 当前窗口所属战斗的暂停管理器 */
    private _pauseSystem: BattlePauseSystem;
    /** 当前是否为局外库存背包 */
    private _isHome = false;
    /** 背包虚拟行列表 */
    private _list: VerticalVirtualList<BackpackItem[]>;
    /** 从预制体计算的每行列数 */
    private _columnCount = 0;
    /** 复用图标当前绑定的背包条目 */
    private _itemDataMap = new Map<Node, BackpackItem>();
    /** 是否正在加载装备详情，避免快速点击重复打开 */
    private _openingDetails = false;
    /** 当前筛选类别：全部、武器、防具、饰品、道具 */
    private _filterType = 1;
    /** 五个类别标签节点 */
    private _filterTags: Node[] = [];
    /** 五个类别标签的选中背景 */
    private _filterImages: Node[] = [];
    /** 当前排序模式：等级、品级、默认部位 */
    private _sortMode = 3;
    /** 当前排序是否升序 */
    private _sortAscending = true;
    /** 包含下拉列表的排序按钮 */
    private _sortButton: Node;
    /** 排序下拉列表 */
    private _sortList: Node;
    /** 排序模式文本 */
    private _sortLabel: Label;
    /** 排序展开箭头 */
    private _sortArrow: Node;
    /** 展开期间监听外部触摸的画布节点 */
    private _sortTouchRoot: Node = null;
    /** 已穿戴实例，按编号区分同款物品 */
    private readonly _worn = new Set<number>();
    /** 当前空页提示 */
    private _empty: Node = null;
    /** 背包面板异步加载后才切换选中态颜色 */
    private _panel: SpriteFrame = null;

    constructor() {
        super();
        this.views['windowBg'] = null;
        this.views['backpack'] = null;
        this.views['content'] = null;
        this.views['item'] = null;
        this.views['main'] = null;
        this.views['tips'] = null;
    }

    public initUI(data: BackpackWindowData) {
        super.initUI(data);
        this.addListener(data);
    }

    /** 初始化固定节点、虚拟列表和窗口背景 */
    private addListener(data: BackpackWindowData) {
        this._isHome = 'mode' in data;
        if (this._isHome) {
            for (const hero of app.userModel.heroList) {
                for (const equipped of app.userModel.equipment.getSlotInstances(hero.heroId)) {
                    if (equipped !== null) this._worn.add(equipped.uid);
                }
            }
        }
        // 临时背包显示局内提示，局外库存背包隐藏。
        this.views['tips'].active = !this._isHome;
        if ('pauseSystem' in data) this._pauseSystem = data.pauseSystem;
        /** 预制体内置背景，复用通用背景的标题和关闭交互 */
        const background = this.views['windowBg'].getChildByName('windowBg');
        background.addComponent(ComWindowBg).initUI({
            title: this._isHome ? '背包' : '临时背包',
            closeCallback: this.closeWindow.bind(this),
        });
        this.initializeBackpackControls();
        /** 背包滚动组件 */
        const scrollView = this.views['backpack'].getComponent(ScrollView);
        scrollView.node.on(ScrollView.EventType.SCROLL_BEGAN, this.hideItemDescription, this);
        /** 背包内容节点 */
        const content = this.views['content'];
        /** 编辑器中的网格布局参数 */
        const layout = content.getComponent(Layout);
        /** 标准物品图标模板 */
        const template = this.views['item'];
        /** 图标固定宽高 */
        const itemSize = template.getComponent(UITransform).contentSize;
        /** 内容变换组件 */
        const contentTransform = content.getComponent(UITransform);
        /** 每行图标数量，沿用预制体宽度和间距 */
        const columnCount = Math.floor((contentTransform.width - layout.paddingLeft - layout.paddingRight + layout.spacingX) / (itemSize.width + layout.spacingX));
        this._columnCount = columnCount;
        /** 每行的纵向步进 */
        const stepHeight = itemSize.height + layout.spacingY;
        /** 模板行节点 */
        const rowNode = new Node('backpackRow');
        rowNode.addComponent(UITransform).setContentSize(contentTransform.width, stepHeight);
        rowNode.addChild(template);
        for (let column = 0; column < columnCount; column++) {
            /** 本列复用图标 */
            const iconNode = column === 0 ? template : instantiate(template);
            if (column > 0) rowNode.addChild(iconNode);
            iconNode.setPosition(-contentTransform.width / 2 + layout.paddingLeft + itemSize.width / 2 + column * (itemSize.width + layout.spacingX), layout.spacingY / 2);
        }
        layout.enabled = false;
        contentTransform.setAnchorPoint(0.5, 1);
        content.setPosition(0, scrollView.view.getComponent(UITransform).height / 2);
        content.addChild(rowNode);
        /** 只维护可视区域及缓冲行的图标 */
        this._list = this.createVerticalVirtualList<BackpackItem[]>({
            scrollView,
            contentNode: content,
            templateNode: rowNode,
            itemStepHeight: stepHeight,
            paddingTop: layout.paddingTop,
            itemLocalX: 0,
            bufferCount: 2,
            initItemNode: row => {
                for (const iconNode of row.children) {
                    iconNode.getComponent(ItemIcon).initUI();
                    this.bindClickEvent(iconNode, () => this.onItemClick(iconNode), false);
                }
            },
            renderItem: (row, items) => {
                for (let column = 0; column < columnCount; column++) {
                    /** 当前列图标 */
                    const iconNode = row.children[column];
                    /** 当前列条目，最后一行可以不足整行 */
                    const item = items[column];
                    app.uiMgr.hideItemDesc(iconNode);
                    this._itemDataMap.set(iconNode, item);
                    iconNode.active = item !== undefined;
                    if (item !== undefined) {
                        /** 打开确认或装备详情弹窗的物品不再同时展示说明标签 */
                        const opensPopup = item.enhanceLevel !== undefined
                            || (!this._isHome && !app.combatData.isEndlessMode && item.itemId === 20012)
                            || (!this._isHome && (item.itemId === TREASURE_MAP_ITEM_ID
                                || app.dataConfig.getTable('consumableData')[item.itemId].itemType === 'battleBuff'));
                        /** 保留原品质和等级，碎片与穿戴状态随格子重新绑定。 */
                        const icon = iconNode.getComponent(ItemIcon);
                        icon.cityGold = item.itemId === 501;
                        icon.setData(item.enhanceLevel === undefined
                            ? { itemId: item.itemId, count: item.count, grade: 1, shop: true, descriptionEnabled: !opensPopup,
                                tagText: item.itemId === 20001 || item.itemId === 20002 ? '碎片' : undefined }
                            : { itemId: item.itemId, enhanceLevel: item.enhanceLevel, descriptionEnabled: false,
                                tagText: this._isHome && this._worn.has(item.uid) ? '穿戴' : undefined });
                    }
                }
            },
        });
        this.refreshItems();
        if (this._isHome) app.notification.on(AppEventType.UPDATE_HERO_PROFILE_EVENT, this.refreshItems, this);
        scrollView.scrollToTop(0);
    }

    /** 虚拟行初始化后装饰本实例，不替换原有交互。 */
    protected start() {
        /** 原背景保留触摸拦截和关闭事件 */
        const bg = this.views.windowBg.getChildByName('windowBg');
        for (const image of bg.getComponentsInChildren(Sprite)) image.spriteFrame = null;
        this.views.main.getChildByName('bg').getComponent(Sprite).enabled = false;
        this.views.backpack.getComponent(Sprite).enabled = false;
        this.views.tips.getChildByName('img').getComponent(Sprite).enabled = false;
        this.views.tips.getComponent(Label).color = Color.WHITE;
        /** 原关闭按钮 */
        const close = bg.getChildByPath('close/btn');
        this.caption(close, 'cross', '×', 52);
        this._empty = this.caption(this.node, 'emptyText', '暂无物品', 30);
        this._empty.active = this._itemDataMap.size === 0;
        this.applySkin(bg, close).catch(error => console.error('[BackpackPopWindow] 背包面板加载失败', error));
    }

    /** 关闭和空态使用独立文本 */
    private caption(parent: Node, name: string, text: string, size: number) {
        /** 文字节点 */
        const node = new Node(name);
        node.layer = parent.layer;
        parent.addChild(node);
        /** 标签样式 */
        const label = node.addComponent(Label);
        label.fontSize = size;
        label.lineHeight = size + 6;
        label.isBold = true;
        label.color = Color.WHITE;
        label.string = text;
        return node;
    }

    /** 背包内复用大厅切图，物品沿用原品质框。 */
    private async applySkin(bg: Node, close: Node) {
        // 资源到位前先清除旧框；背包内物品都有品级底，不再叠加普通紫色空槽。
        for (const row of this.views.content.children) {
            for (const icon of row.children) {
                icon.getChildByPath('bg/bg').getComponent(Sprite).enabled = false;
                /** 随复用节点切换的短标签 */
                const badge = icon.getChildByPath('tag/bg');
                badge.getComponent(Sprite).spriteFrame = null;
                badge.setPosition(19, 36);
                /** 角色碎片及穿戴状态 */
                const text = badge.getChildByName('txt').getComponent(Label);
                text.fontSize = 21;
                text.color = new Color(255, 219, 101);
            }
        }
        // 原下拉末项会挡住武器页签，菜单改为向上展开。
        this._sortButton.setPosition(-190, -383);
        this._sortList.getComponent(UITransform).setAnchorPoint(0.5, 0);
        this._sortList.setPosition(0, 30);
        this._sortList.addComponent(Sprite);
        this._sortList.getComponent(Layout).paddingTop = 10;
        this._sortList.getComponent(Layout).paddingBottom = 10;
        /** 原排序入口与三个选项 */
        const options = [this._sortButton, ...this._sortList.children];
        for (const option of options) {
            option.getComponent(UITransform).setContentSize(158, 60);
            option.getChildByPath('btn/img_dis').getComponent(Sprite).spriteFrame = null;
            /** 排序文字 */
            const text = option.getChildByPath('btn/txt').getComponent(Label);
            text.color = Color.WHITE;
            text.fontSize = 25;
        }
        this._sortArrow.getComponent(Sprite).enabled = false;
        this._sortArrow.setPosition(38, 0);
        this.caption(this._sortArrow, 'direction', '▲', 21);
        /** 本窗口使用的零件 */
        const [panel, title, dark, normal, selected, bar, tag] = await Promise.all(
            ['panel', 'title', 'btn_dark', 'tab_off', 'tab_on', 'bar', 'tag_bg'].map(
                key => app.loadResMgr.loadAsset<SpriteFrame>(key + '/spriteFrame', SpriteFrame, 'lobbyArt')));
        if (!isValid(this.node, true) || this.isClosing) return;
        /** 替换图片，不改按钮热区 */
        const paint = (node: Node, frame: SpriteFrame, width: number, height: number) => {
            /** 预制体图片 */
            const sprite = node.getComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.spriteFrame = frame;
            sprite.color = Color.WHITE;
            sprite.type = frame.insetLeft > 0 ? Sprite.Type.SLICED : Sprite.Type.SIMPLE;
            node.getComponent(UITransform).setContentSize(width, height);
        };
        paint(bg.getChildByName('bg_2'), panel, 680, 924);
        paint(bg.getChildByName('title'), title, 420, 100);
        bg.getChildByPath('title/titleTxt').getComponent(Label).color = new Color(255, 219, 101);
        paint(close.getChildByName('img'), dark, 82, 82);
        for (const image of this._filterImages) {
            paint(image.parent.getChildByName('img_1'), normal, 178, 88);
            paint(image, selected, 178, 88);
        }
        this._panel = panel;
        this.refreshFilterTags();
        paint(this._sortList, panel, 182, 200);
        for (const option of options) {
            paint(option.getChildByPath('btn/img_dis'), option === this._sortButton ? dark : bar, 158, 60);
        }
        for (const row of this.views.content.children) {
            for (const icon of row.children) {
                paint(icon.getChildByPath('tag/bg'), tag, 66, 28);
                icon.getComponent(ItemIcon).setCityGoldTip(null, panel);
            }
        }
    }

    /** 使用现有节点名称缓存筛选和排序按钮，只绑定一次事件 */
    private initializeBackpackControls() {
        /** 内置背景中的标签布局 */
        const layout = this.views['windowBg'].getChildByName('windowBg').getChildByName('layout');
        for (let index = 1; index <= 5; index++) {
            /** 当前类别标签 */
            const tag = layout.getChildByName(`tag_${index}`);
            /** 标签背景容器 */
            const root = tag.getChildByName('btn').getChildByName('root');
            root.getChildByName('img_1').active = true;
            this._filterTags.push(tag);
            this._filterImages.push(root.getChildByName('img_2'));
            this.bindClickEvent(tag, () => {
                this._filterType = index;
                this.refreshFilterTags();
                this.setSortExpanded(false);
                this.refreshItems();
                this.views['backpack'].getComponent(ScrollView).scrollToTop(0);
            });
        }
        this.refreshFilterTags();
        this._sortButton = this.views['main'].getChildByName('type_1');
        /** 排序按钮内容容器 */
        const sortContent = this._sortButton.getChildByName('btn');
        this._sortList = sortContent.getChildByName('list');
        this._sortLabel = sortContent.getChildByName('txt').getComponent(Label);
        this._sortArrow = sortContent.getChildByName('arrow');
        this._sortList.active = false;
        this._sortArrow.setScale(1, 1, this._sortArrow.scale.z);
        for (let index = 1; index <= 3; index++) {
            /** 背包选项依次为默认、等级、品级，映射到实际排序模式 */
            const mode = index === 1 ? 3 : index - 1;
            /** 当前排序选项 */
            const option = this._sortList.getChildByName(`type_${index}`);
            /** 预制体已有的排序文字 */
            const label = option.getChildByName('btn').getChildByName('txt').getComponent(Label).string;
            if (mode === this._sortMode) this._sortLabel.string = label;
            this.bindClickEvent(option, () => {
                this._sortAscending = mode === this._sortMode ? !this._sortAscending : true;
                this._sortMode = mode;
                this._sortLabel.string = label;
                this.setSortExpanded(false);
                this.refreshItems();
                this.views['backpack'].getComponent(ScrollView).scrollToTop(0);
            });
        }
        this._sortButton.on(Node.EventType.TOUCH_END, this.onSortButtonTouch, this);
    }

    /** 选中标签点亮背景并放大，其他标签恢复原始大小 */
    private refreshFilterTags() {
        for (let index = 0; index < this._filterTags.length; index++) {
            /** 当前标签是否选中 */
            const selected = index === this._filterType - 1;
            /** 当前标签显示缩放 */
            const scale = selected ? 1.2 : 1;
            this._filterImages[index].active = selected;
            if (this._panel) {
                /** 选中态金底深色字 */
                const text = this._filterImages[index].parent.getChildByName('txt').getComponent(Label);
                text.enableOutline = false;
                text.color = selected ? new Color(40, 26, 10) : Color.WHITE;
            }
            this._filterTags[index].setScale(scale, scale, this._filterTags[index].scale.z);
        }
    }

    /** 排序选项的触摸冒泡时不重新展开列表 */
    private onSortButtonTouch(event: EventTouch) {
        /** 本次触摸的原始节点 */
        const target = event.target as Node;
        if (target !== this._sortList && !target.isChildOf(this._sortList)) {
            this.setSortExpanded(!this._sortList.active);
            app.audioMgr.playClickClip();
        }
    }

    /** 只在列表展开期间监听画布触摸 */
    private setSortExpanded(expanded: boolean) {
        this._sortList.active = expanded;
        this._sortArrow.setScale(1, expanded ? -1 : 1, this._sortArrow.scale.z);
        if (this._sortTouchRoot !== null) {
            this._sortTouchRoot.off(Node.EventType.TOUCH_START, this.onSortOutsideTouch, this, true);
            this._sortTouchRoot = null;
        }
        if (expanded) {
            this._sortTouchRoot = director.getScene().getComponentInChildren(Canvas).node;
            this._sortTouchRoot.on(Node.EventType.TOUCH_START, this.onSortOutsideTouch, this, true);
        }
    }

    /** 点击排序区域之外时收起下拉列表 */
    private onSortOutsideTouch(event: EventTouch) {
        /** 本次触摸的原始节点 */
        const target = event.target as Node;
        if (target !== this._sortButton && !target.isChildOf(this._sortButton)) this.setSortExpanded(false);
    }

    /** 局外展示装备表与消耗品表对应的实际库存 */
    private getItems(): BackpackItem[] {
        if (!this._isHome) {
            /** 传送符可使用局外库存，展示合并但不写入战利品。 */
            const items = app.combatData.getBattleBackpackItems();
            /** 仓库中可供本局使用的传送符箓。 */
            const teleport = app.userModel.getConsumableItems().find(item => item.itemId === 20012);
            if (teleport !== undefined) {
                /** 背包中已有的同类传送符箓条目。 */
                const current = items.find(item => item.itemId === 20012);
                if (current === undefined) items.push(teleport);
                else current.count += teleport.count;
            }
            return items;
        }
        /** 保留独立编号和强化等级的装备库存 */
        const items: BackpackItem[] = app.userModel.equipment.getAllInstances().map(item => ({ ...item, count: 1 }));
        items.push(...app.userModel.getConsumableItems());
        return items;
    }

    /** 按需刷新数据，强化事件更新等级并复用现有可见节点 */
    private refreshItems() {
        this.hideItemDescription();
        /** 当前模式对应的背包快照，比较前缓存配置与原始顺序 */
        const entries = this.getItems().map((item, index) => {
            /** 非装备统一归入道具，不查询装备配置 */
            const row = item.enhanceLevel === undefined ? null : app.userModel.equipment.getRow(item.itemId);
            return { item, index, part: row === null ? 6 : EQUIPMENT_PARTS.indexOf(row.itemType), grade: row === null ? 1 : row.grade };
        }).filter(entry => this._filterType === 1 ||
            (this._filterType === 2 && entry.part === 3) ||
            (this._filterType === 3 && entry.part < 3) ||
            (this._filterType === 4 && entry.part >= 4 && entry.part < 6) ||
            (this._filterType === 5 && entry.part === 6));
        /** 数值排序方向，默认模式始终保持部位顺序 */
        const direction = this._sortAscending ? 1 : -1;
        entries.sort((left, right) => {
            /** 道具与装备的类别差值，等级模式不参与类别排序 */
            const categoryDifference = Number(left.part === 6) - Number(right.part === 6);
            if (this._sortMode !== 1 && categoryDifference !== 0) {
                // 默认升序道具在前、倒序在后，品级模式始终将道具放在末尾。
                return this._sortMode === 3 ? -categoryDifference * direction : categoryDifference;
            }
            /** 左侧条目的强化等级排序值 */
            const leftLevel = left.item.enhanceLevel === undefined ? 0 : left.item.enhanceLevel;
            /** 右侧条目的强化等级排序值 */
            const rightLevel = right.item.enhanceLevel === undefined ? 0 : right.item.enhanceLevel;
            /** 当前模式的比较结果 */
            const difference = this._sortMode === 1 ? (leftLevel - rightLevel) * direction :
                this._sortMode === 2 ? (left.grade - right.grade) * direction :
                    left.part - right.part || (left.grade - right.grade) * direction;
            return difference || left.index - right.index;
        });
        /** 排序后的物品快照，不修改实际库存和局内暂存顺序 */
        const items = entries.map(entry => entry.item);
        /** 按网格列数划分的虚拟行数据 */
        const rows: BackpackItem[][] = [];
        for (let index = 0; index < items.length; index += this._columnCount) rows.push(items.slice(index, index + this._columnCount));
        this._list.setDataList(rows);
        if (this._empty) this._empty.active = rows.length === 0;
    }

    /** 开始滑动或刷新数据时收起描述，后续惯性与回弹不再取消新的展示 */
    private hideItemDescription() {
        app.uiMgr.hideItemDesc(this.node);
    }

    /** 点击当前装备按局内外入口打开详情，消耗品不打开装备窗口 */
    private onItemClick(iconNode: Node) {
        /** 图标复用后的当前条目 */
        const item = this._itemDataMap.get(iconNode);
        if (!this._isHome && !app.combatData.isEndlessMode && item.itemId === 20012) {
            /** 确认后才关闭背包并请求使用，取消时保留背包及道具。 */
            const data: ItemPopWindowData = {
                itemId: item.itemId,
                name: app.dataConfig.getTable('consumableData')[item.itemId].name,
                quantity: 1,
                title: '是否使用',
                autoShowDescription: true,
                onConfirm: () => {
                    this.closeSelf();
                    app.notification.emit(AppEventType.BATTLE_EVACUATE_REQUEST);
                },
            };
            app.uiMgr.showUniqueWindow(AppEventType.GAME_ITEM_POP_WINDOW, data).catch(error => {
                console.error('[BackpackPopWindow] 传送符箓使用确认窗口打开失败', error);
            });
            return;
        }
        if (!this._isHome && item.enhanceLevel === undefined && app.dataConfig.getTable('consumableData')[item.itemId].itemType === 'battleBuff') {
            /** 使用当前配置文案，展示物品使用确认。 */
            const row = app.dataConfig.getTable('consumableData')[item.itemId];
            /** 当前操作的初始化参数。 */
            const data: ItemPopWindowData = {
                itemId: item.itemId, name: row.name, quantity: 1,
                title: '是否使用',
                autoShowDescription: true,
                onConfirm: () => { app.userModel.useBattleBuff(item.itemId); },
            };
            app.uiMgr.showUniqueWindow(AppEventType.GAME_ITEM_POP_WINDOW, data).catch(error => console.error('[BackpackPopWindow] 增益道具窗口打开失败', error));
            return;
        }
        if (!this._isHome && item.itemId === TREASURE_MAP_ITEM_ID) {
            /** 展示寻龙宝图使用确认，确认后才消耗道具 */
            const data: ItemPopWindowData = {
                itemId: item.itemId,
                name: app.dataConfig.getTable('consumableData')[item.itemId].name,
                quantity: 1,
                title: '是否使用',
                autoShowDescription: true,
                onConfirm: () => { app.userModel.useTreasureMap(); },
            };
            app.uiMgr.showUniqueWindow(AppEventType.GAME_ITEM_POP_WINDOW, data).catch(error => {
                console.error('[BackpackPopWindow] 寻龙宝图使用窗口打开失败', error);
            });
            return;
        }
        if (item.enhanceLevel !== undefined && !this._openingDetails) {
            this._openingDetails = true;
            app.audioMgr.playClickClip();
            /** 局外使用真实实例并隐藏穿戴区，局内只读展示暂存装备 */
            const data = this._isHome
                ? { heroId: app.userModel.useHeroId, uid: item.uid, hideEquip: true }
                : { item: { itemId: item.itemId, enhanceLevel: item.enhanceLevel,
                    ...(item.baseValues === undefined ? {} : { baseValues: [...item.baseValues] }),
                    ...(item.weaponFeatures === undefined ? {} : { weaponFeatures: item.weaponFeatures.map(feature => ({ ...feature })) }),
                    weaponDamageBonusPercent: item.weaponDamageBonusPercent } };
            app.uiMgr.showWindow(AppEventType.GAME_EQUIP_POP_WINDOW, data).catch(error => {
                console.error('[BackpackPopWindow] 装备详情打开失败', error);
            }).finally(() => {
                this._openingDetails = false;
            });
        }
    }

    /** 用户关闭背包时立即衔接教程，销毁清场不触发后续步骤 */
    public closeWindow() {
        if (!this._isHome && app.combatData.mapId === 0) app.combatData.commonBattleHUD.onNoviceBackpackClosed();
        super.closeWindow();
    }

    /** 关闭动画结束后释放本窗口暂停来源 */
    protected onDestroy() {
        if (this._sortTouchRoot !== null) {
            this._sortTouchRoot.off(Node.EventType.TOUCH_START, this.onSortOutsideTouch, this, true);
        }
        this._itemDataMap.clear();
        if (!this._isHome) {
            this._pauseSystem.resume(BattlePauseReason.BACKPACK);
        }
        super.onDestroy();
    }
}

