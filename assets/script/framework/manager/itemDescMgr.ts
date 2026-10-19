import { Canvas, EventTouch, Node, director, instantiate, Prefab, Touch, Vec3, UITransform, isValid } from 'cc';
import app from '../../app';
import { ItemDesc, ItemDescData } from '../../game/common/itemDesc';

/** 共用描述框请求，各界面提供独立的世界坐标锚点 */
export interface ItemDescRequest extends ItemDescData {
    /** 发起展示的物品节点，用于同手势收起、复用及窗口关闭清理 */
    owner: Node;
    /** 气泡底部中心的世界坐标 */
    worldPosition: Vec3;
    /** 当前点击手势，程序主动展示时可不传 */
    event?: EventTouch;
}

/** 共用描述调度器，管理加载、定位和触摸关闭 */
export class ItemDescMgr {
    /** 全局共用的描述实例，场景销毁后按需重建 */
    private _itemDesc: ItemDesc = null;
    /** 首次加载任务，同期点击共享一次资源加载和实例创建 */
    private _itemDescLoading: Promise<ItemDesc> = null;
    /** 当前描述所属的物品节点，加载期间也记录以便取消 */
    private _itemDescOwner: Node = null;
    /** 展示请求序号，关闭或切换后使旧加载请求失效 */
    private _itemDescVersion = 0;
    /** 反复复用的描述层本地坐标 */
    private _itemDescPosition = new Vec3();
    /** 描述展开期间监听捕获事件的 Canvas 节点 */
    private _itemDescTouchRoots: Node[] = [];
    /** 关闭描述的完整手势，弱引用键避免关闭后继续持有窗口 */
    private _itemDescDismissTouches = new WeakMap<Node, Touch>();

    /** 按世界坐标展示共用描述，蒙版及按钮缩放不影响描述层 */
    public async showItemDesc(data: ItemDescRequest) {
        if (data.event !== undefined && this._itemDescDismissTouches.get(data.owner) === data.event.touch) {
            return false;
        }
        if (this._itemDescOwner === data.owner) {
            this.hideItemDesc(data.owner);
            return false;
        }
        this.hideItemDesc();
        this._itemDescDismissTouches.delete(data.owner);
        this._itemDescOwner = data.owner;
        /** 异步加载前保存锚点，避免调用方复用向量造成位置串改 */
        const worldPosition = data.worldPosition.clone();
        /** 当前展示请求序号 */
        const version = ++this._itemDescVersion;
        data.owner.on(Node.EventType.NODE_DESTROYED, this.onItemDescOwnerDestroyed, this);
        for (const canvas of director.getScene().getComponentsInChildren(Canvas)) {
            this._itemDescTouchRoots.push(canvas.node);
            canvas.node.on(Node.EventType.TOUCH_START, this.onItemDescTouchStart, this, true);
        }
        try {
            /** 首次创建或已经缓存的描述组件 */
            const description = await this.loadItemDesc();
            // 资源等待期间可能切换物品、触摸关闭或销毁窗口。
            if (version !== this._itemDescVersion) return false;
            if (!isValid(data.owner, true) || !data.owner.activeInHierarchy) {
                this.hideItemDesc(data.owner);
                return false;
            }
            /** 蒙版外的公共顶层 UI 容器 */
            const parent = this._getParent();
            description.node.setParent(parent);
            description.node.setSiblingIndex(parent.children.length - 1);
            description.initUI(data);
            parent.getComponent(UITransform).convertToNodeSpaceAR(worldPosition, this._itemDescPosition);
            description.node.setPosition(this._itemDescPosition);
            description.show();
            return true;
        } catch (error) {
            if (version === this._itemDescVersion) this.hideItemDesc(data.owner);
            throw error;
        }
    }

    /** 共用实例仅首次加载创建，场景销毁后的无效缓存在这里重建 */
    private loadItemDesc() {
        if (this._itemDesc !== null && isValid(this._itemDesc.node, true)) return Promise.resolve(this._itemDesc);
        if (this._itemDescLoading === null) {
            this._itemDescLoading = app.loadResMgr.loadAsset<Prefab>('prefab/itemDesc', Prefab, 'common').then(prefab => {
                /** 已在预制体上绑定描述脚本的共用节点 */
                const node = instantiate(prefab);
                node.active = false;
                this._itemDesc = node.getComponent(ItemDesc);
                return this._itemDesc;
            }).finally(() => {
                this._itemDescLoading = null;
            });
        }
        return this._itemDescLoading;
    }

    /** 关闭全部或指定节点所属的描述，同时取消尚未完成的展示请求 */
    public hideItemDesc(owner?: Node) {
        if (this._itemDescOwner !== null && (owner === undefined || this._itemDescOwner === owner || this._itemDescOwner.isChildOf(owner))) {
            ++this._itemDescVersion;
            this._itemDescOwner.off(Node.EventType.NODE_DESTROYED, this.onItemDescOwnerDestroyed, this);
            this._itemDescOwner = null;
            if (this._itemDesc !== null && isValid(this._itemDesc.node, true)) this._itemDesc.hide();
            for (const root of this._itemDescTouchRoots) {
                root.off(Node.EventType.TOUCH_START, this.onItemDescTouchStart, this, true);
            }
            this._itemDescTouchRoots.length = 0;
        }
    }

    /** 捕获下一次按下并关闭描述，后续按下和抬起仍交给原目标 */
    private onItemDescTouchStart(event: EventTouch) {
        if (this._itemDescOwner !== null) {
            this._itemDescDismissTouches.set(this._itemDescOwner, event.touch);
            this.hideItemDesc();
        }
    }

    /** 来源随窗口或虚拟列表销毁时清理描述，不依赖 onDisable */
    private onItemDescOwnerDestroyed() {
        this.hideItemDesc();
    }

    /** 延迟取得当前场景的顶层容器，避免持有旧场景节点 */
    constructor(private readonly _getParent: () => Node) {}
}
