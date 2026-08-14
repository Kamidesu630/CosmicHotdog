import { _decorator, assetManager, Color, ImageAsset, instantiate, Label, Node, ScrollView, Sprite, SpriteFrame, UITransform } from 'cc';
import app from '../../app';
import { BaseWindow } from '../../framework/base/baseWindow';
import { platformAdapterService, WechatAvatarDecodeApi } from '../../service/platformAdapterService';
const { ccclass } = _decorator;

interface LeaderboardWindowData {
    /** 排行榜类型（level/survival）。 */
    rankType?: string;
    /** 外部传入排行榜数据。 */
    rankList?: RankDataItem[];
    /** 外部传入“我的数据”。 */
    selfRankItem?: RankDataItem;
}

interface RankDataItem {
    /** 玩家唯一ID。 */
    uid?: string | number;
    /** 玩家昵称。 */
    name?: string;
    /** 玩家头像地址。 */
    avatar?: string;
    /** 排行榜数值（关卡/分数）。 */
    value?: number | string;
    /** 允许透传扩展字段。 */
    [key: string]: unknown;
}

interface RankNodeViewRefs {
    /** 名字文本组件。 */
    nameLabel: Label | null;
    /** 头像精灵组件。 */
    avatarSprite: Sprite | null;
    /** 数值文本组件。 */
    valueLabel: Label | null;
    /** 名次图标精灵组件。 */
    rankIconSprite: Sprite | null;
    /** 名次数字节点。 */
    rankLabelNode: Node | null;
    /** 名次数字文本组件。 */
    rankLabel: Label | null;
    /** 前三特殊底板节点。 */
    topRankBgNode: Node | null;
    /** 普通底板节点。 */
    commonBgNode: Node | null;
    /** 前三特殊底板精灵组件。 */
    topRankBgSprite: Sprite | null;
    /** 头像外框精灵组件。 */
    headBgSprite: Sprite | null;
}

type RankType = 'level' | 'survival';

@ccclass('leaderboardWindow')
export class LeaderboardWindow extends BaseWindow {
    /** 排行榜数据（已排序）。 */
    private _rankList: RankDataItem[] = [];
    /** 当前榜单类型。 */
    private _rankType: RankType = 'level';
    /** 当前“我的排行数据”。 */
    private _selfRankItem: RankDataItem = null;
    /** 动态创建的榜单节点（不包含模板节点）。 */
    private _dynamicRankNodeList: Node[] = [];
    /** 虚拟列表节点池（包含模板节点）。 */
    private _virtualRankNodePool: Node[] = [];
    /** 节点池每个节点当前绑定的数据下标。 */
    private _virtualNodeDataIndexMap: WeakMap<Node, number> = new WeakMap();
    /** 数据下标到节点的映射（用于增量复用，避免整池重绑）。 */
    private _virtualDataIndexNodeMap: Map<number, Node> = new Map();
    /** 排行项节点组件缓存（避免滚动中重复 getChildByName/getComponent）。 */
    private _rankNodeViewRefMap: WeakMap<Node, RankNodeViewRefs> = new WeakMap();
    /** 单条排行榜步进高度（节点高度+间距）。 */
    private _rankItemPitch = 0;
    /** 单条排行榜节点高度。 */
    private _rankItemHeight = 0;
    /** 可视区域高度。 */
    private _rankViewHeight = 0;
    /** 当前窗口滚动组件。 */
    private _rankScrollView: ScrollView | null = null;
    /** 当前虚拟列表首条数据下标。 */
    private _virtualFirstDataIndex = -1;
    /** 模板节点初始X坐标。 */
    private _templatePosX = 0;
    /** 模板节点初始Y坐标。 */
    private _templatePosY = 0;
    /** 排行项之间固定间距。 */
    private readonly _rankItemSpacing = 16.5;
    /** 虚拟列表缓冲条数。 */
    private readonly _virtualBufferCount = 2;
    /** 列表尾部额外留白，避免最后一条贴边。 */
    private readonly _rankListTailPadding = 20;
    /** 榜单列表最多显示条数。 */
    private readonly _maxRankListCount = 100;
    /** 名次超出上限时的统一显示文案。 */
    private readonly _overflowRankText = '100+';
    /** 前三头像框颜色（白色）。 */
    private readonly _topRankHeadColor = new Color(255, 255, 255, 255);
    /** 非前三头像框颜色（浅金色）。 */
    private readonly _commonRankHeadColor = new Color(254, 239, 174, 255);
    /** 前三名奖杯图标路径。 */
    private readonly _topRankIconPathList = [
        'img/icon_leaderboardWindow_1/spriteFrame',
        'img/icon_leaderboardWindow_2/spriteFrame',
        'img/icon_leaderboardWindow_3/spriteFrame',
    ];

    /** 前三名特殊底板路径 */
    private readonly _topRankBgPathList = [
        'img/img_leaderboardWindow_bg_1/spriteFrame',
        'img/img_leaderboardWindow_bg_2/spriteFrame',
        'img/img_leaderboardWindow_bg_3/spriteFrame',
    ];
    /** 前三名奖杯缓存帧（滚动时同步赋值，避免闪动）。 */
    private _topRankIconFrameList: Array<SpriteFrame | null> = [];
    /** 前三名底板缓存帧（滚动时同步赋值，避免闪动）。 */
    private _topRankBgFrameList: Array<SpriteFrame | null> = [];
    /** 头像默认 SpriteFrame 缓存（空头像时回退）。 */
    private _defaultAvatarFrameMap: WeakMap<Sprite, SpriteFrame | null> = new WeakMap();
    /** 远程头像帧缓存（微信头像 URL -> SpriteFrame）。 */
    private _remoteAvatarFrameMap: Map<string, SpriteFrame> = new Map();
    /** 远程头像加载任务缓存（防止同 URL 并发重复下载）。 */
    private _remoteAvatarTaskMap: Map<string, Promise<SpriteFrame | null>> = new Map();
    /** 滚动期间标记（用于头像加载降级）。 */
    private _isRankScrolling = false;
    /** 滚动刷新节流标记（每帧最多执行一次可见区刷新）。 */
    private _isScrollRefreshQueued = false;

    constructor(){
        super();
        this.views['content'] = null;
        this.views['player'] = null;
        this.views['close'] = null;
        this.views['view'] = null;

        this.views['topUi'] = null;
        this.views['downUi'] = null;
        this.views['scrollview'] = null;
    }

    public initUI(data?: LeaderboardWindowData){
        super.initUI();
        this.addListener();
        void this.initRankSystem(data);
    }
    
    public addListener(){
        this.bindClickEvent(this.views['close'], this.onClickClose);

        this.UiAutoScaler.push(this.views['topUi']);
        this.UiAutoScaler.push(this.views['downUi']);
        this.UiAutoScaler.push(this.views['scrollview']);
        this.initAutoScaler(0.1,1);
        this.updateAutoScaler(0.1,1);
    }

    /** 点击关闭。 */
    private onClickClose() {
        this.closeSelf();
    }

    /** 初始化排行榜系统。 */
    private async initRankSystem(data?: LeaderboardWindowData) {
        this._rankType = this.getRankType(data);
        this.adaptMainListAreaHeightByScreen();
        this._selfRankItem = data?.selfRankItem ? this.normalizeRankItem(data.selfRankItem) : this.getDefaultSelfRankItem();
        this._selfRankItem = await this.patchSelfRankItemByWechatProfile(this._selfRankItem);
        this.updateRankTitleByType();
        await this.buildRealRankList(data);
        await this.preloadSelfAvatarForFirstShow();

        if (!this.node) {
            return;
        }
        await this.preloadTopRankStyleFrames();
        this.refreshRankListView();
        this.updatePlayerInfo(this._selfRankItem);
    }

    /** 按屏幕可视高度适配主列表区：scrollview/view/layout 三者保持同高。 */
    private adaptMainListAreaHeightByScreen() {
        const scrollViewNode = this.views['scrollview'];
        const viewNode = this.views['view'];
        const contentNode = this.views['content'];
        if (!scrollViewNode || !viewNode || !contentNode) {
            return;
        }

        const layoutNode = contentNode.parent;
        if (!layoutNode) {
            return;
        }

        const scrollViewTransform = scrollViewNode.getComponent(UITransform);
        const viewTransform = viewNode.getComponent(UITransform);
        const layoutTransform = layoutNode.getComponent(UITransform);
        if (!scrollViewTransform || !viewTransform || !layoutTransform) {
            return;
        }

        const visibleHeight = Math.max(0, this.getScreenSize().height);
        if (visibleHeight <= 0) {
            return;
        }

        const topHeight = this.getNodeScaledHeight(this.views['topUi']);
        const downHeight = this.getNodeScaledHeight(this.views['downUi']);
        const mainAreaHeight = Math.max(0, visibleHeight - topHeight - downHeight);
        if (mainAreaHeight <= 0) {
            return;
        }

        /** 适配缩放：scrollview 被 UiAutoScaler 缩放后，需要反算逻辑高度，避免显示区变矮。 */
        const scrollScaleY = Math.max(0.0001, Math.abs(scrollViewNode.scale.y));
        const logicalMainAreaHeight = mainAreaHeight / scrollScaleY;

        scrollViewTransform.setContentSize(scrollViewTransform.width, logicalMainAreaHeight);
        viewTransform.setContentSize(viewTransform.width, logicalMainAreaHeight);
        layoutTransform.setContentSize(layoutTransform.width, logicalMainAreaHeight);
    }

    /** 获取节点在父坐标中的占用高度（含缩放）。 */
    private getNodeScaledHeight(node: Node | null): number {
        if (!node) {
            return 0;
        }
        const transform = node.getComponent(UITransform);
        if (!transform) {
            return 0;
        }
        return Math.max(0, transform.height * Math.abs(node.scale.y));
    }

    /** 构建真实排行榜数据源并统一排序。 */
    private async buildRealRankList(data?: LeaderboardWindowData) {
        const externalRankList = data ? data.rankList : null;
        if (Array.isArray(externalRankList) && externalRankList.length > 0) {
            this.setRankListWithSort(externalRankList, this._selfRankItem);
            return;
        }
        const realRankList = await this.loadRealRankList();
        this.setRankListWithSort(realRankList, this._selfRankItem);
    }

    /** 真实排行榜数据源：抖音走原生榜，其他平台走服务端榜。 */
    private async loadRealRankList(): Promise<RankDataItem[]> {
        if (platformAdapterService.resolvePlatform() === 'tt') {
            try {
                const douyinRankList = await app.douyinRankService.getRankList('all', '关卡排行榜', '关');
                if (!Array.isArray(douyinRankList) || douyinRankList.length <= 0) {
                    return [];
                }
                return douyinRankList.map((item) => ({
                    uid: `${item?.openId || item?.uid || ''}`.trim(),
                    name: `${item?.nickname || item?.name || '游客'}`.trim(),
                    avatar: `${item?.avatarUrl || item?.avatar || ''}`.trim(),
                    value: Number(item?.score ?? item?.value ?? item?.data?.score ?? item?.data?.value) || 0,
                }));
            }
            catch (error) {
                console.warn('[LeaderboardWindow] 拉取抖音真实榜失败:', error);
                return [];
            }
        }

        try {
            const serverRankList = await app.backendRankService.getTopRankList('all');
            if (!Array.isArray(serverRankList) || serverRankList.length <= 0) {
                return [];
            }
            return serverRankList.map((item) => {
                const uid = `${item.uid || item.openid || ''}`.trim();
                const nickname = `${item.nickname || '游客'}`.trim();
                const profile = `${item.profile || ''}`.trim();
                const value = Number(item.value) || 0;
                return {
                    uid,
                    name: nickname || '游客',
                    avatar: profile,
                    value,
                };
            });
        }
        catch (error) {
            console.warn('[LeaderboardWindow] 拉取服务端真实榜失败:', error);
            return [];
        }
    }

    /** 使用微信昵称/头像补齐“我”的展示数据。 */
    private async patchSelfRankItemByWechatProfile(selfItem: RankDataItem): Promise<RankDataItem> {
        const safeSelf = this.normalizeRankItem(selfItem || this.getDefaultSelfRankItem());
        if (!platformAdapterService.isWechatMiniGame()) {
            return safeSelf;
        }
        try {
            const profile = await app.miniGameRankService.getCurrentUserProfile();
            if (!profile) {
                return safeSelf;
            }
            const patchedItem: RankDataItem = {
                ...safeSelf,
                name: `${profile.name || ''}`.trim() || safeSelf.name,
                avatar: `${profile.avatar || ''}`.trim() || safeSelf.avatar,
            };
            const safeUid = `${safeSelf.uid || ''}`.trim();
            const profileUid = `${profile.uid || ''}`.trim();
            if (profileUid && (!safeUid || safeUid === 'me')) {
                patchedItem.uid = profileUid;
            }
            return this.normalizeRankItem(patchedItem);
        }
        catch (error) {
            console.warn('[LeaderboardWindow] 获取微信用户资料失败:', error);
            return safeSelf;
        }
    }

    /** 外部更新排行榜数据（写入前会按 value 排序）。 */
    public updateRankList(rankList: RankDataItem[], selfRankItem?: RankDataItem) {
        this._selfRankItem = selfRankItem ? this.normalizeRankItem(selfRankItem) : (this._selfRankItem || this.getDefaultSelfRankItem());
        this.setRankListWithSort(rankList, this._selfRankItem);
        this.refreshRankListView();
        this.updatePlayerInfo(this._selfRankItem);
    }

    /** 写入 _rankList 前统一排序，保证榜单始终有序。 */
    private setRankListWithSort(rankList?: RankDataItem[], selfRankItem?: RankDataItem) {
        /** 标准化后的榜单列表。 */
        const normalizedList = Array.isArray(rankList) ? rankList.map((item) => this.normalizeRankItem(item)) : [];
        if (selfRankItem) {
            /** 标准化后的“我”的数据。 */
            const normalizedSelf = this.normalizeRankItem(selfRankItem);
            /** 是否已存在“我”的同 uid 记录。 */
            let hasSelf = false;
            const selfUid = `${normalizedSelf.uid || ''}`.trim();
            if (selfUid) {
                for (let i = 0; i < normalizedList.length; i++) {
                    const itemUid = `${normalizedList[i].uid || ''}`.trim();
                    if (itemUid !== selfUid) {
                        continue;
                    }
                    normalizedList[i] = { ...normalizedSelf };
                    hasSelf = true;
                    break;
                }
            }
            if (!hasSelf) {
                normalizedList.push({ ...normalizedSelf });
            }
        }
        /** 记录原始到达顺序：同分时按先来后到。 */
        const listWithOrder = normalizedList.map((item, index) => ({ item, order: index }));
        listWithOrder.sort((a, b) => {
            const valueDelta = this.getRankValue(b.item) - this.getRankValue(a.item);
            if (valueDelta !== 0) {
                return valueDelta;
            }
            /** 同分按先来后到：先进入列表的排前面。 */
            return a.order - b.order;
        });
        for (let i = 0; i < listWithOrder.length; i++) {
            normalizedList[i] = listWithOrder[i].item;
        }
        /** 列表只保留前 100 名，避免超长榜单产生额外开销。 */
        if (normalizedList.length > this._maxRankListCount) {
            normalizedList.length = this._maxRankListCount;
        }
        this._rankList = normalizedList;
    }

    /** 标准化单条排行榜数据，避免空值导致渲染异常。 */
    private normalizeRankItem(item?: RankDataItem): RankDataItem {
        const safeItem = item || Object.create(null);
        return {
            ...safeItem,
            uid: `${safeItem.uid || ''}`.trim(),
            name: `${safeItem.name || ''}`.trim(),
            avatar: `${safeItem.avatar || ''}`.trim(),
            value: this.getRankValue(safeItem),
        };
    }

    /** 获取排行榜数值（非法值按 0 处理）。 */
    private getRankValue(item?: RankDataItem): number {
        const valueNumber = Number(item?.value);
        if (!Number.isFinite(valueNumber)) {
            return 0;
        }
        return valueNumber;
    }

    /** 解析榜单类型（默认 level）。 */
    private getRankType(data?: LeaderboardWindowData): RankType {
        /** 外部传入榜单类型原始值。 */
        const rawRankType = `${data?.rankType || ''}`.trim().toLowerCase();
        return rawRankType === 'survival' ? 'survival' : 'level';
    }

    /** 根据榜单类型更新标题文本。 */
    private updateRankTitleByType() {
        const titleNode = this.views['title'];
        const titleLabel = titleNode?.getChildByName('txt')?.getComponent(Label);
        if (!titleLabel) {
            return;
        }
        titleLabel.string = this._rankType === 'survival' ? '生存榜' : '关卡榜';
    }

    /** 预加载前三奖杯与底板资源，避免滚动复用时异步抖动。 */
    private async preloadTopRankStyleFrames() {
        const iconPathList = this._topRankIconPathList;
        const bgPathList = this._topRankBgPathList;
        const iconTaskList: Array<Promise<SpriteFrame | null>> = [];
        const bgTaskList: Array<Promise<SpriteFrame | null>> = [];
        for (let i = 0; i < 3; i++) {
            iconTaskList.push(app.loadResMgr.tryLoadSpriteFrame(iconPathList[i] || ''));
            bgTaskList.push(app.loadResMgr.tryLoadSpriteFrame(bgPathList[i] || ''));
        }
        const [iconFrameList, bgFrameList] = await Promise.all([
            Promise.all(iconTaskList),
            Promise.all(bgTaskList),
        ]);
        if (!this.node) {
            return;
        }
        this._topRankIconFrameList = iconFrameList;
        this._topRankBgFrameList = bgFrameList;
    }

    /** 刷新排行榜列表渲染。 */
    private refreshRankListView() {
        const templateNode = this.views['content'];
        if (!templateNode) {
            return;
        }
        this.clearVirtualRankNodes();

        const rankCount = this._rankList.length;
        if (rankCount <= 0) {
            templateNode.active = false;
            this.updateListContainerHeight(0);
            return;
        }

        if (!this.prepareVirtualListMetrics(templateNode)) {
            return;
        }

        templateNode.active = true;
        this.createVirtualRankNodePool(templateNode, rankCount);
        this.updateListContainerHeight(rankCount);
        this.bindRankScrollEvent();
        this._virtualFirstDataIndex = -1;
        this.updateVisibleRankNodes(true);
    }

    /** 清理虚拟列表动态节点。 */
    private clearVirtualRankNodes() {
        this._virtualRankNodePool.length = 0;
        this._virtualNodeDataIndexMap = new WeakMap();
        this._virtualDataIndexNodeMap.clear();
        this._rankNodeViewRefMap = new WeakMap();
        this._virtualFirstDataIndex = -1;
        this._isRankScrolling = false;
        this._isScrollRefreshQueued = false;
        const count = this._dynamicRankNodeList.length;
        for (let i = 0; i < count; i++) {
            const node = this._dynamicRankNodeList[i];
            if (node) {
                node.destroy();
            }
        }
        this._dynamicRankNodeList.length = 0;
    }

    /** 预计算虚拟列表尺寸参数。 */
    private prepareVirtualListMetrics(templateNode: Node): boolean {
        const itemTransform = templateNode.getComponent(UITransform);
        if (!itemTransform) {
            return false;
        }
        this._rankItemHeight = itemTransform.height;
        this._rankItemPitch = this._rankItemHeight + this._rankItemSpacing;
        this._templatePosX = templateNode.position.x;
        this._templatePosY = templateNode.position.y;

        const viewNode = this.views['view'];
        const viewTransform = viewNode?.getComponent(UITransform);
        if (viewTransform) {
            this._rankViewHeight = viewTransform.height;
        }
        else {
            const scrollTransform = this.views['scrollview']?.getComponent(UITransform);
            this._rankViewHeight = scrollTransform?.height || 0;
        }
        return this._rankItemHeight > 0 && this._rankItemPitch > 0;
    }

    /** 创建固定数量的虚拟列表节点池。 */
    private createVirtualRankNodePool(templateNode: Node, rankCount: number) {
        const poolCount = this.getVirtualPoolCount(rankCount);
        const parentNode = templateNode.parent;
        if (!parentNode) {
            return;
        }
        this.getRankNodeViewRefs(templateNode);
        this._virtualRankNodePool.push(templateNode);
        for (let i = 1; i < poolCount; i++) {
            const rankNode = instantiate(templateNode);
            parentNode.addChild(rankNode);
            this.getRankNodeViewRefs(rankNode);
            this._dynamicRankNodeList.push(rankNode);
            this._virtualRankNodePool.push(rankNode);
            rankNode.active = true;
        }
    }

    /** 计算节点池容量。 */
    private getVirtualPoolCount(rankCount: number): number {
        const safeViewHeight = Math.max(1, this._rankViewHeight);
        const visibleCount = Math.ceil(safeViewHeight / this._rankItemPitch);
        const poolCount = visibleCount + this._virtualBufferCount;
        return Math.max(1, Math.min(rankCount, poolCount));
    }

    /** 更新列表容器总高度（用于滚动范围）。 */
    private updateListContainerHeight(rankCount: number) {
        const listContainer = this.views['content']?.parent;
        const listTransform = listContainer?.getComponent(UITransform);
        if (!listTransform) {
            return;
        }
        if (rankCount <= 0) {
            listTransform.setContentSize(listTransform.width, this._rankViewHeight);
            return;
        }
        const totalHeight = rankCount * this._rankItemPitch - this._rankItemSpacing + this._rankListTailPadding;
        const contentHeight = Math.max(this._rankViewHeight, totalHeight);
        listTransform.setContentSize(listTransform.width, contentHeight);
    }

    /** 绑定滚动事件（事件驱动刷新，不走 update）。 */
    private bindRankScrollEvent() {
        const scrollViewNode = this.views['scrollview'];
        if (!scrollViewNode) {
            return;
        }
        if (!scrollViewNode.isValid) {
            return;
        }
        this._rankScrollView = scrollViewNode.getComponent(ScrollView);
        if (!this._rankScrollView) {
            return;
        }
        scrollViewNode.off('scrolling', this.onRankScrolling, this);
        scrollViewNode.on('scrolling', this.onRankScrolling, this);
        scrollViewNode.off('scroll-ended', this.onRankScrollEnded, this);
        scrollViewNode.on('scroll-ended', this.onRankScrollEnded, this);
    }

    /** 滚动时增量刷新可见节点。 */
    private onRankScrolling() {
        this._isRankScrolling = true;
        if (this._isScrollRefreshQueued) {
            return;
        }
        this._isScrollRefreshQueued = true;
        this.scheduleOnce(() => {
            this._isScrollRefreshQueued = false;
            if (!this.node) {
                return;
            }
            this.updateVisibleRankNodes(false);
        }, 0);
    }

    /** 滚动结束后补一次可见区刷新，并延迟恢复远程头像加载。 */
    private onRankScrollEnded() {
        this._isRankScrolling = false;
        this.updateVisibleRankNodes(false);
        this.refreshVisibleNodeAvatarAfterScrollEnd();
    }

    /** 根据滚动偏移刷新可见节点。 */
    private updateVisibleRankNodes(forceRefresh: boolean) {
        const poolCount = this._virtualRankNodePool.length;
        const rankCount = this._rankList.length;
        if (poolCount <= 0 || rankCount <= 0) {
            return;
        }
        const nextFirstIndex = this.getFirstVisibleDataIndex(rankCount, poolCount);
        if (!forceRefresh && nextFirstIndex === this._virtualFirstDataIndex) {
            return;
        }
        /** 上一帧首条数据下标。 */
        const previousFirstIndex = this._virtualFirstDataIndex;
        if (forceRefresh || previousFirstIndex < 0) {
            this.rebindVisibleRangeFully(nextFirstIndex, poolCount, rankCount);
            this._virtualFirstDataIndex = nextFirstIndex;
            return;
        }

        /** 首条下标变化量。 */
        const delta = nextFirstIndex - previousFirstIndex;
        if (Math.abs(delta) >= poolCount) {
            this.rebindVisibleRangeFully(nextFirstIndex, poolCount, rankCount);
            this._virtualFirstDataIndex = nextFirstIndex;
            return;
        }

        if (delta > 0) {
            for (let step = 1; step <= delta; step++) {
                const outgoingIndex = previousFirstIndex + step - 1;
                const incomingIndex = previousFirstIndex + poolCount + step - 1;
                const reuseNode = this.getVirtualNodeByDataIndex(outgoingIndex);
                if (!reuseNode) {
                    this.rebindVisibleRangeFully(nextFirstIndex, poolCount, rankCount);
                    this._virtualFirstDataIndex = nextFirstIndex;
                    return;
                }
                this.bindVirtualNodeToDataIndex(reuseNode, incomingIndex, rankCount);
            }
            this._virtualFirstDataIndex = nextFirstIndex;
            return;
        }

        for (let step = 1; step <= -delta; step++) {
            const outgoingIndex = previousFirstIndex + poolCount - step;
            const incomingIndex = previousFirstIndex - step;
            const reuseNode = this.getVirtualNodeByDataIndex(outgoingIndex);
            if (!reuseNode) {
                this.rebindVisibleRangeFully(nextFirstIndex, poolCount, rankCount);
                this._virtualFirstDataIndex = nextFirstIndex;
                return;
            }
            this.bindVirtualNodeToDataIndex(reuseNode, incomingIndex, rankCount);
        }
        this._virtualFirstDataIndex = nextFirstIndex;
    }

    /** 整段重绑可见区：用于首次渲染和跨屏跳跃场景。 */
    private rebindVisibleRangeFully(firstDataIndex: number, poolCount: number, rankCount: number) {
        this._virtualDataIndexNodeMap.clear();
        for (let i = 0; i < poolCount; i++) {
            const node = this._virtualRankNodePool[i];
            if (!node) {
                continue;
            }
            const dataIndex = firstDataIndex + i;
            this.bindVirtualNodeToDataIndex(node, dataIndex, rankCount);
        }
    }

    /** 将节点绑定到目标数据下标。 */
    private bindVirtualNodeToDataIndex(node: Node, dataIndex: number, rankCount: number) {
        /** 旧的绑定下标。 */
        const oldDataIndex = this._virtualNodeDataIndexMap.get(node);
        if (typeof oldDataIndex === 'number') {
            this._virtualDataIndexNodeMap.delete(oldDataIndex);
        }

        if (dataIndex < 0 || dataIndex >= rankCount) {
            this._virtualNodeDataIndexMap.delete(node);
            node.active = false;
            return;
        }

        node.active = true;
        node.setPosition(this._templatePosX, this._templatePosY - dataIndex * this._rankItemPitch, 0);
        this._virtualNodeDataIndexMap.set(node, dataIndex);
        this._virtualDataIndexNodeMap.set(dataIndex, node);
        this.initNodeInfo(node, dataIndex);
    }

    /** 通过数据下标查找复用节点。 */
    private getVirtualNodeByDataIndex(dataIndex: number): Node | null {
        const cacheNode = this._virtualDataIndexNodeMap.get(dataIndex);
        if (cacheNode) {
            return cacheNode;
        }
        this._virtualDataIndexNodeMap.delete(dataIndex);
        const poolCount = this._virtualRankNodePool.length;
        for (let i = 0; i < poolCount; i++) {
            const node = this._virtualRankNodePool[i];
            if (!node) {
                continue;
            }
            const bindIndex = this._virtualNodeDataIndexMap.get(node);
            if (bindIndex !== dataIndex) {
                continue;
            }
            this._virtualDataIndexNodeMap.set(dataIndex, node);
            return node;
        }
        return null;
    }

    /** 计算当前可见区首条数据下标。 */
    private getFirstVisibleDataIndex(rankCount: number, poolCount: number): number {
        if (!this._rankScrollView) {
            return 0;
        }
        const offsetY = Math.max(0, this._rankScrollView.getScrollOffset().y);
        const firstIndex = Math.floor(offsetY / this._rankItemPitch);
        const maxFirstIndex = Math.max(0, rankCount - poolCount);
        return Math.min(maxFirstIndex, Math.max(0, firstIndex));
    }

    /** 滚动停止后，为当前可见节点补齐远程头像。 */
    private refreshVisibleNodeAvatarAfterScrollEnd() {
        const poolCount = this._virtualRankNodePool.length;
        for (let i = 0; i < poolCount; i++) {
            const node = this._virtualRankNodePool[i];
            if (!node || !node.active) {
                continue;
            }
            const dataIndex = this._virtualNodeDataIndexMap.get(node);
            if (typeof dataIndex !== 'number') {
                continue;
            }
            const rankItem = this._rankList[dataIndex];
            if (!rankItem) {
                continue;
            }
            const viewRefs = this.getRankNodeViewRefs(node);
            this.updateAvatarSprite(node, viewRefs.avatarSprite, `${rankItem.avatar || ''}`.trim(), dataIndex);
        }
    }

    /** 获取并缓存排行项节点引用。 */
    private getRankNodeViewRefs(node: Node): RankNodeViewRefs {
        const cacheRefs = this._rankNodeViewRefMap.get(node);
        if (cacheRefs) {
            return cacheRefs;
        }
        /** 名次根节点。 */
        const iconNode = node.getChildByName('icon');
        /** 头像根节点。 */
        const headshotNode = node.getChildByName('headshot');
        /** 缓存后的节点引用。 */
        const refs: RankNodeViewRefs = {
            nameLabel: node.getChildByName('nameTxt')?.getComponent(Label) || null,
            avatarSprite: headshotNode?.getChildByName('head')?.getComponent(Sprite) || null,
            valueLabel: node.getChildByName('valueTxt')?.getComponent(Label) || null,
            rankIconSprite: node.getChildByName('icon')?.getComponent(Sprite) || null,
            rankLabelNode: node.getChildByName('levelTxt') || null,
            rankLabel: node.getChildByName('levelTxt')?.getComponent(Label) || null,
            topRankBgNode: node.getChildByName('img') || null,
            commonBgNode: node.getChildByName('img_2') || null,
            topRankBgSprite: node.getChildByName('img')?.getComponent(Sprite) || null,
            headBgSprite: headshotNode?.getChildByName('headBg')?.getComponent(Sprite) || null,
        };
        this._rankNodeViewRefMap.set(node, refs);
        return refs;
    }

    /** 初始化节点相关信息。 */
    public initNodeInfo(node: Node, id: number) {
        const rankItem = this._rankList[id];
        if (!rankItem) {
            return;
        }
        const viewRefs = this.getRankNodeViewRefs(node);

        /** 名字标签。 */
        const nameLabel = viewRefs.nameLabel;
        if (nameLabel) {
            const safeName = `${rankItem.name || ''}`.trim();
            const safeUid = `${rankItem.uid || ''}`.trim();
            nameLabel.string = safeName || (safeUid ? `游客${safeUid}` : '游客');
        }

        /** 头像精灵。 */
        const avatarSprite = viewRefs.avatarSprite;
        this.updateAvatarSprite(node, avatarSprite, `${rankItem.avatar || ''}`.trim(), id);

        /** 关卡值标签。 */
        const valueLabel = viewRefs.valueLabel;
        if (valueLabel) {
            valueLabel.string = `${this.getRankValue(rankItem)}`;
        }

        this.updateRankIndexVisual(node, id, viewRefs);
    }

    /** 更新名次显示：前三显示奖杯，其余显示数字。前3特殊底板，其余普通 */
    private updateRankIndexVisual(node: Node, rankIndex: number, cachedRefs?: RankNodeViewRefs) {
        const viewRefs = cachedRefs || this.getRankNodeViewRefs(node);
        const rankIconSprite = viewRefs.rankIconSprite;
        const rankLabelNode = viewRefs.rankLabelNode;
        const rankLabel = viewRefs.rankLabel;
        const bgNode = viewRefs.topRankBgNode;
        const bgCommonNode = viewRefs.commonBgNode;
        const headBgSprite = viewRefs.headBgSprite;
        if (!rankIconSprite || !rankLabelNode || !rankLabel || !bgNode || !bgCommonNode || !headBgSprite) {
            return;
        }

        const topIconPath = this._topRankIconPathList[rankIndex] || '';
        if (topIconPath) {
            rankIconSprite.node.active = true;
            rankLabelNode.active = false;
            bgCommonNode.active = false;
            bgNode.active = true;
            headBgSprite.color = this._topRankHeadColor;
            const iconFrame = this._topRankIconFrameList[rankIndex] || null;
            if (iconFrame) {
                rankIconSprite.spriteFrame = iconFrame;
            }
            const bgFrame = this._topRankBgFrameList[rankIndex] || null;
            if (viewRefs.topRankBgSprite && bgFrame) {
                viewRefs.topRankBgSprite.spriteFrame = bgFrame;
            }
            return;
        }

        rankIconSprite.node.active = false;
        rankLabelNode.active = true;
        rankLabel.string = this.formatRankText(rankIndex);
        // 非前三统一使用普通底板。
        bgNode.active = false;
        bgCommonNode.active = true;
        headBgSprite.color = this._commonRankHeadColor;

    }

    /** 格式化名次文本：超过 100 名统一显示 100+。 */
    private formatRankText(rankIndex: number): string {
        const rankNumber = rankIndex + 1;
        if (rankNumber > this._maxRankListCount) {
            return this._overflowRankText;
        }
        return `${rankNumber}`;
    }

    /** 异步更新头像。 */
    private updateAvatarSprite(ownerNode: Node, avatarSprite: Sprite | null, avatarPath: string, dataIndex?: number) {
        if (!avatarSprite) {
            return;
        }
        if (typeof dataIndex === 'number' && !this.isNodeStillBoundToDataIndex(ownerNode, dataIndex)) {
            return;
        }
        /** 默认头像帧。 */
        const defaultAvatarFrame = this.getDefaultAvatarFrame(avatarSprite);
        if (!avatarPath) {
            avatarSprite.spriteFrame = defaultAvatarFrame;
            return;
        }

        if (this.isRemoteAvatarUrl(avatarPath)) {
            /** 滚动阶段优先用缓存头像，避免边滑边拉远程资源导致掉帧。 */
            const cachedFrame = this.getCachedRemoteAvatarFrame(avatarPath);
            if (cachedFrame) {
                avatarSprite.spriteFrame = cachedFrame;
                return;
            }
            if (this._isRankScrolling && typeof dataIndex === 'number') {
                avatarSprite.spriteFrame = defaultAvatarFrame;
                return;
            }
            this.updateRemoteAvatarSprite(ownerNode, avatarSprite, avatarPath, defaultAvatarFrame, dataIndex);
            return;
        }

        avatarSprite.spriteFrame = defaultAvatarFrame;
        void app.loadResMgr.tryLoadSpriteFrame(avatarPath).then((spriteFrame) => {
            if (!avatarSprite) {
                return;
            }
            if (typeof dataIndex === 'number' && !this.isNodeStillBoundToDataIndex(ownerNode, dataIndex)) {
                return;
            }
            if (!spriteFrame) {
                avatarSprite.spriteFrame = defaultAvatarFrame;
                return;
            }
            avatarSprite.spriteFrame = spriteFrame;
        });
    }

    /** 是否远程头像 URL（微信头像等）。 */
    private isRemoteAvatarUrl(path: string): boolean {
        const safePath = `${path || ''}`.trim().toLowerCase();
        return safePath.startsWith('https://') || safePath.startsWith('http://');
    }

    /** 远程头像更新：优先微信 URL，失败回退默认头像。 */
    private updateRemoteAvatarSprite(
        ownerNode: Node,
        avatarSprite: Sprite,
        avatarUrl: string,
        defaultAvatarFrame: SpriteFrame | null,
        dataIndex?: number,
    ) {
        /** 命中缓存时直接赋值，避免先显示默认头像造成闪动。 */
        const cachedFrame = this.getCachedRemoteAvatarFrame(avatarUrl);
        if (cachedFrame) {
            avatarSprite.spriteFrame = cachedFrame;
            return;
        }
        avatarSprite.spriteFrame = defaultAvatarFrame;
        void this.tryLoadRemoteAvatarFrame(avatarUrl).then((spriteFrame) => {
            if (!avatarSprite) {
                return;
            }
            if (typeof dataIndex === 'number' && !this.isNodeStillBoundToDataIndex(ownerNode, dataIndex)) {
                return;
            }
            if (!spriteFrame) {
                avatarSprite.spriteFrame = defaultAvatarFrame;
                return;
            }
            avatarSprite.spriteFrame = spriteFrame;
        });
    }

    /** 首次打开窗口前预加载“我”的头像，确保弹窗首帧可直接显示真实头像。 */
    private async preloadSelfAvatarForFirstShow(): Promise<void> {
        const avatarPath = `${this._selfRankItem?.avatar || ''}`.trim();
        if (!avatarPath || !this.isRemoteAvatarUrl(avatarPath)) {
            return;
        }
        try {
            await this.tryLoadRemoteAvatarFrame(avatarPath);
        }
        catch {
            // 头像预加载失败仅影响首帧体验，不中断排行榜打开流程。
        }
    }

    /** 获取远程头像缓存帧（仅返回有效缓存）。 */
    private getCachedRemoteAvatarFrame(avatarUrl: string): SpriteFrame | null {
        const safeUrl = `${avatarUrl || ''}`.trim();
        if (!safeUrl) {
            return null;
        }
        const cachedFrame = this._remoteAvatarFrameMap.get(safeUrl) || null;
        if (!cachedFrame) {
            return null;
        }
        return cachedFrame;
    }

    /** 远程下载头像并生成 SpriteFrame（带缓存）。 */
    private async tryLoadRemoteAvatarFrame(avatarUrl: string): Promise<SpriteFrame | null> {
        const safeUrl = `${avatarUrl || ''}`.trim();
        if (!safeUrl) {
            return null;
        }
        /** 固定当前任务使用的缓存引用，避免窗口销毁后异步回调访问到已失效的组件字段。 */
        const remoteAvatarFrameMap = this._remoteAvatarFrameMap;
        /** 固定当前任务使用的任务表引用，避免 finally 阶段读到销毁态字段。 */
        const remoteAvatarTaskMap = this._remoteAvatarTaskMap;
        const cachedFrame = this.getCachedRemoteAvatarFrame(safeUrl);
        if (cachedFrame) {
            return cachedFrame;
        }

        const cachedTask = remoteAvatarTaskMap.get(safeUrl);
        if (cachedTask) {
            return cachedTask;
        }

        const loadTask = new Promise<SpriteFrame | null>((resolve) => {
            this.loadRemoteImageAssetWithFallback(safeUrl).then((imageAsset) => {
                const fromRemoteAsset = this.buildSpriteFrameFromImageAsset(imageAsset);
                if (fromRemoteAsset) {
                    remoteAvatarFrameMap.set(safeUrl, fromRemoteAsset);
                    resolve(fromRemoteAsset);
                    return;
                }
                void this.tryLoadRemoteAvatarFrameByWxImage(safeUrl).then((fallbackFrame) => {
                    if (!fallbackFrame) {
                        resolve(null);
                        return;
                    }
                    remoteAvatarFrameMap.set(safeUrl, fallbackFrame);
                    resolve(fallbackFrame);
                });
            });
        });

        remoteAvatarTaskMap.set(safeUrl, loadTask);
        try {
            return await loadTask;
        }
        finally {
            remoteAvatarTaskMap.delete(safeUrl);
        }
    }

    /** 远程头像加载兜底：无扩展名 -> png -> jpg。 */
    private async loadRemoteImageAssetWithFallback(url: string): Promise<ImageAsset | null> {
        const imageWithoutExt = await this.loadRemoteImageAsset(url);
        if (this.isUsableRemoteImageAsset(imageWithoutExt)) {
            return imageWithoutExt;
        }
        const imagePng = await this.loadRemoteImageAsset(url, '.png');
        if (this.isUsableRemoteImageAsset(imagePng)) {
            return imagePng;
        }
        const imageJpg = await this.loadRemoteImageAsset(url, '.jpg');
        if (this.isUsableRemoteImageAsset(imageJpg)) {
            return imageJpg;
        }
        return null;
    }

    /** 加载远程图片资源。 */
    private async loadRemoteImageAsset(url: string, ext?: string): Promise<ImageAsset | null> {
        return new Promise<ImageAsset | null>((resolve) => {
            const onDone = (error: Error | null, imageAsset: ImageAsset | null) => {
                if (error || !imageAsset) {
                    resolve(null);
                    return;
                }
                const imageWidth = Number((imageAsset as any)?.width) || 0;
                const imageHeight = Number((imageAsset as any)?.height) || 0;
                if (imageWidth <= 0 || imageHeight <= 0) {
                    resolve(null);
                    return;
                }
                resolve(imageAsset);
            };

            if (ext) {
                assetManager.loadRemote<ImageAsset>(url, { ext }, onDone);
                return;
            }
            assetManager.loadRemote<ImageAsset>(url, onDone);
        });
    }

    /** 远程图片是否可用：必须有效且像素尺寸大于 0。 */
    private isUsableRemoteImageAsset(imageAsset: ImageAsset | null): boolean {
        if (!imageAsset) {
            return false;
        }
        const imageWidth = Number((imageAsset as any)?.width) || 0;
        const imageHeight = Number((imageAsset as any)?.height) || 0;
        return imageWidth > 0 && imageHeight > 0;
    }

    /** 由 ImageAsset 构建头像帧。 */
    private buildSpriteFrameFromImageAsset(imageAsset: ImageAsset | null): SpriteFrame | null {
        if (!this.isUsableRemoteImageAsset(imageAsset)) {
            return null;
        }
        return SpriteFrame.createWithImage(imageAsset);
    }

    /** 由原生图片对象构建头像帧，规避 Texture2D.image 在微信端的兼容崩溃。 */
    private buildSpriteFrameFromNativeImageSource(imageSource: any): SpriteFrame | null {
        if (!imageSource) {
            return null;
        }
        try {
            const imageAsset = new ImageAsset(imageSource);
            const imageWidth = Number((imageAsset as any)?.width) || 0;
            const imageHeight = Number((imageAsset as any)?.height) || 0;
            if (imageWidth <= 0 || imageHeight <= 0) {
                return null;
            }
            return SpriteFrame.createWithImage(imageAsset);
        }
        catch {
            return null;
        }
    }

    /** 远程加载失败时，走微信本地下载 + Image 解码兜底。 */
    private async tryLoadRemoteAvatarFrameByWxDownload(avatarUrl: string): Promise<SpriteFrame | null> {
        const wxApi = this.getWxAvatarDecodeApi();
        if (!wxApi || typeof wxApi.downloadFile !== 'function' || typeof wxApi.createImage !== 'function') {
            return null;
        }

        return new Promise<SpriteFrame | null>((resolve) => {
            wxApi.downloadFile!({
                url: avatarUrl,
                success: (res) => {
                    const statusCode = Number(res?.statusCode) || 0;
                    const tempFilePath = `${res?.tempFilePath || ''}`.trim();
                    if (statusCode !== 200 || !tempFilePath) {
                        resolve(null);
                        return;
                    }

                    const wxImage = wxApi.createImage!();
                    let isSettled = false;
                    const timeoutId = setTimeout(() => {
                        if (isSettled) {
                            return;
                        }
                        isSettled = true;
                        resolve(null);
                    }, 5000);
                    const settle = (frame: SpriteFrame | null) => {
                        if (isSettled) {
                            return;
                        }
                        isSettled = true;
                        clearTimeout(timeoutId);
                        resolve(frame);
                    };
                    wxImage.onload = () => {
                        try {
                            const imageWidth = Number((wxImage as any)?.width) || 0;
                            const imageHeight = Number((wxImage as any)?.height) || 0;
                            if (imageWidth <= 0 || imageHeight <= 0) {
                                settle(null);
                                return;
                            }
                            const spriteFrame = this.buildSpriteFrameFromNativeImageSource(wxImage as any);
                            if (!spriteFrame) {
                                settle(null);
                                return;
                            }
                            settle(spriteFrame);
                        }
                        catch (error) {
                            settle(null);
                        }
                    };
                    wxImage.onerror = (error: any) => {
                        settle(null);
                    };
                    wxImage.src = tempFilePath;
                },
                fail: (error: any) => {
                    resolve(null);
                },
                complete: () => {
                    // 保留 complete 占位，便于统计链路耗时。
                },
            });
        });
    }

    /** 微信原生 Image 直接加载远程头像，失败再回退 downloadFile。 */
    private async tryLoadRemoteAvatarFrameByWxImage(avatarUrl: string): Promise<SpriteFrame | null> {
        const wxApi = this.getWxAvatarDecodeApi();
        if (!wxApi || typeof wxApi.createImage !== 'function') {
            return null;
        }
        const fromDirectImage = await new Promise<SpriteFrame | null>((resolve) => {
            const wxImage = wxApi.createImage!();
            let isSettled = false;
            const timeoutId = setTimeout(() => {
                if (isSettled) {
                    return;
                }
                isSettled = true;
                resolve(null);
            }, 5000);
            const settle = (frame: SpriteFrame | null) => {
                if (isSettled) {
                    return;
                }
                isSettled = true;
                clearTimeout(timeoutId);
                resolve(frame);
            };

            wxImage.onload = () => {
                const imageWidth = Number((wxImage as any)?.width) || 0;
                const imageHeight = Number((wxImage as any)?.height) || 0;
                if (imageWidth <= 0 || imageHeight <= 0) {
                    settle(null);
                    return;
                }
                const spriteFrame = this.buildSpriteFrameFromNativeImageSource(wxImage as any);
                if (!spriteFrame) {
                    settle(null);
                    return;
                }
                settle(spriteFrame);
            };
            wxImage.onerror = (error: any) => {
                settle(null);
            };
            wxImage.src = avatarUrl;
        });
        if (fromDirectImage) {
            return fromDirectImage;
        }
        return this.tryLoadRemoteAvatarFrameByWxDownload(avatarUrl);
    }

    /** 获取微信头像本地解码 API。 */
    private getWxAvatarDecodeApi(): WechatAvatarDecodeApi | null {
        return platformAdapterService.getWechatAvatarDecodeApi();
    }

    /** 校验节点是否仍绑定到指定数据下标（防止复用后异步回调串位）。 */
    private isNodeStillBoundToDataIndex(node: Node, dataIndex: number): boolean {
        const boundDataIndex = this._virtualNodeDataIndexMap.get(node);
        if (typeof boundDataIndex !== 'number') {
            return true;
        }
        return boundDataIndex === dataIndex;
    }

    /** 获取并缓存头像默认帧。 */
    private getDefaultAvatarFrame(avatarSprite: Sprite): SpriteFrame | null {
        if (this._defaultAvatarFrameMap.has(avatarSprite)) {
            return this._defaultAvatarFrameMap.get(avatarSprite) || null;
        }
        const defaultFrame = avatarSprite.spriteFrame || null;
        this._defaultAvatarFrameMap.set(avatarSprite, defaultFrame);
        return defaultFrame;
    }

    /** 更新玩家自己信息。 */
    public updatePlayerInfo(data?: RankDataItem) {
        const playerNode = this.views['player'];
        if (!playerNode) {
            return;
        }

        const playerItem = data ? this.normalizeRankItem(data) : (this._selfRankItem || this.getDefaultSelfRankItem());
        const rankIndex = this.getSelfRankIndex(playerItem);

        /** 名字标签。 */
        const nameLabel = playerNode.getChildByName('nameTxt').getComponent(Label);
        if (nameLabel) {
            const safeName = `${playerItem.name || ''}`.trim();
            nameLabel.string = safeName || '游客';
        }

        /** 头像精灵。 */
        const avatarSprite = playerNode.getChildByName('headshot')?.getChildByName('head')?.getComponent(Sprite);
        this.updateAvatarSprite(playerNode, avatarSprite, `${playerItem.avatar || ''}`.trim());

        /** 关卡值标签。 */
        const valueLabel = playerNode.getChildByName('valueTxt').getComponent(Label);
        if (valueLabel) {
            valueLabel.string = `${this.getRankValue(playerItem)}`;
        }

        this.updateRankIndexVisual(playerNode, rankIndex);
        this.views['player'].active = true;
    }

    /** 构建默认“我”的排行榜数据。 */
    private getDefaultSelfRankItem(): RankDataItem {
        return {
            uid: 'me',
            name: '游客',
            avatar: '',
            value: Math.max(1, app.userModel.level | 0),
        };
    }

    /** 计算“我”的名次（未上榜则按分数估算名次）。 */
    private getSelfRankIndex(selfItem: RankDataItem): number {
        const selfUid = `${selfItem.uid || ''}`.trim();
        if (selfUid) {
            for (let i = 0; i < this._rankList.length; i++) {
                const uid = `${this._rankList[i]?.uid || ''}`.trim();
                if (uid && uid === selfUid) {
                    return i;
                }
            }
        }

        const selfValue = this.getRankValue(selfItem);
        let rankIndex = 0;
        for (let i = 0; i < this._rankList.length; i++) {
            const targetValue = this.getRankValue(this._rankList[i]);
            /** 同分按先来后到：估算名次时，同分玩家默认在“我”前面。 */
            if (targetValue > selfValue || targetValue === selfValue) {
                rankIndex++;
            }
        }
        return rankIndex;
    }

    protected onDestroy(): void {
        const scrollViewNode = this.views['scrollview'];
        if (scrollViewNode && scrollViewNode.isValid) {
            scrollViewNode.off('scrolling', this.onRankScrolling, this);
            scrollViewNode.off('scroll-ended', this.onRankScrollEnded, this);
        }
        this._remoteAvatarTaskMap.clear();
        this._remoteAvatarFrameMap.clear();
        this._virtualDataIndexNodeMap.clear();
        this._rankNodeViewRefMap = new WeakMap();
        this.clearVirtualRankNodes();
        super.onDestroy();
    }

} 



