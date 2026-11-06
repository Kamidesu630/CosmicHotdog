'use strict';
/** 测试入口与严格断言 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
/** 执行界面管理器正式方法 */
const { extractClass } = require('./phase0TestHelpers.cjs');

/** 模拟引擎激活边界，业务方法使用正式源码 */
function createWindowCase(initialActive = true) {
    /** 界面生命周期事件顺序 */
    const events = [];
    /** 初始化失败时向上传递的原始错误 */
    const failure = new Error('固定界面组件缺失');
    /** 测试界面脚本及其每帧依赖 */
    const script = {
        panel: null,
        initUI(data) {
            assert.equal(node.active, false);
            events.push('init');
            if (data.fail) throw failure;
            this.panel = { tick() { events.push('tick'); } };
        },
        showPopUpAnimation() { events.push('animation'); },
    };
    /** 模拟节点，激活时验证每帧依赖已就绪 */
    const node = {
        _active: initialActive,
        destroyed: false,
        get active() { return this._active; },
        set active(value) {
            this._active = value;
            if (value) script.panel.tick();
        },
        setPosition() {},
        addComponent() { return script; },
        destroy() { this.destroyed = true; events.push('destroy'); },
    };
    /** 正式界面加载与展示方法 */
    const Manager = extractClass('assets/script/framework/manager/uiMgr.ts', ['loadWindow', 'showView'], {
        instantiate: () => node,
        Vec3: class {},
    }, true);
    /** 当前测试的管理器实例 */
    const manager = new Manager();
    /** 配置保留弹出动画，验证成功路径 */
    const config = { script: class {}, isPopUpAnim: true };
    manager.windowConfig = { getWindowConfig: () => config };
    manager.loadWindowPrefab = async () => ({ config, prefab: {} });
    manager.reportPageShow = () => events.push('report');
    return { manager, node, script, events, failure };
}

test('界面依赖初始化完成后才激活，随后正常上报并播放动画', async () => {
    /** 本次加载环境 */
    const state = createWindowCase();
    assert.equal(await state.manager.showView('battle', {}, { fail: false }), state.script);
    assert.deepEqual(state.events, ['init', 'tick', 'report', 'animation']);
    assert.equal(state.node.destroyed, false);
});

test('初始化失败清理未激活节点，原始错误传回调用方', { timeout: 1000 }, async () => {
    /** 本次失败环境 */
    const state = createWindowCase();
    await assert.rejects(state.manager.showView('battle', {}, { fail: true }), error => error === state.failure);
    assert.equal(state.node.active, false);
    assert.equal(state.node.destroyed, true);
    assert.deepEqual(state.events, ['init', 'destroy']);
});

test('资源加载失败直接拒绝展示任务，不创建界面', { timeout: 1000 }, async () => {
    /** 本次资源失败环境 */
    const state = createWindowCase();
    state.manager.loadWindowPrefab = async () => { throw state.failure; };
    await assert.rejects(state.manager.showView('battle', {}, { fail: false }), error => error === state.failure);
    assert.deepEqual(state.events, []);
});

test('预制体原有隐藏状态在初始化后保留', async () => {
    /** 初始隐藏的界面环境 */
    const state = createWindowCase(false);
    await state.manager.loadWindow('battle', {}, { fail: false });
    assert.equal(state.node.active, false);
    assert.deepEqual(state.events, ['init', 'report']);
});
