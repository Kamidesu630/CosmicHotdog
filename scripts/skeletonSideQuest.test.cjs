'use strict';
/** 原生测试入口与断言 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
/** 执行正式调度器和组件方法 */
const { load, readConfig, extractClass } = require('./phase0TestHelpers.cjs');
const { BattleSideQuestSystem } = load('assets/script/game/battle/systems/battleSideQuestSystem.ts');

/** 引擎向量最小替身，位置和状态算法均执行正式代码 */
class Vec3 {
    constructor(x = 0, y = 0, z = 0) { Object.assign(this, { x, y, z }); }
    clone() { return new Vec3(this.x, this.y, this.z); }
    set(value) { Object.assign(this, value); return this; }
    static squaredDistance(a, b) { return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2; }
}

/** 独立场景运行正式生成、转化、保存和清理方法 */
function createWorld(ruleOverrides = {}) {
    /** 当前用例的真实规则及定向调参 */
    const rules = { ...readConfig('sideQuestRules')['1'], ...ruleOverrides };
    /** 本次出生实例与引擎边界调用记录 */
    const units = new Map();
    const calls = { spawned: [], indicators: [], removed: [], effects: [], rewards: 0, boxes: [], recycled: [] };
    /** 当前战斗中的玩家及对象身份 */
    let nextUnitId = 1;
    const heroPosition = new Vec3(-1000, 0);
    const registry = { getUnit: id => units.get(id), getUnitByNode: node => [...units.values()].find(unit => unit.node === node),
        getUnitsByType: () => [] };
    const app = { commonModel: { gameStatus: true }, combatData: {
        battleMode: 'normal', battleTimeSystem: { elapsedSeconds: 0 }, gameOverReason: 'none', isTargetRangeActive: false,
        unitRegistrySystem: registry, heroData: { stats: { maxHealth: 1000, attack: 200, armor: 80, speed: 180, naturalHpRegen: 10 }, node: { worldPosition: heroPosition } },
        chunkStreamingWorld: { findNearestOpenChunkWorldPosition: () => new Vec3(2048, 0) },
        playerCollisionSystem: { isWorldPositionWalkable: () => true },
        commonBattleHUD: { showTargetIndicator: async data => calls.indicators.push(data), removeTargetIndicator: node => calls.removed.push(node) },
        dropRegistrySystem: { spawnDroppedTreasureBox: position => calls.boxes.push(position.clone()) },
    } };
    app.combatData.enemySpawnSystems = { waitUntilReady: async () => {}, getOuterCircleRadius: isBoss => { assert.equal(isBoss, true); return 800; },
        async spawnQuestSkeleton(position, data) {
            /** 单位节点和属性由引擎边界创建，转化时模拟重新登记出生身份 */
            const node = { worldPosition: position, getWorldPosition: out => out.set(position), getChildByName: name => ({ name }) };
            const stats = { currentHp: data.health };
            const controller = { node, unitData: data, unitStats: stats,
                convertToPlayerSummon() {
                    units.delete(runtime.unitId);
                    runtime = { ...runtime, unitId: nextUnitId++ };
                    units.set(runtime.unitId, runtime);
                    this.unitData.runtimeCampId = 1;
                },
                recycle() { calls.recycled.push(node); units.delete(runtime.unitId); },
            };
            /** 可随转化替换的当前出生身份 */
            let runtime = { unitId: nextUnitId++, node, controller, stats };
            units.set(runtime.unitId, runtime);
            calls.spawned.push({ position: position.clone(), data });
            return runtime;
        },
    };
    /** 真实面板方法通过模拟召唤动画事件驱动 */
    const Panel = extractClass('assets/script/game/battle/ui/battleCommon/battleQuestPanel.ts',
        ['findSideQuestSpawnPosition', 'spawnSkeletonQuest', 'updateSkeletonQuests', 'clearSkeletonQuest', 'getAutoPlaySideQuestTarget', 'getSideQuestSaveData'],
        { app, Vec3, CHUNK_SIZE: 2048, SOLDIER_INDICATOR_ICON_PATH: 'soldier', BattleMode: { NORMAL: 'normal' }, BattleUnitType: { ENEMY: 'enemy' },
            SummonEffect: { play: async (position, callback) => calls.effects.push({ position, callback }) } });
    const panel = Object.assign(new Panel(), { _skeletonQuests: new Map(), _obelisks: new Map(), _disposed: false,
        _sideQuestRules: rules, _skeletonSpawnRadius: rules.skeletonSpawnRadius, _skeletonConvertDistanceSq: rules.skeletonConvertDistance ** 2, _autoQuestTarget: { node: null, radius: 0 },
        scheduleOnce: callback => callback() });
    /** 只保留真实傀儡配置，避免场景测试随机抽到其他支线 */
    const system = new BattleSideQuestSystem({ '3004': readConfig('sideQuestData')['3004'] }, [], {
        spawnTarget: (data, current) => panel.spawnSkeletonQuest(data, current), addItem() {}, refreshItem() {}, removeItem() {},
        isCountdownPaused: () => false, expireTarget: data => panel.clearSkeletonQuest(data.instanceId),
        grantReward: () => calls.rewards++, reportError: error => { throw error; },
    }, rules, () => 0);
    panel._sideQuestSystem = system;
    return { app, panel, system, calls, units, heroPosition };
}

/** 稳定的部分转化存档，用于距离和恢复验证 */
function snapshot(converted = false) {
    return { nextCheckSecond: 30, nextInstanceId: 2, entries: [{ instanceId: 1, questId: '3004', enemyId: 901, remainSeconds: 90,
        skeletons: [0, 120, 240].map((x, index) => ({ position: { x, y: 0, z: 0 }, converted: index === 0 && converted,
            hp: 100, health: 100, attack: 20, armor: 8 })) }] };
}

test('固定波次事件跳过概率与满额限制，只触发一次且读档后不重复', async () => {
    /** 先占满两条随机支线，再触发独立固定事件 */
    const world = createWorld();
    await world.system.triggerByGm(0);
    await world.system.triggerByGm(0);
    assert.equal(world.system.getSaveData(0).entries.length, 2);
    world.system._random = () => { throw new Error('固定事件不得抽取随机概率或权重'); };
    await world.system.triggerFirstStageSkeletonQuest(0);
    await world.system.triggerFirstStageSkeletonQuest(0);
    /** 固定任务在开始异步生成前就登记触发记录，保证同帧存档可恢复 */
    const saved = world.system.getSaveData(0);
    assert.equal(saved.firstStageSkeletonTriggered, true);
    assert.equal(saved.entries.length, 3);
    const restored = createWorld();
    await restored.system.restore(saved, 0);
    await restored.system.triggerFirstStageSkeletonQuest(0);
    assert.equal(restored.system.getSaveData(0).entries.length, 3);
    for (const entry of saved.entries) restored.system.completeTarget(entry.instanceId, 0);
    /** 固定任务完成后仍保留记录，避免继续战斗时再次发放 */
    const completed = createWorld();
    await completed.system.restore(restored.system.getSaveData(0), 0);
    await completed.system.triggerFirstStageSkeletonQuest(0);
    assert.equal(completed.system.getSaveData(0).entries.length, 0);
});

test('真实傀儡任务生成二至四个中立士兵，继承300%生命和100%攻击防御移速，每个指示器传入hpPos', async () => {
    /** 使用真实配置和正式生成方法 */
    const world = createWorld();
    assert.equal(await world.system.triggerByGm(0), 'started');
    assert(world.calls.spawned.length >= 2 && world.calls.spawned.length <= 4);
    for (const spawn of world.calls.spawned) {
        assert(Math.abs(spawn.position.x - 2048) <= 1024 - 25);
        assert(Math.abs(spawn.position.y) <= 1024 - 25);
        assert(Vec3.squaredDistance(spawn.position, world.heroPosition) > 800 ** 2);
        assert.equal(spawn.data.health, 3000);
        assert.equal(spawn.data.attack, 200);
        assert.equal(spawn.data.armor, 80);
        assert.equal(spawn.data.speed, 180);
        assert.equal(spawn.data.naturalHpRegen, 10);
        assert.equal(spawn.data.runtimeCampId, 3);
        assert.equal(spawn.data.brainTypeOverride, 'neutral');
        assert.equal(spawn.data.untargetable, true);
    }
    assert.equal(world.calls.indicators.length, world.calls.spawned.length);
    for (const indicator of world.calls.indicators) assert.equal(indicator.inScreenTargetNode.name, 'hpPos');
});

test('距离50触发一次召唤，动画事件帧才转化，全部完成只奖励一次并原地掉宝箱', async () => {
    /** 恢复固定间距的士兵，执行实际转化流程 */
    const world = createWorld();
    await world.system.restore(snapshot(), 0);
    world.heroPosition.set(new Vec3(-51, 0));
    world.panel.updateSkeletonQuests();
    assert.equal(world.calls.effects.length, 0);
    world.heroPosition.set(new Vec3(-50, 0));
    world.panel.updateSkeletonQuests();
    world.panel.updateSkeletonQuests();
    assert.equal(world.calls.effects.length, 1);
    assert.equal(world.panel._skeletonQuests.get(1)[0].state.converted, false);
    await world.calls.effects[0].callback();
    assert.equal(world.calls.rewards, 0);
    for (const x of [120, 240]) {
        world.heroPosition.set(new Vec3(x, 0));
        world.panel.updateSkeletonQuests();
        await world.calls.effects.at(-1).callback();
    }
    world.panel.updateSkeletonQuests();
    await world.calls.effects.at(-1).callback();
    assert.equal(world.calls.rewards, 1);
    assert.deepEqual(world.calls.boxes, [new Vec3(240, 0)]);
    assert.equal(world.panel._skeletonQuests.size, 0);
    assert.equal(world.system.getSaveData(0).entries.length, 0);
});

test('部分转化读档保留阵营、属性、位置和生命，托管选择最近的未转化士兵', async () => {
    /** 正式读档和保存方法 */
    const world = createWorld();
    await world.system.restore(snapshot(true), 0);
    assert.deepEqual(world.calls.spawned.map(value => value.data.runtimeCampId), [1, 3, 3]);
    world.panel._skeletonQuests.get(1)[0].runtime.stats.currentHp = 42;
    /** 靠近已转化士兵时仍应选未转化目标 */
    const out = new Vec3();
    world.panel.getAutoPlaySideQuestTarget(new Vec3(), out);
    assert.equal(out.x, 120);
    /** 保存、退出后通过正式任务恢复 */
    const saved = world.panel.getSideQuestSaveData();
    assert.equal(saved.entries[0].skeletons[0].hp, 42);
    assert.equal(saved.entries[0].skeletons[0].speed, 180);
    assert.equal(saved.entries[0].skeletons[0].naturalHpRegen, 10);
    const resumed = createWorld();
    resumed.app.combatData.heroData.stats.speed = 260;
    resumed.app.combatData.heroData.stats.naturalHpRegen = 20;
    await resumed.system.restore(saved, 0);
    assert.equal(resumed.calls.spawned[0].data.speed, 180);
    assert.equal(resumed.calls.spawned[0].data.naturalHpRegen, 10);
    assert.equal(resumed.panel._skeletonQuests.get(1)[0].runtime.stats.currentHp, 42);
    assert.equal(resumed.calls.indicators.length, 2);
});

test('超时撤销待转化动画并清理中立士兵，保留已招募友军且不发奖励', async () => {
    /** 一名友军和两名中立士兵 */
    const world = createWorld();
    await world.system.restore(snapshot(true), 0);
    world.heroPosition.set(new Vec3(120, 0));
    world.panel.updateSkeletonQuests();
    // 本例只验证超时，不在同次推进中随机创建下一条任务。
    world.system._random = () => 1;
    world.system.tick(90);
    await world.calls.effects[0].callback();
    assert.equal(world.calls.recycled.length, 2);
    assert.equal(world.units.size, 1);
    assert.equal(world.calls.rewards, 0);
    assert.equal(world.calls.boxes.length, 0);
});

test('非法傀儡存档显式抛错，拒绝空队伍和无效生命', async () => {
    /** 非法数量及非有限属性来自外部存档输入 */
    const count = snapshot();
    count.entries[0].skeletons.length = 0;
    await assert.rejects(createWorld().system.restore(count, 0), /傀儡任务存档/);
    const hp = snapshot();
    hp.entries[0].skeletons[0].hp = NaN;
    await assert.rejects(createWorld().system.restore(hp, 0), /傀儡士兵存档/);
});

test('修改配置可生成单只或五只骷髅兵，并使用新的生命和招募距离', async () => {
    for (const count of [1, 5]) {
        /** 固定上下限验证实际生成不再受旧二至四只限制 */
        const world = createWorld({ skeletonCountMin: count, skeletonCountMax: count,
            skeletonHealthMultiplier: 2, skeletonConvertDistance: 80 });
        await world.system.triggerByGm(0);
        assert.equal(world.calls.spawned.length, count);
        assert(world.calls.spawned.every(spawn => spawn.data.health === 2000));
        world.heroPosition.set(world.calls.spawned[0].position.clone());
        world.heroPosition.x -= 79;
        world.panel.updateSkeletonQuests();
        assert(world.calls.effects.length >= 1);
        /** 改变当前随机范围后继续读档，保留此前生成的队伍数量 */
        const saved = world.system.getSaveData(0);
        const restored = createWorld({ skeletonCountMin: 2, skeletonCountMax: 3 });
        await restored.system.restore(saved, 0);
        assert.equal(restored.calls.spawned.length, count);
    }
});

test('真实阵营切换停用中立大脑，索引重新登记且不会恢复生命', () => {
    /** 执行正式单位控制器切换方法 */
    const events = [];
    const Controller = extractClass('assets/script/game/entity/unit/unitController.ts', ['convertToPlayerSummon'], {
        app: { combatData: { unitRegistrySystem: { unregisterUnitByNode: () => events.push('unregister') } } },
    });
    const neutralBrain = { enabled: true, onRecycle: () => events.push('recycleBrain') };
    const controller = Object.assign(new Controller(), { node: {}, unitData: { battleQuestInstanceId: 1, health: 100 },
        unitStats: { currentHp: 42 }, unitBrain: neutralBrain, unitMove: { stop: () => events.push('stop') },
        initUI(data) { this.unitData = data; this.unitStats.currentHp = 100; events.push('init'); } });
    controller.convertToPlayerSummon();
    assert.equal(neutralBrain.enabled, false);
    assert.equal(controller.unitData.runtimeCampId, 1);
    assert.equal(controller.unitData.brainTypeOverride, 'summon');
    assert.equal(controller.unitData.untargetable, false);
    assert.equal(controller.unitData.battleQuestInstanceId, undefined);
    assert.equal(controller.unitStats.currentHp, 42);
    assert.deepEqual(events, ['stop', 'recycleBrain', 'unregister', 'init']);
});
