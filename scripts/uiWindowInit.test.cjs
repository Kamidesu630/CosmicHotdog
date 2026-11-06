'use strict';
/** 测试入口与严格断言 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
/** 执行界面管理器正式方法 */
const { extractClass } = require('./phase0TestHelpers.cjs');

/** 模拟挂入场景时的激活回调，不修改预制体激活状态 */
function createWindowCase(initialActive = true) {
    /** 界面生命周期事件顺序 */
    const events = [];
    /** 初始化失败时向上传递的原始错误 */
    const failure = new Error('固定界面组件缺失');
    /** 测试界面脚本，模拟动画依赖激活时初始化 */
    const script = {
        initUI(data) {
            assert.equal(node.active, initialActive);
            if (initialActive) assert.equal(node.animationReady, true);
            events.push('init');
            if (data.fail) throw failure;
        },
        showPopUpAnimation() { events.push('animation'); },
    };
    /** 模拟父节点挂载后触发组件激活 */
    const node = {
        active: initialActive,
        destroyed: false,
        animationReady: false,
        set parent(value) { this.animationReady = this.active && value.active; },
        setPosition() {},
        addComponent() { return script; },
        destroy() { this.destroyed = true; },
    };
    /** 正式界面加载与展示方法 */
    const Manager = extractClass('assets/script/framework/manager/uiMgr.ts', ['loadWindow', 'showView'], {
        instantiate: () => node,
        Vec3: class {},
    }, true);
    /** 当前测试的管理器实例与配置 */
    const manager = new Manager();
    const config = { script: class {}, isPopUpAnim: true };
    manager.windowConfig = { getWindowConfig: () => config };
    manager.loadWindowPrefab = async () => ({ config, prefab: {} });
    manager.reportPageShow = () => events.push('report');
    return { manager, node, script, events, failure };
}

test('保持场景挂载后再初始化的顺序，动画依赖就绪后展示界面', async () => {
    /** 本次加载环境 */
    const state = createWindowCase();
    assert.equal(await state.manager.showView('battle', { active: true }, { fail: false }), state.script);
    assert.deepEqual(state.events, ['init', 'report', 'animation']);
});

test('初始化原始错误向上传递，节点交由现有退出流程清理', { timeout: 1000 }, async () => {
    /** 本次失败环境 */
    const state = createWindowCase();
    await assert.rejects(state.manager.showView('battle', { active: true }, { fail: true }), error => error === state.failure);
    assert.equal(state.node.destroyed, false);
    assert.deepEqual(state.events, ['init']);
});

test('资源加载失败直接拒绝展示任务，不创建界面', { timeout: 1000 }, async () => {
    /** 本次资源失败环境 */
    const state = createWindowCase();
    state.manager.loadWindowPrefab = async () => { throw state.failure; };
    await assert.rejects(state.manager.showView('battle', { active: true }, { fail: false }), error => error === state.failure);
    assert.deepEqual(state.events, []);
});

test('预制体原有隐藏状态在初始化后保留', async () => {
    /** 初始隐藏的界面环境 */
    const state = createWindowCase(false);
    await state.manager.loadWindow('battle', { active: true }, { fail: false });
    assert.equal(state.node.active, false);
    assert.deepEqual(state.events, ['init', 'report']);
});
