/** 行为测试与断言入口 */
const test = require('node:test');
const assert = require('node:assert/strict');
/** 使用正式源码方法替换引擎边界 */
const { extractClass, load } = require('./phase0TestHelpers.cjs');
/** 世界坐标替身 */
class Vec3 {
    constructor(x = 0, y = 0, z = 0) { Object.assign(this, { x, y, z }); }
    clone() { return new Vec3(this.x, this.y, this.z); }
    set(x, y, z) { Object.assign(this, { x, y, z }); return this; }
}
/** 最小应用依赖 */
const app = { combatData: { worldRoot: { entityRoot: {} },
    playerCollisionSystem: { isWorldPositionWalkable: () => true },
    battleSpatialHashSystem: { register() {}, unregister() {} },
    dropRegistrySystem: { finishTreasureBoxPickup() {} } },
    notification: { emit() {} }, objectPoolManager: {}, taskSystem: { recordTaskProgressByAdd() {} } };
/** 宝箱实际存档、拾取与地图生命周期方法 */
const Boxes = extractClass('assets/script/game/battle/systems/treasureBoxSystem.ts', [
    'spawnDroppedBox', 'addExtraBoxRecord', 'spawnBox', 'getSaveData', 'restoreSaveData', 'onChunkGenerated',
    'onChunkUnloading', 'pickupBox', 'unregisterBox', 'removeChunkBox', 'pickupBossDrops', 'hasPendingBossDrops',
], { app, Vec3, TREASURE_BOX_POOL_KEY: 'treasureBox', BattleSpatialHashChannel: { TREASURE_BOX: 1 },
    BattleMode: { NORMAL: 'normal' },
    AppEventType: { TRIGGER_REWARD_THREE_EVENT: 'entry' } });

/** 初始化测试宝箱系统，真实方法负责状态变更 */
function createBoxes(loaded = true) {
    /** 宝箱系统实例 */
    const boxes = Object.assign(new Boxes(), {
        _startingChunkKey: '0,0',
        _extraBoxMap: new Map(), _extraBoxesByChunk: new Map(), _activeExtraBoxIds: new Set(), _targetLootByBoxId: new Map(),
        _chunkRollMap: new Map(), _openedChunkSet: new Set(), _runtimeByBox: new Map(), _boxByChunkInstance: new Map(),
        _nextExtraBoxId: 1, _nextBoxId: 1, _pendingBossBoxRewards: 0, _isShutdown: false, spawnRewardDrop: async () => {},
        _streamingWorld: { worldToChunk: () => ({ x: 0, y: 0 }), getLoadedChunkInstanceId: () => loaded ? 1 : null },
        _rewardData: { shouldSpawn: () => true, rollReward: () => [],
            rollEquipmentReward: () => ({ kind: 'equipment', equipmentId: 601 }) }, findSpawnPosition: () => new Vec3(10, 20),
    });
    app.objectPoolManager.spawnImmediately = (key, parent, data) => {
        assert.equal(key, 'treasureBox');
        /** 引擎侧拾取和动画回调替身 */
        const box = { picked: false, playSpawnAnimation(position) { this.spawnOrigin = position.clone(); }, pickup() {
            if (this.picked) return;
            this.picked = true;
            this.finished = data.onPickup(this);
        }, recycleSelf() { data.onRecycle(this); } };
        return { box };
    };
    app.objectPoolManager.getCachedScript = node => node.box;
    return boxes;
}

test('托管死亡宝箱开出的装备继续绑定同一收取批次，存档不保存临时等待状态', () => {
    /** 使用正式掉落登记方法创建独立收取记录 */
    const Registry = extractClass('assets/script/game/battle/systems/dropRegistrySystem.ts', ['trackTargetLoot'], {}, true);
    const registry = new Registry();
    app.combatData.dropRegistrySystem.trackTargetLoot = registry.trackTargetLoot.bind(registry);
    /** 被追踪的死亡宝箱及其奖励 */
    const boxes = createBoxes();
    const collection = { entries: [] };
    boxes._rewardData.rollReward = () => [{ kind: 'equipment', equipmentId: 601 }];
    boxes.spawnRewardDrop = async (reward, origin, source, batch) => {
        assert.equal(batch, collection);
        registry.trackTargetLoot(batch, origin);
    };
    boxes.spawnDroppedBox(new Vec3(100, 200), false, undefined, 'elite', collection);
    assert.equal(collection.entries.length, 1);
    assert.equal(collection.entries[0].isCollected, false);
    /** 开箱动画完成前后，奖励实体都仍属于本批收取 */
    const runtime = Array.from(boxes._runtimeByBox.values())[0];
    runtime.box.pickup();
    assert.equal(collection.entries.length, 2);
    runtime.box.finished();
    assert.equal(collection.entries[0].isCollected, true);
    assert.equal(collection.entries[1].isCollected, false);
    assert.equal(JSON.stringify(boxes.getSaveData()).includes('targetLoot'), false);
});

test('所有关卡死亡宝箱沿用来源概率池，重复拾取不重复生成奖励', () => {
    for (const [mapId, battleMode, isBoss] of [
        [5, 'normal', true], [5, 'normal', true],
        [5, 'normal', false], [4, 'normal', true], [6, 'normal', true], [5, 'endless', true],
    ]) {
        /** 本次开箱实际生成的奖励 */
        const spawned = [];
        /** 使用正式宝箱生成和拾取流程 */
        const boxes = createBoxes();
        app.combatData.mapId = mapId;
        app.combatData.battleMode = battleMode;
        boxes._rewardData.rollEquipmentReward = () => { throw new Error('开箱不得绕过来源概率直接生成装备'); };
        boxes._rewardData.rollReward = (random, starting, boss, source) => {
            assert.equal(source, isBoss ? 'boss' : 'elite');
            return [{ kind: 'item', itemId: 501, count: 45 }];
        };
        boxes.spawnRewardDrop = reward => { spawned.push(reward); return Promise.resolve(); };
        boxes.spawnDroppedBox(new Vec3(100, 200), isBoss);
        /** 本次追加宝箱实例 */
        const runtime = Array.from(boxes._runtimeByBox.values())[0];
        runtime.box.pickup();
        runtime.box.pickup();
        assert.deepEqual(spawned, [{ kind: 'item', itemId: 501, count: 45 }]);
    }
    delete app.combatData.mapId;
    delete app.combatData.battleMode;
});

test('506最小配置无需图标或效果，并跳过图标预加载', async () => {
    /** 正式物品解析方法 */
    const Items = extractClass('assets/script/cfg/itemRuntimeData.ts', [
        'buildItemRuntimeMap', 'parseConfigKeyId', 'readSpecialDropConfig', 'readDropDuration',
        'ensureListLengthMatch', 'preloadItemSpriteFrameMap',
    ]);
    /** 物品解析与预加载实例 */
    const items = new Items();
    /** 使用实际506字段的最小物品配置 */
    const runtime = items.buildItemRuntimeMap({ '506': { key: 'box', name: '宝箱', itemType: 'box', dropDuration: -1 } });
    assert.deepEqual(runtime.get(506).effectList, []);
    assert.equal(runtime.get(506).spriteFrame, null);
    items.preloadSingleItemSpriteFrame = () => { throw new Error('宝箱不应加载普通图标'); };
    await items.preloadItemSpriteFrameMap(runtime);
});

test('死亡掉落506生成对应数量宝箱，普通掉落继续生成且Boss计数只包含普通掉落', () => {
    /** 宝箱生成记录 */
    const boxDrops = [];
    /** 普通掉落生成记录 */
    const normalDrops = [];
    /** 正式死亡掉落方法 */
    const Stats = extractClass('assets/script/game/entity/unit/unitStats.ts', ['spawnDeathDrops'], {
        app: { itemRuntimeData: { getItemRuntime: id => ({ itemType: id === 506 ? 'box' : 'currency' }) },
            combatData: { autoPlay: { beginTargetLoot: () => null }, worldRoot: { entityRoot: {} }, dropRegistrySystem: {
                trackLogicalReward: () => 1,
                spawnDroppedTreasureBox: (position, isBossDrop) => boxDrops.push({ position, isBossDrop }) } },
            objectPoolManager: { spawnAndInit: (key, data) => { normalDrops.push(data.itemId); return Promise.resolve({}); } } },
        getDropItemPoolKey: () => 'dropItem',
    });
    /** 混合掉落的怪物实例 */
    const stats = Object.assign(new Stats(), { unitController: { unitData: { dropPoolId: 104 } },
        _dropSpawnWorldPosition: new Vec3(), _deathExperienceDropMultiplier: 1,
        node: { getWorldPosition: position => Object.assign(position, { x: 50, y: 70, z: 0 }) },
        buildDropResultList: () => [{ itemId: 506, count: 1 }, { itemId: 506, count: 1 }, { itemId: 501, count: 1 }],
        readExperienceDropMultiplier: () => 1, buildScatterWorldPosition: position => position.clone(),
        resolveDeathDropItemId: id => id, isBossUnit: () => true });
    assert.equal(stats.spawnDeathDrops(), 1);
    assert.equal(boxDrops.length, 2);
    assert.ok(boxDrops.every(entry => entry.isBossDrop));
    assert.deepEqual(normalDrops, [501]);
});

test('同一地块多个506宝箱独立开箱，卸载和存档恢复不会覆盖随机宝箱', () => {
    /** 保存前地图宝箱系统 */
    const boxes = createBoxes();
    boxes.onChunkGenerated({ x: 0, y: 0 }, 1);
    boxes.spawnDroppedBox(new Vec3(100, 200), false);
    boxes.spawnDroppedBox(new Vec3(300, 400), false);
    assert.equal(boxes._runtimeByBox.size, 3);
    /** 当前第一个掉落宝箱 */
    const runtime = Array.from(boxes._runtimeByBox.values()).find(entry => entry.extraBoxId === 1);
    runtime.box.pickup(); runtime.box.recycleSelf(); runtime.box.finished();
    assert.equal(boxes._openedChunkSet.has('0,0'), false);
    assert.equal(boxes._extraBoxMap.get(1).opened, true);
    assert.equal(boxes._extraBoxMap.get(2).opened, false);
    /** 完整JSON存取后的存档 */
    const snapshot = JSON.parse(JSON.stringify(boxes.getSaveData()));
    boxes.onChunkUnloading(1);
    assert.equal(boxes._runtimeByBox.size, 0);
    /** 恢复后的宝箱系统 */
    const restored = createBoxes();
    restored.restoreSaveData(snapshot);
    restored.onChunkGenerated({ x: 0, y: 0 }, 2);
    assert.equal(restored._runtimeByBox.size, 2);
    assert.deepEqual(restored._extraBoxMap.get(2).position, { x: 300, y: 400, z: 0 });
    restored.spawnDroppedBox(new Vec3(500, 600), false);
    assert.equal(restored._extraBoxMap.get(3).opened, false);
});

test('远处掉落只记录状态，地块加载时创建；Boss结算能收取未加载区域宝箱', () => {
    /** 当前地块未加载的宝箱系统 */
    const boxes = createBoxes(false);
    boxes.spawnDroppedBox(new Vec3(100, 200), false);
    assert.equal(boxes._runtimeByBox.size, 0);
    boxes.onChunkGenerated({ x: 0, y: 0 }, 2);
    assert.equal(boxes._runtimeByBox.size, 2);
    /** 远处Boss宝箱系统 */
    const bossBoxes = createBoxes(false);
    bossBoxes.spawnDroppedBox(new Vec3(8000, 0), true);
    assert.equal(bossBoxes.hasPendingBossDrops, true);
    bossBoxes.pickupBossDrops();
    assert.equal(bossBoxes._extraBoxMap.get(1).opened, true);
    assert.equal(bossBoxes._runtimeByBox.size, 1);
});

test('城市街距更新后，旧宝箱保持开箱状态和编号，未开的移到同地块车道', () => {
    const { CityRoadLayout } = load('assets/script/game/battle/systems/mapGeneration/cityRoadLayout.ts');
    const roads = new CityRoadLayout(12345);
    const junction = roads.junction(0, 0);
    const onOldRoad = { x: junction.x + 480, y: junction.y + 600, z: 0 };
    assert.equal(roads.isWalkable(onOldRoad.x, onOldRoad.y, 50), false);
    const boxes = createBoxes();
    boxes.restoreSaveData([
        { chunkKey: '0,0', opened: false, position: onOldRoad },
        { chunkKey: '0,0', boxId: 7, opened: true, position: onOldRoad },
    ], roads);
    const [random, extra] = boxes.getSaveData();
    assert.equal(random.chunkKey, '0,0');
    assert.equal(random.opened, false);
    assert.equal(roads.isWalkable(random.position.x, random.position.y, 50), true);
    assert.equal(extra.boxId, 7);
    assert.equal(extra.opened, true);
    assert.notEqual(random.position.x, onOldRoad.x);
});

test('Boss宝箱收取等待开箱动画及异步奖励生成，随机宝箱不会自动打开', async () => {
    /** 当前Boss掉落和随机宝箱系统 */
    const boxes = createBoxes();
    boxes.onChunkGenerated({ x: 0, y: 0 }, 1);
    boxes.spawnDroppedBox(new Vec3(100, 200), true);
    /** 奖励生成等待门 */
    let finishReward;
    boxes._rewardData.rollReward = () => [{ kind: 'item', itemId: 501, count: 1 }];
    boxes.spawnRewardDrop = () => new Promise(resolve => { finishReward = resolve; });
    boxes.pickupBossDrops();
    /** Boss宝箱运行时 */
    const runtime = Array.from(boxes._runtimeByBox.values()).find(entry => entry.isBossDrop);
    assert.equal(Array.from(boxes._runtimeByBox.values()).find(entry => !entry.isBossDrop).box.picked, false);
    runtime.box.recycleSelf(); runtime.box.finished();
    assert.equal(boxes.hasPendingBossDrops, true);
    finishReward();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(boxes.hasPendingBossDrops, false);
});

test('只有宝箱的Boss等待收取，第11秒保底结束未手拾宝箱的等待', () => {
    /** 全场收取结束回调 */
    let finishPickup;
    /** 当前触发提前结算的次数 */
    let finished = 0;
    /** 正式Boss结算调度方法 */
    const Spawn = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', [
        '_onBossDead', 'updateBossDeathSettlementDelay',
    ], { app: { combatData: { commonBattleHUD: { recordMainQuestBossKilled() {}, refreshBossSettlementCountdown() {} }, dropRegistrySystem: {
        hasPendingBossBoxes: true, hasPendingBossPickup: true, pickupAllDropsByHero: callback => { finishPickup = callback; },
        finishBossMagnet() {},
    } } }, BOSS_DEATH_SETTLEMENT_DELAY: 10, BOSS_DEATH_PICKUP_TRIGGER_REMAINING_TIME: 1 });
    /** 正式结算状态实例 */
    const spawn = Object.assign(new Spawn(), { _bossDeathSettlementVersion: 0,
        scheduleOnce: () => { throw new Error('不应立即结算'); }, finishBossDeathSettlementWait(version) {
            if (version !== this._bossDeathSettlementVersion || !this._isBossDeathSettlementActive) return;
            this._isBossDeathSettlementActive = false;
            finished++;
        } });
    spawn._onBossDead(0);
    spawn.updateBossDeathSettlementDelay(10);
    assert.equal(finished, 0);
    assert.equal(spawn._isBossDeathSettlementActive, true);
    spawn.updateBossDeathSettlementDelay(1);
    assert.equal(finished, 1);
    assert.equal(spawn._hasTriggeredBossDeathPickup, true);
    finishPickup();
    assert.equal(finished, 1);
});

test('全场磁吸不打开Boss宝箱，未手拾宝箱阻止提前完成', async () => {
    /** 正式宝箱系统 */
    const boxes = createBoxes();
    boxes.spawnDroppedBox(new Vec3(100, 200), true);
    /** 全场收取的完成次数 */
    let completed = 0;
    /** 正式掉落收取方法 */
    const Registry = extractClass('assets/script/game/battle/systems/dropRegistrySystem.ts', [
        'pickupAllDropsByHero', 'tryFinishPickupAllDrops', 'hasPendingBossBoxes', 'hasPendingBossPickup', 'isBossMagnetEligible', 'finishTreasureBoxPickup',
        'finishPendingDrops', 'collectReservedRewards', 'collectLogicalRewards', 'rewardKey',
    ], { app });
    /** 正式全场收取实例 */
    const registry = Object.assign(new Registry(), { _treasureBoxSystem: boxes, _dropMap: new Map(), _activePickupCount: 0,
        _pendingSpawnDrops: new Set(), _reservedRewards: new Map(), _logicalRewards: new Map() });
    app.combatData.heroData = { node: {} };
    app.combatData.dropRegistrySystem = registry;
    /** 受控的异步奖励生成结束事件 */
    let rewardCreated;
    boxes._rewardData.rollReward = () => [{ kind: 'item', itemId: 501, count: 1 }];
    boxes.spawnRewardDrop = () => new Promise(resolve => { rewardCreated = () => { registry._activePickupCount++; resolve(); }; });
    registry.pickupAllDropsByHero(() => completed++);
    assert.equal(completed, 0);
    /** Boss宝箱仍未开启，也不会生成宝箱奖励。 */
    const runtime = Array.from(boxes._runtimeByBox.values())[0];
    assert.notEqual(runtime.box.picked, true);
    assert.equal(rewardCreated, undefined);
    registry.finishTreasureBoxPickup();
    assert.equal(completed, 0);
});

test('新掉落宝箱从怪物坐标播放散落动画，读档恢复只恢复落点', () => {
    /** 本次新掉落的宝箱系统 */
    const boxes = createBoxes();
    boxes.spawnDroppedBox(new Vec3(100, 200), false, new Vec3(50, 60));
    /** 新掉落宝箱组件 */
    const box = Array.from(boxes._runtimeByBox.values())[0].box;
    assert.deepEqual(box.spawnOrigin, new Vec3(50, 60));
    /** 存档恢复后的宝箱系统 */
    const restored = createBoxes();
    restored.restoreSaveData(JSON.parse(JSON.stringify(boxes.getSaveData())));
    restored.onChunkGenerated({ x: 0, y: 0 }, 2);
    assert.ok(Array.from(restored._runtimeByBox.values()).every(runtime => runtime.box.spawnOrigin === undefined));
});

test('宝箱散落三段总计0.48秒，落地前不能近身拾取，Boss收取在落地后执行', () => {
    /** 引擎收到的三段缓动参数 */
    const steps = [];
    /** 缓动结束事件 */
    let landed;
    /** 开箱触发次数 */
    let opened = 0;
    /** 测试所需的排序、暂停和界面依赖 */
    const animationApp = { commonModel: { gameStatus: false }, combatData: { sorting2DSystem: { markSiblingOrderDirty() {} } } };
    /** 缓动引擎边界 */
    const animation = { to(seconds, data, options) { steps.push({ seconds, data, options }); return this; },
        call(callback) { landed = callback; return this; }, start() {} };
    /** 正式宝箱动画与拾取方法 */
    const Box = extractClass('assets/script/game/battle/common/treasureBox.ts', ['playSpawnAnimation', 'pickup'], {
        app: animationApp, tween: () => animation,
    });
    /** 宝箱正式方法实例 */
    const box = Object.assign(new Box(), { _isPicked: false, _isSpawning: false, _pickupAfterSpawn: false,
        _targetLocalPosition: new Vec3(), _apexLocalPosition: new Vec3(), _overshootLocalPosition: new Vec3(),
        _data: { worldPosition: new Vec3(160, 280), onPickup: () => { opened++; return () => {}; } },
        node: { position: new Vec3(), parent: { inverseTransformPoint(out, world) { out.set(world.x - 100, world.y - 200, world.z); } },
            setWorldPosition(world) { this.position.set(world.x - 100, world.y - 200, world.z); }, setPosition(position) { this.position = position.clone(); } },
        onGamePause() { this.paused = true; }, setVisualCulled() {}, playOpenAnimation() {} });
    box.playSpawnAnimation(new Vec3(120, 220));
    assert.deepEqual(steps.map(step => step.seconds), [0.1, 0.2, 0.18]);
    assert.equal(steps[2].options.easing, 'bounceOut');
    assert.equal(box.paused, true);
    assert.equal(box._isSpawning, true);
    box.pickup();
    assert.equal(box._pickupAfterSpawn, false);
    assert.equal(opened, 0);
    box.pickup(true);
    assert.equal(box._pickupAfterSpawn, true);
    landed();
    assert.deepEqual(box.node.position, new Vec3(60, 80));
    assert.equal(box._isSpawning, false);
    assert.equal(opened, 1);
    box.pickup();
    assert.equal(opened, 1);
});
