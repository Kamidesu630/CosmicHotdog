/** 正式经验拾取链路的行为回归 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { extractClass } = require('./phase0TestHelpers.cjs');

/** 建立可控制对象池异步返回和 HUD 抵达时机的环境 */
function setup() {
    /** 经验、动画、事件与资源生命周期记录 */
    const calls = { granted: [], flights: [], recycled: [], events: [], tasks: [], errors: [], effects: 0, rawRecycled: 0 };
    /** 等待完成的 HUD 代理生成请求 */
    const pending = [];
    /** 真实物品类型与奖励发放边界 */
    const app = {
        itemRuntimeData: { getItemRuntime: itemId => ({ itemId, key: 'exp', itemType: 'exp' }) },
        objectPoolManager: {
            spawnAndInit: () => new Promise((resolve, reject) => pending.push({ resolve, reject })),
            recycle: (key, node) => calls.recycled.push(node),
        },
        notification: { emit: (...args) => calls.events.push(args) },
        taskSystem: { recordTaskProgressByAdd: (...args) => calls.tasks.push(args) },
        audioMgr: { playPickUpClip() {} },
        combatData: { mapId: 1, heroData: { node: {} },
            commonBattleHUD: { getHudEffectParent: {}, playExpArriveEffect() { calls.effects++; } },
            battleItemSystem: { applyItemRuntime: (item, hero, multiplier, count) => calls.granted.push({ itemId: item.itemId, multiplier, count }) },
        },
    };
    /** 正式拾取、奖励账本和 HUD 生命周期方法 */
    const Registry = extractClass('assets/script/game/battle/systems/dropRegistrySystem.ts', [
        'pickupDrop', 'startExpHudPickup', 'playExpHudPickup', 'clearHudPickups', 'finishDropPickup',
        'collectLogicalRewards', 'collectReservedRewards', 'getLogicalRewardSaveData', 'rewardKey', 'hasLogicalReward', 'claimLogicalReward', 'isExpDrop',
    ], { app, AppEventType: { HERO_PICKUP_ITEM_EVENT: 'pickup' }, Tween: { stopAllByTarget() {} }, console: { error: (...args) => calls.errors.push(args) } });
    /** 引擎表现单独控制，经验入账及去重不替换 */
    const registry = Object.assign(new Registry(), { _logicalRewards: new Map(), _reservedRewards: new Map(),
        _hudPickupRewardIds: new Set(), _hudPickupNodes: new Set(), _hudPickupVersion: 0, _activePickupCount: 0,
        unregisterDrop() {}, tryFinishPickupAllDrops() {},
        initExpHudProxyNode(node, itemId, position) { Object.assign(node, { itemId, position }); },
        playHudProxyFlightAnimation(node, onArrive) { calls.flights.push({ node, onArrive }); },
    });
    /** 为掉落物提供独立世界坐标与逻辑奖励记录 */
    function createDrop(itemId = 502, count = 3, rewardId = 1) {
        /** 原始掉落点，回收地面节点后仍需用于 HUD 起点 */
        const position = { x: 100, y: 200, z: 0 };
        registry._logicalRewards.set(rewardId, { itemId, count, experienceMultiplier: 1.15, source: 'monster', position });
        return { itemId, count, experienceMultiplier: 1.15, source: 'monster', worldPosition: position, isPicking: false, isBossDrop: false, dropId: rewardId,
            dropItem: { equipmentItemId: 0, logicalRewardId: rewardId,
                recycleSelf() { calls.rawRecycled++; this.logicalRewardId = 0; },
                playPickupAnimation() { assert.fail('经验不应再播放飞向角色的动画'); },
            },
        };
    }
    return { registry, app, calls, pending, createDrop };
}

/** 等待对象池异步继续执行 */
const flush = () => new Promise(resolve => setImmediate(resolve));

test('普通与大经验均在 HUD 飞抵后入账，重复拾取或抵达回调不重复奖励', async () => {
    /** 分别覆盖两种正式经验物品编号 */
    for (const itemId of [502, 504]) {
        /** 本次独立拾取环境 */
        const { registry, app, calls, pending, createDrop } = setup();
        /** 当前经验掉落 */
        const drop = createDrop(itemId);
        registry.pickupDrop(drop, app.combatData.heroData.node);
        registry.pickupDrop(drop, app.combatData.heroData.node);
        assert.equal(calls.rawRecycled, 1);
        assert.equal(registry._activePickupCount, 1);
        assert.deepEqual(calls.granted, []);
        assert.deepEqual(calls.events, []);
        assert.equal(registry.getLogicalRewardSaveData()[0].count, 3);
        pending.shift().resolve({});
        await flush();
        assert.deepEqual(calls.granted, []);
        assert.deepEqual(calls.flights[0].node.position, drop.worldPosition);
        calls.flights[0].onArrive();
        calls.flights[0].onArrive();
        assert.deepEqual(calls.granted, [{ itemId, multiplier: 1.15, count: 3 }]);
        assert.equal(calls.effects, 1);
        assert.equal(calls.events.length, 1);
        assert.equal(calls.tasks.length, 1);
        assert.equal(registry._activePickupCount, 0);
        assert.deepEqual(registry.getLogicalRewardSaveData(), []);
    }
});

test('全图磁吸不能提前结算飞行中的经验，也不重复生成 HUD 代理', async () => {
    /** 本次磁吸与飞行环境 */
    const { registry, app, calls, pending, createDrop } = setup();
    registry.pickupDrop(createDrop(), app.combatData.heroData.node);
    registry.collectLogicalRewards(true);
    registry.collectLogicalRewards(false);
    assert.equal(pending.length, 1);
    assert.deepEqual(calls.granted, []);
    pending.shift().resolve({});
    await flush();
    calls.flights[0].onArrive();
    assert.equal(calls.granted.length, 1);
});

test('尚无地面表现的聚合经验经 HUD 抵达再结算，飞行中存档仍保留奖励', async () => {
    /** 本次聚合磁吸环境 */
    const { registry, calls, pending, createDrop } = setup();
    createDrop(502, 1000, 1);
    createDrop(502, 2000, 2);
    registry.collectLogicalRewards(true);
    registry.collectLogicalRewards(true);
    assert.equal(pending.length, 1);
    assert.equal(registry.getLogicalRewardSaveData()[0].count, 3000);
    assert.deepEqual(calls.granted, []);
    pending.shift().resolve({});
    await flush();
    calls.flights[0].onArrive();
    assert.deepEqual(calls.granted, [{ itemId: 502, multiplier: 1.15, count: 3000 }]);
    assert.equal(registry._activePickupCount, 0);
});

test('清场取消已开始及等待生成的 HUD 飞行，旧回调不污染新一局计数', async () => {
    /** 分别覆盖正在等待对象池和已经播放动画的情况 */
    for (const alreadyFlying of [false, true]) {
        /** 本次跨局环境 */
        const { registry, app, calls, pending, createDrop } = setup();
        registry.pickupDrop(createDrop(), app.combatData.heroData.node);
        if (alreadyFlying) { pending.shift().resolve({}); await flush(); }
        registry.clearHudPickups();
        registry._activePickupCount = 0;
        if (alreadyFlying) calls.flights[0].onArrive();
        else { pending.shift().resolve({}); await flush(); }
        assert.deepEqual(calls.granted, []);
        assert.equal(registry._activePickupCount, 0);
        assert.equal(calls.recycled.length, 1);
    }
});

test('满池回收的聚合经验也等待 HUD 抵达，不提前增加经验', async () => {
    /** 本次无地面节点的聚合拾取环境 */
    const { registry, calls, pending } = setup();
    registry._reservedRewards.set('exp', { itemId: 504, count: 8, experienceMultiplier: 2, source: 'monster', position: { x: 30, y: 40, z: 0 } });
    registry.collectReservedRewards(true);
    registry.collectReservedRewards(true);
    assert.equal(pending.length, 1);
    assert.deepEqual(calls.granted, []);
    pending.shift().resolve({});
    await flush();
    calls.flights[0].onArrive();
    assert.deepEqual(calls.granted, [{ itemId: 504, multiplier: 2, count: 8 }]);
});

test('HUD 加载失败显式报错并释放计数，未领取经验仍可存档或再次磁吸', async () => {
    /** 本次失败与重试环境 */
    const { registry, app, calls, pending, createDrop } = setup();
    registry.pickupDrop(createDrop(), app.combatData.heroData.node);
    pending.shift().reject(new Error('测试 HUD 生成失败'));
    await flush();
    assert.equal(calls.errors.length, 1);
    assert.deepEqual(calls.granted, []);
    assert.equal(registry._activePickupCount, 0);
    assert.equal(registry.getLogicalRewardSaveData()[0].count, 3);
    registry.collectLogicalRewards(true);
    pending.shift().resolve({});
    await flush();
    calls.flights[0].onArrive();
    assert.equal(calls.granted.length, 1);
});
