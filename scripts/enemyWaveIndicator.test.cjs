/** 测试入口 */
const { test } = require('node:test');
/** 严格断言 */
const assert = require('node:assert/strict');
/** 提取当前正式指示器逻辑 */
const { extractClass } = require('./phase0TestHelpers.cjs');

test('目标入镜后隐藏方向指示和光圈，出镜后恢复贴边与周期动画', () => {
    /** 正式指示器表现方法 */
    const Indicator = extractClass('assets/script/game/battle/ui/battleCommon/enemyWaveIndicator.ts',
        ['refreshIndicator', 'playWarningAnimation'], {}, true);
    /** 实际位置与动画播放记录 */
    const calls = [];
    /** 当前指示器 */
    const indicator = new Indicator();
    Object.assign(indicator, {
        _inScreenTargetNode: null,
        _mainCamera: {convertToUINode(position, parent, out) { Object.assign(out, position); }},
        _targetHudPosition: {},
        _rawLeft: -100, _rawRight: 100, _rawBottom: -100, _rawTop: 100,
        _left: -90, _right: 90, _bottom: -90, _top: 90, _centerX: 0, _centerY: 0,
        _pointerNode: {active: true, setRotationFromEuler() {}},
        views: {img: {active: true}, ring: {active: true}},
        node: {parent: {}, setPosition: (...position) => calls.push(position)},
        _animation: {play: name => calls.push(name)},
    });
    indicator.refreshIndicator({x: 0, y: 0});
    indicator.playWarningAnimation();
    assert.equal(indicator._pointerNode.active, false);
    assert.equal(indicator.views.img.active, false);
    assert.equal(indicator.views.ring.active, false);
    assert.deepEqual(calls, []);
    indicator.refreshIndicator({x: 200, y: 0});
    indicator.playWarningAnimation();
    assert.equal(indicator._pointerNode.active, true);
    assert.equal(indicator.views.img.active, true);
    assert.equal(indicator.views.ring.active, true);
    assert.deepEqual(calls, [[90, 0, 0], 'waringIndicatorAnim_2']);
});

test('骷髅兵入镜后完整指示器跟随hpPos并保留光圈动画，出镜后恢复方向贴边', () => {
    /** 执行真实坐标刷新和周期动画方法 */
    const Indicator = extractClass('assets/script/game/battle/ui/battleCommon/enemyWaveIndicator.ts', ['refreshIndicator', 'playWarningAnimation']);
    /** 记录最终界面位置 */
    const positions = [];
    /** 指针方向和提醒动画播放记录 */
    const angles = [];
    const animations = [];
    const indicator = Object.assign(new Indicator(), {
        _inScreenTargetNode: { getWorldPosition(out) { Object.assign(out, { x: 30, y: 80, z: 0 }); } },
        _targetWorldPosition: {}, _targetHudPosition: {},
        _mainCamera: { convertToUINode(position, parent, out) { Object.assign(out, position); } },
        _rawLeft: -100, _rawRight: 100, _rawBottom: -100, _rawTop: 100,
        _left: -90, _right: 90, _bottom: -90, _top: 90, _centerX: 0, _centerY: 0,
        _pointerNode: { active: true, setRotationFromEuler(x, y, z) { angles.push(z); } },
        _animation: { play(name) { animations.push(name); } },
        views: { img: {}, ring: {} },
        node: { parent: {}, setPosition(...values) { positions.push(values.length === 1 ? { ...values[0] } : values); } },
    });
    indicator.refreshIndicator({ x: 10, y: 20 });
    assert.deepEqual(positions[0], { x: 30, y: 80, z: 0 });
    assert.equal(indicator.views.img.active, true);
    assert.equal(indicator.views.ring.active, true);
    assert.equal(indicator._pointerNode.active, true);
    assert.equal(angles[0], -90);
    indicator.playWarningAnimation();
    assert.deepEqual(animations, ['waringIndicatorAnim_2']);
    indicator.refreshIndicator({ x: 200, y: 0 });
    assert.deepEqual(positions[1], [90, 0, 0]);
    assert.equal(indicator._pointerNode.active, true);
});
