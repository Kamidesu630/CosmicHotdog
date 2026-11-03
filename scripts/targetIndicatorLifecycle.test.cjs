/** 测试入口、断言和正式方法提取。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { extractClass } = require('./phase0TestHelpers.cjs');

/** 创建执行真实回收、销毁及父界面清理方法的隔离环境。 */
function createLifecycle() {
    /** 观察动画停止、对象池回收和基类销毁。 */
    const events = [];
    const app = { objectPoolManager: { recycle: (key, node) => events.push('recycle') } };
    const Indicator = extractClass('assets/script/game/battle/ui/battleCommon/enemyWaveIndicator.ts', ['recycleSelf', 'onDestroy'], {
        app, ENEMY_WAVE_INDICATOR_POOL_KEY: 'enemyWaveIndicator',
    });
    Object.setPrototypeOf(Indicator.prototype, { onDestroy() { events.push('baseDestroy'); } });
    /** 父界面的正式映射清理方法。 */
    const Hud = extractClass('assets/script/game/battle/ui/battleCommon/battleCommon.ts', ['clearAllTargetIndicator']);
    const hud = Object.assign(new Hud(), { _targetIndicatorMap: new Map(), _targetIndicatorLoadingMap: new Map() });
    /** 注册一个真实回收回调，由节点销毁或主动回收移除父映射。 */
    function addIndicator() {
        const target = {};
        const indicator = Object.assign(new Indicator(), {
            node: {}, _animation: { stop() { events.push('stop'); } },
            _targetNode: target,
            _pointerNode: { active: true }, views: { img: { active: true }, ring: { active: true } },
            unschedule() {},
            _onRecycled: () => { events.push('removeTarget'); hud._targetIndicatorMap.delete(target); },
        });
        hud._targetIndicatorMap.set(target, indicator);
        return indicator;
    }
    return { events, hud, addIndicator };
}

test('结算子节点先销毁后，父界面清理不访问已经清空的动画和节点组件', () => {
    /** 模拟引擎对子节点、父节点依次执行销毁。 */
    const flow = createLifecycle();
    const first = flow.addIndicator();
    const second = flow.addIndicator();
    flow.hud._targetIndicatorLoadingMap.set({}, {});
    first.onDestroy();
    first._animation = null;
    first._pointerNode = null;
    first.views = null;
    second.onDestroy();
    second._animation = null;
    assert.equal(flow.hud._targetIndicatorMap.size, 0);
    assert.doesNotThrow(() => flow.hud.clearAllTargetIndicator());
    assert.equal(flow.hud._targetIndicatorLoadingMap.size, 0);
    assert.deepEqual(flow.events, ['removeTarget', 'baseDestroy', 'removeTarget', 'baseDestroy']);
});

test('目标正常回收后再销毁缓存节点，移除通知只执行一次', () => {
    /** 正常回收后对象池被清空的流程。 */
    const flow = createLifecycle();
    const indicator = flow.addIndicator();
    indicator.recycleSelf();
    assert.equal(flow.hud._targetIndicatorMap.size, 0);
    assert.equal(indicator._targetNode, null);
    assert.equal(indicator._onRecycled, null);
    indicator.onDestroy();
    assert.deepEqual(flow.events, ['stop', 'removeTarget', 'recycle', 'baseDestroy']);
});

test('父界面清理仍存活的指示器时正常停止动画并回池，不遗漏多个目标', () => {
    /** 多目标同步清理会在回调中修改正在遍历的映射。 */
    const flow = createLifecycle();
    flow.addIndicator();
    flow.addIndicator();
    flow.hud.clearAllTargetIndicator();
    assert.equal(flow.hud._targetIndicatorMap.size, 0);
    assert.deepEqual(flow.events, ['stop', 'removeTarget', 'recycle', 'stop', 'removeTarget', 'recycle']);
});
