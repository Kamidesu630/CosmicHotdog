import { _decorator, instantiate, isValid, Layout, Node, ScrollView, UITransform } from 'cc';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { CommonPopupWindow } from './commonPopupWindow';
import { ItemIcon } from '../common/itemIcon';
import { BattleBackpackItem } from '../../model/combatData';
import { BattlePauseReason, BattlePauseSystem } from '../battle/systems/battlePauseSystem';
import type { VerticalVirtualList } from '../../framework/base/verticalVirtualList';

/** 组件注册装饰器 */
const { ccclass } = _decorator;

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

    constructor() {
        super();
        this.views['windowBg'] = null;
        this.views['backpack'] = null;
        this.views['content'] = null;
        this.views['item'] = null;
    }

    public initUI(data: BackpackWindowData) {
        super.initUI(data);
        this.addListener(data);
    }

    /** 初始化固定节点、虚拟列表和窗口背景 */
    private addListener(data: BackpackWindowData) {
        this._isHome = 'mode' in data;
        if ('pauseSystem' in data) this._pauseSystem = data.pauseSystem;
        this.spawnWindowBg(this._isHome ? '背包' : '临时背包', 'prefab/windowBg').catch(error => {
            console.error('[BackpackPopWindow] 背包背景加载失败', error);
            if (isValid(this.node, true)) this.closeWindow();
        });
        /** 背包滚动组件 */
        const scrollView = this.views['backpack'].getComponent(ScrollView);
        scrollView.node.on(ScrollView.EventType.SCROLLING, this.hideItemDescription, this);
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
                    this._itemDataMap.set(iconNode, item);
                    iconNode.active = item !== undefined;
                    if (item !== undefined) {
                        iconNode.getComponent(ItemIcon).setData(item.enhanceLevel === undefined
                            ? { itemId: item.itemId, count: item.count, grade: 1 }
                            : { itemId: item.itemId, enhanceLevel: item.enhanceLevel });
                    }
                }
            },
        });
        this.refreshItems();
        if (this._isHome) app.notification.on(AppEventType.UPDATE_HERO_PROFILE_EVENT, this.refreshItems, this);
        scrollView.scrollToTop(0);
    }

    /** 局外展示装备表与消耗品表对应的实际库存 */
    private getItems(): BackpackItem[] {
        if (!this._isHome) return app.combatData.getBattleBackpackItems();
        /** 保留独立编号和强化等级的装备库存 */
        const items: BackpackItem[] = app.userModel.equipment.getAllInstances().map(item => ({ ...item, count: 1 }));
        items.push(...app.userModel.getConsumableItems());
        return items;
    }

    /** 按需刷新数据，强化事件更新等级并复用现有可见节点 */
    private refreshItems() {
        this.hideItemDescription();
        /** 当前模式对应的背包快照 */
        const items = this.getItems();
        /** 按网格列数划分的虚拟行数据 */
        const rows: BackpackItem[][] = [];
        for (let index = 0; index < items.length; index += this._columnCount) rows.push(items.slice(index, index + this._columnCount));
        this._list.setDataList(rows);
    }

    /** 列表滚动或数据复用时收起描述，避免显示在旧物品位置 */
    private hideItemDescription() {
        app.uiMgr.hideItemDesc(this.node);
    }

    /** 点击当前装备按局内外入口打开详情，消耗品不打开装备窗口 */
    private onItemClick(iconNode: Node) {
        /** 图标复用后的当前条目 */
        const item = this._itemDataMap.get(iconNode);
        if (item.enhanceLevel !== undefined && !this._openingDetails) {
            this._openingDetails = true;
            app.audioMgr.playClickClip();
            /** 局外使用真实实例并隐藏穿戴区，局内只读展示暂存装备 */
            const data = this._isHome
                ? { heroId: app.userModel.useHeroId, uid: item.uid, hideEquip: true }
                : { item: { itemId: item.itemId, enhanceLevel: item.enhanceLevel } };
            app.uiMgr.showWindow(AppEventType.GAME_EQUIP_POP_WINDOW, data).catch(error => {
                console.error('[BackpackPopWindow] 装备详情打开失败', error);
            }).finally(() => {
                this._openingDetails = false;
            });
        }
    }

    /** 关闭动画结束后释放本窗口暂停来源 */
    protected onDestroy() {
        this._itemDataMap.clear();
        if (!this._isHome) this._pauseSystem.resume(BattlePauseReason.BACKPACK);
        super.onDestroy();
    }
}
