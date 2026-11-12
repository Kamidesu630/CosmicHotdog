'use strict';
/** 直接执行正式加载、波次生成、单位初始化和读档入口。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, extractClass, readConfig } = require('./phase0TestHelpers.cjs');
/** 正式配置解析依赖及可控战斗时钟。 */
const { readEnemySpawnScaling, BASE_ENEMY_SPAWN_SCALING } = load('assets/script/game/battle/systems/spawn/enemyStageBalance.ts');
const { buildClusterWaveEntries, buildEcologyCounts } = load('assets/script/game/battle/systems/spawn/monsterEcology.ts');
const app = { combatData: { battleMode: 0, battleTimeSystem: { elapsedSeconds: 0 }, isEnemyRetreating: false } };
const BattleMode = { NORMAL: 0, ENDLESS: 1 };
const Stage = extractClass('assets/script/game/battle/systems/spawn/enemySpawnData.ts', [
    'buildSpawnRuntime', 'buildWaveRuntime', 'buildStageWarmupSummary', 'sortWaveRuntime', 'sortEndlessWaveRuntime',
    'sortNumber', 'parseRequiredIntegerArray', 'parseRequiredNumber', 'parseOptionalPositiveNumber',
    'assertSameArrayLength', 'parseRequiredPositiveNumber', 'applyMonsterEcology', 'applyPhaseBudget',
], { app, BattleMode, ENDLESS_SPAWN_WAVE_TABLE_NAME: 'endlessData', BATTLE_CLEAR_EXTEND_SECOND: 30, readEnemySpawnScaling, buildClusterWaveEntries, buildEcologyCounts });
const Spawn = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', ['isFirstHalf', 'getSpawnScaling', 'processSingleWave'],
    { app, BattleMode, BASE_ENEMY_SPAWN_SCALING });
const Unit = extractClass('assets/script/game/entity/unit/unitController.ts', ['buildSpawnData'], { app });

/** 仅在内存覆盖当前地图，正式配置文件全程不变。 */
function stage(mapId, changes = {}) {
    const maps = readConfig('mapData');
    app.dataConfig = { getTable: name => name === 'mapData' ? { ...maps, [mapId]: { ...maps[mapId],
        secondHalfEliteMultiplier: undefined, secondHalfClusterWolfMultiplier: undefined, ...changes } } : readConfig(name) };
    const loader = Object.assign(new Stage(), { _mapId: mapId, _battleMode: 0 });
    loader.buildSpawnRuntime();
    return loader._currentStageRuntime;
}

/** 按主表波次构建出生入口，独立时钟固定为零。 */
function spawnFor(runtime, secondHalf) {
    app.combatData.battleMode = 0;
    app.combatData.battleTimeSystem.elapsedSeconds = 0;
    const spawn = Object.assign(new Spawn(), { currentStageRuntime: runtime,
        nextWaveIndex: Math.ceil(runtime.waveList.length / 2) + (secondHalf ? 1 : 0) });
    app.combatData.enemySpawnSystems = spawn;
    return spawn;
}

test('全部关卡未配置独立字段和覆盖时，常规和集群倍率均严格沿用旧协议', () => {
    for (const key of Object.keys(readConfig('mapData'))) {
        const runtime = stage(Number(key));
        assert.equal(runtime.secondHalfNormalScaling, runtime.secondHalfScaling);
        assert.equal(runtime.secondHalfClusterScaling, runtime.secondHalfScaling);
        const spawn = spawnFor(runtime, true);
        assert.equal(spawn.getSpawnScaling('enemy', 'normal'), runtime.secondHalfScaling);
        assert.equal(spawn.getSpawnScaling('enemy', 'cluster'), runtime.secondHalfScaling);
    }
});

test('全部首领出生统一使用完整下半场强度，普通怪和精英仍按波次选择', () => {
    /** 正式地图基础属性与各半场独立倍率。 */
    const maps = readConfig('mapData');
    for (let id = 1; id <= 200; id++) {
        /** 通过正式加载器与出生倍率入口核对两次初始化。 */
        const runtime = stage(id);
        const spawn = spawnFor(runtime, 0);
        const early = spawn.getSpawnScaling('boss');
        assert.equal(early, runtime.secondHalfBossScaling);
        assert.equal(spawn.getSpawnScaling('enemy'), runtime.firstHalfScaling);
        assert.equal(spawn.getSpawnScaling('elites'), runtime.firstHalfEliteScaling);
        spawn.nextWaveIndex = Math.ceil(runtime.waveList.length / 2) + 1;
        const late = spawn.getSpawnScaling('boss');
        assert.equal(early.health, maps[id].bossAttributeMultiplier[0] * maps[id].secondHalfBossMultiplier[0]);
        assert.equal(early.health, late.health);
        for (const [index, field] of [[1, 'attack'], [2, 'armor'], [3, 'speed'], [4, 'experience']]) {
            assert.equal(early[field], maps[id].bossAttributeMultiplier[index] * maps[id].secondHalfBossMultiplier[index]);
            assert.equal(late[field], maps[id].bossAttributeMultiplier[index] * maps[id].secondHalfBossMultiplier[index]);
        }
        assert.equal(early.health, runtime.firstHalfBossScaling.health);
    }
});

test('当前200关集群狼与飞龙同档强化，普通波同种怪和其他集群保持普通倍率', () => {
    /** 当前实际地图及各类单位的预期生命、攻击半场增幅。 */
    const maps = readConfig('mapData');
    for (let id = 1; id <= 200; id++) {
        /** 执行真实地图独立字段和正式倍率选择入口。 */
        const runtime = stage(id, { secondHalfEliteMultiplier: maps[id].secondHalfEliteMultiplier,
            secondHalfClusterWolfMultiplier: maps[id].secondHalfClusterWolfMultiplier });
        const spawn = spawnFor(runtime, true);
        for (const [type, kind, enemyId, base, health, attack] of [
            ['enemy', 'normal', 101, runtime.firstHalfScaling, 1.5, 1.5],
            ['enemy', 'cluster', 110, runtime.firstHalfScaling, 1.5, 1.5],
            ['enemy', 'cluster', 101, runtime.firstHalfScaling, 1.5, 1.5],
            ['enemy', 'normal', 108, runtime.firstHalfScaling, 1.5, 1.5],
            ['enemy', 'cluster', 108, runtime.firstHalfScaling, 1.5, 1.5],
            ['elites', undefined, 201, runtime.firstHalfEliteScaling, 1.5, 1.5],
            ['boss', undefined, 301, runtime.firstHalfBossScaling, 1, 1.5],
        ]) {
            /** 实际出生倍率，不把集群狼倍率重复叠加普通怪强化。 */
            const scaling = spawn.getSpawnScaling(type, kind, enemyId);
            assert(Math.abs(scaling.health / base.health - health) < 1e-10, `${id}/${type}/${kind}/${enemyId}/生命`);
            assert(Math.abs(scaling.attack / base.attack - attack) < 1e-10, `${id}/${type}/${kind}/${enemyId}/攻击`);
            assert.equal(scaling.armor, base.armor);
            assert.equal(scaling.speed, base.speed);
            assert.equal(scaling.experience / base.experience, 1.15);
        }
        assert.equal(spawn.getSpawnScaling('enemy', undefined, 101), runtime.secondHalfScaling);
    }
});

test('集群狼与飞龙跨中场锁定独立属性，恢复存档不受新配置覆盖', () => {
    /** 第四关实际独立字段与两类配表集群初始化请求。 */
    const maps = readConfig('mapData');
    const runtime = stage(4, { secondHalfEliteMultiplier: maps[4].secondHalfEliteMultiplier,
        secondHalfClusterWolfMultiplier: maps[4].secondHalfClusterWolfMultiplier });
    for (const enemyId of [101, 108]) {
        /** 两类集群单位均执行正式出生入口，普通波来源单独核对。 */
        const spawn = spawnFor(runtime, false);
        const request = { ...readConfig('unitData')[enemyId], battleEnemyId: enemyId, normalWaveKind: 'cluster' };
        const before = new Unit().buildSpawnData(request);
        spawn.nextWaveIndex = Math.ceil(runtime.waveList.length / 2) + 1;
        const after = new Unit().buildSpawnData(request);
        assert.equal(before.spawnScaling, runtime.firstHalfScaling);
        assert.equal(after.spawnScaling, runtime.secondHalfClusterWolfScaling);
        assert.equal(after.health, request.health * runtime.secondHalfClusterWolfScaling.health);
        assert.equal(after.attack, request.attack * runtime.secondHalfClusterWolfScaling.attack);
        assert.equal(spawn.getSpawnScaling('enemy', 'normal', enemyId), runtime.secondHalfNormalScaling);
        spawnFor(stage(4, { secondHalfClusterWolfMultiplier: [3, 3, 1, 1, 1.15] }), 0);
        assert.equal(new Unit().buildSpawnData({ ...request, spawnScaling: after.spawnScaling }).health, after.health);
        assert.equal(new Unit().buildSpawnData({ ...request, spawnScaling: after.spawnScaling }).attack, after.attack);
    }
});

test('精英与集群狼独立配置必须是五个正数，不接受不完整或非法倍率', () => {
    for (const field of ['secondHalfEliteMultiplier', 'secondHalfClusterWolfMultiplier']) {
        for (const value of [null, [], [1, 1], [1, 0, 1, 1, 1], [1, -1, 1, 1, 1], [1, Infinity, 1, 1, 1]]) {
            assert.throws(() => stage(4, { [field]: value }), /倍率/);
        }
    }
});

test('第四关后生命经验按相对上半场倍率替换，攻击护甲速度及非目标单位不变', () => {
    const runtime = stage(4, { normalAttributeMultiplier: [2, 3, 4, 5, 6],
        secondHalfNormalHealthExpMultiplier: [1.5, 1.15], secondHalfClusterHealthExpMultiplier: [2, 1.5] });
    const spawn = spawnFor(runtime, true);
    assert.equal(spawn.getSpawnScaling('enemy', 'normal').health, 3);
    assert.equal(spawn.getSpawnScaling('enemy', 'normal').experience, 6 * 1.15);
    assert.equal(spawn.getSpawnScaling('enemy', 'cluster').health, 4);
    assert.equal(spawn.getSpawnScaling('enemy', 'cluster').experience, 9);
    for (const key of ['attack', 'armor', 'speed']) {
        assert.equal(runtime.secondHalfNormalScaling[key], runtime.secondHalfScaling[key]);
        assert.equal(runtime.secondHalfClusterScaling[key], runtime.secondHalfScaling[key]);
    }
    assert.equal(spawn.getSpawnScaling('elites', 'cluster'), runtime.secondHalfEliteScaling);
    assert.equal(spawn.getSpawnScaling('boss', 'cluster'), runtime.secondHalfBossScaling);
    assert.equal(spawn.getSpawnScaling('enemy'), runtime.secondHalfScaling);
    app.combatData.battleMode = 1;
    assert.equal(spawn.getSpawnScaling('enemy', 'cluster'), BASE_ENEMY_SPAWN_SCALING);
});

test('第三关不启用覆盖，第四关中场前后及延迟实际初始化使用正确快照', () => {
    const changes = { secondHalfNormalHealthExpMultiplier: [1.5, 1.15], secondHalfClusterHealthExpMultiplier: [2, 1.5] };
    const third = stage(3, changes);
    assert.equal(spawnFor(third, true).getSpawnScaling('enemy', 'cluster'), third.secondHalfScaling);
    const runtime = stage(4, changes);
    const spawn = spawnFor(runtime, false);
    const request = { ...readConfig('unitData')[101], battleEnemyId: 101, normalWaveKind: 'cluster' };
    const before = new Unit().buildSpawnData(request);
    assert.equal(before.spawnScaling, runtime.firstHalfScaling);
    spawn.nextWaveIndex = Math.ceil(runtime.waveList.length / 2) + 1;
    const delayed = new Unit().buildSpawnData(request);
    assert.equal(delayed.spawnScaling, runtime.secondHalfClusterScaling);
    assert.equal(delayed.health, request.health * runtime.secondHalfClusterScaling.health);
    assert.equal(delayed.experienceDropMultiplier, request.experienceDropMultiplier * runtime.secondHalfClusterScaling.experience);
    assert.equal(before.spawnScaling, runtime.firstHalfScaling);
    assert.equal(request.spawnScaling, undefined);
    assert.equal(spawn.getSpawnScaling('enemy', 'normal'), runtime.secondHalfNormalScaling);
});

test('存档出生快照保留，重载配置及跨半场恢复不重复叠加生命经验', () => {
    const runtime = stage(4, { secondHalfClusterHealthExpMultiplier: [2, 1.5] });
    spawnFor(runtime, true);
    const raw = { ...readConfig('unitData')[101], battleEnemyId: 101, normalWaveKind: 'cluster' };
    const first = new Unit().buildSpawnData(raw);
    const saved = JSON.parse(JSON.stringify(first.spawnScaling));
    spawnFor(stage(4, { secondHalfClusterHealthExpMultiplier: [3, 2] }), 0);
    const restored = new Unit().buildSpawnData({ ...raw, spawnScaling: saved });
    assert.equal(restored.health, first.health);
    assert.equal(restored.attack, first.attack);
    assert.equal(restored.experienceDropMultiplier, first.experienceDropMultiplier);
    assert.deepEqual(restored.spawnScaling, saved);
});

test('覆盖字段为空表示关闭，配置缺项及非法值明确报错', () => {
    const runtime = stage(4, { secondHalfNormalHealthExpMultiplier: [], secondHalfClusterHealthExpMultiplier: [] });
    assert.equal(runtime.secondHalfNormalScaling, runtime.secondHalfScaling);
    assert.equal(runtime.secondHalfClusterScaling, runtime.secondHalfScaling);
    for (const field of ['secondHalfNormalHealthExpMultiplier', 'secondHalfClusterHealthExpMultiplier']) {
        for (const value of [null, '1.5,1.15', [1], [1, 1, 1], [0, 1], [1, -1], [NaN, 1], [1, Infinity]]) {
            assert.throws(() => stage(4, { [field]: value }), /生命经验倍率非法/);
        }
    }
});

test('正式波次生成传递常规与集群来源，月升和方尖碑事件不自动套用', async () => {
    app.combatData.isEnemyRetreating = false;
    for (const [wave, isClusterWave, moonrise, unitType, expected] of [
        [1, false, false, 'enemy', 'normal'], [2, true, false, 'enemy', 'cluster'],
        [-1, true, true, 'enemy', undefined], [-2, true, false, 'enemy', undefined],
        [3, true, false, 'elites', undefined], [4, false, false, 'boss', undefined],
    ]) {
        /** 只替换资源池、出生坐标和界面边界，执行真实单波调度方法。 */
        const requests = [];
        const spawn = Object.assign(new Spawn(), { elapsedBattleTime: 1, currentStageRuntime: { advanceByRemaining: false }, _unitAllData: { 101: { unitType } },
            _bossSpawnCountMap: new Map(), waitUntilGameResumed: async () => {}, hasReachedEnemyMaxCount: () => false,
            findSpawnWorldPosition: () => ({}), findClusterWaveSpawnWorldPosition: () => ({}),
            spawnEnemy: async (...args) => { requests.push(args); return {}; },
            showClusterWaveArrival() {}, tryBlockByBossWave: async () => {}, buildNextSpawnTime: () => 2 });
        app.combatData.commonBattleHUD = { showEnemyWaveWarning() {} };
        const state = { isMoonriseWolfCluster: moonrise, waveRuntime: { wave, isClusterWave, bossWave: unitType === 'boss', baseMultiplier: 1, hatred: true },
            clusterSpawnAreas: [{}], spawnStartTime: 0, enemyStateList: [{ spawnedCount: 0, nextSpawnTime: 0, enemySpawnRuntime: { enemyId: 101, count: 1 } }] };
        assert.equal(await spawn.processSingleWave(state), true);
        assert.equal(requests.length, 1);
        assert.equal(requests[0][4] === undefined ? undefined : requests[0][4].normalWaveKind, expected);
        if (moonrise) assert.equal(requests[0][4].isMoonriseWolf, true);
    }
});
