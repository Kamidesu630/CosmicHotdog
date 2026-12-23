'use strict';
/** 原生测试运行器与断言 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
/** 读取正式解锁配置，避免测试复制实现中的数值 */
const fs = require('node:fs');
const path = require('node:path');
/** 执行正式方法，仅隔离引擎和存储边界 */
const { extractClass } = require('./phase0TestHelpers.cjs');

/** 使用正式启动界面检查入口，模拟一次游戏启动或对局结束后的进入 */
async function enterHome(highestClearedMapId, shown = [], alive = true) {
    /** 已显示记录及实际加载调用 */
    const calls = { steps: [], loads: [], attached: 0, released: 0, refreshes: 0 };
    /** 当前进入时的账号与资源服务 */
    const app = { userModel: { highestClearedMapId, hasShownHomeTutorial: flag => shown.includes(flag) },
        loadResMgr: { async loadAsset(...args) { calls.loads.push(args); return {}; } } };
    /** 正式显示入口，包含解锁条件及记录过滤 */
    const Start = extractClass('assets/script/game/window/startWindow.ts', ['showFeatureTutorials'], {
        app, FEATURE_UNLOCK_MAP_IDS: new Function('return ' + fs.readFileSync(path.join(__dirname, '../assets/script/game/window/startWindow.ts'), 'utf8')
            .match(/const FEATURE_UNLOCK_MAP_IDS = (.*);/)[1])(),
        isValid: node => node.alive, Prefab: class {}, BlockInputEvents: class {}, HomeNoviceTutorial: class {},
        instantiate: () => ({ addComponent: () => ({ initUI: data => { calls.steps = data.steps; } }) }),
    });
    /** 当前启动界面 */
    const window = new Start();
    window.node = { alive };
    window.queueGameCircleRefresh = () => calls.refreshes++;
    window.views = { stats: { name: 'stats' }, hero: { name: 'hero' }, equip: { name: 'equip' },
        novice: { addComponent: () => ({ alive: true, destroy() { calls.released++; } }),
            addChild() { calls.attached++; } } };
    await window.showFeatureTutorials();
    return calls;
}

test('装备初始开放且不展示装备教程，连续通关只按天赋、角色补弹', async () => {
    for (const [level, flags] of [[0, []], [1, []], [2, [1]], [3, [1, 2]], [4, [1, 2]], [5, [1, 2]]]) {
        /** 当前通关进度首次启动后的待展示结果 */
        const result = await enterHome(level);
        assert.deepEqual(result.steps.map(step => step.flag), flags);
        assert.equal(result.loads.length, flags.length > 0 ? 1 : 0);
        assert.equal(result.refreshes, flags.length > 0 ? 2 : 0);
        if (flags.length > 0) assert.deepEqual(result.loads[0].filter(arg => typeof arg === 'string'), ['prefab/noviceTipsWindow_2', 'commonWindow']);
    }
    assert.deepEqual((await enterHome(5, [1])).steps.map(step => step.flag), [2]);
    assert.equal((await enterHome(5, [1, 2, 4])).loads.length, 0);
    /** 异步加载中启动界面销毁，不挂载教程或写入展示记录 */
    const destroyed = await enterHome(5, [], false);
    assert.equal(destroyed.attached, 0);
    assert.equal(destroyed.released, 1);
    assert.equal(destroyed.refreshes, 1);
});

test('未通关的新账号点击装备入口直接打开装备界面', () => {
    /** 实际装备窗口打开请求 */
    const opened = [];
    const Start = extractClass('assets/script/game/window/startWindow.ts', ['openEquipWindow'], {
        AppEventType: { GAME_EQUIP_WINDOW: 'equip' },
    });
    const window = Object.assign(new Start(), { openIndependentWindow: event => opened.push(event) });
    window.openEquipWindow();
    assert.deepEqual(opened, ['equip']);
});

test('空白关闭等待三秒，高亮入口立即完成跳转，回到主界面后继续后续引导', async () => {
    /** 已展示的持久化记录及按需定时回调 */
    const shown = [];
    const timers = [];
    /** 正式教程展示及触摸方法 */
    const Tutorial = extractClass('assets/script/game/window/homeNoviceTutorial.ts', [
        'showCurrentStep', 'allowClose', 'onTouchStart', 'onTouchEnd', 'showNextStep', 'openFeatureWindow', 'onHomeVisibleChanged',
    ], { app: { userModel: { markHomeTutorialShown: flag => shown.push(flag) } }, isValid: node => node.alive,
        Animation: class {}, RichText: class {}, UITransform: class {} });
    /** 本轮教程组件 */
    const tutorial = new Tutorial();
    /** 共享的坐标缓存替身 */
    const position = { set(x, y) { this.x = x; this.y = y; } };
    /** 记录世界坐标且模拟遮罩局部坐标转换的固定节点 */
    function focusNode() {
        return { worldPosition: null, setWorldPosition(value) { this.worldPosition = value; }, getComponent() {
            return { play() {}, convertToNodeSpaceAR(input, output) {
                output.x = input.x - tutorial.views.mask.worldPosition.x;
                output.y = input.y - tutorial.views.mask.worldPosition.y;
            } };
        } };
    }
    Object.assign(tutorial, { _stepIndex: 0, _touchPosition: position,
        _steps: [1, 2].map(flag => ({ flag, text: String(flag), target: { worldPosition: { x: flag * 200, y: -500 } } })),
        scheduleOnce(callback, seconds) { assert.equal(seconds, 3); timers.push(callback.bind(this)); },
        unschedule() { timers.length = 0; },
        node: { alive: true, active: true, destroy() { this.destroyed = true; } },
        views: { mask: focusNode(), arrow: focusNode(), tips: { getChildByName: () => ({ getComponent: () => ({}) }),
            getComponent: () => ({ play() {}, getBoundingBoxToWorld: () => ({ contains: point => point.y > 100 }) }) } },
    });
    /** 点击指定界面位置 */
    function tap(x = 0, y = 0) {
        tutorial.onTouchStart();
        tutorial.onTouchEnd({ getUILocation: () => ({ x, y }) });
    }
    tutorial.showCurrentStep();
    assert.deepEqual(shown, []);
    tap();
    assert.equal(tutorial._stepIndex, 0);
    tutorial.onTouchStart();
    timers.shift()();
    tutorial.onTouchEnd({ getUILocation: () => ({ x: 0, y: 0 }) });
    assert.equal(tutorial._stepIndex, 0);
    tap(0, 200);
    assert.equal(tutorial._stepIndex, 0);
    assert.deepEqual(shown, []);
    for (const index of [0, 1]) {
        assert.deepEqual(tutorial.views.mask.worldPosition, tutorial._steps[index].target.worldPosition);
        assert.deepEqual(tutorial.views.arrow.worldPosition, tutorial.views.mask.worldPosition);
        if (index > 0) {
            tap();
            assert.equal(tutorial._stepIndex, index);
            timers.shift()();
        }
        tap();
        assert.equal(tutorial._stepIndex, index + 1);
        assert.deepEqual(shown, [1, 2].slice(0, index + 1));
        // 模拟此刻退出并重新进入，刚切换到的下一项尚未关闭，必须仍在待展示队列中。
        assert.deepEqual((await enterHome(5, shown)).steps.map(step => step.flag), [1, 2].slice(index + 1));
    }
    assert.deepEqual(shown, [1, 2]);
    assert.equal(tutorial.node.active, false);
    assert.equal(tutorial.node.destroyed, true);

    /** 不等待三秒直接点击每个高亮按钮，记录打开次数以检查重复触摸 */
    const opened = [];
    shown.length = 0;
    tutorial._stepIndex = 0;
    tutorial._waitingForFeature = false;
    tutorial._homeMain = { activeInHierarchy: false };
    tutorial.node.active = true;
    tutorial.node.destroyed = false;
    for (const step of tutorial._steps) step.open = async () => { opened.push(step.flag); return {}; };
    tutorial.showCurrentStep();
    for (const index of [0, 1]) {
        assert.equal(tutorial._canClose, false);
        tap(tutorial._steps[index].target.worldPosition.x, -500);
        assert.deepEqual(shown, [1, 2].slice(0, index + 1));
        assert.deepEqual(opened, shown);
        assert.equal(timers.length, 0);
        tap();
        assert.equal(tutorial._stepIndex, index + 1);
        await Promise.resolve();
        assert.equal(tutorial.node.active, false);
        tutorial._homeMain.activeInHierarchy = false;
        tutorial.onHomeVisibleChanged();
        assert.equal(tutorial.node.active, false);
        tutorial._homeMain.activeInHierarchy = true;
        tutorial.onHomeVisibleChanged();
        if (index < 1) assert.equal(tutorial.node.active, true);
    }
    assert.equal(tutorial.node.destroyed, true);
});
