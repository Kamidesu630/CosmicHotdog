import { Component, instantiate, Node, ScrollView, UITransform, Vec2 } from 'cc';

/** 固定高度纵向虚拟列表配置 */
export interface VerticalVirtualListConfig<T> {
    /** 滚动组件 */
    scrollView: ScrollView;
    /** 内容容器节点 */
    contentNode: Node;
    /** 列表项模板节点 */
    templateNode: Node;
    /** 单条列表项步进高度 */
    itemStepHeight: number;
    /** 内容顶部边距 */
    paddingTop: number;
    /** 内容底部边距，未指定时不额外留白 */
    paddingBottom?: number;
    /** 列表项横向坐标 */
    itemLocalX: number;
    /** 可视区域外的缓冲条数 */
    bufferCount: number;
    /** 创建或复用节点后的固定初始化 */
    initItemNode: (itemNode: Node) => void;
    /** 将数据渲染到已绑定节点 */
    renderItem: (itemNode: Node, data: T, dataIndex: number) => void;
}

/** 固定高度纵向虚拟列表 */
export class VerticalVirtualList<T> {
    /** 所属界面组件，用于逐帧节流 */
    private _owner: Component;

    /** 列表配置 */
    private _config: VerticalVirtualListConfig<T>;

    /** 当前数据列表 */
    private _dataList: T[] = [];

    /** 列表项节点池 */
    private _itemNodePool: Node[] = [];

    /** 节点当前绑定的数据下标 */
    private _nodeDataIndexMap: Map<Node, number> = new Map();

    /** 数据下标当前绑定的节点 */
    private _dataIndexNodeMap: Map<number, Node> = new Map();

    /** 当前虚拟窗口首条数据下标 */
    private _firstDataIndex: number = -1;

    /** 滚动刷新是否已排入本帧队列 */
    private _isScrollRefreshQueued: boolean = false;

    /** 绑定虚拟列表实例的滚动刷新回调 */
    private _flushScrollRefreshCallback: () => void;

    public constructor(owner: Component, config: VerticalVirtualListConfig<T>) {
        this._owner = owner;
        this._config = config;
        this._flushScrollRefreshCallback = this.flushScrollRefresh.bind(this);
        this._config.scrollView.node.on(ScrollView.EventType.SCROLLING, this.onScrolling, this);
    }

    /** 设置列表数据并立即刷新当前可见范围 */
    public setDataList(dataList: T[]) {
        this._dataList = dataList;
        this.ensureItemNodePool();
        this.updateContentHeight();
        /** 数据缩减后将滚动位置收敛到新边界，避免筛选或消耗物品后停在空白区 */
        const scrollOffset = this._config.scrollView.getScrollOffset();
        /** 当前内容允许的最大纵向偏移 */
        const maxOffsetY = Math.max(0, this._config.contentNode.getComponent(UITransform).height
            - this._config.scrollView.view.getComponent(UITransform).height);
        if (scrollOffset.y < 0 || scrollOffset.y > maxOffsetY) {
            this._config.scrollView.stopAutoScroll();
            this._config.scrollView.scrollToOffset(new Vec2(scrollOffset.x, Math.max(0, Math.min(scrollOffset.y, maxOffsetY))), 0);
        }
        if (this._dataList.length <= 0) {
            this.clearBinding();
            return;
        }
        this._firstDataIndex = -1;
        this.refreshVisibleItem(true);
    }

    /** 按数据下标刷新当前已显示的单项 */
    public refreshBoundItem(dataIndex: number) {
        const itemNode = this._dataIndexNodeMap.get(dataIndex);
        if (itemNode === undefined) {
            return;
        }
        this._config.renderItem(itemNode, this._dataList[dataIndex], dataIndex);
    }

    /** 程序定位滚动位置后立即同步可见节点，不等待滚动事件 */
    public refreshVisibleItems() {
        this.refreshVisibleItem(false);
    }

    /** 滚动时延迟到本帧末尾合并刷新 */
    private onScrolling() {
        if (this._isScrollRefreshQueued) {
            return;
        }
        this._isScrollRefreshQueued = true;
        this._owner.scheduleOnce(this._flushScrollRefreshCallback, 0);
    }

    /** 执行本帧滚动刷新 */
    private flushScrollRefresh() {
        this._isScrollRefreshQueued = false;
        this.refreshVisibleItem(false);
    }

    /** 创建满足可视区容量的节点池 */
    private ensureItemNodePool() {
        const viewHeight = this._config.scrollView.view.getComponent(UITransform).height;
        const needCount = Math.ceil(viewHeight / this._config.itemStepHeight) + this._config.bufferCount;
        while (this._itemNodePool.length < needCount) {
            const itemNode = this._itemNodePool.length === 0
                ? this._config.templateNode
                : instantiate(this._config.templateNode);
            if (itemNode.parent === null) {
                this._config.contentNode.addChild(itemNode);
            }
            this._config.initItemNode(itemNode);
            this._itemNodePool.push(itemNode);
        }
    }

    /** 增量刷新当前可见范围 */
    private refreshVisibleItem(forceRefresh: boolean) {
        const poolCount = this._itemNodePool.length;
        const dataCount = this._dataList.length;
        if (poolCount <= 0 || dataCount <= 0) {
            return;
        }

        const nextFirstDataIndex = this.getFirstVisibleDataIndex(dataCount, poolCount);
        if (!forceRefresh && nextFirstDataIndex === this._firstDataIndex) {
            return;
        }

        const previousFirstDataIndex = this._firstDataIndex;
        if (forceRefresh || previousFirstDataIndex < 0) {
            this.rebindVisibleRangeFully(nextFirstDataIndex, poolCount, dataCount);
            this._firstDataIndex = nextFirstDataIndex;
            return;
        }

        const dataIndexDelta = nextFirstDataIndex - previousFirstDataIndex;
        if (Math.abs(dataIndexDelta) >= poolCount) {
            this.rebindVisibleRangeFully(nextFirstDataIndex, poolCount, dataCount);
            this._firstDataIndex = nextFirstDataIndex;
            return;
        }

        if (dataIndexDelta > 0) {
            for (let step = 1; step <= dataIndexDelta; step++) {
                const outgoingDataIndex = previousFirstDataIndex + step - 1;
                const incomingDataIndex = previousFirstDataIndex + poolCount + step - 1;
                const itemNode = this.getItemNodeByDataIndex(outgoingDataIndex);
                if (itemNode === undefined) {
                    this.rebindVisibleRangeFully(nextFirstDataIndex, poolCount, dataCount);
                    this._firstDataIndex = nextFirstDataIndex;
                    return;
                }
                this.bindItemNodeToDataIndex(itemNode, incomingDataIndex, dataCount);
            }
            this._firstDataIndex = nextFirstDataIndex;
            return;
        }

        for (let step = 1; step <= -dataIndexDelta; step++) {
            const outgoingDataIndex = previousFirstDataIndex + poolCount - step;
            const incomingDataIndex = previousFirstDataIndex - step;
            const itemNode = this.getItemNodeByDataIndex(outgoingDataIndex);
            if (itemNode === undefined) {
                this.rebindVisibleRangeFully(nextFirstDataIndex, poolCount, dataCount);
                this._firstDataIndex = nextFirstDataIndex;
                return;
            }
            this.bindItemNodeToDataIndex(itemNode, incomingDataIndex, dataCount);
        }
        this._firstDataIndex = nextFirstDataIndex;
    }

    /** 整段重绑节点，仅用于首次显示、数据变更与跨屏滚动 */
    private rebindVisibleRangeFully(firstDataIndex: number, poolCount: number, dataCount: number) {
        this._dataIndexNodeMap.clear();
        this._nodeDataIndexMap.clear();
        for (let i = 0; i < poolCount; i++) {
            this.bindItemNodeToDataIndex(this._itemNodePool[i], firstDataIndex + i, dataCount);
        }
    }

    /** 将单个节点绑定到指定数据 */
    private bindItemNodeToDataIndex(itemNode: Node, dataIndex: number, dataCount: number) {
        const oldDataIndex = this._nodeDataIndexMap.get(itemNode);
        if (oldDataIndex !== undefined) {
            this._dataIndexNodeMap.delete(oldDataIndex);
        }
        if (dataIndex < 0 || dataIndex >= dataCount) {
            this._nodeDataIndexMap.delete(itemNode);
            itemNode.active = false;
            return;
        }

        itemNode.active = true;
        itemNode.setPosition(
            this._config.itemLocalX,
            -this._config.paddingTop - (dataIndex + 0.5) * this._config.itemStepHeight,
            0,
        );
        this._nodeDataIndexMap.set(itemNode, dataIndex);
        this._dataIndexNodeMap.set(dataIndex, itemNode);
        this._config.renderItem(itemNode, this._dataList[dataIndex], dataIndex);
    }

    /** 查询当前绑定指定数据的节点 */
    private getItemNodeByDataIndex(dataIndex: number) {
        return this._dataIndexNodeMap.get(dataIndex);
    }

    /** 计算当前可视首条数据下标 */
    private getFirstVisibleDataIndex(dataCount: number, poolCount: number) {
        const scrollOffsetY = Math.max(0, this._config.scrollView.getScrollOffset().y);
        const firstVisibleDataIndex = Math.floor(scrollOffsetY / this._config.itemStepHeight);
        const maxFirstDataIndex = Math.max(0, dataCount - poolCount);
        return Math.min(maxFirstDataIndex, firstVisibleDataIndex);
    }

    /** 更新内容容器总高度 */
    private updateContentHeight() {
        const contentTransform = this._config.contentNode.getComponent(UITransform);
        const viewHeight = this._config.scrollView.view.getComponent(UITransform).height;
        /** 可选底部留白，未配置的现有列表保持原高度规则 */
        const paddingBottom = this._config.paddingBottom === undefined ? 0 : this._config.paddingBottom;
        const contentHeight = this._config.paddingTop + this._dataList.length * this._config.itemStepHeight + paddingBottom;
        contentTransform.setContentSize(contentTransform.width, Math.max(viewHeight, contentHeight));
    }

    /** 清理全部节点绑定 */
    private clearBinding() {
        this._dataIndexNodeMap.clear();
        this._nodeDataIndexMap.clear();
        this._firstDataIndex = -1;
        for (let i = 0; i < this._itemNodePool.length; i++) {
            this._itemNodePool[i].active = false;
        }
    }
}
