import { _decorator, instantiate, isValid, Layout, Node, ScrollView, UITransform } from 'cc';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { CommonPopupWindow } from './commonPopupWindow';
import { ItemIcon } from '../common/itemIcon';
import { BattleBackpackItem } from '../../model/combatData';
import { BattlePauseReason, BattlePauseSystem } from '../battle/systems/battlePauseSystem';

/** 组件注册装饰器 */
const { ccclass } = _decorator;

/** 背包窗口初始化参数 */
export interface BackpackWindowData {
    /** 打开窗口时所属战斗的暂停管理器 */
    pauseSystem: BattlePauseSystem;
}

/** 临时背包弹窗，按可见行复用图标节点 */
@ccclass('backpackPopWindow')
export class BackpackPopWindow extends CommonPopupWindow {
    /** 当前窗口所属战斗的暂停管理器 */
    private _pauseSystem: BattlePauseSystem;
    /** 复用图标当前绑定的背包条目 */
    private _itemDataMap = new Map<Node, BattleBackpackItem>();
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
        this._pauseSystem = data.pauseSystem;
        this.spawnWindowBg('临时背包', 'prefab/windowBg').catch(error => {
            console.error('[BackpackPopWindow] 背包背景加载失败', error);
            if (isValid(this.node, true)) this.closeWindow();
        });
        /** 背包滚动组件 */
        const scrollView = this.views['backpack'].getComponent(ScrollView);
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
        const list = this.createVerticalVirtualList<BattleBackpackItem[]>({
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
        /** 打开时读取一次快照，暂停期间无需持续刷新 */
        const items = app.combatData.getBattleBackpackItems();
        /** 按网格列数划分的虚拟行数据 */
        const rows: BattleBackpackItem[][] = [];
        for (let index = 0; index < items.length; index += columnCount) rows.push(items.slice(index, index + columnCount));
        list.setDataList(rows);
        scrollView.scrollToTop(0);
    }

    /** 点击当前绑定的装备打开只读详情，消耗品不打开装备窗口 */
    private onItemClick(iconNode: Node) {
        /** 图标复用后的当前条目 */
        const item = this._itemDataMap.get(iconNode);
        if (item.enhanceLevel !== undefined && !this._openingDetails) {
            this._openingDetails = true;
            app.audioMgr.playClickClip();
            app.uiMgr.showWindow(AppEventType.GAME_EQUIP_POP_WINDOW, {
                item: { itemId: item.itemId, enhanceLevel: item.enhanceLevel },
            }).catch(error => {
                console.error('[BackpackPopWindow] 装备详情打开失败', error);
            }).finally(() => {
                this._openingDetails = false;
            });
        }
    }

    /** 关闭动画结束后释放本窗口暂停来源 */
    protected onDestroy() {
        this._itemDataMap.clear();
        this._pauseSystem.resume(BattlePauseReason.BACKPACK);
        super.onDestroy();
    }
}
