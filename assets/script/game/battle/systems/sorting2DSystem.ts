import { _decorator, Node } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { MONSTER_PERFORMANCE_PROFILE_ENABLED, MonsterPerformanceProfile } from './monsterPerformanceProfile';

const { ccclass } = _decorator;

/**
 * 直属子节点层级排序系统
 *
 * 用途
 * - 管理 entityRoot 直属子节点的 siblingIndex；
 * - 根据节点本地 Y 坐标刷新渲染前后关系；
 * - 通过脏节点增量归并排序，避免移动少量实体时重复全量排序。
 */
@ccclass('Sorting2DSystem')
export class Sorting2DSystem extends BaseWindow {
    /** 实体根节点 */
    private _entityRoot: Node = null;

    /** 是否需要全量重排直属子节点 */
    private _needFullRefresh: boolean = true;

    /** 已按渲染顺序排列的直属子节点列表 */
    private _sortedNodeList: Node[] = [];

    /** 已纳入排序列表的直属子节点集合 */
    private _sortedNodeSet: Set<Node> = new Set<Node>();

    /** 本帧位置或结构发生变化的直属子节点集合 */
    private _dirtyNodeSet: Set<Node> = new Set<Node>();

    /** 增量排序时保留的静止节点列表 */
    private _staticNodeList: Node[] = [];

    /** 增量排序时需要重新排序的节点列表 */
    private _dirtyNodeList: Node[] = [];

    /** 静止节点与脏节点归并后的目标顺序列表 */
    private _mergedNodeList: Node[] = [];

    /**
     * 初始化排序系统
     * @param entityRoot 实体根节点
     */
    public initWithEntityRoot(entityRoot: Node) {
        this._entityRoot = entityRoot;
        this.initUI();
    }

    public initUI(data?: any) {
        super.initUI(data);
        this.refreshAllChildrenSiblingOrder();
    }

    protected update(dt: number) {
        if (!this._needFullRefresh && this._dirtyNodeSet.size === 0) {
            return;
        }
        /** 本次排序开始时间，仅开启采样时读取 */
        const startTime = MONSTER_PERFORMANCE_PROFILE_ENABLED ? performance.now() : 0;
        if (this._needFullRefresh) {
            this.refreshAllChildrenSiblingOrder();
        } else {
            this.refreshDirtyChildrenSiblingOrder();
        }
        if (MONSTER_PERFORMANCE_PROFILE_ENABLED) {
            MonsterPerformanceProfile.recordSort(performance.now() - startTime);
        }
    }

    /**
     * 请求在本帧统一刷新指定直属子节点层级
     * @param node 位置或结构发生变化的直属子节点；未传入时执行全量重排
     */
    public markSiblingOrderDirty(node?: Node) {
        if (node === undefined) {
            this._needFullRefresh = true;
            return;
        }
        if (node.parent !== this._entityRoot) {
            this._needFullRefresh = true;
            return;
        }
        this._dirtyNodeSet.add(node);
    }

    /**
     * 刷新全部直属子节点的层级顺序
     */
    public refreshAllChildrenSiblingOrder() {
        this._needFullRefresh = false;
        this._dirtyNodeSet.clear();
        this._sortedNodeList.length = 0;
        this._sortedNodeSet.clear();

        const children = this._entityRoot.children;
        for (let i = 0; i < children.length; i++) {
            const node = children[i];
            this._sortedNodeList.push(node);
            this._sortedNodeSet.add(node);
        }
        this._sortedNodeList.sort(this.compareNodeOrder);

        this.applySiblingOrder(this._sortedNodeList);
    }

    /** 刷新本帧发生变化的直属子节点层级 */
    private refreshDirtyChildrenSiblingOrder() {
        if (this._sortedNodeList.length !== this._entityRoot.children.length) {
            this.refreshAllChildrenSiblingOrder();
            return;
        }

        this._staticNodeList.length = 0;
        this._dirtyNodeList.length = 0;
        this._mergedNodeList.length = 0;

        for (const node of this._dirtyNodeSet) {
            if (!this._sortedNodeSet.has(node)) {
                this.refreshAllChildrenSiblingOrder();
                return;
            }
            this._dirtyNodeList.push(node);
        }

        for (let i = 0; i < this._sortedNodeList.length; i++) {
            const node = this._sortedNodeList[i];
            if (!this._dirtyNodeSet.has(node)) {
                this._staticNodeList.push(node);
            }
        }

        this._dirtyNodeList.sort(this.compareNodeOrder);
        this.mergeSortedNodeList();
        this.applySiblingOrder(this._mergedNodeList);

        /** 上一帧排序列表缓存 */
        const previousSortedNodeList = this._sortedNodeList;
        this._sortedNodeList = this._mergedNodeList;
        this._mergedNodeList = previousSortedNodeList;
        this._mergedNodeList.length = 0;
        this._dirtyNodeSet.clear();
    }

    /** 将静止节点与脏节点合并为完整目标顺序 */
    private mergeSortedNodeList() {
        /** 静止节点读取下标 */
        let staticIndex = 0;
        /** 脏节点读取下标 */
        let dirtyIndex = 0;
        while (staticIndex < this._staticNodeList.length && dirtyIndex < this._dirtyNodeList.length) {
            const staticNode = this._staticNodeList[staticIndex];
            const dirtyNode = this._dirtyNodeList[dirtyIndex];
            if (this.compareNodeOrder(staticNode, dirtyNode) <= 0) {
                this._mergedNodeList.push(staticNode);
                staticIndex += 1;
                continue;
            }
            this._mergedNodeList.push(dirtyNode);
            dirtyIndex += 1;
        }

        while (staticIndex < this._staticNodeList.length) {
            this._mergedNodeList.push(this._staticNodeList[staticIndex]);
            staticIndex += 1;
        }
        while (dirtyIndex < this._dirtyNodeList.length) {
            this._mergedNodeList.push(this._dirtyNodeList[dirtyIndex]);
            dirtyIndex += 1;
        }
    }

    /** 按 Y 降序、X 升序比较节点；坐标相同保持当前层级顺序 */
    private compareNodeOrder(nodeA: Node, nodeB: Node) {
        if (nodeA.position.y !== nodeB.position.y) {
            return nodeB.position.y - nodeA.position.y;
        }
        if (nodeA.position.x !== nodeB.position.x) {
            return nodeA.position.x - nodeB.position.x;
        }
        return nodeA.getSiblingIndex() - nodeB.getSiblingIndex();
    }

    /** 从后向前应用目标层级，仅调整实际顺序错误的节点 */
    private applySiblingOrder(nodeList: Node[]) {
        for (let i = nodeList.length - 1; i >= 0; i--) {
            const node = nodeList[i];
            if (node.getSiblingIndex() !== i) {
                node.setSiblingIndex(i);
            }
        }
    }
}
