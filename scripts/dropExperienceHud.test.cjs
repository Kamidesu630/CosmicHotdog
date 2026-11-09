/** 正式经验拾取链路的行为回归 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { extractClass } = require('./phase0TestHelpers.cjs');

/** 建立可控制对象池异步返回和 HUD 抵达时机的环境 */
function setup() {
    /** 经验、动画、事件与资源生命周期记录 */
    const calls = { granted: [], flights: [], recycled: [], events: [], tasks: [], errors: [], handoff: [], effects: 0, rawRecycled: 0 };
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
        'pickupDrop', 'startExpHudPickup', 'playExpHudPickup', 'clearHudPickups', 'finishDropPickup', 'recycleExpGroundDrop',
        'collectLogicalRewards', 'collectReservedRewards', 'getLogicalRewardSaveData', 'rewardKey', 'hasLogicalReward', 'canSpawnLogicalReward', 'claimLogicalReward', 'isExpDrop',
        'pickupAllDropsByHero', 'tryFinishPickupAllDrops', 'hasPendingBossPickup', 'hasPendingBossBoxes', 'isBossMagnetEligible',
        'finishBossMagnet', 'stopPickupAllDrops', 'pickupAllExperienceByHero',
    ], { app, AppEventType: { HERO_PICKUP_ITEM_EVENT: 'pickup' }, Tween: { stopAllByTarget() {} }, console: { error: (...args) => calls.errors.push(args) } });
    /** 引擎表现单独控制，经验入账及去重不替换 */
    const registry = Object.assign(new Registry(), { _logicalRewards: new Map(), _reservedRewards: new Map(), _dropMap: new Map(),
        _hudPickupRewardIds: new Set(), _hudPickupNodes: new Set(), _hudPickupCompletions: new Set(), _hudPickupVersion: 0, _activePickupCount: 0,
        unregisterDrop(id) { this._dropMap.delete(id); }, tryFinishPickupAllDrops() {},
        initExpHudProxyNode(node, itemId, position) { Object.assign(node, { itemId, position }); calls.handoff.push('proxy-ready'); },
        playHudProxyFlightAnimation(node, onArrive) { calls.flights.push({ node, onArrive }); },
    });
    /** 正式调用前由落地注册持有该运行时，模拟引擎登记边界 */
    const pickupDrop = registry.pickupDrop.bind(registry);
    registry.pickupDrop = (runtime, hero) => {
        if (!runtime.isPicking) registry._dropMap.set(runtime.dropId, runtime);
        return pickupDrop(runtime, hero);
    };
    /** 为掉落物提供独立世界坐标与逻辑奖励记录 */
    function createDrop(itemId = 502, count = 3, rewardId = 1) {
        /** 原始掉落点，回收地面节点后仍需用于 HUD 起点 */
        const position = { x: 100, y: 200, z: 0 };
        registry._logicalRewards.set(rewardId, { itemId, count, experienceMultiplier: 1.15, source: 'monster', position });
        return { itemId, count, experienceMultiplier: 1.15, source: 'monster', worldPosition: position, isPicking: false, isBossDrop: false, dropId: rewardId,
            dropItem: { equipmentItemId: 0, logicalRewardId: rewardId,
                recycleSelf() { calls.rawRecycled++; calls.handoff.push('ground-recycled'); this.logicalRewardId = 0; },
                playPickupAnimation() { assert.fail('经验不应再播放飞向角色的动画'); },
            },
        };
    }
    return { registry, app, calls, pending, createDrop };
}

/** 等待对象池异步继续执行 */
const flush = () => new Promise(resolve => setImmediate(resolve));

test('教程经验落地立即转为 HUD 飞行时，全部落地通知保留，最后一份飞抵才结束教程', async () => {
    /** 真实 HUD 拾取与教程状态机共用的环境 */
    const { registry, app, calls, pending, createDrop } = setup();
    app.combatData.mapId = 0;
    app.combatData.dropRegistrySystem = registry;
    app.combatData.sorting2DSystem = { markSiblingOrderDirty() {} };
    Object.assign(registry, { _dropMap: new Map(), _pendingSpawnDrops: new Set(),
        _treasureBoxSystem: { hasPendingBossDrops: false }, finishPendingDrops() {},
        untrackPendingDrop() {}, unregisterDropByNode() {},
    });
    delete registry.tryFinishPickupAllDrops;
    /** 正式教程的落地计数与全场拾取完成回调 */
    const Tutorial = extractClass('assets/script/game/battle/ui/battleCommon/noviceTutorial.ts', ['onExperienceDropLanded'], {
        app, NoviceStep: { WaitingExperience: 'waiting', AbsorbingExperience: 'absorbing' },
    });
    /** 教程完成次数 */
    let completed = 0;
    /** 等待两份狼群经验落地的教程 */
    const tutorial = Object.assign(new Tutorial(), { isValid: true, _step: 'waiting', _pendingExperienceDrops: 2,
        finishTutorial() { completed++; },
    });
    /** 正式落地注册和回收方法，回收会真实清空落地回调 */
    const Drop = extractClass('assets/script/game/battle/common/dropItem.ts', ['registerDropAtTargetPosition', 'recycleSelf'], { app });
    /** 两只教学狼各自生成的一份经验 */
    for (const rewardId of [1, 2]) {
        /** 与逻辑奖励绑定的地面掉落数据 */
        const runtime = createDrop(502, 1, rewardId);
        /** 完整经过正式落地回调与正式回收方法的组件 */
        const drop = Object.assign(new Drop(), { node: {}, _itemId: 502, _count: 1, _poolKey: 'dropExp', equipmentItemId: 0,
            logicalRewardId: rewardId, _onSpawnFinished: tutorial.onExperienceDropLanded.bind(tutorial), recycleBossDropGoldLine() {},
        });
        runtime.dropItem = drop;
        registry.registerDrop = () => registry.pickupDrop(runtime, app.combatData.heroData.node);
        drop.registerDropAtTargetPosition();
    }
    assert.equal(tutorial._pendingExperienceDrops, 0);
    assert.equal(tutorial._step, 'absorbing');
    assert.equal(completed, 0);
    assert.equal(registry._activePickupCount, 2);
    for (const request of pending.splice(0)) request.resolve({});
    await flush();
    calls.flights[0].onArrive();
    assert.equal(completed, 0);
    calls.flights[1].onArrive();
    assert.equal(completed, 1);
    assert.equal(registry._activePickupCount, 0);
    assert.equal(calls.granted.length, 2);
});

test('普通与大经验均在 HUD 飞抵后入账，重复拾取或抵达回调不重复奖励', async () => {
    /** 分别覆盖两种正式经验物品编号 */
    for (const itemId of [502, 504]) {
        /** 本次独立拾取环境 */
        const { registry, app, calls, pending, createDrop } = setup();
        /** 当前经验掉落 */
        const drop = createDrop(itemId);
        registry.pickupDrop(drop, app.combatData.heroData.node);
        registry.pickupDrop(drop, app.combatData.heroData.node);
        assert.equal(calls.rawRecycled, 0);
        assert.equal(registry._activePickupCount, 1);
        assert.deepEqual(calls.granted, []);
        assert.deepEqual(calls.events, []);
        assert.equal(registry.getLogicalRewardSaveData()[0].count, 3);
        pending.shift().resolve({});
        await flush();
        assert.equal(calls.rawRecycled, 1);
        assert.deepEqual(calls.handoff, ['proxy-ready', 'ground-recycled']);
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
    /** 失败后仍应留在地面的经验节点 */
    const drop = createDrop();
    /** 托管收取必须等待真正入账，失败不能标记完成 */
    const targetLoot = { position: drop.worldPosition, isCollected: false, rewardId: 1 };
    drop.targetLoot = targetLoot;
    registry._logicalRewards.get(1).targetLoot = targetLoot;
    registry.pickupDrop(drop, app.combatData.heroData.node);
    pending.shift().reject(new Error('测试 HUD 生成失败'));
    await flush();
    assert.equal(calls.errors.length, 1);
    assert.deepEqual(calls.granted, []);
    assert.equal(registry._activePickupCount, 0);
    assert.equal(registry.getLogicalRewardSaveData()[0].count, 3);
    assert.equal(calls.rawRecycled, 0);
    assert.equal(drop.isPicking, false);
    assert.equal(targetLoot.isCollected, false);
    registry.pickupDrop(drop, app.combatData.heroData.node);
    pending.shift().resolve({});
    await flush();
    calls.flights[0].onArrive();
    assert.equal(calls.granted.length, 1);
    assert.equal(targetLoot.isCollected, true);
});

test('HUD 就绪前满池回收地面经验，旧交接不会误回收复用节点或把同一奖励重复存入聚合账本', async () => {
    /** 本次无逻辑编号的旧掉落与满池复用环境 */
    const { registry, app, calls, pending, createDrop } = setup();
    /** 正在交接的地面经验 */
    const drop = createDrop();
    drop.dropItem.logicalRewardId = 0;
    registry._logicalRewards.clear();
    registry.pickupDrop(drop, app.combatData.heroData.node);
    /** 满池回收时通过节点找到同一次运行时 */
    const node = { uuid: 'ground', getComponent: () => drop.dropItem };
    registry._nodeDropIdMap = new Map([['ground', drop.dropId]]);
    drop.dropItem.finishActivePickup = () => false;
    /** 复用正式回收的注销行为 */
    const recycle = drop.dropItem.recycleSelf;
    drop.dropItem.recycleSelf = function () { registry.unregisterDrop(drop.dropId); recycle.call(this); };
    /** 正式满池回收入口 */
    const Pool = extractClass('assets/script/game/battle/systems/dropRegistrySystem.ts', ['recycleOldestActiveDropItem'], { app, DropItem: 'DropItem' });
    assert.equal(Pool.prototype.recycleOldestActiveDropItem.call(registry, 'dropExp', node), true);
    assert.equal(registry._reservedRewards.size, 0);
    assert.equal(calls.rawRecycled, 1);
    /** 同一组件已绑定新的掉落，不允许旧异步交接再次回收 */
    const reused = { dropId: 9, dropItem: drop.dropItem };
    registry._dropMap.set(9, reused);
    pending.shift().resolve({});
    await flush();
    assert.equal(calls.rawRecycled, 1);
    assert.equal(registry._dropMap.get(9), reused);
    calls.flights[0].onArrive();
    assert.equal(calls.granted.length, 1);
    assert.equal(registry._reservedRewards.size, 0);
    assert.equal(calls.rawRecycled, 1);
});

test('复用 HUD 代理先更新坐标缩放和图片，最后开启显示，避免旧位置或旧图标闪现', () => {
    /** 当前经验对应的图标资源 */
    const frame = {};
    /** 真实初始化方法使用的配置入口 */
    const app = { itemRuntimeData: { getItemRuntime: () => ({ spriteFrame: frame }) } };
    /** 正式 HUD 初始化方法 */
    const Init = extractClass('assets/script/game/battle/systems/dropRegistrySystem.ts', ['initExpHudProxyNode'], {
        app, Layers: { Enum: { UI_2D: 1 } }, Sprite: 'Sprite',
    });
    /** 复用时原有的图片组件与显示状态变更记录 */
    const sprite = { spriteFrame: 'old-frame' };
    const states = [];
    /** 代理目标起点与缩放 */
    const position = { x: 123, y: 456, z: 0 };
    const scale = { x: 1, y: 1, z: 1 };
    /** 已在别处显示过的池节点 */
    const node = { parent: {}, setScale(value) { this.scale = value; }, setRotationFromEuler() {},
        setPosition(value) { this.position = { ...value }; }, getChildByName: () => ({ getComponent: () => sprite }),
        set active(value) {
            if (value) {
                assert.deepEqual(this.position, position);
                assert.equal(this.scale, scale);
                assert.equal(sprite.spriteFrame, frame);
            }
            states.push(value);
        },
    };
    /** 隔离摄像机换算，检查实际初始化顺序 */
    const init = Object.assign(new Init(), { _hudPickupStartScale: scale, _hudPickupStartLocalPosition: {},
        ensureMainCameraReady() {}, setNodeLayerRecursively() {},
        convertWorldPositionToHudLocal(value, parent, result) { Object.assign(result, value); },
    });
    init.initExpHudProxyNode(node, 502, position);
    assert.deepEqual(states, [false, true]);
});

test('Boss 第十秒仍等待真实收取，第十一秒保底补齐排队经验与勾玉，迟到回调不重发', async () => {
    /** Boss 结算与正式拾取共用同一个奖励账本 */
    const { registry, app, calls, pending, createDrop } = setup();
    app.combatData.dropRegistrySystem = registry;
    app.combatData.battleMode = 'normal';
    app.combatData.commonBattleHUD.refreshBossSettlementCountdown = () => {};
    app.itemRuntimeData.getItemRuntime = itemId => ({ itemId, key: itemId === 501 ? 'gold' : 'exp', itemType: itemId === 501 ? 'currency' : 'exp' });
    Object.assign(registry, { _dropMap: new Map(), _pendingSpawnDrops: new Set(),
        _treasureBoxSystem: { hasPendingBossDrops: false }, finishPendingDrops() {},
        unregisterDrop(id) { this._dropMap.delete(id); },
    });
    delete registry.tryFinishPickupAllDrops;
    /** 已落地的经验，尚未生成的经验，尚未生成的勾玉 */
    const first = createDrop(502, 3, 1);
    createDrop(504, 8, 2);
    registry._logicalRewards.set(3, { itemId: 501, count: 17, experienceMultiplier: 1, source: 'monster', position: { x: 10, y: 20, z: 0 } });
    registry._reservedRewards.set('gold', { itemId: 501, count: 9, experienceMultiplier: 1, source: 'monster', position: { x: 10, y: 20, z: 0 } });
    registry._dropMap.set(1, first);
    /** 正式 Boss 倒计时与结束流程 */
    const Spawn = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', ['updateBossDeathSettlementDelay', 'finishBossDeathSettlementWait'], {
        app, BattleMode: { ENDLESS: 'endless' }, BOSS_DEATH_PICKUP_TRIGGER_REMAINING_TIME: 1,
    });
    /** 仍有掉落待领取的 Boss 死亡阶段 */
    const spawn = Object.assign(new Spawn(), { _isBossDeathSettlementActive: true, _remainingBossDropCount: 1,
        _bossDeathSettlementVersion: 1, _bossDeathSettlementRemainingTime: 10, _hasTriggeredBossDeathPickup: false,
    });
    spawn.updateBossDeathSettlementDelay(9);
    assert.equal(spawn._isBossDeathSettlementActive, true);
    assert.equal(registry._activePickupCount, 2);
    assert.ok(calls.granted.every(reward => reward.itemId === 501));
    pending.shift().resolve({});
    await flush();
    assert.equal(calls.flights.length, 1);
    spawn.updateBossDeathSettlementDelay(1);
    assert.equal(spawn._isBossDeathSettlementActive, true);
    assert.equal(registry._activePickupCount, 2);
    assert.ok(calls.granted.every(reward => reward.itemId === 501));
    spawn.updateBossDeathSettlementDelay(0.5);
    assert.equal(spawn._isBossDeathSettlementActive, true);
    spawn.updateBossDeathSettlementDelay(0.5);
    assert.equal(spawn._isBossDeathSettlementActive, false);
    assert.equal(spawn._isBossDeathSettlementReady, true);
    assert.equal(registry._activePickupCount, 0);
    assert.deepEqual(calls.granted.filter(reward => reward.itemId !== 501), [
        { itemId: 502, count: 3, multiplier: 1.15 }, { itemId: 504, count: 8, multiplier: 1.15 },
    ]);
    assert.equal(calls.granted.filter(reward => reward.itemId === 501).reduce((sum, reward) => sum + reward.count, 0), 26);
    assert.deepEqual(registry.getLogicalRewardSaveData(), []);
    calls.flights[0].onArrive();
    pending.shift().resolve({});
    await flush();
    assert.equal(calls.flights.length, 1);
    assert.equal(calls.granted.length, 4);
    assert.equal(registry._activePickupCount, 0);
});

test('Boss 正常等待最后一份 HUD 飞抵才结算，第十秒后收取完成也无需等到第十一秒', async () => {
    /** 与正式 Boss 共用的收取、账本和动画回调 */
    const { registry, app, calls, pending, createDrop } = setup();
    app.combatData.dropRegistrySystem = registry;
    app.combatData.battleMode = 'normal';
    app.combatData.commonBattleHUD.refreshBossSettlementCountdown = () => {};
    Object.assign(registry, { _dropMap: new Map(), _pendingSpawnDrops: new Set(), _treasureBoxSystem: { hasPendingBossDrops: false },
        finishPendingDrops() {}, unregisterDrop(id) { this._dropMap.delete(id); },
    });
    delete registry.tryFinishPickupAllDrops;
    registry._dropMap.set(1, createDrop(502, 3, 1));
    registry._dropMap.set(2, createDrop(504, 8, 2));
    /** 执行真实结束回调，正常收取完成不应进入强制补发 */
    const Spawn = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', ['updateBossDeathSettlementDelay', 'finishBossDeathSettlementWait'], {
        app, BattleMode: { ENDLESS: 'endless' }, BOSS_DEATH_PICKUP_TRIGGER_REMAINING_TIME: 1,
    });
    /** 本轮 Boss 死亡倒计时 */
    const spawn = Object.assign(new Spawn(), { _isBossDeathSettlementActive: true, _remainingBossDropCount: 1,
        _bossDeathSettlementVersion: 1, _bossDeathSettlementRemainingTime: 10, _hasTriggeredBossDeathPickup: false,
    });
    spawn.updateBossDeathSettlementDelay(9);
    spawn.updateBossDeathSettlementDelay(1.25);
    assert.equal(spawn._isBossDeathSettlementActive, true);
    assert.equal(calls.granted.length, 0);
    for (const request of pending.splice(0)) request.resolve({});
    await flush();
    calls.flights[0].onArrive();
    assert.equal(spawn._isBossDeathSettlementActive, true);
    calls.flights[1].onArrive();
    assert.equal(spawn._isBossDeathSettlementReady, true);
    assert.equal(spawn._isBossDeathSettlementActive, false);
    assert.equal(registry._activePickupCount, 0);
    assert.equal(calls.granted.length, 2);
    spawn.updateBossDeathSettlementDelay(1);
    assert.equal(calls.granted.length, 2);
});

test('精英磁吸转入 HUD 后，迟到地面节点在初始化时直接回池，不重复飞行或发奖', async () => {
    /** 本次精英磁吸环境 */
    const { registry, app, calls, pending, createDrop } = setup();
    app.combatData.dropRegistrySystem = registry;
    Object.assign(registry, { _dropMap: new Map(), _pendingSpawnDrops: new Set(), finishPendingDrops() {} });
    createDrop(502, 20, 1);
    assert.equal(registry.canSpawnLogicalReward(1), true);
    registry.pickupAllExperienceByHero();
    registry.pickupAllExperienceByHero();
    assert.equal(registry.hasLogicalReward(1), true);
    assert.equal(registry.canSpawnLogicalReward(1), false);
    /** 实际掉落初始化入口，不替换迟到节点的准入判定 */
    const Drop = extractClass('assets/script/game/battle/common/dropItem.ts', ['addListener'], { app });
    /** 迟到节点是否开始了地面表现 */
    let groundSpawns = 0;
    /** 回池次数，用于检查飞行期间和飞抵之后的迟到节点 */
    let recycled = 0;
    /** 异步生成结束时才初始化的地面经验组件 */
    const drop = Object.assign(new Drop(), { node: {}, setVisualCulled() {}, registerPauseListener() {}, resetRuntimeState() {},
        initDropData(data) { this.logicalRewardId = data.logicalRewardId; },
        recycleSelf() { recycled++; }, refreshBossDropGoldLine() {}, playSpawnAnimation() { groundSpawns++; },
    });
    drop.addListener({ logicalRewardId: 1 });
    assert.equal(groundSpawns, 0);
    assert.equal(pending.length, 1);
    pending.shift().resolve({});
    await flush();
    calls.flights[0].onArrive();
    drop.addListener({ logicalRewardId: 1 });
    assert.equal(recycled, 2);
    assert.equal(groundSpawns, 0);
    assert.equal(calls.granted.length, 1);
    assert.equal(calls.flights.length, 1);
    assert.equal(registry._activePickupCount, 0);
});
