/** 节点同数量替换、销毁与增量排序的实际组件回归。 */
const test = require('node:test'), assert = require('node:assert/strict');
/** 只替代引擎节点，完整转译正式排序组件。 */
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript');

/** 具有真实增删事件语义的最小节点。 */
class TestNode {
    static EventType = { CHILD_ADDED: 'added', CHILD_REMOVED: 'removed' };
    constructor(name, x = 0, y = 0) {
        this.name = name;
        this.position = { x, y };
        this.children = [];
        this.parent = null;
        this.isValid = true;
        this.listeners = new Map();
    }
    on(event, callback, target) {
        if (!this.listeners.has(event)) this.listeners.set(event, []);
        this.listeners.get(event).push({ callback, target });
    }
    off(event, callback, target) {
        this.listeners.set(event, this.listeners.get(event).filter(listener => listener.callback !== callback || listener.target !== target));
    }
    emit(event, node) {
        for (const listener of this.listeners.get(event) || []) listener.callback.call(listener.target, node);
    }
    addChild(node) {
        if (node.parent !== null) node.removeFromParent();
        node.parent = this;
        this.children.push(node);
        this.emit(TestNode.EventType.CHILD_ADDED, node);
    }
    getSiblingIndex() { return this.parent.children.indexOf(this); }
    setSiblingIndex(index) {
        this.parent.children.splice(this.getSiblingIndex(), 1);
        this.parent.children.splice(index, 0, this);
    }
    removeFromParent() {
        /** 对象池移出和重新挂载不会销毁节点本身。 */
        const parent = this.parent;
        parent.children.splice(this.getSiblingIndex(), 1);
        this.parent = null;
        parent.emit(TestNode.EventType.CHILD_REMOVED, this);
    }
    destroy() {
        this.removeFromParent();
        /** 销毁时坐标被释放，能复现截图中的null.y异常。 */
        this.position = null;
        this.isValid = false;
    }
}
/** 无关的窗口生命周期边界。 */
class BaseWindow { initUI() {} onDestroy() {} }
/** 完整加载组件，保留字段初始化及父类生命周期。 */
const source = ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '../assets/script/game/battle/systems/sorting2DSystem.ts'), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const container = { exports: {} };
new Function('require', 'exports', source)(name => {
    if (name === 'cc') return { Node: TestNode, _decorator: { ccclass: () => Type => Type } };
    if (name.endsWith('/baseWindow')) return { BaseWindow };
    throw new Error(`排序测试出现未声明依赖: ${name}`);
}, container.exports);
const { Sorting2DSystem } = container.exports;

test('同数量替换节点时增量清理失效缓存，不读取旧坐标且不请求全量排序', () => {
    const root = new TestNode('root'), old = new TestNode('old', 0, 10), moving = new TestNode('moving', 0, 0);
    root.addChild(old);
    root.addChild(moving);
    const system = new Sorting2DSystem();
    system.initWithEntityRoot(root);
    assert.equal(system._needFullRefresh, false);
    old.destroy();
    const added = new TestNode('added', 0, -20);
    root.addChild(added);
    moving.position.y = 5;
    system.markSiblingOrderDirty(moving);
    assert.equal(root.children.length, system._sortedNodeList.length);
    assert.equal(system._needFullRefresh, false);
    assert.equal(system._hasStructureChanges, true);
    assert.doesNotThrow(() => system.update(0));
    assert.deepEqual(root.children.map(node => node.name), ['moving', 'added']);
    assert.equal(system._sortedNodeSet.has(old), false);
    assert.equal(system._sortedNodeSet.has(added), true);
});

test('结构变化合并到帧末，单纯移动仍走增量归并', () => {
    const root = new TestNode('root'), left = new TestNode('left', 0, 10), right = new TestNode('right', 1, 0);
    root.addChild(left);
    root.addChild(right);
    const system = new Sorting2DSystem();
    system.initWithEntityRoot(root);
    right.position.y = 20;
    system.markSiblingOrderDirty(right);
    assert.equal(system._needFullRefresh, false);
    system.update(0);
    assert.deepEqual(root.children.map(node => node.name), ['right', 'left']);
    /** 连续新增节点只排序新增部分，不请求全量排序。 */
    const refresh = system.refreshAllChildrenSiblingOrder.bind(system);
    let refreshCount = 0;
    system.refreshAllChildrenSiblingOrder = () => { refreshCount++; refresh(); };
    root.addChild(new TestNode('after', 0, 100));
    root.addChild(new TestNode('later', 0, 200));
    assert.equal(refreshCount, 0);
    system.update(0);
    assert.equal(refreshCount, 0);
    assert.equal(system._needFullRefresh, false);
    assert.equal(system._hasStructureChanges, false);
    assert.deepEqual(root.children.map(node => node.name), ['later', 'after', 'right', 'left']);
});

test('只有移除没有移动时仍清理缓存，迟到的销毁节点通知不进入排序', () => {
    const root = new TestNode('root'), old = new TestNode('old', 0, 10), kept = new TestNode('kept', 0, 0);
    root.addChild(old);
    root.addChild(kept);
    const system = new Sorting2DSystem();
    system.initWithEntityRoot(root);
    old.destroy();
    system.markSiblingOrderDirty(old);
    assert.equal(system._dirtyNodeSet.size, 0);
    assert.equal(system._needFullRefresh, false);
    system.update(0);
    assert.deepEqual(system._sortedNodeList, [kept]);
    assert.equal(system._sortedNodeSet.has(old), false);
    assert.equal(system._hasStructureChanges, false);
});

test('对象池节点同帧移出再挂回只排序一次，新节点立即回收不会漏进缓存', () => {
    const root = new TestNode('root'), pooled = new TestNode('pooled', 0, 10), kept = new TestNode('kept', 0, 0);
    root.addChild(pooled);
    root.addChild(kept);
    const system = new Sorting2DSystem();
    system.initWithEntityRoot(root);
    pooled.removeFromParent();
    pooled.position.y = -10;
    root.addChild(pooled);
    system.markSiblingOrderDirty(pooled);
    /** 异步生成结束时已经不再需要的节点，不应进入静止或脏节点缓存。 */
    const cancelled = new TestNode('cancelled', 0, 100);
    root.addChild(cancelled);
    cancelled.destroy();
    system.update(0);
    assert.deepEqual(root.children.map(node => node.name), ['kept', 'pooled']);
    assert.equal(system._sortedNodeSet.size, 2);
    assert.equal(system._sortedNodeSet.has(cancelled), false);
    assert.equal(new Set(system._sortedNodeList).size, 2);
});

test('密集增删和移动连续归并结果与全排序一致，静止节点不参与脏节点排序', () => {
    const root = new TestNode('root');
    for (let index = 0; index < 200; index++) root.addChild(new TestNode(`initial_${index}`, index % 7, index % 31));
    const system = new Sorting2DSystem();
    system.initWithEntityRoot(root);
    /** 记录后续全排序调用次数与每帧实际参与排序的脏节点数量。 */
    let fullRefreshes = 0;
    const fullRefresh = system.refreshAllChildrenSiblingOrder.bind(system), dirtySizes = [];
    system.refreshAllChildrenSiblingOrder = () => { fullRefreshes++; fullRefresh(); };
    system._dirtyNodeList.sort = function (compare) { dirtySizes.push(this.length); return Array.prototype.sort.call(this, compare); };
    for (let frame = 0; frame < 120; frame++) {
        for (let count = 0; count < 8; count++) root.children[0].destroy();
        for (let count = 0; count < 8; count++) root.addChild(new TestNode(`spawn_${frame}_${count}`, (frame + count) % 7, (frame * 3 + count) % 31));
        /** 每帧再移动十二个节点，包含相同坐标以检查稳定顺序。 */
        for (let count = 0; count < 12; count++) {
            const node = root.children[count * 9];
            node.position.x = (frame + count) % 7;
            node.position.y = (frame * 5 + count) % 31;
            system.markSiblingOrderDirty(node);
        }
        /** 独立按相同视觉规则全排序，作为结果基准。 */
        const expected = root.children.slice().sort((a, b) => b.position.y - a.position.y
            || a.position.x - b.position.x || a.getSiblingIndex() - b.getSiblingIndex());
        system.update(0);
        assert.deepEqual(root.children.map(node => node.name), expected.map(node => node.name));
        assert.equal(system._sortedNodeSet.size, 200);
        assert.equal(system._sortedNodeList.length, 200);
    }
    assert.equal(fullRefreshes, 0);
    assert.equal(dirtySizes.length, 120);
    assert.ok(dirtySizes.every(count => count <= 20));
    /** 没有变化的后续帧不再扫描和排序。 */
    for (let frame = 0; frame < 10; frame++) system.update(0);
    assert.equal(dirtySizes.length, 120);
    /** 显式请求全量刷新仍保留，不改变现有公共接口。 */
    system.markSiblingOrderDirty();
    system.update(0);
    assert.equal(fullRefreshes, 1);
});
