/** 提取正式 UI 管理方法，隔离资源及渲染依赖。 */
const { extractClass } = require('./phase0TestHelpers.cjs');

/** 测试向量，支持正式坐标换算及请求快照。 */
class Vec3 {
    constructor(x = 0, y = 0, z = 0) { this.set(x, y, z); }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    clone() { return new Vec3(this.x, this.y, this.z); }
    static copy(target, source) { return target.set(source.x, source.y, source.z); }
}

/** 带父子关系和生命周期事件的测试节点。 */
class TestNode {
    static EventType = { TOUCH_START: 'touch-start', TOUCH_END: 'touch-end', NODE_DESTROYED: 'node-destroyed' };
    constructor(name = '') {
        this.name = name;
        this.active = true;
        this.valid = true;
        this.parent = null;
        this.children = [];
        this.position = new Vec3();
        this.scale = new Vec3(1, 1, 1);
        this.events = new Map();
        this.components = new Map();
    }
    get activeInHierarchy() { return this.active && (this.parent === null || this.parent.activeInHierarchy); }
    get worldScale() {
        if (this.parent === null) return this.scale.clone();
        /** 父节点世界缩放。 */
        const scale = this.parent.worldScale;
        return new Vec3(scale.x * this.scale.x, scale.y * this.scale.y, scale.z * this.scale.z);
    }
    get worldPosition() {
        if (this.parent === null) return this.position.clone();
        /** 父节点世界坐标与缩放。 */
        const position = this.parent.worldPosition;
        const scale = this.parent.worldScale;
        return new Vec3(position.x + this.position.x * scale.x, position.y + this.position.y * scale.y, position.z + this.position.z * scale.z);
    }
    on(type, callback, owner, capture = false) {
        /** 当前事件已注册的回调。 */
        const list = this.events.get(type) || [];
        list.push({ callback, owner, capture });
        this.events.set(type, list);
    }
    off(type, callback, owner, capture = false) {
        this.events.set(type, (this.events.get(type) || []).filter(entry => entry.callback !== callback || entry.owner !== owner || entry.capture !== capture));
    }
    emit(type, event) { for (const entry of [...(this.events.get(type) || [])]) entry.callback.call(entry.owner, event); }
    getComponent(type) { return this.components.get(type); }
    addChild(child) { child.setParent(this); }
    setParent(parent) {
        if (this.parent !== null) this.parent.children = this.parent.children.filter(child => child !== this);
        this.parent = parent;
        parent.children.push(this);
    }
    setSiblingIndex(index) {
        this.parent.children = this.parent.children.filter(child => child !== this);
        this.parent.children.splice(index, 0, this);
    }
    setPosition(x, y, z) { this.position = typeof x === 'object' ? x.clone() : new Vec3(x, y, z); }
    isChildOf(parent) {
        for (let node = this.parent; node !== null; node = node.parent) if (node === parent) return true;
        return false;
    }
    destroy() {
        this.valid = false;
        this.emit(TestNode.EventType.NODE_DESTROYED, this);
        for (const child of [...this.children]) child.destroy();
    }
}

/** 支持父级平移和缩放的 UI 坐标换算。 */
class UITransform {
    constructor(node) { this.node = node; this.width = 100; this.height = 100; this.anchorY = 0.5; }
    convertToWorldSpaceAR(point, out) {
        /** 节点实际世界位置和缩放。 */
        const position = this.node.worldPosition;
        const scale = this.node.worldScale;
        return out.set(position.x + point.x * scale.x, position.y + point.y * scale.y, position.z + point.z * scale.z);
    }
    convertToNodeSpaceAR(point, out) {
        /** 描述层实际世界位置和缩放。 */
        const position = this.node.worldPosition;
        const scale = this.node.worldScale;
        return out.set((point.x - position.x) / scale.x, (point.y - position.y) / scale.y, (point.z - position.z) / scale.z);
    }
}

/** 使用正式管理器的加载、定位、关闭及异步竞争逻辑。 */
function createDescriptionUI(options = {}) {
    /** 用于真实脚本依赖匹配的描述组件标记。 */
    const DescriptionType = Symbol('ItemDesc');
    /** 测试 Canvas 类型。 */
    class Canvas {}
    /** Canvas 捕获入口。 */
    const root = new TestNode('Canvas');
    /** 蒙版外的公共描述承载层。 */
    const layer = new TestNode('topWindowNode');
    root.addChild(layer);
    layer.components.set(UITransform, new UITransform(layer));
    /** 资源加载与实例化次数。 */
    let loads = 0;
    let instances = 0;
    /** 可替换为真实 ItemDesc 的节点创建入口。 */
    let factory = () => {
        /** 默认测试描述节点和展示数据。 */
        const node = new TestNode('itemDesc');
        const component = { node, initUI(data) { this.data = data; node.active = false; }, show() { node.active = true; }, hide() { node.active = false; } };
        return { node, component };
    };
    /** 正式方法依赖的资源边界。 */
    const app = { loadResMgr: { loadAsset() { loads++; return options.load === undefined ? Promise.resolve({}) : options.load(); } } };
    /** 不允许向 Scene 注册触摸，只返回实际 Canvas。 */
    const director = { getScene: () => ({ getComponentsInChildren: type => {
        if (type !== Canvas) throw new Error('描述必须查询 Canvas');
        return [{ node: root }];
    } }) };
    /** 正式描述管理方法。 */
    const Manager = extractClass('assets/script/framework/manager/itemDescMgr.ts', [
        'showItemDesc', 'loadItemDesc', 'hideItemDesc', 'onItemDescTouchStart', 'onItemDescOwnerDestroyed',
    ], { app, Canvas, director, Node: TestNode, Vec3, UITransform, Prefab: class {}, ItemDesc: DescriptionType,
        isValid: node => node.valid,
        instantiate() {
            instances++;
            /** 测试或正式描述组件创建结果。 */
            const result = factory();
            result.node.components.set(DescriptionType, result.component);
            return result.node;
        },
    });
    /** 当前 UI 管理器及其初始状态。 */
    const manager = Object.assign(new Manager(), {
        _itemDesc: null, _itemDescLoading: null, _itemDescOwner: null, _itemDescVersion: 0,
        _itemDescPosition: new Vec3(), _itemDescTouchRoots: [], _itemDescDismissTouches: new WeakMap(), _getParent: () => layer,
    });
    return {
        manager, layer, root, Vec3, UITransform, TestNode,
        get description() { return manager._itemDesc; },
        get loadCount() { return loads; },
        get instanceCount() { return instances; },
        get listenerCount() { return (root.events.get(TestNode.EventType.TOUCH_START) || []).length; },
        setDescriptionFactory(value) { factory = value; },
        touchStart(touch = {}) {
            /** 同一手势的按下与抬起共用触摸对象。 */
            const event = { touch, propagationStopped: false };
            root.emit(TestNode.EventType.TOUCH_START, event);
            return event;
        },
    };
}

module.exports = { createDescriptionUI };
