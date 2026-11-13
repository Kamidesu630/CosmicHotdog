import { _decorator, Node } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';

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
    /** 节点增删仅请求增量归并，即使没有移动节点也要清理缓存。 */
    private _hasStructureChanges = false;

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
        this.addListener();
    }

    /** 新节点加入脏集合，移除节点在原缓存扫描中清理，不因数量变化全量排序。 */
    private addListener() {
        this._entityRoot.on(Node.EventType.CHILD_ADDED, this.onChildAdded, this);
        this._entityRoot.on(Node.EventType.CHILD_REMOVED, this.onChildRemoved, this);
        this.refreshAllChildrenSiblingOrder();
    }

    /** 新增或重新挂回实体根的节点参与本帧增量排序，集合自动去重。 */
    private onChildAdded(node: Node) {
        this._hasStructureChanges = true;
        this._dirtyNodeSet.add(node);
    }

    /** 节点可能在下一次排序前销毁，先取消脏标记，再统一清理旧缓存。 */
    private onChildRemoved(node: Node) {
        this._hasStructureChanges = true;
        this._dirtyNodeSet.delete(node);
    }

    protected update(dt: number) {
        if (!this._needFullRefresh && !this._hasStructureChanges && this._dirtyNodeSet.size === 0) {
            return;
        }
        if (this._needFullRefresh) {
            this.refreshAllChildrenSiblingOrder();
        } else {
            this.refreshDirtyChildrenSiblingOrder();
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
        if (!node.isValid || node.parent !== this._entityRoot) {
            this._dirtyNodeSet.delete(node);
            if (this._sortedNodeSet.has(node)) this._hasStructureChanges = true;
            return;
        }
        this._dirtyNodeSet.add(node);
    }

    /**
     * 刷新全部直属子节点的层级顺序
     */
    public refreshAllChildrenSiblingOrder() {
        this._needFullRefresh = false;
        this._hasStructureChanges = false;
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
        this._staticNodeList.length = 0;
        this._dirtyNodeList.length = 0;
        this._mergedNodeList.length = 0;

        for (let i = 0; i < this._sortedNodeList.length; i++) {
            const node = this._sortedNodeList[i];
            // 对象池移出或销毁的节点不能进入比较和层级应用，顺带从原扫描中清理。
            if (!node.isValid || node.parent !== this._entityRoot) {
                this._sortedNodeSet.delete(node);
                this._dirtyNodeSet.delete(node);
                continue;
            }
            // 已缓存的脏节点直接收集，余下集合只需检查本帧新加入的节点。
            if (this._dirtyNodeSet.delete(node)) {
                this._dirtyNodeList.push(node);
            } else {
                this._staticNodeList.push(node);
            }
        }

        for (const node of this._dirtyNodeSet) {
            // 新节点也可能在同一帧生成后立即回收，只收集仍属于实体根的有效节点。
            if (!node.isValid || node.parent !== this._entityRoot) {
                this._sortedNodeSet.delete(node);
                continue;
            }
            this._sortedNodeSet.add(node);
            this._dirtyNodeList.push(node);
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
        this._hasStructureChanges = false;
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
