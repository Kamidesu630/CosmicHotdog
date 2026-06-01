import { _decorator, Node } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';

const { ccclass } = _decorator;

/**
 * 直属子节点层级排序系统
 *
 * 用途
 * - 管理 entityRoot 直属子节点的 siblingIndex；
 * - 根据节点本地 Y 坐标刷新渲染前后关系；
 * - 通过脏标记合并同帧多次移动，避免重复全量重排。
 */
@ccclass('Sorting2DSystem')
export class Sorting2DSystem extends BaseWindow {
    /** 实体根节点 */
    private _entityRoot: Node = null;

    /** 是否需要重排直属子节点 */
    private _needRefreshSiblingOrder: boolean = false;

    /**
     * 初始化排序系统
     * @param entityRoot 实体根节点
     */
    public initWithEntityRoot(entityRoot: Node): void {
        this._entityRoot = entityRoot;
        this.initUI();
    }

    public initUI(data?: any): void {
        super.initUI(data);
        this.refreshAllChildrenSiblingOrder();
    }

    protected update(dt: number): void {
        if (!this._needRefreshSiblingOrder) {
            return;
        }

        this._needRefreshSiblingOrder = false;
        this.refreshAllChildrenSiblingOrder();
    }

    /**
     * 请求在本帧统一刷新直属子节点层级
     */
    public markSiblingOrderDirty(): void {
        this._needRefreshSiblingOrder = true;
    }

    /**
     * 刷新全部直属子节点的层级顺序
     */
    public refreshAllChildrenSiblingOrder(): void {
        const children = this._entityRoot.children.slice();
        children.sort((nodeA, nodeB) => {
            if (nodeA.position.y !== nodeB.position.y) {
                return nodeB.position.y - nodeA.position.y;
            }
            return nodeA.position.x - nodeB.position.x;
        });

        for (let i = 0; i < children.length; i++) {
            children[i].setSiblingIndex(i);
        }
    }
}
