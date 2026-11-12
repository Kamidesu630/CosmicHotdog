/** 首领战程序刷怪回归，执行正式源码方法并使用本地关卡配置。 */
const { test } = require('node:test');
/** 测试断言。 */
const assert = require('node:assert/strict');
/** 冻结上一版配置，专门覆盖旧表30秒支援和第一关精英通关兼容。 */
const fs = require('node:fs');
/** 正式方法提取和配置读取。 */
const { extractClass, readConfig, load } = require('./phase0TestHelpers.cjs');
/** 无引擎依赖的半场倍率与生态计算。 */
const balance = load('assets/script/game/battle/systems/spawn/enemyStageBalance.ts');
const ecology = load('assets/script/game/battle/systems/spawn/monsterEcology.ts');
/** 测试只区分模式，不依赖引擎模块初始化。 */
const BattleMode = { NORMAL: 'normal', ENDLESS: 'endless' };
/** 结算事件使用固定测试值，保留实际派发路径。 */
const AppEventType = { GAME_VICTORY_EVENT: 'victory' };
/** 缓存正式表，避免遍历关卡时重复读取大表。 */
const tables = new Map();
/** 模拟战斗入口，只替换表现和平台服务。 */
const app = {
    dataConfig: { getTable(name) {
        if (!tables.has(name)) tables.set(name, name === 'mapData' || /^spawnWaveData[1-9]\d*$/.test(name)
            ? JSON.parse(fs.readFileSync(`outputs/wave-sequence-20261106/backup/runtime/${name}.json`, 'utf8')) : readConfig(name));
        return tables.get(name);
    } },
    combatData: { battleMode: BattleMode.NORMAL, mapId: 2, isEnemyRetreating: false,
        commonBattleHUD: { showEnemyWaveWarning() {}, async showBossWaveIndicator() {}, async startBossBattle() {} } },
    battleSaveSystem: { saveCurrentBattle() {} },
};
/** 正式关卡构建方法，包含生态预算、补充首领和预热统计。 */
const SpawnData = extractClass('assets/script/game/battle/systems/spawn/enemySpawnData.ts', [
    'initUI', 'addListener', 'buildSpawnRuntime', 'applyPhaseBudget', 'buildWaveRuntime', 'applyMonsterEcology',
    'buildStageWarmupSummary', 'sortWaveRuntime', 'sortEndlessWaveRuntime', 'sortNumber',
    'parseRequiredIntegerArray', 'parseRequiredNumber', 'parseOptionalPositiveNumber',
    'assertSameArrayLength', 'parseRequiredPositiveNumber', 'getCurrentStageRuntime',
], { app, BattleMode, ...balance, ...ecology });
/** 正式刷怪调度方法，出生表现通过实例上的明确桩替换。 */
const SpawnSystem = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', [
    'initBossSupportWaves', 'updateBossSupportWaves', 'buildActiveWaveState', 'buildNextSpawnTime',
    'isWaveFinished', 'processSingleWave', 'processActiveWaveList', 'tryBlockByBossWave', 'getSaveWaveProgress',
    'resumeFromSaveWave', 'resetWaveState', 'validateSaveWave', 'checkVictoryCondition', 'getBossSaveData', 'getEnemySaveState',
], { buildClusterWaveEntries: require('./phase0TestHelpers.cjs').load('assets/script/game/battle/systems/spawn/monsterEcology.ts').buildClusterWaveEntries, app, BattleMode, AppEventType, BattleUnitType: { ENEMY: 'enemy' } });

/** 按正式配置创建关卡。 */
function stage(mapId, mode = BattleMode.NORMAL) {
    /** 实际配置构建器。 */
    const data = new SpawnData();
    /** 旧波次夹具补入新增战力字段，其他历史波次数据保持原样。 */
    app.dataConfig.getTable('mapData')[mapId].recommendedPower = readConfig('mapData')[mapId].recommendedPower;
    data.initUI(mapId, mode);
    return data.getCurrentStageRuntime();
}

/** 建立旧表兼容的首领战环境，新45秒计划由clusterCadence测试覆盖。 */
function system(runtime, elapsed = 0) {
    runtime = { ...runtime, clusterInterval: undefined, clusterStartTime: undefined };
    /** 使用正式方法的调度器实例。 */
    const spawn = new SpawnSystem();
    app.combatData.mapId = runtime.mapId;
    app.combatData.battleMode = BattleMode.NORMAL;
    app.combatData.isEnemyRetreating = false;
    app.combatData.commonBattleHUD = { showEnemyWaveWarning() {}, async showBossWaveIndicator() {}, async startBossBattle() {} };
    Object.assign(spawn, {
        currentStageRuntime: runtime, _unitAllData: app.dataConfig.getTable('unitData'), _finalEliteSpawned: false,
        _bossSpawnCountMap: new Map(), elapsedBattleTime: runtime.plannedDuration,
        _bossSupportElapsed: elapsed, _bossSupportClusterInterval: 30,
        _bossSupportNormalWave: null, _bossSupportClusterWave: null, _bossSupportSourceWave: null,
        activeWaveStateList: [], nextWaveIndex: 0, isReady: true,
        _isEnemyTargetRangeActive: false, _isWaveSpawnPausedByGm: false, _isBossWaveBlocked: false,
        buildClusterWaveSpawnAreas: () => [{}], hasReachedEnemyMaxCount: () => false,
        waitUntilGameResumed: async () => {}, findSpawnWorldPosition: () => ({}),
        spawnEnemy: async () => ({}), showClusterWaveArrival: () => {},
    });
    return spawn;
}

test('所有第二关以后的关卡都有首领、普通怪和集群模板，首领进入预热列表', () => {
    /** 正式地图配置。 */
    const maps = app.dataConfig.getTable('mapData');
    for (const key of Object.keys(maps)) {
        if (Number(key) <= 1) continue;
        /** 当前关卡的正式运行时。 */
        const runtime = stage(Number(key));
        assert.ok(runtime.waveList.some(wave => wave.bossWave), key);
        assert.ok(runtime.warmupSummary.enemyIdList.some(id => app.dataConfig.getTable('unitData')[id].unitType === 'boss'), key);
        /** 模板必须来自普通怪，不包含支线精英或首领。 */
        const spawn = system(runtime);
        spawn.initBossSupportWaves();
        for (const wave of [spawn._bossSupportNormalWave, spawn._bossSupportClusterWave]) {
            assert.ok(wave.enemySpawnList.every(entry => spawn._unitAllData[entry.enemyId].unitType === 'enemy'), key);
        }
    }
});

test('第一关和教程不补首领，保留原有配置波次数量', () => {
    for (const mapId of [0, 1]) {
        /** 原始关卡波次。 */
        const rows = app.dataConfig.getTable(app.dataConfig.getTable('mapData')[mapId].spawnWave);
        assert.equal(stage(mapId).waveList.length, Object.keys(rows).length);
    }
});

test('首领出场后替换旧波次，普通怪持续刷新，满三十秒才追加集群', () => {
    /** 含有旧待刷波次的调度器。 */
    const spawn = system(stage(2));
    spawn.activeWaveStateList = [{ oldWave: true }];
    spawn.initBossSupportWaves();
    assert.equal(spawn.activeWaveStateList.length, 1);
    assert.equal(spawn.isWaveFinished(spawn.activeWaveStateList[0]), false);
    spawn.updateBossSupportWaves(29);
    assert.equal(spawn.activeWaveStateList.length, 1);
    spawn.updateBossSupportWaves(1);
    assert.equal(spawn.activeWaveStateList.length, 2);
    assert.equal(spawn.activeWaveStateList[1].isBossSupportCluster, true);
});

test('满人口和未刷完的集群不会积攒下一批，恢复空位后不会立即补爆', () => {
    /** 满人口下继续计时的调度器。 */
    const spawn = system(stage(2));
    spawn.initBossSupportWaves();
    spawn.hasReachedEnemyMaxCount = () => true;
    spawn.updateBossSupportWaves(120);
    assert.equal(spawn.activeWaveStateList.length, 1);
    spawn.hasReachedEnemyMaxCount = () => false;
    spawn.updateBossSupportWaves(1);
    assert.equal(spawn.activeWaveStateList.length, 1);
    spawn.updateBossSupportWaves(29);
    assert.equal(spawn.activeWaveStateList.length, 2);
    spawn.updateBossSupportWaves(60);
    assert.equal(spawn.activeWaveStateList.length, 2);
});

test('普通怪人口阻塞后按实际生成时间重新排期，首领死亡退散期间不再生成', async () => {
    /** 当前首领战。 */
    const spawn = system(stage(2));
    spawn.initBossSupportWaves();
    /** 持续普通怪状态。 */
    const state = spawn.activeWaveStateList[0];
    spawn.elapsedBattleTime += 100;
    assert.equal(await spawn.processSingleWave(state), true);
    assert.equal(state.enemyStateList[0].nextSpawnTime,
        spawn.elapsedBattleTime + state.enemyStateList[0].enemySpawnRuntime.spawnInterval);
    app.combatData.isEnemyRetreating = true;
    spawn.elapsedBattleTime += 100;
    assert.equal(await spawn.processSingleWave(state), false);
});

test('续局恢复集群周期，同时存档仍指向原首领波次', () => {
    /** 恢复到首领战第四十五秒。 */
    const spawn = system(stage(2), 45);
    spawn._bossSupportSourceWave = spawn.currentStageRuntime.waveList.find(wave => wave.bossWave);
    spawn.initBossSupportWaves();
    assert.equal(spawn.getSaveWaveProgress().wave, spawn._bossSupportSourceWave.wave);
    spawn.updateBossSupportWaves(14);
    assert.equal(spawn.activeWaveStateList.length, 1);
    spawn.updateBossSupportWaves(1);
    assert.equal(spawn.activeWaveStateList.length, 2);
});

test('首领生成完成后安全替换活动列表，普通关卡首领不会阻塞程序刷怪', async () => {
    /** 尚未出场首领的关卡。 */
    const spawn = system(stage(2), -1);
    /** 当前生成的首领波次。 */
    const bossWave = spawn.currentStageRuntime.waveList.find(wave => wave.bossWave);
    spawn.activeWaveStateList = [spawn.buildActiveWaveState(bossWave)];
    await spawn.processActiveWaveList();
    assert.equal(spawn._bossSupportElapsed, 0);
    assert.equal(spawn._isBossWaveBlocked, false);
    assert.equal(spawn.activeWaveStateList.length, 1);
    assert.equal(spawn.activeWaveStateList[0].isBossSupportNormal, true);
});

test('完整续局入口恢复首领与集群周期，不重新生成配表首领或恢复旧普通波', async () => {
    /** 首领战存档恢复环境。 */
    const spawn = system(stage(2));
    /** 存档来源首领波次。 */
    const wave = spawn.currentStageRuntime.waveList.find(row => row.bossWave);
    /** 实际恢复的首领数量。 */
    let restored = 0;
    spawn.resetBossDeathSettlementState = () => {};
    spawn.restoreSavedEnemy = async () => { restored++; return {}; };
    await spawn.resumeFromSaveWave(wave.wave, true, {
        supportElapsedSeconds: 45,
        spawnCounts: [{ wave: wave.wave, entryIndex: 0, count: 1 }],
        entries: [{ wave: wave.wave, hatred: true }],
    });
    assert.equal(restored, 1);
    assert.equal(spawn._bossSupportElapsed, 45);
    assert.equal(spawn._bossSupportNextClusterTime, 60);
    assert.equal(spawn.activeWaveStateList.length, 1);
    assert.equal(spawn.activeWaveStateList[0].isBossSupportNormal, true);
    assert.equal(spawn.getSaveWaveProgress().wave, wave.wave);
});

test('所有关卡不再消耗倒计时，也不会触发日出胜利或狂暴', () => {
    /** 执行真实计时入口，表现调用使用明确桩。 */
    const Timer = extractClass('assets/script/game/battle/ui/battleCommon/timerPanel.ts', ['tick'], { app, BattleMode });
    /** 日出触发次数。 */
    let sunrises = 0;
    /** 狼群狂暴触发次数。 */
    let rampages = 0;
    /** 受控的计时面板。 */
    const timer = new Timer();
    Object.assign(timer, { _recordedBattleElapsedSecond: 0, _isDaytime: false,
        refreshWarningTimeText() {}, hideWarningCountDown() {},
        startSunriseVictory() { sunrises++; }, startEnemyRampage() { rampages++; } });
    app.commonModel = { gameStatus: true };
    Object.assign(app.combatData, { mapId: 2, battleMode: BattleMode.NORMAL,
        battleTimeSystem: { elapsedSeconds: 0, deltaSeconds: 2 }, battleRemainTime: 1,
        isSunriseVictoryPending: false, isEnemyRampage: false });
    timer.tick();
    timer.tick();
    assert.equal(app.combatData.battleRemainTime, 1);
    assert.equal(sunrises, 0);
    assert.equal(rampages, 0);
    app.combatData.mapId = 1;
    app.combatData.battleRemainTime = 1;
    timer.tick();
    assert.equal(sunrises, 0);
});

test('首领死亡恰好发生在异步取池期间，未完成的援军被回收', async () => {
    /** 当前首领战。 */
    const spawn = system(stage(2));
    spawn.initBossSupportWaves();
    /** 异步取得的援军回收次数。 */
    let recycled = 0;
    app.combatData.unitRegistrySystem = { getUnitByNode: () => ({ controller: { recycle() { recycled++; } } }) };
    spawn.spawnEnemy = async () => { app.combatData.isEnemyRetreating = true; return {}; };
    assert.equal(await spawn.processSingleWave(spawn.activeWaveStateList[0]), false);
    assert.equal(recycled, 1);
});

test('击杀首领完成主线并停止攻击，掉落结算就绪后只触发一次胜利', () => {
    /** 真实主线任务完成与敌人退散方法。 */
    const Quest = extractClass('assets/script/game/battle/ui/battleCommon/battleQuestPanel.ts', [
        'recordBossKilled', 'completeMainQuest', 'isMainQuestCompleted', 'isNightBossQuestCompleted',
    ], { app, BattleMode, GameOverReason: { NONE: '' }, BattleUnitType: { ENEMY: 'enemy' } });
    /** 本局主线任务。 */
    const quest = new Quest();
    /** 敌人进入退散的次数。 */
    let fled = 0;
    /** 胜利事件次数。 */
    let victories = 0;
    /** 当前首领战。 */
    const spawn = system(stage(2));
    Object.assign(quest, { _mainQuest: app.dataConfig.getTable('questData')['1001'],
        _isMainQuestCompleted: false, _isNightBossQuestCompleted: false,
        _mainItem: { refreshProgress() {} } });
    Object.assign(app.combatData, { commonBattleHUD: quest, gameOverReason: '', isTargetRangeActive: false,
        unitRegistrySystem: { getUnitsByType: () => [{ controller: { fleeFromHero() { fled++; } } }] } });
    app.notification = { emit(event) { assert.equal(event, AppEventType.GAME_VICTORY_EVENT); victories++; } };
    quest.recordBossKilled();
    assert.equal(quest.isMainQuestCompleted, true);
    assert.equal(app.combatData.isEnemyRetreating, true);
    assert.equal(fled, 1);
    Object.assign(spawn, { _hasTriggeredVictory: false, _isBossDeathSettlementActive: false,
        _isBossDeathSettlementReady: false });
    spawn.checkVictoryCondition();
    assert.equal(victories, 0);
    spawn._isBossDeathSettlementReady = true;
    spawn.checkVictoryCondition();
    spawn.checkVictoryCondition();
    assert.equal(victories, 1);
});

test('第一关只标记最后一个配表精英，其他普通怪和支线精英不会成为胜利目标', async () => {
    /** 第一关真实运行时及生成器。 */
    const runtime = stage(1);
    const spawn = system(runtime, -1);
    /** 最后精英来源波次。 */
    const targetWave = runtime.waveMap.get(runtime.finalEliteTarget.wave);
    assert.equal(targetWave.startTime, 180);
    /** 首次生成时传入的实际目标标记。 */
    const generated = [];
    spawn.spawnEnemy = async (id, position, multiplier, hatred, override) => { generated.push({ id, override }); return {}; };
    await spawn.processSingleWave(spawn.buildActiveWaveState(targetWave));
    assert.equal(generated[0].override.isStageVictoryElite, true);
    assert.equal(generated[0].override.battleSpawnWave, targetWave.wave);
    assert.equal(spawn._finalEliteSpawned, true);
    /** 第一个普通怪波次不携带精英胜利标记。 */
    const normal = runtime.waveList.find(wave => !wave.isClusterWave
        && wave.enemySpawnList.every(entry => spawn._unitAllData[entry.enemyId].unitType === 'enemy'));
    await spawn.processSingleWave(spawn.buildActiveWaveState(normal));
    assert.equal(generated[1].override.isStageVictoryElite, undefined);
});

test('第一关通关精英跨后续普通波独立保存，续局恢复一次且不重新生成', async () => {
    /** 第一关实际状态。 */
    const runtime = stage(1);
    const spawn = system(runtime, -1);
    /** 第一关精英来源。 */
    const target = runtime.finalEliteTarget;
    const targetWave = runtime.waveMap.get(target.wave);
    /** 已生成、仍存活的精英控制器。 */
    const controller = { node: { worldPosition: { x: 10, y: 20, z: 0 } },
        unitData: { unitType: 'elites', battleEnemyId: targetWave.enemySpawnList[target.entryIndex].enemyId,
            isStageVictoryElite: true, battleSpawnWave: target.wave, battleSpawnEntryIndex: target.entryIndex },
        unitStats: { currentHp: 123 }, originalBaseMultiplier: 1, getSaveHatred: () => true };
    app.combatData.unitRegistrySystem = { getUnitsByType: () => [{ controller }] };
    /** 保存在精英生成后的下一个普通波。 */
    const saved = spawn.getBossSaveData();
    assert.equal(saved.finalEliteSpawned, true);
    assert.equal(saved.finalElite.hp, 123);
    assert.equal(saved.entries.length, 0);
    /** 续局实际恢复的精英。 */
    const restored = [];
    spawn.resetBossDeathSettlementState = () => {};
    spawn.restoreSavedEnemy = async entry => { restored.push(entry); return {}; };
    await spawn.resumeFromSaveWave(runtime.waveList.at(-1).wave, false, saved);
    assert.equal(restored.length, 1);
    assert.equal(restored[0].hp, 123);
    assert.equal(spawn._finalEliteSpawned, true);
    /** 即使重开目标波次，也不会重复生成已保存的精英。 */
    assert.equal(spawn.buildActiveWaveState(targetWave).enemyStateList[target.entryIndex].spawnedCount,
        targetWave.enemySpawnList[target.entryIndex].count);
});

test('初始化隐藏battleTime和所有时间预警，累计计时仍记录任务且暂停时冻结', () => {
    /** 正式初始化及累计计时方法。 */
    const Timer = extractClass('assets/script/game/battle/ui/battleCommon/timerPanel.ts', [
        'init', 'tick', 'recordBattleElapsedSecond',
    ], { app, BattleMode, GameOverReason: { NONE: '' } });
    /** 原界面中的三个时间节点。 */
    const roots = [{ active: true }, { active: true }, { active: true }];
    /** 实际计时面板。 */
    const timer = Object.assign(new Timer(), { _timerRoot: roots[0], _warningRoot: roots[1], _warningAnimationNode: roots[2],
        readMapClearTime: () => 240 });
    /** 已上报的生存时间。 */
    const recorded = [];
    app.taskSystem = { recordSurviveTimeByCurrentMap: second => recorded.push(second) };
    app.combatData.battleMode = BattleMode.NORMAL;
    app.combatData.battleTimeSystem = { elapsedSeconds: 1000 };
    app.commonModel = { gameStatus: true };
    timer.init();
    timer.tick();
    timer.tick();
    assert.deepEqual(roots.map(root => root.active), [false, false, false]);
    assert.deepEqual(recorded, [1000]);
    assert.equal(app.combatData.isEnemyRampage, false);
    assert.equal(app.combatData.isSunriseVictoryPending, false);
    app.commonModel.gameStatus = false;
    app.combatData.battleTimeSystem.elapsedSeconds = 1001;
    timer.tick();
    assert.deepEqual(recorded, [1000]);
});

test('目标精英通过真实死亡入口进入胜利拾取结算，普通精英不触发', () => {
    /** 正式敌人死亡方法，保留事件与掉落的调用顺序。 */
    const Stats = extractClass('assets/script/game/entity/unit/unitStats.ts', ['onCurrentHealthZero'], {
        app, AppEventType: { ENEMY_DEAD_EVENT: 'dead', BOSS_DEAD_EVENT: 'settlement' },
    });
    for (const isTarget of [false, true]) {
        /** 本次死亡的实际事件记录。 */
        const emitted = [];
        app.notification = { emit: (...args) => emitted.push(args) };
        Object.assign(app.combatData, {
            heroData: { stats: { equipmentSetEffects: { onEnemyDeath() {} } } },
            battleEffectSystem: { clearEffectsByUnitNode() {} },
            unitRegistrySystem: { unregisterUnitByNode() {} },
        });
        /** 当前被击杀的精英。 */
        const stats = Object.assign(new Stats(), { _isDead: false, _lastDamageCasterNode: null, node: {},
            unitController: { campId: 2, unitData: { isStageVictoryElite: isTarget }, recycleRampageEffect() {}, die() {} },
            recycleHpUi() {}, isBossUnit: () => false, cancelActiveEnemySkills() {}, spawnDeathDrops: () => 3 });
        stats.onCurrentHealthZero();
        assert.equal(emitted.length, isTarget ? 2 : 1);
        if (isTarget) assert.deepEqual(emitted[1], ['settlement', 3, true]);
        stats.onCurrentHealthZero();
        assert.equal(emitted.length, isTarget ? 2 : 1);
    }
});

test('第一关旧存档没有独立目标字段时，后续普通波续局仍能补回通关精英', async () => {
    /** 目标精英生成之后的旧存档。 */
    const runtime = stage(1);
    const spawn = system(runtime, -1);
    spawn.resetBossDeathSettlementState = () => {};
    await spawn.resumeFromSaveWave(runtime.waveList.at(-1).wave, false);
    assert.ok(spawn.activeWaveStateList.some(state => state.waveRuntime.wave === runtime.finalEliteTarget.wave));
});
