/** 正式测试入口、配置与源码隔离加载器。 */
const test = require('node:test'), assert = require('node:assert/strict');
const { stage, table } = require('./balanceV2.cjs');
const { extractClass } = require('./phase0TestHelpers.cjs');
/** 仅隔离引擎表现、平台存档和对象池；核心调度直接执行正式方法。 */
const app = { dataConfig: { getTable: table }, battleSaveSystem: { saveCurrentBattle() {} },
    combatData: { battleMode: 'normal', mapId: 1, isBossWaveReached: false, isEnemyRetreating: false,
        commonBattleHUD: { showEnemyWaveWarning() {}, async showBossWaveIndicator() {}, async startBossBattle() {}, async triggerFirstStageSkeletonQuest() {} } } };
const Spawn = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', [
    'activateReadyWaveList', 'activateRemainingWaveList', 'isRemainingWaveReady', 'buildSequenceWaveState',
    'buildActiveWaveState', 'buildNextSpawnTime', 'tryBlockByBossWave', 'processSingleWave',
    'getSaveWaveProgress', 'getBossSaveData', 'resumeFromSaveWave', 'resetWaveState', 'validateSaveWave',
    'updateEarlySpiderWave', 'isWaveFinished', 'showClusterWaveArrival',
    'tryActivateDaytimeBossAfterMainWaves', 'triggerFirstStageSkeletonQuest',
], { buildClusterWaveEntries: require('./phase0TestHelpers.cjs').load('assets/script/game/battle/systems/spawn/monsterEcology.ts').buildClusterWaveEntries, app, BattleMode: { NORMAL: 'normal', ENDLESS: 'endless' }, BattleUnitType: { ENEMY: 'enemy' } });
/** 创建一个可直接推进战斗时钟的调度器。 */
function system(id) {
    const spawn = Object.assign(new Spawn(), { currentStageRuntime: stage(id), _unitAllData: table('unitData'),
        elapsedBattleTime: 0, nextWaveIndex: 0, activeWaveStateList: [], _remainingWaveState: null, _sequenceBossWave: null,
        _earlySpiderWave: null, _nextEarlySpiderTime: 0,
        _eliteWaveMinInterval: 45,
        _mainWavePopulations: [], _hasForcedDaytimeBossBattle: false,
        _bossSupportSourceWave: null, _bossSupportElapsed: -1, _bossSupportClusterInterval: 30,
        _bossSpawnCountMap: new Map(), _finalEliteSpawned: false, _isBossWaveBlocked: false,
        isReady: true, isFinished: false, buildClusterWaveSpawnAreas: count => Array.from({ length: count }, () => ({})),
        hasReachedEnemyMaxCount: () => false,
        resetBossDeathSettlementState() {}, restoreSavedEnemy: async () => ({}) });
    app.combatData.mapId = id; app.combatData.isBossWaveReached = false; app.combatData.isEnemyRetreating = false;
    app.combatData.unitRegistrySystem = { getUnitsByType: () => [] };
    spawn.resetWaveState();
    return spawn;
}

/** 使用真实精英波状态，替换资源池与坐标边界。 */
function eliteSystem() {
    /** 第20关包含四批连续主表精英。 */
    const spawn = system(20);
    spawn.waitUntilGameResumed = async () => {};
    spawn.findSpawnWorldPosition = () => ({});
    spawn.spawnEnemy = async () => ({});
    spawn.showClusterWaveArrival = () => {};
    spawn.tryBlockByBossWave = async () => {};
    /** 依次到达的主表精英，尚未生成也保留清场名额。 */
    const elites = spawn.currentStageRuntime.waveList.filter(wave => wave.enemySpawnList.every(entry => table('unitData')[entry.enemyId].unitType === 'elites'))
        .map(wave => spawn.buildActiveWaveState(wave));
    spawn.activeWaveStateList.push(...elites);
    return { spawn, elites };
}

test('主表精英按实际出生间隔45秒独立生成，并保持先到先刷', async () => {
    /** 存活常规怪阻止清场提前放行。 */
    const { spawn, elites } = eliteSystem();
    app.combatData.unitRegistrySystem.getUnitsByType = () => [{ controller: { unitData: { unitType: 'enemy' }, unitStats: { isDead: false } } }];
    assert.equal(await spawn.processSingleWave(elites[1]), false);
    spawn.elapsedBattleTime = 10;
    spawn.hasReachedEnemyMaxCount = () => true;
    assert.equal(await spawn.processSingleWave(elites[0]), false);
    assert.equal(spawn._lastEliteWaveState, null);
    spawn.hasReachedEnemyMaxCount = () => false;
    assert.equal(await spawn.processSingleWave(elites[0]), true);
    assert.equal(spawn._lastEliteSpawnTime, 10);
    spawn.elapsedBattleTime = 54.999;
    assert.equal(await spawn.processSingleWave(elites[1]), false);
    spawn.elapsedBattleTime = 55;
    assert.equal(await spawn.processSingleWave(elites[1]), true);
    assert.equal(spawn._lastEliteSpawnTime, 55);
    assert.equal(await spawn.processSingleWave(elites[2]), false);
});

test('前批精英死亡或常规怪清场可提前放行，尚未生成的常规怪不能误判清场', async () => {
    for (const killed of [true, false]) {
        /** 两种提前条件分别验证。 */
        const { spawn, elites } = eliteSystem();
        await spawn.processSingleWave(elites[0]);
        spawn.elapsedBattleTime = 1;
        if (killed) {
            elites[0].mainPopulation.remaining = 0;
            app.combatData.unitRegistrySystem.getUnitsByType = () => [{ controller: { unitData: { unitType: 'enemy' }, unitStats: { isDead: false } } }];
        } else {
            /** 已激活但未刷出的集群仍然属于待清理常规怪。 */
            const cluster = spawn.buildActiveWaveState(spawn.currentStageRuntime.waveList.find(wave => wave.isClusterWave));
            spawn.activeWaveStateList.push(cluster);
            assert.equal(await spawn.processSingleWave(elites[1]), false);
            cluster.enemyStateList.forEach(entry => { entry.spawnedCount = entry.enemySpawnRuntime.count; });
        }
        assert.equal(await spawn.processSingleWave(elites[1]), true);
    }
});

test('精英仍在排队时，后续集群正常推进且未出生精英仍参与最终清场', async () => {
    /** 模拟首批已出生且存活，第二批尚未达到最小间隔。 */
    const { spawn, elites } = eliteSystem();
    app.combatData.unitRegistrySystem.getUnitsByType = () => [{ controller: { unitData: { unitType: 'enemy' }, unitStats: { isDead: false } } }];
    await spawn.processSingleWave(elites[0]);
    spawn.elapsedBattleTime = 1;
    assert.equal(await spawn.processSingleWave(elites[1]), false);
    spawn.nextWaveIndex = spawn.currentStageRuntime.waveList.indexOf(elites[1].waveRuntime) + 1;
    spawn._remainingWaveState = null;
    spawn.activateRemainingWaveList();
    assert.equal(spawn._remainingWaveState.waveRuntime.wave, elites[1].waveRuntime.wave + 1);
    assert.equal(elites[1].enemyStateList[0].spawnedCount, 0);
    assert(spawn._mainWavePopulations.includes(elites[1].mainPopulation));
    assert.equal(elites[1].mainPopulation.remaining, 1);
});

test('精英队列续局保留待刷批次、存活计数和剩余冷却，首领支援阶段同样可恢复', async () => {
    for (const support of [false, true]) {
        /** 正式存档入口收集精英快照。 */
        const { spawn, elites } = eliteSystem();
        await spawn.processSingleWave(elites[0]);
        spawn.elapsedBattleTime = 20;
        spawn._remainingWaveState = spawn.buildActiveWaveState(spawn.currentStageRuntime.waveList.find(wave => wave.isClusterWave));
        /** 本例只替代世界坐标及血量快照的引擎读取。 */
        const alive = { enemyId: elites[0].enemyStateList[0].enemySpawnRuntime.enemyId, wave: elites[0].waveRuntime.wave,
            entryIndex: 0, position: { x: 1, y: 2, z: 0 }, hp: 100, baseMultiplier: 1, hatred: true, skipBossDeathSettlement: false };
        spawn.getEnemySaveState = () => alive;
        app.combatData.unitRegistrySystem.getUnitsByType = () => [{ controller: { unitData: { unitType: 'elites',
            battleSpawnWave: alive.wave }, unitStats: { currentHp: 100 } } }];
        if (support) {
            spawn._sequenceBossWave = spawn.currentStageRuntime.waveList.find(wave => wave.bossWave);
            spawn._remainingWaveState.isBossSupportCluster = true;
        }
        /** 往返保存后的生成进度不受当前主表波号影响。 */
        const saved = spawn.getBossSaveData();
        assert.equal(saved.eliteSchedule.cooldownRemaining, 25);
        assert.equal(saved.eliteSchedule.entries.length, 1);
        /** 恢复到后续主波或主表结束后的支援。 */
        const resumed = system(20), wave = support ? resumed.currentStageRuntime.waveList[0] : resumed.currentStageRuntime.waveList.at(-1);
        /** 恢复单位绑定的计数引用。 */
        const restored = [];
        resumed.restoreSavedEnemy = async (entry, population) => { restored.push({ entry, population }); };
        await resumed.resumeFromSaveWave(wave.wave, wave.bossWave, saved);
        assert.equal(resumed._eliteWaveStates.length, elites.length);
        assert.deepEqual(resumed._eliteWaveStates.map(state => state.enemyStateList.map(entry => entry.spawnedCount)), saved.eliteSchedule.waves.map(state => state.spawnedCounts));
        assert.equal(restored.length, 1);
        assert.equal(restored[0].population, resumed._lastEliteWaveState.mainPopulation);
        assert.equal(restored[0].population.remaining, 1);
        assert.equal(resumed.elapsedBattleTime - resumed._lastEliteSpawnTime, 20);
        assert.equal(resumed.activeWaveStateList.filter(state => state.isScheduledElite).length, elites.length - 1);
    }
});

test('集群按实际组数降低提前比例，阈值相等不推进，三十秒上限不变', () => {
    for (const [groups, ratio] of [[1, 0.5], [2, 0.5], [3, 0.35], [4, 0.25], [5, 0.2], [6, 0.15], [9, 0.15]]) {
        /** 临时内存配置，执行正式加载器与推进判断。 */
        const rows = table('spawnWaveData200');
        /** 修改非首轮集群，保留首轮单组约束。 */
        const row = Object.values(rows).filter(value => value.isClusterWave)[1];
        /** 测试后恢复原组数，避免污染其他关卡测试。 */
        const original = row.clusterWave;
        /** 大组数仍需满足每组数量及整波上限。 */
        const originalCount = row.count;
        try {
            row.clusterWave = groups;
            row.count = [15];
            /** 当前组数对应的真实运行时波次。 */
            const spawn = system(200), wave = spawn.currentStageRuntime.waveList.filter(value => value.isClusterWave)[1];
            assert.equal(wave.advanceRemainingRatio, ratio);
            assert.equal(wave.advanceTimeout, 30);
            spawn._remainingWaveState = spawn.buildActiveWaveState(wave);
            spawn._remainingWaveState.population.total = 100;
            spawn._remainingWaveState.population.remaining = ratio * 100;
            spawn.elapsedBattleTime = 10;
            assert.equal(spawn.isRemainingWaveReady(), false);
            spawn._remainingWaveState.population.remaining--;
            assert.equal(spawn.isRemainingWaveReady(), true);
            spawn._remainingWaveState.population.remaining = 100;
            spawn.elapsedBattleTime = 29.999;
            assert.equal(spawn.isRemainingWaveReady(), false);
            spawn.elapsedBattleTime = 30;
            assert.equal(spawn.isRemainingWaveReady(), true);
        } finally { row.clusterWave = original; row.count = originalCount; }
    }
});
test('第一关第二个集群波次激活时固定触发傀儡任务，其他波次和关卡不触发', () => {
    /** 记录真实激活链路发出的任务调用及存档先后顺序 */
    const events = [];
    const originalTrigger = app.combatData.commonBattleHUD.triggerFirstStageSkeletonQuest;
    const originalSave = app.battleSaveSystem.saveCurrentBattle;
    try {
        app.combatData.commonBattleHUD.triggerFirstStageSkeletonQuest = async () => events.push('quest');
        app.battleSaveSystem.saveCurrentBattle = () => events.push('save');
        /** 使用正式第一关配置推进至第二个集群波次 */
        const spawn = system(1);
        const clusters = spawn.currentStageRuntime.waveList.filter(wave => wave.isClusterWave && !wave.bossWave);
        spawn.activateReadyWaveList();
        spawn.elapsedBattleTime = 60;
        spawn.activateReadyWaveList();
        assert.equal(spawn._remainingWaveState.waveRuntime.wave, clusters[0].wave);
        assert.equal(events.includes('quest'), false);
        spawn._remainingWaveState.population.remaining = 0;
        spawn.elapsedBattleTime = 61;
        spawn.activateReadyWaveList();
        assert.equal(spawn._remainingWaveState.waveRuntime.wave, clusters[1].wave);
        assert.deepEqual(events.slice(-2), ['quest', 'save']);
        spawn.activateReadyWaveList();
        assert.equal(events.filter(event => event === 'quest').length, 1);
        /** 后续集群和其他地图保持原波次行为 */
        spawn.triggerFirstStageSkeletonQuest(clusters[2]);
        app.combatData.mapId = 2;
        spawn.triggerFirstStageSkeletonQuest(clusters[1]);
        app.combatData.mapId = 1;
        app.combatData.battleMode = 'endless';
        spawn.triggerFirstStageSkeletonQuest(clusters[1]);
        assert.equal(events.filter(event => event === 'quest').length, 1);
    } finally {
        app.combatData.battleMode = 'normal';
        app.combatData.commonBattleHUD.triggerFirstStageSkeletonQuest = originalTrigger;
        app.battleSaveSystem.saveCurrentBattle = originalSave;
    }
});

test('200关均为60秒散怪及8至18轮群怪，基准5至10分钟，Boss位置和独立支援完整', () => {
    for (let id = 1; id <= 200; id++) {
        const run = stage(id), clusters = run.waveList.filter(wave => wave.isClusterWave);
        const scatter = run.waveList.filter(wave => !wave.isClusterWave && wave.enemySpawnList.every(entry => table('unitData')[entry.enemyId].unitType === 'enemy'));
        const bosses = run.waveList.filter(wave => wave.bossWave);
        assert.equal(run.advanceByRemaining, true); assert.equal(run.clusterInterval, undefined);
        assert.equal(scatter.length, 1); assert.equal(scatter[0].startTime, 0); assert.equal(scatter[0].duration, 60);
        assert.equal(scatter[0].advanceTimeout, 60); assert.equal(scatter[0].advanceRemainingRatio, 0);
        assert(clusters.length >= 8 && clusters.length <= 18);
        assert.equal(run.plannedDuration, 60 + clusters.length * 30);
        assert(run.plannedDuration >= 300 && run.plannedDuration <= 600);
        assert.equal(bosses.length, 1);
        assert.equal(id % 5 === 0 ? run.waveList[0].bossWave : run.waveList[run.waveList.length - 1].bossWave, true);
        if (id % 5 === 0) assert.equal(bosses[0].startTime, 0);
        assert.equal(clusters[0].clusterCount, 1);
        assert(clusters[1].clusterCount >= 2);
        assert.equal(bosses[0].bossSupportWave.clusterCount, id === 1 ? 1 : id <= 50 ? 2 : id <= 100 ? 3 : 4);
        const cap = Math.min(9, 6 + Math.ceil(Math.max(0, id - 10) / 20));
        for (const wave of [...clusters, bosses[0].bossSupportWave]) {
            assert.equal(wave.advanceTimeout, 30);
            assert.equal(wave.advanceRemainingRatio, wave.clusterCount >= 6 ? 0.15 : wave.clusterCount === 5 ? 0.2
                : wave.clusterCount === 4 ? 0.25 : wave.clusterCount === 3 ? 0.35 : 0.5);
            assert(wave.clusterCount <= cap && wave.totalCount <= 140);
            assert(wave.totalCount / wave.clusterCount >= 15 && wave.totalCount / wave.clusterCount <= 30);
            assert(wave.enemySpawnList.every(entry => table('unitData')[entry.enemyId].unitType === 'enemy'));
        }
    }
    assert.equal(stage(1).finalEliteTarget, undefined);
    assert.equal(stage(0).advanceByRemaining, false);
});

test('全部200关开场散怪密度从每秒0.5线性提升，累计数量与出生排期使用同一曲线', () => {
    for (let id = 1; id <= 200; id++) {
        /** 当前关卡的开场散怪与原始终点密度配置。 */
        const spawn = system(id), wave = spawn.currentStageRuntime.waveList.find(value => value.duration === 60);
        const row = Object.values(table(`spawnWaveData${id}`)).find(value => value.duration === 60);
        const entry = wave.enemySpawnList[0], endRate = row.count[0] / 60;
        assert.equal(entry.spawnRateStart, 0.5);
        assert(Math.abs(entry.spawnRateStart + entry.spawnRateAcceleration * 60 - endRate) < 1e-9);
        assert.equal(entry.count, Math.round((30 + row.count[0]) / 2));
        assert.equal(wave.totalCount, entry.count);
        for (let count = 0; count < entry.count; count++) {
            /** 每个出生序号反算后的实际时间。 */
            const time = spawn.buildNextSpawnTime(0, entry, count);
            assert(time >= 0 && time < 60);
            assert(Math.abs(0.5 * time + entry.spawnRateAcceleration * time * time / 2 - count) < 1e-9);
        }
        assert(spawn.buildNextSpawnTime(0, entry, 1) > 1.8);
        assert(spawn.buildNextSpawnTime(0, entry, entry.count - 1) - spawn.buildNextSpawnTime(0, entry, entry.count - 2) < 0.7);
        assert(spawn.currentStageRuntime.waveList.filter(value => value !== wave).every(value => value.enemySpawnList.every(enemy => enemy.spawnRateStart === undefined)));
    }
    assert.equal(stage(0).waveList.some(wave => wave.enemySpawnList.some(entry => entry.spawnRateStart !== undefined)), false);
});

test('第11关起首波15秒切换自爆怪，资源预热包含两种怪且自爆怪可参与集群', async () => {
    for (let id = 1; id <= 200; id++) {
        /** 当前开场散怪及其共享出生预算。 */
        const run = stage(id), entry = run.waveList.find(wave => wave.duration === 60).enemySpawnList[0];
        assert.equal(entry.enemyId, 110);
        assert.equal(entry.subsequentEnemyId, id >= 11 ? 152 : undefined);
        assert.equal(entry.enemySwitchTime, id >= 11 ? 15 : undefined);
        if (id >= 11) {
            assert(run.warmupSummary.enemyIdList.includes(152));
            assert(run.warmupSummary.maxCountByEnemyId.get(152) >= entry.count);
            /** 自爆怪保持已解锁集群池与有效抽选权重。 */
            const ecology = table('monsterEcologyData')[table('mapData')[id].monsterEcologyId];
            assert(ecology.clusterWeights[ecology.clusterIds.indexOf(152)] > 0);
        }
    }
    assert.equal(table('unitData')[152].canCluster, true);
    assert(table('unitData')[152].useSkill.includes(301));
    for (const id of [10, 11, 200]) {
        /** 直接执行正式单波生成入口，验证15秒边界与人口阻塞后的实际种类。 */
        const spawn = system(id), generated = [];
        spawn.activateReadyWaveList();
        const state = spawn._remainingWaveState;
        spawn.waitUntilGameResumed = async () => {};
        spawn.findSpawnWorldPosition = enemyId => ({ enemyId });
        spawn.spawnEnemy = async (enemyId, position) => { assert.equal(position.enemyId, enemyId); generated.push(enemyId); return {}; };
        spawn.showClusterWaveArrival = () => {};
        spawn.tryBlockByBossWave = async () => {};
        spawn.elapsedBattleTime = 14.99;
        await spawn.processSingleWave(state);
        spawn.elapsedBattleTime = 15;
        await spawn.processSingleWave(state);
        spawn.hasReachedEnemyMaxCount = () => true;
        spawn.elapsedBattleTime = 20;
        assert.equal(await spawn.processSingleWave(state), false);
        spawn.hasReachedEnemyMaxCount = () => false;
        spawn.elapsedBattleTime = 45;
        await spawn.processSingleWave(state);
        assert.deepEqual(generated, id >= 11 ? [110, 152, 152] : [110, 110, 110]);
        assert.equal(state.population.total, state.waveRuntime.totalCount);
    }
});

test('全部两百关首轮按二十关边界切换自爆，各组预算守恒且候选物种充分预热', () => {
    for (let id = 1; id <= 200; id++) {
        /** 直接使用正式加载结果，校验各组条目与总数量。 */
        const run = stage(id), clusters = run.waveList.filter(wave => wave.isClusterWave);
        assert(clusters[0].enemySpawnList.every(entry => entry.enemyId === (id >= 20 ? 152 : 110)));
        assert.deepEqual(run.waveList, stage(id).waveList);
        for (const wave of clusters) {
            assert.equal(wave.enemySpawnList.reduce((sum, entry) => sum + entry.count, 0), wave.totalCount);
            for (let group = 0; group < wave.clusterCount; group++) {
                const entries = wave.enemySpawnList.filter(entry => entry.clusterIndex === group);
                const main = entries.filter(entry => !entry.isClusterCompanion);
                assert.equal(main.length, 1);
                assert.notEqual(main[0].enemyId, 104); assert.notEqual(main[0].enemyId, 106);
                assert.equal(entries.reduce((sum, entry) => sum + entry.count, 0),
                    Math.floor(wave.totalCount / wave.clusterCount) + (group < wave.totalCount % wave.clusterCount ? 1 : 0));
                assert(entries.every(entry => entry.count > 0));
                for (const entry of entries) assert(run.warmupSummary.enemyIdList.includes(entry.enemyId));
            }
        }
        /** Boss改用独立数量后依然逐组生成，首轮不带伴随。 */
        const spawn = system(id), boss = run.waveList.find(wave => wave.bossWave);
        spawn._sequenceBossWave = boss;
        const first = spawn.buildSequenceWaveState(clusters[0]);
        assert(first.enemyStateList.every(entry => entry.enemySpawnRuntime.enemyId === (id >= 20 ? 152 : 110)));
        for (const wave of clusters) {
            const state = spawn.buildSequenceWaveState(wave);
            assert.equal(state.population.total, boss.bossSupportWave.totalCount);
            assert.equal(state.enemyStateList.reduce((sum, entry) => sum + entry.enemySpawnRuntime.count, 0), state.population.total);
            assert(state.enemyStateList.every(entry => entry.enemySpawnRuntime.clusterIndex < boss.bossSupportWave.clusterCount));
        }
    }
});

test('Boss支援独立抽组，读档恢复当前各组物种与伴随并继续下一轮种子', async () => {
    for (const id of [6, 10, 15, 17, 20, 35, 40, 200]) {
        /** 实际激活支援后保存，普通怪只按当前波重开，不保存每只生命值。 */
        const spawn = system(id), boss = spawn.currentStageRuntime.waveList.find(wave => wave.bossWave);
        spawn._sequenceBossWave = boss;
        for (let round = 0; round < 18; round++) {
            const state = spawn.buildActiveWaveState(boss.bossSupportWave);
            state.isBossSupportCluster = true; spawn._remainingWaveState = state;
        }
        const current = spawn._remainingWaveState.enemyStateList.map(entry => entry.enemySpawnRuntime);
        const saved = spawn.getBossSaveData();
        assert.equal(saved.supportRound, 18); assert.equal(saved.sequenceSupport, true);
        const next = spawn.buildActiveWaveState(boss.bossSupportWave).enemyStateList.map(entry => entry.enemySpawnRuntime);
        const restored = system(id);
        await restored.resumeFromSaveWave(boss.wave, true, saved);
        assert.deepEqual(restored._remainingWaveState.enemyStateList.map(entry => entry.enemySpawnRuntime), current);
        assert.equal(restored._bossSupportRound, 18);
        assert.deepEqual(restored.buildActiveWaveState(boss.bossSupportWave).enemyStateList.map(entry => entry.enemySpawnRuntime), next);
    }
});

test('真实生成入口使用条目的固定组号，主要物种和伴随不会跨出生组', async () => {
    /** 选择带伴随的实际波次，通过出生区域编号观察生成位置。 */
    const spawn = system(40), wave = spawn.currentStageRuntime.waveList.find(value => value.isClusterWave && value.clusterCount === 4);
    const state = spawn.buildActiveWaveState(wave), generated = [];
    state.clusterSpawnAreas = Array.from({ length: wave.clusterCount }, (_, group) => group);
    Object.assign(spawn, {
        waitUntilGameResumed: async () => {}, findClusterWaveSpawnWorldPosition: group => group,
        spawnEnemy: async (id, group) => { generated.push({ id, group }); return {}; },
        tryBlockByBossWave: async () => {}, showClusterWaveArrival() {},
    });
    while (!spawn.isWaveFinished(state)) await spawn.processSingleWave(state);
    for (let group = 0; group < wave.clusterCount; group++) {
        const expected = state.enemyStateList.filter(entry => entry.enemySpawnRuntime.clusterIndex === group);
        assert.equal(generated.filter(entry => entry.group === group).length,
            expected.reduce((sum, entry) => sum + entry.enemySpawnRuntime.count, 0));
        for (const entry of expected) assert.equal(generated.filter(value => value.group === group && value.id === entry.enemySpawnRuntime.enemyId).length, entry.enemySpawnRuntime.count);
    }
});

test('白天主表全部生成并清完含精英才强制Boss入战，支援不阻止且只触发一次', () => {
    /** 实际白天关卡主表、附加精英和独立支援。 */
    const spawn = system(10), boss = spawn.currentStageRuntime.waveList.find(wave => wave.bossWave);
    /** 强制入战触发次数。 */
    let activations = 0;
    app.combatData.unitRegistrySystem = { getUnitsByType: () => [{ stats: { isDead: false }, controller: {
        unitData: { unitType: 'boss' }, unitBrain: { activateAfterMainWavesCleared() { activations++; return true; } },
    } }] };
    for (const wave of spawn.currentStageRuntime.waveList) spawn.buildActiveWaveState(wave);
    spawn._sequenceBossWave = boss;
    for (const population of spawn._mainWavePopulations) population.remaining = 0;
    spawn.tryActivateDaytimeBossAfterMainWaves();
    assert.equal(activations, 0);
    spawn.nextWaveIndex = spawn.currentStageRuntime.waveList.length;
    /** 主表附加精英即使不参与推进等待，仍必须清除。 */
    const eliteWave = spawn.currentStageRuntime.waveList.find(wave => wave.enemySpawnList.some(entry => table('unitData')[entry.enemyId].unitType === 'elites'));
    const eliteState = spawn.buildActiveWaveState(eliteWave);
    assert.equal(eliteState.population, undefined);
    spawn.tryActivateDaytimeBossAfterMainWaves();
    assert.equal(activations, 0);
    eliteState.mainPopulation.remaining = 0;
    /** 循环支援拥有独立计数，但不加入主表清场列表。 */
    const tracked = spawn._mainWavePopulations.length;
    const support = spawn.buildActiveWaveState(boss.bossSupportWave);
    assert.equal(spawn._mainWavePopulations.length, tracked);
    assert(support.population.remaining > 0);
    spawn.tryActivateDaytimeBossAfterMainWaves();
    spawn.tryActivateDaytimeBossAfterMainWaves();
    assert.equal(activations, 1);
    spawn.resetWaveState();
    assert.equal(spawn._mainWavePopulations.length, 0);
    assert.equal(spawn._hasForcedDaytimeBossBattle, false);
});

test('夜晚主表清完不强制入战，主表精英出生时绑定独立清场计数', async () => {
    /** 夜晚关卡不会调用白天专属入战入口。 */
    const night = system(3);
    night._sequenceBossWave = night.currentStageRuntime.waveList.find(wave => wave.bossWave);
    night.nextWaveIndex = night.currentStageRuntime.waveList.length;
    app.combatData.unitRegistrySystem.getUnitsByType = () => { throw new Error('夜晚不得查询强制入战目标'); };
    night.tryActivateDaytimeBossAfterMainWaves();
    /** 白天主表精英实际出生参数要持有清场计数引用。 */
    const spawn = system(10), wave = spawn.currentStageRuntime.waveList.find(value => value.enemySpawnList.some(entry => table('unitData')[entry.enemyId].unitType === 'elites'));
    const state = spawn.buildActiveWaveState(wave);
    spawn.waitUntilGameResumed = async () => {};
    spawn.findSpawnWorldPosition = () => ({});
    spawn.elapsedBattleTime = state.spawnStartTime;
    spawn.showClusterWaveArrival = () => {};
    spawn.tryBlockByBossWave = async () => {};
    spawn.spawnEnemy = async (id, position, multiplier, hatred, data) => {
        assert.equal(data.wavePopulation, state.mainPopulation);
        assert.equal(data.normalWaveKind, undefined);
        return {};
    };
    assert.equal(await spawn.processSingleWave(state), true);
});

test('白天清场激活Boss仇恨并清零真实死亡传送冷却，其他技能不重置', () => {
    /** 冷却仍执行正式技能基类的方法。 */
    const Skill = extractClass('assets/script/game/battle/systems/battleSkillSystem/bossSkill/baseEnemySkill.ts', ['resetSkillCooldown', 'resetCooldownState']);
    const teleport = Object.assign(new Skill(), { configSkillId: 110, _cooldownRemaining: 50 });
    /** 入战表现调用次数。 */
    let hudCalls = 0;
    const bossApp = { combatData: { commonBattleHUD: { startBossBattleByHatred() { hudCalls++; } } } };
    /** 使用正式Boss入战与仇恨入口，不隔离核心状态修改。 */
    const Brain = extractClass('assets/script/game/entity/unit/bossBrain.ts', ['activateAfterMainWavesCleared', 'activateHatredByPlayerAttack'],
        { app: bossApp, UnitStatus: { IDLE: 'idle' } });
    const brain = Object.assign(new Brain(), { _skillsReady: false, _skills: [teleport, { configSkillId: 101, _cooldownRemaining: 30 }],
        _heroNode: {}, _hasHatred: false, _skillCastIntervalRemaining: 6, unitStats: {},
        unitController: { setStatus() {} }, registerToCurrentAiScheduler() {} });
    assert.equal(brain.activateAfterMainWavesCleared(), false);
    assert.equal(teleport._cooldownRemaining, 50);
    assert.equal(hudCalls, 0);
    brain._skillsReady = true;
    assert.equal(brain.activateAfterMainWavesCleared(), true);
    assert.equal(brain._hasHatred, true);
    assert.equal(teleport._cooldownRemaining, 0);
    assert.equal(brain._skills[1]._cooldownRemaining, 30);
    assert.equal(brain._skillCastIntervalRemaining, 0);
    assert.equal(hudCalls, 1);
});

test('前十关开场散怪结束后每秒独立补一只蜘蛛，阻塞不积压且不影响主波计数', () => {
    for (const id of [1, 5, 10, 11]) {
        /** 逐关验证补刷边界及Boss阶段。 */
        const spawn = system(id);
        spawn.activateReadyWaveList();
        /** 主波推进对象保持独立。 */
        const main = spawn._remainingWaveState;
        /** 补刷前已有的主表批次数量。 */
        const originalCount = spawn.activeWaveStateList.length;
        spawn.updateEarlySpiderWave();
        assert.equal(spawn.activeWaveStateList.length, originalCount);
        spawn.elapsedBattleTime = 59.99;
        spawn.updateEarlySpiderWave();
        assert.equal(spawn.activeWaveStateList.length, originalCount);
        spawn.elapsedBattleTime = 60;
        spawn.updateEarlySpiderWave();
        if (id === 11) {
            assert.equal(spawn.activeWaveStateList.length, originalCount);
            continue;
        }
        /** 独立蜘蛛批次不拥有剩余量计数器。 */
        const spiders = spawn._earlySpiderWave;
        assert.equal(spiders.population, undefined);
        assert.equal(spiders.waveRuntime.isClusterWave, false);
        assert.deepEqual(spiders.waveRuntime.enemySpawnList, [{ enemyId: 110, count: 1, spawnInterval: 1 }]);
        assert.equal(spawn._nextEarlySpiderTime, 61);
        assert.equal(spawn._remainingWaveState, main);
        spawn.elapsedBattleTime = 100;
        spawn.updateEarlySpiderWave();
        assert.equal(spawn._earlySpiderWave, spiders);
        spiders.enemyStateList[0].spawnedCount = 1;
        spawn.hasReachedEnemyMaxCount = () => true;
        spawn.updateEarlySpiderWave();
        assert.equal(spawn._earlySpiderWave, spiders);
        spawn.hasReachedEnemyMaxCount = () => false;
        app.combatData.isBossWaveReached = true;
        spawn.updateEarlySpiderWave();
        assert.notEqual(spawn._earlySpiderWave, spiders);
        assert.equal(spawn._earlySpiderWave.spawnStartTime, 100);
        assert.equal(spawn._nextEarlySpiderTime, 101);
        spawn.updateEarlySpiderWave();
        assert.equal(spawn.activeWaveStateList.length, originalCount + 2);
    }
});

test('敌群仅在单波至少四组时警告一次，散怪蜘蛛不触发', () => {
    /** 临时记录警告次数，结束后恢复共享HUD方法。 */
    const previous = app.combatData.commonBattleHUD.showEnemyWaveWarning;
    /** 实际触发次数。 */
    let count = 0;
    app.combatData.commonBattleHUD.showEnemyWaveWarning = () => count++;
    try {
        /** 使用正式提示方法验证三组与四组边界。 */
        const spawn = system(1);
        for (const groups of [1, 3, 4, 5]) {
            /** 每个测试波次拥有独立提示标记。 */
            const state = { waveRuntime: { isClusterWave: true, bossWave: false, clusterCount: groups }, hasShownEnemyWaveWarning: false };
            spawn.showClusterWaveArrival(state);
            spawn.showClusterWaveArrival(state);
        }
        spawn.elapsedBattleTime = 60;
        spawn.updateEarlySpiderWave();
        spawn.showClusterWaveArrival(spawn._earlySpiderWave);
        assert.equal(count, 2);
    } finally {
        app.combatData.commonBattleHUD.showEnemyWaveWarning = previous;
    }
});
test('开局散怪即使清空也保持60秒，随后不再等待参考startTime', () => {
    const spawn = system(1);
    spawn.activateReadyWaveList();
    assert.equal(spawn.activeWaveStateList.length, 1);
    spawn._remainingWaveState.population.remaining = 0;
    spawn.elapsedBattleTime = 59.99; spawn.activateReadyWaveList();
    assert.equal(spawn.activeWaveStateList.length, 1);
    spawn.elapsedBattleTime = 60; spawn.activateReadyWaveList();
    assert.equal(spawn._remainingWaveState.waveRuntime.isClusterWave, true);
    const first = spawn._remainingWaveState;
    first.population.remaining = 0;
    spawn.elapsedBattleTime = 61; spawn.activateReadyWaveList();
    assert.notEqual(spawn._remainingWaveState, first);
    assert(spawn._remainingWaveState.waveRuntime.startTime > 61);
    assert.equal(spawn._remainingWaveState.spawnStartTime, 61);
});
test('50%必须严格低于，未生成名额也计入；满30秒即推进且不一帧跳过多轮', () => {
    const spawn = system(1);
    spawn.activateReadyWaveList(); spawn.elapsedBattleTime = 60; spawn.activateReadyWaveList();
    const state = spawn._remainingWaveState;
    state.population.total = 20; state.population.remaining = 10;
    spawn.elapsedBattleTime = 61; spawn.activateReadyWaveList();
    assert.equal(spawn._remainingWaveState, state);
    state.population.remaining = 9; spawn.activateReadyWaveList();
    assert.notEqual(spawn._remainingWaveState, state);
    const next = spawn._remainingWaveState, index = spawn.nextWaveIndex;
    spawn.elapsedBattleTime = next.spawnStartTime + 29.99; spawn.activateReadyWaveList();
    assert.equal(spawn.nextWaveIndex, index);
    spawn.elapsedBattleTime = next.spawnStartTime + 30; spawn.activateReadyWaveList();
    assert.notEqual(spawn._remainingWaveState, next);
    assert.equal(spawn.nextWaveIndex, index + 1);
});
test('不同波次、召唤物和对象池复用不会串计数，死亡与回收只扣一次', () => {
    const Registry = extractClass('assets/script/game/battle/systems/unitRegistrySystem.ts', ['registerUnit', 'unregisterUnit'], {
        BattleSpatialHashChannel: { UNIT: 1, UNIT_TARGET: 2, ENEMY_OPPONENT_TARGET: 3 } });
    const bucket = new Map(), registry = Object.assign(new Registry(), { _nextUnitId: 1, _unitMap: new Map(), _nodeUnitIdMap: new Map(),
        _getTypeBucket: () => bucket, _resolveUnitHitArea: () => null, _updateRuntimeSpatialBucket() {}, _updateRuntimeTargetSpatialBucket() {},
        _battleSpatialHashSystem: { unregister() {} } });
    const node = { uuid: 'pooled', getWorldPosition: () => ({}) }, first = { total: 20, remaining: 20 }, second = { total: 30, remaining: 30 };
    const a = registry.registerUnit(node, 'enemy', 2, {}, {}, {}, {}, first);
    assert.equal(a.wavePopulation, first);
    registry.unregisterUnit(a.unitId); registry.unregisterUnit(a.unitId);
    assert.equal(first.remaining, 19);
    const b = registry.registerUnit(node, 'enemy', 2, {}, {}, {}, {}, second);
    registry.unregisterUnit(b.unitId);
    assert.equal(second.remaining, 29); assert.equal(first.remaining, 19);
    const summon = registry.registerUnit(node, 'enemy', 2, {}, {}, {}, {});
    registry.unregisterUnit(summon.unitId);
    assert.equal(second.remaining, 29);
});
test('Boss集群冷却随关卡线性递减，达到对应冷却才放行且第五十关起无额外等待', () => {
    /** 逐段检查端点和中间值，并实际运行刷新条件。 */
    for (const [id, seconds] of [[1, 10], [13, 7.5], [25, 5], [40, 2], [49, 0.2], [50, 0], [200, 0]]) {
        /** 正式开局重置计算出的冷却与支援模板。 */
        const spawn = system(id), boss = spawn.currentStageRuntime.waveList.find(wave => wave.bossWave);
        assert.equal(spawn._bossSupportClusterMinInterval, seconds);
        spawn._sequenceBossWave = boss;
        spawn._remainingWaveState = spawn.buildActiveWaveState(boss.bossSupportWave);
        spawn._remainingWaveState.population.remaining = 0;
        if (seconds > 0) {
            spawn.elapsedBattleTime = seconds - 0.001;
            assert.equal(spawn.isRemainingWaveReady(), false);
        }
        spawn.elapsedBattleTime = seconds;
        assert.equal(spawn.isRemainingWaveReady(), true);
    }
});
test('非5倍数关Boss支援满足原条件且满10秒才刷新，每轮重新计时', async () => {
    const spawn = system(1);
    spawn.activateReadyWaveList(); spawn.elapsedBattleTime = 60;
    while (spawn.nextWaveIndex < spawn.currentStageRuntime.waveList.length) {
        if (spawn._remainingWaveState !== null) spawn._remainingWaveState.population.remaining = 0;
        spawn.activateReadyWaveList(); spawn.elapsedBattleTime += 1;
    }
    const boss = spawn.currentStageRuntime.waveList.find(wave => wave.bossWave);
    assert(spawn.elapsedBattleTime < boss.startTime);
    await spawn.tryBlockByBossWave(boss, {});
    spawn.elapsedBattleTime = spawn._remainingWaveState.spawnStartTime + 10;
    spawn.activateReadyWaveList();
    const first = spawn._remainingWaveState;
    assert.equal(first.isBossSupportCluster, true);
    assert.equal(first.population.total, boss.bossSupportWave.totalCount);
    assert.equal(spawn.getSaveWaveProgress().wave, boss.wave);
    first.enemyStateList.forEach(entry => { entry.spawnedCount = entry.enemySpawnRuntime.count; });
    first.population.remaining = 0;
    spawn.elapsedBattleTime = first.spawnStartTime + 9.99; spawn.activateReadyWaveList();
    assert.equal(spawn._remainingWaveState, first);
    spawn.elapsedBattleTime = first.spawnStartTime + 10; spawn.activateReadyWaveList();
    assert.notEqual(spawn._remainingWaveState, first);
    assert.equal(spawn._remainingWaveState.population.total, boss.bossSupportWave.totalCount);
    /** 新一轮刷新后重新计算冷却，不沿用之前已等待的时间。 */
    const second = spawn._remainingWaveState;
    second.enemyStateList.forEach(entry => { entry.spawnedCount = entry.enemySpawnRuntime.count; });
    second.population.remaining = 0;
    spawn.elapsedBattleTime = second.spawnStartTime + 9.99; spawn.activateReadyWaveList();
    assert.equal(spawn._remainingWaveState, second);
    spawn.elapsedBattleTime = second.spawnStartTime + 10; spawn.activateReadyWaveList();
    assert.notEqual(spawn._remainingWaveState, second);
});
test('Boss集群满10秒仍需满足剩余比例或30秒上限，普通波不增加冷却', () => {
    /** 使用正式支援模板验证冷却和原推进条件共同生效。 */
    const spawn = system(1), boss = spawn.currentStageRuntime.waveList.find(wave => wave.bossWave);
    spawn._sequenceBossWave = boss;
    spawn._remainingWaveState = spawn.buildActiveWaveState(boss.bossSupportWave);
    /** 本轮支援的独立计数。 */
    const state = spawn._remainingWaveState;
    state.population.remaining = state.population.total / 2;
    spawn.elapsedBattleTime = state.spawnStartTime + 10;
    assert.equal(spawn.isRemainingWaveReady(), false);
    spawn.elapsedBattleTime = state.spawnStartTime + 29.99;
    assert.equal(spawn.isRemainingWaveReady(), false);
    spawn.elapsedBattleTime = state.spawnStartTime + 30;
    assert.equal(spawn.isRemainingWaveReady(), true);
    spawn._sequenceBossWave = null;
    state.population.remaining = 0;
    spawn.elapsedBattleTime = state.spawnStartTime + 1;
    assert.equal(spawn.isRemainingWaveReady(), true);
});
test('5倍数开局Boss不打断60秒散怪，Boss阶段包括首次群怪均使用独立组数配置', async () => {
    const spawn = system(25);
    spawn.activateReadyWaveList();
    const boss = spawn.currentStageRuntime.waveList[0];
    await spawn.tryBlockByBossWave(boss, {});
    assert.equal(spawn._remainingWaveState.waveRuntime.duration, 60);
    spawn.elapsedBattleTime = 60; spawn.activateReadyWaveList();
    assert.equal(spawn._remainingWaveState.waveRuntime.clusterCount, 2);
    assert.equal(spawn._remainingWaveState.population.total, boss.bossSupportWave.totalCount);
    /** 开局Boss关主序列中的集群同样受最小刷新间隔限制。 */
    const first = spawn._remainingWaveState;
    first.population.remaining = 0; spawn.elapsedBattleTime = 64.99; spawn.activateReadyWaveList();
    assert.equal(spawn._remainingWaveState, first);
    spawn.elapsedBattleTime = 65; spawn.activateReadyWaveList();
    assert.notEqual(spawn._remainingWaveState, first);
    assert.equal(spawn._remainingWaveState.population.total, boss.bossSupportWave.totalCount);
    assert.equal(spawn._remainingWaveState.waveRuntime.clusterCount, boss.bossSupportWave.clusterCount);
});
test('开局Boss支援阶段续局保留Boss且不重开主序列，恢复的群怪有独立计数', async () => {
    const spawn = system(200), boss = spawn.currentStageRuntime.waveList[0];
    let restored = 0;
    spawn.restoreSavedEnemy = async () => { restored++; return {}; };
    await spawn.resumeFromSaveWave(boss.wave, true, { sequenceSupport: true,
        entries: [{ wave: boss.wave, hatred: true }], spawnCounts: [{ wave: boss.wave, entryIndex: 0, count: 1 }] });
    assert.equal(restored, 1); assert.equal(spawn.nextWaveIndex, spawn.currentStageRuntime.waveList.length);
    spawn.activateReadyWaveList();
    assert.equal(spawn._remainingWaveState.isBossSupportCluster, true);
    assert.equal(spawn._remainingWaveState.population.total, boss.bossSupportWave.totalCount);
    assert.equal(spawn.getSaveWaveProgress().wave, boss.wave);
});
test('错误Boss支援数量、推进比例与首次群数在加载时明确报错', () => {
    const map = table('mapData')[2], rows = table(map.spawnWave), boss = Object.values(rows).find(row => row.bossWave);
    const original = boss.bossSupportCount;
    try { boss.bossSupportCount = 31; assert.throws(() => stage(2), /群怪数量/); }
    finally { boss.bossSupportCount = original; }
    const first = Object.values(rows).find(row => row.isClusterWave), ratio = first.advanceRemainingRatio, groups = first.clusterWave;
    try { first.advanceRemainingRatio = 1; assert.throws(() => stage(2), /推进参数/); }
    finally { first.advanceRemainingRatio = ratio; }
    try { first.clusterWave = 2; assert.throws(() => stage(2), /首次群怪/); }
    finally { first.clusterWave = groups; }
});
test('规划基准由实际群怪轮数折算，不依赖旧关卡时长字段', () => {
    const map = table('mapData')[2], duration = map.stageDuration;
    try { map.stageDuration = 999; assert.equal(stage(2).plannedDuration, 300); }
    finally { map.stageDuration = duration; }
});
test('Boss支援满人口或尚未生成完时不堆积，解除阻塞后只追加一轮', async () => {
    const spawn = system(2), boss = spawn.currentStageRuntime.waveList.find(wave => wave.bossWave);
    spawn.nextWaveIndex = spawn.currentStageRuntime.waveList.length;
    await spawn.tryBlockByBossWave(boss, {});
    spawn.hasReachedEnemyMaxCount = () => true;
    spawn.activateReadyWaveList();
    assert.equal(spawn.activeWaveStateList.length, 0);
    spawn.hasReachedEnemyMaxCount = () => false;
    spawn.activateReadyWaveList();
    const first = spawn._remainingWaveState;
    spawn.elapsedBattleTime = first.spawnStartTime + 30;
    spawn.activateReadyWaveList();
    assert.equal(spawn.activeWaveStateList.length, 1);
    first.enemyStateList.forEach(entry => { entry.spawnedCount = entry.enemySpawnRuntime.count; });
    spawn.activateReadyWaveList();
    assert.equal(spawn.activeWaveStateList.length, 2);
    assert.notEqual(spawn._remainingWaveState, first);
});
