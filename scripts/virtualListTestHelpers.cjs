/** 虚拟列表回归测试使用真实预制体尺寸和正式脚本，仅替代引擎节点接口。 */
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
/** 项目根目录。 */
const root = path.resolve(__dirname, '..');

/** 可控制帧末回调的组件替身。 */
class Component {
    /** 待执行的帧末回调。 */
    callbacks = [];
    scheduleOnce(callback) { this.callbacks.push(callback); }
    flush() { for (const callback of this.callbacks.splice(0)) callback(); }
}
/** 固定尺寸与锚点。 */
class UITransform {
    /** 默认尺寸。 */
    width = 0;
    height = 0;
    anchorPoint = { x: 0.5, y: 0.5 };
    get contentSize() { return { width: this.width, height: this.height }; }
    setContentSize(width, height) { Object.assign(this, { width, height }); }
    setAnchorPoint(x, y) { this.anchorPoint = { x, y }; }
}
/** 网格布局参数占位类型。 */
class Layout {}
/** 编号文本占位类型。 */
class Label {}
/** 图片组件占位类型。 */
class Sprite {}
/** 偏移向量。 */
class Vec2 { constructor(x, y) { Object.assign(this, { x, y }); } }
/** 固定颜色。 */
class Color { constructor(r, g, b, a) { Object.assign(this, { r, g, b, a }); } }
/** 支持重设父级、组件和触摸回调的节点替身。 */
class Node {
    static EventType = { TOUCH_START: 'start', TOUCH_END: 'end' };
    /** 节点状态与固定子结构。 */
    children = [];
    events = new Map();
    components = new Map();
    parent = null;
    active = true;
    layer = 33554432;
    position = { x: 0, y: 0, z: 0 };
    scale = { x: 1, y: 1, z: 1 };
    constructor(name) { this.name = name; }
    addChild(child) {
        if (child.parent !== null) child.parent.children.splice(child.parent.children.indexOf(child), 1);
        child.parent = this;
        this.children.push(child);
    }
    getChildByName(name) { return this.children.find(child => child.name === name); }
    getComponent(type) { return this.components.get(type); }
    addComponent(type) {
        /** 每个测试节点的独立组件实例。 */
        const component = new type();
        component.node = this;
        this.components.set(type, component);
        return component;
    }
    setPosition(x, y, z = 0) { this.position = { x, y, z }; }
    setScale(x, y, z) { this.scale = { x, y, z }; }
    isChildOf(ancestor) {
        for (let parent = this.parent; parent !== null; parent = parent.parent) if (parent === ancestor) return true;
        return false;
    }
    on(type, handler, target) { this.events.set(type, event => handler.call(target, event)); }
    off(type) { this.events.delete(type); }
    emit(type) { if (this.events.has(type)) this.events.get(type)(); }
}
/** 可程序定位并触发滚动事件的组件。 */
class ScrollView {
    static EventType = { SCROLLING: 'scrolling', SCROLL_BEGAN: 'scroll-began' };
    /** 当前偏移及停止惯性次数。 */
    offset = new Vec2(0, 0);
    stopped = 0;
    getScrollOffset() { return this.offset; }
    scrollToOffset(offset) { this.offset = offset; this.node.emit(ScrollView.EventType.SCROLLING); }
    scrollToTop() { this.scrollToOffset(new Vec2(0, 0)); }
    stopAutoScroll() { this.stopped++; }
}
/** 克隆组件与节点结构，事件由正式初始化方法重新绑定。 */
function instantiate(template) {
    /** 克隆后的独立节点。 */
    const node = new Node(template.name);
    Object.assign(node, { active: template.active, layer: template.layer, scale: { ...template.scale }, position: { ...template.position } });
    for (const [type, component] of template.components) Object.assign(node.addComponent(type), component, { node });
    for (const child of template.children) node.addChild(instantiate(child));
    return node;
}
/** 正式脚本使用的引擎入口。 */
const cc = { Component, Node, UITransform, Layout, Label, Sprite, ScrollView, Vec2, Color, instantiate,
    _decorator: { ccclass: () => target => target } };

/** 从真实预制体读取固定节点及布局尺寸，嵌套物品预制体由调用方单独装配。 */
function buildPrefab(relative) {
    /** 预制体序列化数据。 */
    const data = JSON.parse(fs.readFileSync(path.join(root, relative), 'utf8'));
    function build(index) {
        /** 当前序列化节点及测试节点。 */
        const row = data[index];
        const node = new Node(row._name);
        if (row._children === undefined) return node;
        for (const child of row._children) node.addChild(build(child.__id__));
        for (const ref of row._components) {
            /** 当前序列化组件。 */
            const source = data[ref.__id__];
            if (source.__type__ === 'cc.UITransform') {
                Object.assign(node.addComponent(UITransform), { width: source._contentSize.width, height: source._contentSize.height, anchorPoint: source._anchorPoint });
            } else if (source.__type__ === 'cc.Layout') {
                /** 去除序列化字段前缀，保持预制体的布局参数。 */
                const layout = node.addComponent(Layout);
                for (const key of ['paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom', 'spacingX', 'spacingY']) layout[key] = source['_' + key];
            } else if (source.__type__ === 'cc.Label') {
                node.addComponent(Label).string = source._string;
            } else if (source.__type__ === 'cc.Sprite') {
                node.addComponent(Sprite);
            } else if (source.__type__ === 'cc.ScrollView') {
                node.addComponent(ScrollView).view = node.getChildByName('view');
            }
        }
        return node;
    }
    return build(1);
}

/** 执行项目编译器转译后的正式模块。 */
function loadModule(relative, dependencies) {
    /** 转译代码和模块导出。 */
    const source = ts.transpileModule(fs.readFileSync(path.join(root, relative), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    const container = { exports: {} };
    new Function('require', 'module', 'exports', source)(name => {
        if (!Object.hasOwn(dependencies, name)) throw new Error(`测试依赖未声明：${name}`);
        return dependencies[name];
    }, container, container.exports);
    return container.exports;
}
/** 使用正式列表算法，不在测试中重写虚拟化逻辑。 */
const { VerticalVirtualList } = loadModule('assets/script/framework/base/verticalVirtualList.ts', { cc });
module.exports = { cc, buildPrefab, loadModule, VerticalVirtualList };
