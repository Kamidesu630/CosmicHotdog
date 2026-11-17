/** 新无尽真实规则、调度与结算的行为回归。 */
const test = require('node:test'), assert = require('node:assert/strict');
/** 正式源码加载与配置读取。 */
const { load, extractClass, readConfig } = require('./phase0TestHelpers.cjs');
/** 正式无尽规则与出生倍率。 */
const { endlessModeRules: rules } = load('assets/script/game/battle/systems/spawn/endlessModeRules.ts');
const { readEnemySpawnScaling, validateEnemySpawnScaling, BASE_ENEMY_SPAWN_SCALING } = load('assets/script/game/battle/systems/spawn/enemyStageBalance.ts');
/** 当前项目主线配置。 */
const maps = readConfig('mapData'), units = readConfig('unitData'), ecology = readConfig('monsterEcologyData');
/** 主线精英首次出现顺序。 */
const elites = rules.getEliteOrder(maps, ecology);
/** 测试中的模式枚举。 */
const BattleMode = { NORMAL: 'normal', ENDLESS: 'endless' };
/** 实际进入上报队列的已完成波次。 */
const reportedWaves = [];
/** 抖音实际收到的最高完成波次 */
const reportedDouyinWaves = [];
/** 只隔离引擎与资源边界，调度和波次状态执行正式代码。 */
const app = { dataConfig: { getTable: readConfig }, commonModel: { gameStatus: true }, audioMgr: { playBattleLoopAudio() {} },
    userModel: { useHeroId: 1, highestEndlessWave: 0,
        recordEndlessWave(wave) { this.highestEndlessWave = Math.max(this.highestEndlessWave, wave); } },
    heroRuntimeData: { getHeroRuntime: () => ({ name: '测试角色' }) },
    douyinRankMgr: { async reportEndlessRank(wave) { reportedDouyinWaves.push(wave); } },
    iaaMgr: { reportEndlessWaveLog(job, wave) { reportedWaves.push({ job, wave }); return Promise.resolve(); } },
    combatData: { mapId: 1, battleMode: 'endless', isEndlessMode: true, currentBattleWave: 0,
        endlessRewardMapId: 1, isEnemyRetreating: false, commonBattleHUD: {
            refreshEndlessWave() {}, showEnemyWaveWarning() {}, refreshBossSettlementCountdown() {},
            async showBossWaveIndicator() {}, async startBossBattle() {},
        } }, battleSaveSystem: { saveCurrentBattle() {} } };
/** 当前波配置的正式构建器。 */
const Stage = extractClass('assets/script/game/battle/systems/spawn/enemySpawnData.ts',
    ['buildEndlessRuntime', 'prepareEndlessWave', 'buildEndlessAssessment', 'getCurrentStageRuntime'],
    { app, endlessModeRules: rules, readEnemySpawnScaling });
/** 正式生成、考核阻塞、快照与恢复方法。 */
const Spawn = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', [
    'activateReadyWaveList', 'activateEndlessWave', 'setEndlessWave', 'buildActiveWaveState', 'isWaveFinished', 'isEndlessPopulationReady',
    'buildEndlessNormalState', 'startEndlessNormalWave', 'buildEndlessAssessmentState', 'activateEndlessAssessments',
    'completeEndlessAssessments', 'recordEndlessProgress', 'onEndlessEnemyDead', 'recycleDistantEnemies',
    'processSingleWave', 'buildNextSpawnTime', 'tryBlockByBossWave', 'getBossSaveData', 'getEnemySaveState',
    'getSaveWaveProgress', 'resumeEndlessWave', 'resumeFromSaveWave', 'resetWaveState', 'updateBossWaveBlockState', 'getSpawnScaling',
    'showClusterWaveArrival', 'spawnObeliskWolfClusters', 'getObeliskSecondWaveClusters',
], { app, tt: {}, BattleMode, endlessModeRules: rules, readEnemySpawnScaling, BattleUnitType: { ENEMY: 'enemy' } });

/** 初始化真实状态，只替代对象池、出生坐标及引擎表现。 */
function createSystem(wave = 1) {
    reportedWaves.length = 0;
    reportedDouyinWaves.length = 0;
    app.userModel.highestEndlessWave = 0;
    /** 实际登记的敌方单位。 */
    const live = [];
    app.combatData.currentBattleWave = 0;
    app.combatData.isBossWaveReached = false;
    app.combatData.unitRegistrySystem = { getUnitsByType: () => [...live],
        getUnitByNode: node => live.find(entry => entry.node === node) || null };
    /** 当前波只缓存一份模板。 */
    const data = new Stage();
    data._mapId = 1;
    data.buildEndlessRuntime(maps);
    data.prepareEndlessWave(wave);
    /** 正式调度器状态。 */
    const system = Object.assign(new Spawn(), {
        enemySpawnData: data, currentStageRuntime: data.getCurrentStageRuntime(), _unitAllData: units,
        _bossSpawnCountMap: new Map(), _bossSupportClusterInterval: 30, _endlessHeroPower: 100000, isReady: true,
        _endlessRecycleBatch: 8, _endlessCompletedEnemyPadding: 100,
        buildClusterWaveSpawnAreas: count => Array.from({ length: count }, () => ({})),
        findClusterWaveSpawnWorldPosition: () => ({}), findSpawnWorldPosition: () => ({}),
        hasReachedEnemyMaxCount: () => false, async waitUntilGameResumed() {},
        resetBossDeathSettlementState() { this._isBossDeathSettlementActive = false; this._isBossDeathSettlementReady = false; },
        showClusterWaveArrival() {},
        async spawnEnemy(id, position, baseMultiplier, hatred, data) {
            /** 模拟登记单位，保存生成时绑定的计数器。 */
            const node = { id, worldPosition: { x: 1, y: 2, z: 0 } };
            live.push({ node, controller: { node, unitType: units[id].unitType,
                unitData: { ...units[id], ...data, battleEnemyId: id }, unitStats: { currentHp: 500 },
                originalBaseMultiplier: baseMultiplier, getSaveHatred: () => hatred }, population: data && data.wavePopulation });
            return node;
        },
        async restoreSavedEnemy(entry, population) {
            return this.spawnEnemy(entry.enemyId, entry.position, entry.baseMultiplier, entry.hatred,
                { battleSpawnWave: entry.wave, battleSpawnEntryIndex: entry.entryIndex, wavePopulation: population });
        },
    });
    system.resetWaveState();
    if (wave !== 1) {
        system.setEndlessWave(wave);
        system._endlessWaveState = system.buildEndlessNormalState(data.prepareEndlessWave(wave));
        system.activeWaveStateList.push(system._endlessWaveState);
        system.nextWaveIndex = 1;
        system._endlessLastAssessmentWave = Math.floor((wave - 1) / 5) * 5;
        system._endlessCompletedBossWave = Math.floor((wave - 1) / 10) * 10;
        system._endlessCompletedWave = wave - 1;
        system.activateEndlessAssessments();
    }
    /** 击杀使用与正式单位注册表相同的出生人口扣减。 */
    function kill(runtime) {
        if (runtime.population) {
            runtime.population.remaining -= 1;
            if (runtime.population.parent) {
                runtime.population.parent.remaining -= 1;
                if (runtime.population.remaining < runtime.population.total * runtime.population.parent.refreshRemainingRatio) {
                    runtime.population.parent.hasClusterRefreshReady = true;
                }
            }
        }
        live.splice(live.indexOf(runtime), 1);
        system.onEndlessEnemyDead();
    }
    return { system, data, live, kill };
}

/** 使用正式单波生成方法完成当前即时集群。 */
async function spawnCurrent(system) {
    /** 当前正式主波。 */
    const states = [system._endlessWaveState, ...system._endlessAssessmentStates];
    for (const state of states) for (let count = 0; !system.isWaveFinished(state); count++) {
        assert.ok(count < 2000, '当前波应完成生成');
        assert.equal(await system.processSingleWave(state), true);
    }
}

test('每日地图以十一月十三日夜晚为基准，跨月跨年按自然日稳定交替', () => {
    for (let offset = -2; offset <= 400; offset++) {
        /** 使用本地日历递增，覆盖跨月、跨年和夏令时可能变化的日期。 */
        const date = new Date(2026, 10, 13 + offset);
        const mapId = rules.getDailyMapId(date.getTime());
        assert.equal(mapId, offset % 2 === 0 ? 1 : 2);
        assert.equal(maps[mapId].daytime, offset % 2 !== 0);
        date.setHours(23, 59, 59, 999);
        assert.equal(rules.getDailyMapId(date.getTime()), mapId);
    }
    for (const invalid of [NaN, Infinity, null, '2026-11-13']) assert.throws(() => rules.getDailyMapId(invalid), /日期非法/);
});

test('五波难度、物种过渡、全物种混搭以及战力锚点保持设计口径', () => {
    assert.equal(rules.getPower(30), 10000);
    assert.equal(rules.getPower(60), 20000);
    assert.equal(rules.getPower(120), 30000);
    assert.equal(rules.getPower(180), 40000);
    assert.equal(rules.getPower(240), 50000);
    assert.equal(rules.getPower(300), 60000);
    assert.equal(rules.getPower(360), 70000);
    assert.equal(rules.getPower(420), 80000);
    assert.equal(rules.getPower(480), 90000);
    assert.equal(rules.getPower(6), rules.getPower(10));
    assert.deepEqual([30, 60, 120, 180, 240, 300, 360, 420].map(wave => rules.getMapId(wave, maps)), [25, 50, 75, 100, 125, 150, 175, 200]);
    assert.equal(rules.buildWave(1, maps, elites).isClusterWave, false);
    assert.equal(rules.buildWave(2, maps, elites).clusterCount, 1);
    assert.deepEqual(rules.buildWave(6, maps, elites).enemySpawnList.map(entry => [entry.enemyId, entry.count]), [[110, 6], [101, 5], [110, 6], [101, 5]]);
    assert.deepEqual([...new Set(rules.buildWave(11, maps, elites).enemySpawnList.map(entry => entry.enemyId))], [101]);
    assert.deepEqual([...new Set(rules.buildWave(16, maps, elites).enemySpawnList.map(entry => entry.enemyId))], [101, 108]);
    assert.equal(rules.buildWave(86, maps, elites).enemySpawnList.some(entry => entry.enemyId === 110), false);
    assert.ok(rules.buildWave(111, maps, elites).clusterCount > rules.buildWave(86, maps, elites).clusterCount);
    assert.throws(() => rules.buildWave(0, maps, elites), /波次非法/);
});

test('开局首波散怪使用上半场属性并保留战力差额修正，第二波起恢复下半场', () => {
    /** 正式首波状态，含进入首波前的倍率初始化。 */
    const { system } = createSystem();
    /** 当前开局对标关卡。 */
    const map = maps[rules.getMapId(1, maps)];
    assert.equal(rules.buildWave(1, maps, elites).isClusterWave, false);
    for (const [heroPower, health, attack] of [[200, 1, 1], [100, 2.98, 1.99], [0, 4.96, 2.98]]) {
        system._endlessHeroPower = heroPower;
        system.setEndlessWave(1);
        assert.deepEqual(system.getSpawnScaling('enemy', 'normal', 110), {
            health: map.normalAttributeMultiplier[0] * health, attack: map.normalAttributeMultiplier[1] * attack,
            armor: map.normalAttributeMultiplier[2], speed: map.normalAttributeMultiplier[3], experience: map.normalAttributeMultiplier[4],
        });
        system.setEndlessWave(2);
        assert.equal(system.getSpawnScaling('enemy', 'cluster', 110).health,
            map.normalAttributeMultiplier[0] * map.secondHalfMultiplier[0] * health);
        /** 首波续局重建同样使用上半场，不把第二波倍率带回开局。 */
        system.setEndlessWave(1);
        assert.equal(system.getSpawnScaling('enemy', 'normal', 110).health, map.normalAttributeMultiplier[0] * health);
    }
});

test('第三十波普通怪、精英、首领统一采用对标第二十五关下半场强度', () => {
    /** 达标战力不增加差额修正。 */
    const { system } = createSystem(30);
    /** 当前波主线基础系数。 */
    const wave = rules.buildWave(30, maps, elites);
    assert.equal(app.combatData.endlessRewardMapId, 25);
    assert.equal(wave.baseMultiplier, 3.5);
    assert.ok(Math.abs(units[108].health * wave.baseMultiplier * system.getSpawnScaling('enemy', 'cluster', 108).health - 1595.4561) < 1e-6);
    assert.ok(Math.abs(units[152].health * wave.baseMultiplier * system.getSpawnScaling('enemy', 'cluster', 152).health - 1994.320125) < 1e-6);
    assert.ok(Math.abs(units[301].health * wave.baseMultiplier * system.getSpawnScaling('boss').health - 120973.986) < 1e-6);
    for (const [type, baseField, halfField] of [['enemy', 'normalAttributeMultiplier', 'secondHalfMultiplier'],
        ['elites', 'eliteAttributeMultiplier', 'secondHalfEliteMultiplier'], ['boss', 'bossAttributeMultiplier', 'secondHalfBossMultiplier']]) {
        /** 五项属性均使用对应类型的下半场配置。 */
        const scaling = system.getSpawnScaling(type);
        for (const [index, key] of ['health', 'attack', 'armor', 'speed', 'experience'].entries()) {
            assert.equal(scaling[key], maps[25][baseField][index] * maps[25][halfField][index] * (key === 'experience' ? 2 : 1));
        }
    }
});

test('无尽战力差额连续修正，差五千及以上血量一百倍攻击五十点五倍且不开波叠加', () => {
    /** 同一阶段基准倍率。 */
    const { system } = createSystem(30);
    /** 达标时所有出生来源的倍率。 */
    const baseline = system._endlessSpawnScaling;
    for (const [heroPower, health, attack] of [[12000, 1, 1], [10000, 1, 1], [9900, 2.98, 1.99],
        [9800, 4.96, 2.98], [9500, 10.9, 5.95], [9000, 20.8, 10.9],
        [7500, 50.5, 25.75], [5000, 100, 50.5], [0, 100, 50.5]]) {
        system._endlessHeroPower = heroPower;
        system.setEndlessWave(30);
        for (const key of Object.keys(baseline)) {
            assert.equal(system._endlessSpawnScaling[key].health, baseline[key].health * health);
            assert.equal(system._endlessSpawnScaling[key].attack, baseline[key].attack * attack);
            assert.equal(system._endlessSpawnScaling[key].experience, baseline[key].experience);
        }
        /** 同五波阶段重建不叠乘，怪物仍基于锁定的局外战力。 */
        system.setEndlessWave(26);
        assert.deepEqual(system._endlessSpawnScaling, rules.buildSpawnScalings(30, maps[25], heroPower));
    }
    /** 非整主线推荐档时按无尽目标战力计算，不按取整后的奖励档计算。 */
    const wave = 31;
    system._endlessHeroPower = rules.getPower(wave) - 200;
    system.setEndlessWave(wave);
    const map = maps[app.combatData.endlessRewardMapId];
    assert.notEqual(map.recommendedPower, rules.getPower(wave));
    assert.equal(system.getSpawnScaling('boss').health, map.bossAttributeMultiplier[0] * map.secondHalfBossMultiplier[0] * 4.96);
});

test('无尽保留主线散怪、集群和狼飞龙独立覆盖，生命修正仅乘一次', () => {
    /** 显式区分各类配置，避免现有表倍率相同掩盖来源错误。 */
    const map = { ...maps[25], normalAttributeMultiplier: [2, 3, 4, 5, 6],
        secondHalfMultiplier: [7, 8, 9, 10, 11], secondHalfNormalHealthExpMultiplier: [12, 13],
        secondHalfClusterHealthExpMultiplier: [14, 15], secondHalfClusterWolfMultiplier: [16, 17, 18, 19, 20] };
    /** 达标时独立覆盖不再叠乘半场生命和经验，第三十波额外经验为二倍。 */
    const { system } = createSystem(30);
    system._endlessSpawnScaling = rules.buildSpawnScalings(30, map, 10000);
    assert.deepEqual(system.getSpawnScaling('enemy', 'normal', 152), { health: 24, attack: 24, armor: 36, speed: 50, experience: 156 });
    assert.deepEqual(system.getSpawnScaling('enemy', 'cluster', 152), { health: 28, attack: 24, armor: 36, speed: 50, experience: 180 });
    assert.deepEqual(system.getSpawnScaling('enemy', 'cluster', 101), { health: 32, attack: 51, armor: 72, speed: 95, experience: 240 });
    assert.deepEqual(system.getSpawnScaling('enemy', 'cluster', 108), system.getSpawnScaling('enemy', 'cluster', 101));
    /** 独立狼群字段未配置时沿用集群覆盖，是主线旧配置的明确兼容规则。 */
    delete map.secondHalfClusterWolfMultiplier;
    assert.deepEqual(rules.buildSpawnScalings(30, map, 10000).wolf, system.getSpawnScaling('enemy', 'cluster', 152));
    assert.throws(() => rules.buildSpawnScalings(30, { ...map, secondHalfClusterHealthExpMultiplier: [0, 1] }, 9800), /两个正数/);
});

test('每完成十波后新怪经验加半倍，各类型与覆盖经验均生效，已出生快照不追改', () => {
    /** 固定基础配置，隔离不同阶段对标主线变化。 */
    const map = { ...maps[25], normalAttributeMultiplier: [1, 1, 1, 1, 1],
        eliteAttributeMultiplier: [1, 1, 1, 1, 1], bossAttributeMultiplier: [1, 1, 1, 1, 1],
        secondHalfMultiplier: [1, 1, 1, 1, 1], secondHalfEliteMultiplier: [1, 1, 1, 1, 1],
        secondHalfBossMultiplier: [1, 1, 1, 1, 1], secondHalfClusterWolfMultiplier: [1, 1, 1, 1, 1],
        secondHalfNormalHealthExpMultiplier: [], secondHalfClusterHealthExpMultiplier: [] };
    /** 前一波已生成的倍率快照。 */
    const old = rules.buildSpawnScalings(10, map, 100000).enemy;
    for (const [wave, experience] of [[1, 1], [10, 1], [11, 1.5], [20, 1.5], [21, 2], [30, 2], [31, 2.5], [101, 6]]) {
        /** 当前波所有类型的经验倍率。 */
        const scalings = rules.buildSpawnScalings(wave, map, 100000);
        for (const scaling of Object.values(scalings)) assert.equal(scaling.experience, experience);
    }
    assert.equal(old.experience, 1);
    assert.equal(rules.buildSpawnScalings(21, { ...map, secondHalfClusterHealthExpMultiplier: [2, 3] }, 100000).cluster.experience, 6);
});

test('集群分别计数，单群恰好35%不刷新，低于35%立即刷新且整波仍超过一半', async () => {
    /** 第五十一波有十一群，每群二十只，便于精确检查百分之三十五边界。 */
    const { system, live, kill } = createSystem(51);
    await spawnCurrent(system);
    /** 首群同一人口对象下的所有单位。 */
    const group = live.filter(runtime => runtime.population === system._endlessWaveState.clusterPopulations[0]);
    assert.equal(group.length, 20);
    for (const runtime of group.slice(0, 13)) kill(runtime);
    system.elapsedBattleTime = 1;
    system.activateReadyWaveList();
    assert.equal(app.combatData.currentBattleWave, 51);
    kill(group[13]);
    assert.ok(system._endlessWaveState.population.remaining > system._endlessWaveState.population.total * 0.5);
    system.activateReadyWaveList();
    assert.equal(app.combatData.currentBattleWave, 52);
    /** 第六波的狼与蜘蛛混搭条目必须合并为同群人口。 */
    const mixed = createSystem(6);
    await spawnCurrent(mixed.system);
    assert.equal(mixed.system._endlessWaveState.clusterPopulations.length, 2);
    assert.deepEqual(mixed.system._endlessWaveState.clusterPopulations.map(population => population.total), [11, 11]);
    assert.equal(new Set(mixed.live.filter(runtime => runtime.population === mixed.system._endlessWaveState.clusterPopulations[0])
        .map(runtime => runtime.controller.unitData.battleEnemyId)).size, 2);
});

test('正式单位注销同步扣减单群和整波人口，重复注销不会再次扣减', () => {
    /** 直接执行正式注销入口，空间索引仅提供引擎边界。 */
    const Registry = extractClass('assets/script/game/battle/systems/unitRegistrySystem.ts', ['unregisterUnit'],
        { BattleSpatialHashChannel: { UNIT: 1, UNIT_TARGET: 2, ENEMY_OPPONENT_TARGET: 3 } }, true);
    /** 当前整波和第一群人口。 */
    const parent = { total: 40, remaining: 27, refreshRemainingRatio: 0.35 }, group = { total: 20, remaining: 7, parent };
    const registry = Object.assign(new Registry(), { _unitMap: new Map([[1, { node: { uuid: 'enemy' }, unitId: 1,
        unitType: 'enemy', campId: 2, wavePopulation: group }]]), _nodeUnitIdMap: new Map([['enemy', 1]]),
        _getTypeBucket: () => new Map(), _battleSpatialHashSystem: { unregister() {} } });
    registry.unregisterUnit(1);
    registry.unregisterUnit(1);
    assert.equal(group.remaining, 6);
    assert.equal(parent.remaining, 26);
    assert.equal(parent.hasClusterRefreshReady, true);
});

test('每五波独立随机精英，Boss波同时带精英，每十波加一只且最多五只并允许重复', () => {
    for (const [wave, count] of [[1, 0], [5, 1], [10, 1], [15, 2], [20, 2], [25, 3], [30, 3], [35, 4], [40, 4], [45, 5], [50, 5], [1000, 5]]) {
        /** 随波数直接计算的随机精英。 */
        const row = rules.buildWave(wave, maps, elites, { seed: 123 });
        const ids = row.enemySpawnList.filter(entry => units[entry.enemyId].unitType === 'elites').map(entry => entry.enemyId);
        assert.equal(ids.length, count);
        assert.ok(ids.every(id => elites.slice(0, Math.floor(wave / 5)).includes(id)));
        assert.deepEqual(row, rules.buildWave(wave, maps, elites, { seed: 123 }));
    }
    assert.notDeepEqual(rules.getEliteIds(45, elites, 123), rules.getEliteIds(45, elites, 456));
    assert.deepEqual(rules.getEliteIds(25, [201], 123), [201, 201, 201]);
    for (const wave of [10, 20, 100, 300, 1000]) {
        /** 首领与常规集群同波，不能按群数复制首领。 */
        const row = rules.buildWave(wave, maps, elites);
        assert.equal(row.bossWave, true);
        assert.deepEqual(row.enemySpawnList.filter(entry => units[entry.enemyId].unitType === 'boss').map(entry => entry.count), [1]);
        assert.ok(row.enemySpawnList.some(entry => units[entry.enemyId].unitType === 'enemy'));
    }
    assert.deepEqual([10, 20, 30].map(wave => rules.getBossLevel(wave)), [1, 4, 7]);
});

test('精英池按主线顺序每五波解锁一种，各阶段所有随机种子均不越级', () => {
    for (const [wave, count] of [[0, 0], [4, 0], [5, 1], [9, 1], [10, 2], [14, 2], [15, 3], [20, 4], [25, 5], [45, 9], [1000, elites.length]]) {
        assert.deepEqual(rules.getUnlockedElitePool(wave, elites), elites.slice(0, count));
    }
    for (const wave of [5, 10, 15, 20, 25, 30, 35, 40, 45, 1000]) {
        /** 当前波随机抽样只允许来自已解锁前缀。 */
        const unlocked = elites.slice(0, Math.floor(wave / 5));
        for (let seed = 0; seed < 100; seed++) {
            assert.ok(rules.getEliteIds(wave, elites, seed).every(id => unlocked.includes(id)));
        }
    }
    assert.deepEqual(rules.getEliteIds(5, elites, 99999), [elites[0]]);
});

test('青蛙先于自爆怪登场，先过渡飞龙与青蛙，再过渡青蛙与灯笼', () => {
    for (const [wave, ids] of [[21, [108]], [26, [108, 105]], [31, [105]], [36, [105, 152]], [41, [152]], [46, [152, 104]]]) {
        /** 只核对常规物种，精英与Boss不影响登场顺序。 */
        const row = rules.buildWave(wave, maps, elites);
        assert.deepEqual([...new Set(row.enemySpawnList.filter(entry => units[entry.enemyId].unitType === 'enemy').map(entry => entry.enemyId))], ids);
        assert.equal(row.advanceTimeout, 30);
        assert.equal(row.advanceRemainingRatio, 0.35);
    }
    assert.equal(rules.buildWave(1, maps, elites).advanceRemainingRatio, 0.5);
});

test('v3前期每五波同时累加群数与单群数量，混搭总预算守恒，第三十波常规怪为两百只', () => {
    /** 对比各阶段首波，确认切换物种时不会重置人口。 */
    for (const [wave, groups, perGroup] of [[6, 2, 11], [11, 3, 12], [16, 4, 13], [21, 5, 14], [26, 6, 15]]) {
        /** 只统计常规怪，独立考核目标不乘集群数。 */
        const row = rules.buildWave(wave, maps, elites);
        const entries = row.enemySpawnList.filter(entry => units[entry.enemyId].unitType === 'enemy');
        assert.equal(row.clusterCount, groups);
        assert.equal(entries.reduce((sum, entry) => sum + entry.count, 0), groups * perGroup);
        for (let index = 0; index < groups; index++) {
            assert.equal(entries.filter(entry => entry.clusterIndex === index).reduce((sum, entry) => sum + entry.count, 0), perGroup);
        }
    }
    /** 阶段内第二波加群、第三波加单群、第四波再加群、第五波再加单群。 */
    const phaseRows = [6, 7, 8, 9, 10].map(wave => rules.buildWave(wave, maps, elites));
    assert.deepEqual(phaseRows.map(row => row.clusterCount), [2, 3, 3, 4, 4]);
    assert.deepEqual(phaseRows.map(row => row.enemySpawnList.filter(entry => units[entry.enemyId].unitType === 'enemy')
        .reduce((sum, entry) => sum + entry.count, 0) / row.clusterCount), [11, 11, 16, 16, 21]);
    /** 目标战力前移的同一波，怪物数量同时施加压力。 */
    const thirty = rules.buildWave(30, maps, elites);
    assert.equal(thirty.clusterCount, 8);
    assert.equal(thirty.enemySpawnList.filter(entry => units[entry.enemyId].unitType === 'enemy').reduce((sum, entry) => sum + entry.count, 0), 200);
    assert.equal(thirty.enemySpawnList.filter(entry => units[entry.enemyId].unitType === 'boss').length, 1);
});

test('抖音只上报已完成波次，新一局低波次不覆盖历史最高纪录', async () => {
    /** 第六波尚未完成时不产生抖音成绩 */
    const { system } = createSystem(6);
    app.userModel.highestEndlessWave = 30;
    system.activateReadyWaveList();
    assert.deepEqual(reportedDouyinWaves, []);
    await spawnCurrent(system);
    system._endlessWaveState.population.hasClusterRefreshReady = true;
    system.activateReadyWaveList();
    assert.deepEqual(reportedDouyinWaves, [30]);
    assert.deepEqual(reportedWaves, [{ job: '测试角色', wave: 6 }]);
});

test('直达高波数只缓存当前波，剩余比例提前刷新，人口未生成完时不跳波', async () => {
    /** 高波次从公式直接生成，不加载历史波次。 */
    const { system, data } = createSystem(1000);
    assert.equal(data.getCurrentStageRuntime().waveMap.size, 1);
    data.prepareEndlessWave(1001);
    assert.equal(data.getCurrentStageRuntime().waveList.length, 1);
    /** 新建普通集群验证推进边界。 */
    const current = createSystem(6).system;
    current.elapsedBattleTime = 100;
    current.activateReadyWaveList();
    assert.equal(app.combatData.currentBattleWave, 6);
    assert.deepEqual(reportedWaves, []);
    await spawnCurrent(current);
    current._endlessWaveState.population.hasClusterRefreshReady = true;
    current.elapsedBattleTime = 10;
    current.activateReadyWaveList();
    assert.equal(app.combatData.currentBattleWave, 7);
    assert.deepEqual(reportedWaves, [{ job: '测试角色', wave: 6 }]);
    assert.deepEqual(reportedDouyinWaves, [6]);
    current.activateReadyWaveList();
    assert.equal(reportedWaves.length, 1);
    assert.equal(current.currentStageRuntime.waveMap.size, 1);
    assert.equal(system.getSaveWaveProgress().wave, 1001);
});

test('常规集群30秒推进，存活精英不阻塞普通波但截断完成成绩', async () => {
    /** 普通集群在三十秒之前保持当前波。 */
    const normal = createSystem(6).system;
    await spawnCurrent(normal);
    normal.elapsedBattleTime = 29.9;
    normal.activateReadyWaveList();
    assert.equal(app.combatData.currentBattleWave, 6);
    normal.elapsedBattleTime = 30;
    normal.activateReadyWaveList();
    assert.equal(app.combatData.currentBattleWave, 7);
    /** 精英仍活着也能进入第六波，成绩暂时停在第四波。 */
    const { system, live, kill } = createSystem(5);
    await spawnCurrent(system);
    system.elapsedBattleTime = 30;
    system.activateReadyWaveList();
    assert.equal(app.combatData.currentBattleWave, 6);
    assert.deepEqual(reportedWaves, []);
    kill(live.find(runtime => runtime.controller.unitType === 'elites'));
    system.activateReadyWaveList();
    assert.equal(app.combatData.currentBattleWave, 6);
    assert.deepEqual(reportedWaves, [{ job: '测试角色', wave: 5 }]);
});

test('卡第三波满人口仍在150秒出精英、300秒出首领和精英，全部清理后直达十一波', async () => {
    /** 当波未刷完且人口已满，普通波无法推进。 */
    const { system, live, kill } = createSystem(3);
    system.hasReachedEnemyMaxCount = () => true;
    system.elapsedBattleTime = 149.9;
    system.activateReadyWaveList();
    assert.equal(system._endlessAssessmentStates.length, 0);
    system.elapsedBattleTime = 150;
    system.activateReadyWaveList();
    assert.equal(system._endlessAssessmentStates[0].waveRuntime.wave, 5);
    assert.equal(await system.processSingleWave(system._endlessAssessmentStates[0]), true);
    system.elapsedBattleTime = 300;
    system.activateReadyWaveList();
    /** 十波考核包含一只精英与一只首领，并按十波锁定强度。 */
    const assessment = system._endlessAssessmentStates[1];
    while (!system.isWaveFinished(assessment)) assert.equal(await system.processSingleWave(assessment), true);
    assert.equal(live.filter(entry => entry.controller.unitType === 'boss').length, 1);
    assert.equal(live.filter(entry => entry.controller.unitType === 'elites').length, 2);
    assert.equal(app.combatData.currentBattleWave, 3);
    assert.deepEqual(assessment.assessmentScaling, rules.buildSpawnScalings(10, maps[rules.getMapId(10, maps)], system._endlessHeroPower));
    /** 首领先死、同波精英后死，但第五波精英未死仍不能通过。 */
    kill(live.find(entry => entry.controller.unitType === 'boss'));
    kill(live.find(entry => entry.controller.unitType === 'elites' && entry.controller.unitData.battleSpawnWave === 10));
    system.activateReadyWaveList();
    assert.equal(app.combatData.currentBattleWave, 3);
    kill(live.find(entry => entry.controller.unitType === 'elites'));
    system.activateReadyWaveList();
    assert.equal(app.combatData.currentBattleWave, 11);
    assert.equal(system._endlessCompletedBossWave, 10);
    assert.deepEqual(reportedWaves.at(-1), { job: '测试角色', wave: 10 });
    assert.equal(system.activeWaveStateList.some(state => state.waveRuntime.wave === 3), false);
    /** 同一时间再次调度不能重复生成第十波考核。 */
    system.activateReadyWaveList();
    assert.equal(system._endlessLastAssessmentWave, 10);
    assert.equal(system._endlessAssessmentStates.length, 0);
});

test('无尽Boss死亡不打断自管理武器和主动技能自动释放，普通模式仍停止施法', () => {
    /** 仅隔离引擎技能组件，自动施法开关与来源执行正式代码。 */
    class ManualSkill {}
    /** 正式技能系统的死亡通知和两类自动施法入口。 */
    const Skills = extractClass('assets/script/game/battle/systems/battleSkillSystem/battleSkillSystem.ts',
        ['onBossDead', 'buildSkillSourceRuntime', 'tryAutoCastManualSkill'], { app, BaseManualSkillConfig: ManualSkill }, true);
    /** 当前角色及冷却就绪的主动技能。 */
    const hero = {};
    app.combatData.heroData = { node: hero };
    /** 实际进入释放入口的次数。 */
    let casts = 0;
    /** 已由引擎确定的施法位置缓存。 */
    const position = { clone: () => ({}) };
    /** 隔离位置查询，不替换自动施法逻辑。 */
    const skills = Object.assign(new Skills(), { _isHeroAutoCastStopped: false,
        _autoCastResultCache: { centerWorldPosition: position, targetWorldPosition: position, castDirection: position },
        castManualSkillRecord() { casts++; } });
    /** 有合法目标的就绪技能。 */
    const record = { casterNode: hero, isManualAutoCastEnabled: true, manualCooldownRemaining: 0,
        skillConfig: Object.assign(new ManualSkill(), { tryBuildAutoCastResult: () => true }) };
    /** 武器循环持有同一份来源，不重启、不重置冷却。 */
    const source = skills.buildSkillSourceRuntime(record);
    for (let wave = 10; wave <= 30; wave += 10) {
        skills.onBossDead();
        assert.equal(source.isAutoCastAllowed(), true);
        skills.tryAutoCastManualSkill(record);
    }
    assert.equal(casts, 3);
    app.combatData.isEndlessMode = false;
    skills.onBossDead();
    assert.equal(source.isAutoCastAllowed(), false);
    skills.tryAutoCastManualSkill(record);
    assert.equal(casts, 3);
    app.combatData.isEndlessMode = true;
});

test('无尽首领和精英清完后仍等待十秒收集，提前收完也不能跳阶段', async () => {
    /** 正式拾取和帧调度方法。 */
    const methods = ['_onBossDead', '_onBossDropPickupFinished', 'processFrameTask',
        'updateBossDeathSettlementDelay', 'finishBossDeathSettlementWait'];
    const Flow = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', methods,
        { app, BattleMode, BOSS_DEATH_SETTLEMENT_DELAY: 10, BOSS_DEATH_PICKUP_TRIGGER_REMAINING_TIME: 1 });
    /** 首领、精英清完，普通怪仍留在场上。 */
    const { system, live, kill } = createSystem(10);
    for (const name of methods) system[name] = Flow.prototype[name];
    await spawnCurrent(system);
    for (const entry of [...live]) if (entry.controller.unitType !== 'enemy') kill(entry);
    app.combatData.heroData = { node: {} };
    app.combatData.commonBattleHUD.recordMainQuestBossKilled = () => {};
    app.combatData.dropRegistrySystem = { hasPendingBossPickup: true, stopPickupAllDrops() {},
        pickupAllDropsByHero(finished) { finished(); } };
    /** 记录帧任务仍继续运行。 */
    let spawnFrames = 0;
    Object.assign(system, { _bossDeathSettlementVersion: 0, _bossSupportElapsed: -1,
        recycleDistantEnemies() {}, updateEnemyCountLog() {}, checkVictoryCondition() {},
        processActiveWaveList() { spawnFrames++; } });
    system._onBossDead(1);
    system.processFrameTask(1);
    assert.equal(app.combatData.currentBattleWave, 10);
    assert.equal(system._isBossDeathSettlementActive, true);
    assert.equal(system._bossDeathSettlementRemainingTime, 9);
    system.processFrameTask(1);
    assert.equal(system.elapsedBattleTime, 2);
    assert.equal(spawnFrames, 2);
    app.combatData.dropRegistrySystem.hasPendingBossPickup = false;
    system._onBossDropPickupFinished();
    assert.equal(system._isBossDeathSettlementActive, true);
    assert.equal(app.combatData.currentBattleWave, 10);
    system.processFrameTask(7.5);
    assert.equal(app.combatData.currentBattleWave, 10);
    assert.equal(system._bossDeathSettlementRemainingTime, 0.5);
    system.processFrameTask(0.5);
    assert.equal(system._isBossDeathSettlementActive, false);
    assert.equal(app.combatData.currentBattleWave, 11);
});

test('无尽Boss阶段完成后恢复一次常规BGM，精英未清完时保持首领音乐', async () => {
    /** 记录实际发生的常规音乐切换。 */
    const original = app.audioMgr.playBattleLoopAudio;
    let restored = 0;
    app.audioMgr.playBattleLoopAudio = () => { restored++; };
    try {
        for (const [index, wave] of [10, 20].entries()) {
            const { system, live, kill } = createSystem(wave);
            await spawnCurrent(system);
            kill(live.find(runtime => runtime.controller.unitType === 'boss'));
            system._isBossDeathSettlementActive = true;
            system.updateBossWaveBlockState();
            system.activateReadyWaveList();
            assert.equal(restored, index);
            /** 拾取先完成，但仍有考核精英存活。 */
            system._isBossDeathSettlementActive = false;
            system.updateBossWaveBlockState();
            system.activateReadyWaveList();
            assert.equal(restored, index);
            for (const runtime of [...live]) if (runtime.controller.unitType === 'elites') kill(runtime);
            system.activateReadyWaveList();
            assert.equal(app.combatData.currentBattleWave, wave + 1);
            assert.equal(restored, index + 1);
            system.activateReadyWaveList();
            assert.equal(restored, index + 1);
        }
    } finally {
        app.audioMgr.playBattleLoopAudio = original;
    }
});

test('当前精英和首领的续局保留快照，重开常规怪而不重复生成考核目标', async () => {
    for (const wave of [5, 10, 95]) {
        /** 正式快照来自已经完整出生的混合波。 */
        const original = createSystem(wave);
        await spawnCurrent(original.system);
        /** 将一只目标击杀，验证已死目标不重刷。 */
        const target = original.live.find(entry => entry.controller.unitType === 'elites');
        if (target) original.kill(target);
        /** 原局实际生成进度与存活状态。 */
        const saved = original.system.getBossSaveData();
        /** 重开后执行正式续局入口。 */
        const resumed = createSystem();
        await resumed.system.resumeFromSaveWave(wave, wave % 10 === 0, saved);
        assert.deepEqual(resumed.system._endlessAssessmentStates[0].waveRuntime.enemySpawnList
            .filter(entry => units[entry.enemyId].unitType === 'elites').map(entry => entry.enemyId), saved.endlessSchedule.assessments[0].eliteIds);
        assert.equal(resumed.live.length, saved.entries.length + saved.endlessWave.elites.length);
        await spawnCurrent(resumed.system);
        assert.equal(resumed.live.filter(entry => entry.controller.unitType === 'elites').length, saved.endlessWave.elites.length);
        assert.equal(resumed.live.filter(entry => entry.controller.unitType === 'boss').length, saved.entries.length);
        assert.equal(resumed.system.getSaveWaveProgress().wave, wave);
    }
});

test('无尽集群不警告，精英考核只警告一次，Boss波仅显示一次Boss警告', async () => {
    /** 保存原HUD边界，避免影响其他用例。 */
    const original = app.combatData.commonBattleHUD.showEnemyWaveWarning;
    try {
        for (const wave of [5, 9, 10, 15, 20, 25, 35, 45]) {
            /** 正式出生过程中的警告参数。 */
            const warnings = [];
            app.combatData.commonBattleHUD.showEnemyWaveWarning = (...args) => warnings.push(args);
            const { system } = createSystem(wave);
            system.showClusterWaveArrival = Spawn.prototype.showClusterWaveArrival;
            await spawnCurrent(system);
            assert.deepEqual(warnings, wave % 10 === 0 ? [[true]] : wave % 5 === 0 ? [[false, '精英怪物来袭']] : []);
        }
    } finally {
        app.combatData.commonBattleHUD.showEnemyWaveWarning = original;
    }
});

test('精英警告后跨帧存档，续局补生剩余精英时不重复警告', async () => {
    /** 第二十五波有三只精英，在第一只出生后立即保存。 */
    const original = createSystem(25);
    while (!original.live.some(runtime => runtime.controller.unitType === 'elites')) {
        assert.equal(await original.system.processSingleWave(original.system._endlessAssessmentStates[0]), true);
    }
    const saved = original.system.getBossSaveData();
    const resumed = createSystem();
    const previousWarning = app.combatData.commonBattleHUD.showEnemyWaveWarning;
    const warnings = [];
    app.combatData.commonBattleHUD.showEnemyWaveWarning = (...args) => warnings.push(args);
    try {
        await resumed.system.resumeFromSaveWave(25, false, saved);
        await spawnCurrent(resumed.system);
        assert.equal(resumed.live.filter(runtime => runtime.controller.unitType === 'elites').length, 3);
        assert.deepEqual(warnings, []);
    } finally {
        app.combatData.commonBattleHUD.showEnemyWaveWarning = previousWarning;
    }
});

test('无尽Boss波的方尖碑支援沿用当前强度，独立集群不影响考核人数和刷新阈值', async () => {
    /** Boss主波没有单独普通波模板，支援仍应能生成。 */
    const { system } = createSystem(20);
    system.spawnObeliskWolfClusters(2);
    /** 新追加的支线狼群。 */
    const support = system.activeWaveStateList.at(-1);
    assert.equal(support.waveRuntime.wave, -2);
    assert.equal(support.waveRuntime.baseMultiplier, system._endlessWaveState.waveRuntime.baseMultiplier);
    assert.equal(support.clusterPopulations.length, 0);
    const eliteCount = system._endlessWaveState.elitePopulation.remaining;
    await system.processSingleWave(support);
    assert.equal(system._endlessWaveState.elitePopulation.remaining, eliteCount);
    assert.notEqual(system._endlessWaveState.population.hasClusterRefreshReady, true);
    assert.ok(support.enemyStateList[0].spawnedCount > 0);
});

test('装备直接掉落概率乘0.8，宝箱装备降低20%且其他奖励不改变', () => {
    /** 正式奖励类使用完整当前配置。 */
    const { TreasureBoxRewardData } = load('assets/script/game/battle/systems/treasureBoxRewardData.ts');
    /** 无尽当前对标奖励档。 */
    const group = readConfig('globalDropData')[maps[25].dropGroupId];
    const data = new TreasureBoxRewardData(maps[25], readConfig('globalDropData'), readConfig('equipmentData'), () => {}, 0.8);
    assert.equal(data.rollMonsterEquipmentCount(true, () => group.bossEquipmentChance * 0.8 / 100 - 0.000001), 1);
    assert.equal(data.rollMonsterEquipmentCount(true, () => group.bossEquipmentChance * 0.8 / 100), 0);
    /** 装备奖励桶对应的随机位置。 */
    const index = group.rewardIds.indexOf(2), total = group.rewardWeights.reduce((sum, value) => sum + value, 0);
    const position = (group.rewardWeights.slice(0, index).reduce((sum, value) => sum + value, 0) + group.rewardWeights[index] / 2) / total;
    /** 第一次抽到装备，第二次恰好落在20%不掉落边界。 */
    const sequence = [position, 0.8];
    assert.deepEqual(data.rollReward(() => sequence.shift()), []);
    /** 原主线概率不额外消耗随机数或降低必掉概率。 */
    const normal = new TreasureBoxRewardData(maps[25], readConfig('globalDropData'), readConfig('equipmentData'), () => {});
    assert.equal(normal.rollMonsterEquipmentCount(true, () => group.bossEquipmentChance / 100 - 0.000001), 1);
});

test('放弃无尽结算全额拾取、背包及对标基础奖励1.25倍，重复通知不重复发奖', () => {
    /** 独立结算上下文，避免引擎窗口影响奖励账本。 */
    const reasons = new Set(), awarded = [], windows = [];
    const state = { combatData: { battleMode: 'endless', endlessRewardMapId: 25, settledMapGoldReward: 0,
        battlePauseSystem: { hasReason: reason => reasons.has(reason), pause: reason => reasons.add(reason) },
        settleBattleGoldGain: () => 77, settleBattleBackpack() { this.backpackSettled = true; },
        trySettleMapReward() { if (this.rewardSettled) return false; this.rewardSettled = true; return true; } },
        dataConfig: { getTable: readConfig }, userModel: { addGold: (amount, source) => awarded.push({ amount, source }) },
        itemRuntimeData: { getItemRuntime: () => ({ effectList: [{ effectKey: 'addGold', value: 1 }] }) },
        battleSaveSystem: { clearSave() {} }, audioMgr: { stopBgAudio() {}, stopLowHealthClip() {}, playVictoryClip() {} },
        uiMgr: { showUniqueWindow: event => windows.push(event) } };
    /** 执行真实失败确认和无尽结算方法。 */
    const View = extractClass('assets/script/game/gameView.ts', ['onGameFailureConfirmed', 'settleEndlessVictory', 'grantEndlessMapReward'],
        { app: state, BattleMode, BattlePauseReason: { VICTORY: 'victory' }, AppEventType: { GAME_VICTORY_TRANSITION_WINDOW: 'settle' } });
    const view = Object.assign(new View(), { cancelEvacuation() {}, invalidateBattleSettingRequest() {}, closeBattleSettingWindow() {}, reportCloudSaveAfterSettlement() {} });
    view.onGameFailureConfirmed();
    view.onGameFailureConfirmed();
    assert.deepEqual(awarded.map(entry => entry.amount), [77, Math.round(maps[25].rewardNum[0] * 1.25)]);
    assert.equal(state.combatData.backpackSettled, true);
    assert.deepEqual(windows, ['settle']);
});

test('入场首帧之前也能保存第一波，Boss入场跨帧表现期间快照计数一致', async () => {
    /** 尚未开始主波的正常入场阶段。 */
    const first = createSystem();
    assert.deepEqual(first.system.getBossSaveData().endlessWave, { eliteIds: [], spawnedCounts: [0], elites: [] });
    assert.deepEqual(first.system.getSaveWaveProgress(), { wave: 1, isBossWave: false });
    /** 首领入场时实际HUD可能触发跨帧暂停或切后台存档。 */
    const { system } = createSystem(10);
    const original = app.combatData.commonBattleHUD.showBossWaveIndicator;
    app.combatData.commonBattleHUD.showBossWaveIndicator = async () => {
        /** 表现内部取得的正式快照。 */
        const saved = system.getBossSaveData();
        assert.equal(saved.entries.length, 1);
        assert.equal(saved.endlessSchedule.assessments[0].spawnedCounts.at(-1), 1);
        assert.equal(saved.spawnCounts[0].count, 1);
    };
    try { await spawnCurrent(system); }
    finally { app.combatData.commonBattleHUD.showBossWaveIndicator = original; }
});

test('放弃复活和设置放弃都只进入无尽结算，不随后返回主页', async () => {
    /** 两个正式按钮入口的事件记录。 */
    const events = [];
    const state = { combatData: { isEndlessMode: true }, directPlayMgr: { isActive: false },
        notification: { emit: event => events.push(event) } };
    const AppEventType = { GAME_CONFIRM_FAILURE_EVENT: 'settle', GAME_INIT_GAME: 'home' };
    /** 放弃复活由真实按钮发出一次结算通知。 */
    const Over = extractClass('assets/script/game/window/overWindow.ts', ['onClickHome'], { app: state, AppEventType });
    const over = Object.assign(new Over(), { _isActionProcessing: false, setActionButtonInteractable() {}, closeSelf() {} });
    await over.onClickHome();
    await over.onClickHome();
    assert.deepEqual(events, ['settle']);
    /** 设置退出关闭弹窗后只发出结算通知。 */
    const Setting = extractClass('assets/script/game/window/settingWindow.ts', ['onClickHome'], { app: state, AppEventType });
    const setting = Object.assign(new Setting(), { closeWindow() {} });
    setting.onClickHome();
    assert.deepEqual(events, ['settle', 'settle']);
});

test('恢复首领收集阶段后，清完精英仍需等待剩余收集时间', async () => {
    /** 首领已经死亡，精英仍活着且奖励正在拾取。 */
    const original = createSystem(10);
    await spawnCurrent(original.system);
    original.kill(original.live.find(entry => entry.controller.unitType === 'boss'));
    original.system._isBossDeathSettlementActive = true;
    original.system._bossDeathSettlementRemainingTime = 3;
    /** 原局剩余拾取流程与考核分别保存。 */
    const saved = original.system.getBossSaveData();
    const resumed = createSystem();
    await resumed.system.resumeFromSaveWave(10, true, saved);
    assert.equal(resumed.system._isBossDeathSettlementActive, true);
    assert.equal(resumed.system._bossDeathSettlementRemainingTime, 3);
    assert.equal(resumed.live.filter(entry => entry.controller.unitType === 'boss').length, 0);
    for (const runtime of [...resumed.live]) resumed.kill(runtime);
    resumed.system.activateReadyWaveList();
    assert.equal(app.combatData.currentBattleWave, 10);
    /** 已恢复的收集阶段结束时重新检查考核，无需额外死亡事件。 */
    const Flow = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', ['finishBossDeathSettlementWait'], { app, BattleMode });
    resumed.system.finishBossDeathSettlementWait = Flow.prototype.finishBossDeathSettlementWait;
    resumed.system._bossDeathSettlementVersion = 1;
    resumed.system._bossDeathSettlementRemainingTime = 0;
    resumed.system.finishBossDeathSettlementWait(1);
    resumed.system.activateReadyWaveList();
    assert.equal(app.combatData.currentBattleWave, 11);
    assert.equal(resumed.system._isBossDeathSettlementActive, false);
});

test('首波45秒到期取消人口阻塞遗留散怪，不补刷到集群阶段', async () => {
    /** 开场只出生一只，模拟人口上限长期阻塞。 */
    const { system } = createSystem();
    system.activateReadyWaveList();
    await system.processSingleWave(system._endlessWaveState);
    system.elapsedBattleTime = 45;
    await system.processSingleWave(system._endlessWaveState);
    assert.equal(system.isWaveFinished(system._endlessWaveState), true);
    assert.equal(system._endlessWaveState.population.remaining, 1);
    system.activateReadyWaveList();
    assert.equal(app.combatData.currentBattleWave, 2);
});

test('独立考核存档拒绝重复精英及首领生成数量矛盾', async () => {
    /** 执行正式外部存档校验。 */
    const Validator = extractClass('assets/script/game/globalSystem/battleSaveSystem.ts',
        ['validateEndlessIndependentSchedule', 'validateEnemyState'], { validateEnemySpawnScaling, endlessModeRules: rules });
    const validator = new Validator();
    /** 当前五波考核的真实快照。 */
    const elite = createSystem(5);
    await spawnCurrent(elite.system);
    const snapshot = { bosses: elite.system.getBossSaveData() };
    const wave = elite.data.getCurrentStageRuntime().waveList[0];
    validator.validateEndlessIndependentSchedule(snapshot, wave, elite.data, units);
    snapshot.bosses.endlessWave.elites.push({ ...snapshot.bosses.endlessWave.elites[0] });
    assert.throws(() => validator.validateEndlessIndependentSchedule(snapshot, wave, elite.data, units), /存活目标来源/);
    /** 首领生成记录必须与独立考核一致。 */
    const boss = createSystem(10);
    await spawnCurrent(boss.system);
    const bossSnapshot = { bosses: boss.system.getBossSaveData() };
    bossSnapshot.bosses.spawnCounts[0].count = 0;
    assert.throws(() => validator.validateEndlessIndependentSchedule(bossSnapshot,
        boss.data.getCurrentStageRuntime().waveList[0], boss.data, units), /进度不一致/);
});


test('波数先到和时间先到都只触发一次，同波精英清完但首领存活仍不能通过', async () => {
    /** 波次提前到达第五波，之后到一百五十秒不重刷。 */
    const early = createSystem(5);
    early.system.elapsedBattleTime = 150;
    early.system.activateReadyWaveList();
    assert.deepEqual(early.system._endlessAssessmentStates.map(state => state.waveRuntime.wave), [5]);
    /** 时间先触发考核，后续正常到达同波也不重刷。 */
    const { system, live, kill } = createSystem(3);
    system.elapsedBattleTime = 300;
    system.activateReadyWaveList();
    system.startEndlessNormalWave(10);
    system.activateEndlessAssessments();
    assert.deepEqual(system._endlessAssessmentStates.map(state => state.waveRuntime.wave), [5, 10]);
    await spawnCurrent(system);
    for (const entry of [...live]) if (entry.controller.unitType === 'elites') kill(entry);
    system.activateReadyWaveList();
    assert.equal(system._endlessCompletedBossWave, 0);
    assert.equal(app.combatData.currentBattleWave, 10);
    kill(live.find(entry => entry.controller.unitType === 'boss'));
    system.activateReadyWaveList();
    assert.equal(app.combatData.currentBattleWave, 11);
});

test('定时跨波考核保存有效时间、存活快照及生成进度，读档不重抽和重刷', async () => {
    /** 第三波未刷完，已到第三百秒。 */
    const original = createSystem(3);
    original.system.elapsedBattleTime = 300;
    original.system.activateReadyWaveList();
    for (const state of original.system._endlessAssessmentStates) {
        while (!original.system.isWaveFinished(state)) await original.system.processSingleWave(state);
    }
    /** 已死亡的第五波精英保留生成数量，避免读档重刷。 */
    original.kill(original.live.find(entry => entry.controller.unitData.battleSpawnWave === 5));
    const saved = original.system.getBossSaveData();
    /** 正式校验接受普通波落后于考核的快照。 */
    const Validator = extractClass('assets/script/game/globalSystem/battleSaveSystem.ts',
        ['validateEndlessIndependentSchedule', 'validateEnemyState'], { validateEnemySpawnScaling, endlessModeRules: rules });
    new Validator().validateEndlessIndependentSchedule({ bosses: saved }, original.data.getCurrentStageRuntime().waveList[0], original.data, units);
    /** 恢复后时钟与完整名单保持原值。 */
    const resumed = createSystem();
    await resumed.system.resumeFromSaveWave(3, false, saved);
    assert.equal(resumed.system.elapsedBattleTime, 300);
    assert.equal(resumed.live.length, 2);
    assert.deepEqual(resumed.system.getBossSaveData().endlessSchedule, saved.endlessSchedule);
    resumed.system.activateReadyWaveList();
    assert.equal(resumed.system._endlessLastAssessmentWave, 10);
    assert.equal(resumed.live.length, 2);
    for (const entry of [...resumed.live]) resumed.kill(entry);
    resumed.system.activateReadyWaveList();
    assert.equal(app.combatData.currentBattleWave, 11);
});

test('多轮考核同时存在时后续首领先死不能越过尚未完成的前置阶段', async () => {
    /** 第六百秒已触发第五、十、十五、二十波考核。 */
    const { system, live, kill } = createSystem(3);
    system.elapsedBattleTime = 600;
    system.activateReadyWaveList();
    for (const state of system._endlessAssessmentStates) {
        while (!system.isWaveFinished(state)) await system.processSingleWave(state);
    }
    /** 只留下第十波首领，后续二十波首领与所有精英已经死亡。 */
    for (const entry of [...live]) if (entry.controller.unitData.battleSpawnWave !== 10
        || entry.controller.unitType !== 'boss') kill(entry);
    system.activateReadyWaveList();
    assert.equal(app.combatData.currentBattleWave, 3);
    assert.equal(system._endlessCompletedBossWave, 0);
    kill(live[0]);
    system.activateReadyWaveList();
    assert.equal(app.combatData.currentBattleWave, 21);
    assert.equal(system._endlessCompletedBossWave, 20);
    assert.equal(system._endlessCompletedWave, 20);
});

test('旧版混合波存档迁移独立考核，精英与首领保留原血量位置且不重复生成', async () => {
    /** 使用正式完整模板模拟旧版第十波的实际出生。 */
    const original = createSystem();
    original.system.setEndlessWave(10);
    const runtime = original.data.prepareEndlessWave(10);
    const state = original.system.buildActiveWaveState(runtime);
    original.system._endlessWaveState = state;
    original.system._endlessAssessmentStates = [state];
    await spawnCurrent(original.system);
    /** 删除新调度字段，进入正式旧版迁移路径。 */
    const saved = original.system.getBossSaveData();
    delete saved.endlessSchedule;
    const resumed = createSystem();
    await resumed.system.resumeFromSaveWave(10, true, saved);
    assert.equal(resumed.live.length, 2);
    assert.equal(resumed.system._endlessAssessmentStates[0].elitePopulation.remaining, 1);
    assert.deepEqual(resumed.system._endlessAssessmentStates[0].enemyStateList.map(entry => entry.spawnedCount), [1, 1]);
    assert.equal(resumed.live.find(entry => entry.controller.unitType === 'boss').controller.unitData.battleSpawnEntryIndex, 1);
    await spawnCurrent(resumed.system);
    assert.equal(resumed.live.filter(entry => entry.controller.unitType === 'boss').length, 1);
    assert.equal(resumed.live.filter(entry => entry.controller.unitType === 'elites').length, 1);
});

test('完成阶段的旧普通怪在视野外每秒最多回收八只，视野内和新怪以及考核目标保留', () => {
    /** 使用正式回收方法，只隔离节点位置读取。 */
    const { system, live, kill } = createSystem(11);
    app.combatData.heroData = { node: { worldPosition: { x: 0, y: 0 } } };
    app.combatData.unitRegistrySystem.getUnitWorldPositionByNode = (node, result) => Object.assign(result, node.worldPosition);
    Object.assign(system, { _enemyRecycleInterval: 1, _enemyRecycleOutsidePadding: 1000,
        heroWorldPosition: {}, spawnWorldPosition: {}, getCameraVisibleHalfLongSide: () => 500 });
    /** 创建有明确来源波号和坐标的单位。 */
    function add(type, wave, x) {
        /** 每只单位回收时释放自己的登记。 */
        const entry = { node: { worldPosition: { x, y: 0 } }, controller: { unitType: type,
            unitData: { unitType: type, battleSpawnWave: wave }, recycle: () => kill(entry) } };
        live.push(entry);
        return entry;
    }
    for (let index = 0; index < 12; index++) add('enemy', 3, 800);
    /** 三类不应因完成第十波而回收的单位。 */
    const visible = add('enemy', 3, 400);
    const fresh = add('enemy', 11, 800);
    const elite = add('elites', 10, 5000);
    const boss = add('boss', 10, 5000);
    system.recycleDistantEnemies(0.9);
    assert.equal(live.length, 16);
    system.recycleDistantEnemies(0.1);
    assert.equal(live.length, 8);
    system.recycleDistantEnemies(1);
    assert.equal(live.length, 4);
    assert.deepEqual(live, [visible, fresh, elite, boss]);
});


test('第十波首领或精英未清完时反复超时也不进入十一波，清完后才放行', async () => {
    for (const remainingType of ['boss', 'elites', 'both']) {
        /** 三种未通过情况：只剩首领、只剩精英、两者均存活。 */
        const { system, live, kill } = createSystem(10);
        await spawnCurrent(system);
        for (const entry of [...live]) {
            if (entry.controller.unitType !== 'enemy' && remainingType !== 'both'
                && entry.controller.unitType !== remainingType) kill(entry);
        }
        for (const seconds of [30, 60, 90]) {
            system.elapsedBattleTime = seconds;
            system.activateReadyWaveList();
            assert.equal(app.combatData.currentBattleWave, 10, remainingType + '存活时不能超时推进');
            await spawnCurrent(system);
        }
        assert.equal(system._endlessAssessmentStates.length, 1);
        for (const entry of [...live]) if (entry.controller.unitType !== 'enemy') kill(entry);
        system.activateReadyWaveList();
        assert.equal(app.combatData.currentBattleWave, 11);
        assert.equal(system._endlessCompletedBossWave, 10);
    }
});
