/** 测试框架 */
const test = require('node:test');
/** 严格断言 */
const assert = require('node:assert/strict');
/** 正式源码方法提取工具 */
const { extractClass } = require('./phase0TestHelpers.cjs');

/** 创建仅提供坐标缓存功能的测试向量 */
function vector(x = 0, y = 0, z = 0) {
    return { x, y, z, set(value) { Object.assign(this, value); } };
}

/** 使用正式反弹和命中逻辑，隔离相机与单位查询边界 */
function createContext() {
    /** 场地中心的固定目标 */
    const target = { unitId: 1 };
    /** 每次命中的单位编号 */
    const hits = [];
    /** 线段经过场地中心时返回目标 */
    const app = { combatData: { unitRegistrySystem: {
        findTargetsInBulletSegment(start, end) {
            return Math.min(start.x, end.x) <= 0 && Math.max(start.x, end.x) >= 0 ? [target] : [];
        },
    } } };
    /** 始终读取当前正式弹丸源码 */
    const Bullet = extractClass('assets/script/game/weapon/bullet/piercingBullet.ts',
        ['moveWithVisibleBoundsReflection', 'checkHitBeforeReflection', '_checkHit', 'processFrameTask'],
        { app, view: { getVisibleSize: () => ({ width: 100, height: 100 }) } }, true);
    /** 位于中心、朝右飞行且最多反弹两次的弹丸 */
    const bullet = Object.assign(new Bullet(), {
        _direction: vector(1), _worldPosition: vector(), _previousWorldPosition: vector(),
        _lastHitCheckWorldPosition: vector(), _cameraWorldPosition: vector(),
        _bounceCamera: { orthoHeight: 10, node: { getWorldPosition(position) { position.set(vector()); } } },
        node: { setWorldPosition() {}, angle: 0 }, hitRadius: 0, _bounceCount: 0, maxBounceCount: 2,
        _hitUnitIdSet: new Set(), _isFlying: true, _isPaused: false, _isEnding: false,
        _isWaitingFinishCheck: false, flipVisualOnBounce: false, playHitEffectOnTarget: false,
        applyDamageToRuntime(runtime) { hits.push(runtime.unitId); },
    });
    return { bullet, hits };
}

test('每段同一目标只伤害一次，实际反弹后可再次伤害', () => {
    /** 正式弹丸与伤害记录 */
    const { bullet, hits } = createContext();
    bullet.moveWithVisibleBoundsReflection(5);
    bullet.processFrameTask(0);
    bullet.processFrameTask(0);
    assert.equal(hits.length, 1);
    bullet.moveWithVisibleBoundsReflection(10);
    bullet.processFrameTask(0);
    assert.equal(bullet._bounceCount, 1);
    assert.equal(hits.length, 1);
    bullet.moveWithVisibleBoundsReflection(5);
    bullet.processFrameTask(0);
    bullet.processFrameTask(0);
    assert.equal(hits.length, 2);
    bullet.moveWithVisibleBoundsReflection(20);
    bullet.processFrameTask(0);
    assert.equal(bullet._bounceCount, 2);
    assert.equal(hits.length, 3);
});

test('低帧率单帧连续反弹逐段结算，反弹耗尽后的碰边不清空记录', () => {
    /** 正式弹丸与伤害记录 */
    const { bullet, hits } = createContext();
    bullet.moveWithVisibleBoundsReflection(50);
    assert.equal(hits.length, 3);
    assert.equal(bullet._bounceCount, 2);
    assert.equal(bullet._isWaitingFinishCheck, true);
    assert.equal(bullet._hitUnitIdSet.has(1), true);
});
