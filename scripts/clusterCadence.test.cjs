/** 测试入口、真实配置和源码方法提取。 */
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const { stage, table } = require('./balanceV2.cjs');
const { extractClass } = require('./phase0TestHelpers.cjs');
/** 本轮不可变基线，校验固定目标和计划时长。 */
const plan = JSON.parse(fs.readFileSync('outputs/wave-cadence-20261105/plan.json', 'utf8'));
const units = table('unitData');
/** 本文件保留上一版30%切换配置的兼容回归，新顺序规则由waveSequence覆盖。 */
const legacyMaps = JSON.parse(fs.readFileSync('outputs/wave-sequence-20261106/backup/runtime/mapData.json', 'utf8'));
// 旧波次快照补入当前必填战力字段，兼容测试仍保留旧版刷怪参数。
for (const id of Object.keys(legacyMaps)) legacyMaps[id].recommendedPower = table('mapData')[id].recommendedPower;
Object.assign(table('mapData'), legacyMaps);
for (let id = 1; id <= 200; id++) {
    /** 同一测试子进程内使用冻结波次，不改写正式配置文件。 */
    const name = legacyMaps[id].spawnWave, current = table(name);
    for (const key of Object.keys(current)) delete current[key];
    Object.assign(current, JSON.parse(fs.readFileSync(`outputs/wave-sequence-20261106/backup/runtime/${name}.json`, 'utf8')));
}
/** 只隔离引擎表现与对象池，调度逻辑使用正式实现。 */
const app = { combatData: { battleMode: 'normal', isBossWaveReached: false, isEnemyRetreating: false,
    commonBattleHUD: { showEnemyWaveWarning() {}, async showBossWaveIndicator() {}, async startBossBattle() {} } } };
const Spawn = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', [
    'buildActiveWaveState', 'buildNextSpawnTime', 'updateBossSupportWaves', 'tryBlockByBossWave', 'processActiveWaveList', 'processSingleWave',
    'resumeFromSaveWave', 'resetWaveState', 'validateSaveWave', 'processFrameTask',
], { buildClusterWaveEntries: require('./phase0TestHelpers.cjs').load('assets/script/game/battle/systems/spawn/monsterEcology.ts').buildClusterWaveEntries, app, BattleMode: { NORMAL: 'normal', ENDLESS: 'endless' } });
/** 建立当前关卡的正式群怪调度器。 */
function system(id) {
    /** 本次测试的独立状态。 */
    const spawn = Object.assign(new Spawn(), { currentStageRuntime: stage(id), _unitAllData: units,
        _bossSpawnCountMap: new Map(), _finalEliteSpawned: false, _bossSupportElapsed: -1,
        _bossSupportNextClusterTime: 30, _bossSupportClusterWave: null, _bossSupportNormalWave: null,
        _bossSupportSourceWave: null, _isBossWaveBlocked: false, activeWaveStateList: [], elapsedBattleTime: 0,
        buildClusterWaveSpawnAreas: count => Array.from({ length: count }, () => ({})), hasReachedEnemyMaxCount: () => false,
        isFinished: false, isProcessingSpawn: false });
    app.combatData.mapId = id;
    app.combatData.isBossWaveReached = false;
    app.combatData.isEnemyRetreating = false;
    return spawn;
}
test('全部200关前30%只刷散怪，切换后严格45秒一轮群怪，保留原时长和固定目标', () => {
    for (const expected of plan.stats) {
        /** 正式解析结果和本关普通怪波次。 */
        const run = stage(expected.id), ordinary = run.waveList.filter(wave => wave.enemySpawnList.every(entry => units[entry.enemyId].unitType === 'enemy'));
        assert.equal(run.plannedDuration, expected.duration);
        assert.equal(run.clusterStartTime, expected.cut);
        assert.equal(run.clusterInterval, 45);
        const groups = ordinary.filter(wave => wave.isClusterWave);
        assert.deepEqual(groups.map(wave => wave.startTime), expected.clusterTimes);
        for (const wave of ordinary) {
            if (wave.startTime < expected.cut) {
                assert.equal(wave.isClusterWave, false);
                assert(wave.startTime + wave.duration <= expected.cut);
            } else { assert.equal(wave.isClusterWave, true); assert.equal(wave.clusterCount, expected.groups); }
        }
        /** 固定目标编号、时刻、数量和仇恨均不得被普通波调整覆盖。 */
        const before = JSON.parse(fs.readFileSync(`outputs/wave-cadence-20261105/backup/runtime/${table('mapData')[expected.id].spawnWave}.json`, 'utf8'));
        const current = table(table('mapData')[expected.id].spawnWave);
        for (const [id, wave] of Object.entries(before)) if (wave.enemyId.some(enemyId => units[enemyId].unitType !== 'enemy')) assert.deepEqual(current[id], wave);
    }
});
test('群怪池包含全部已解锁非召唤普通怪，排除未解锁怪、精英及Boss', () => {
    /** 已实现的召唤技能索引。 */
    const skills = table('enemySkillData');
    const before = JSON.parse(fs.readFileSync('outputs/wave-cadence-20261105/backup/runtime/monsterEcologyData.json', 'utf8'));
    for (const [id, row] of Object.entries(table('monsterEcologyData'))) {
        /** 从旧生态权重确认解锁范围。 */
        const unlocked = new Set();
        for (const [ids, weights] of [[before[id].enemyIds, before[id].weights], [before[id].rareIds, before[id].rareWeights], [before[id].clusterIds, before[id].clusterWeights]]) {
            ids.forEach((enemyId, index) => { if (weights[index] > 0) unlocked.add(enemyId); });
        }
        const eligible = [...unlocked].filter(enemyId => units[enemyId].unitType === 'enemy'
            && !(units[enemyId].useSkill === undefined ? [] : units[enemyId].useSkill).some(skillId => skills[skillId].skillType === 'summoner'));
        assert.deepEqual([...row.clusterIds].sort((left, right) => left - right), eligible.sort((left, right) => left - right));
        for (const enemyId of row.clusterIds) assert.equal(units[enemyId].canCluster, true);
    }
});
test('Boss阶段每波怪物数减半并向上取整，组数、缓存和事件群怪均保留', () => {
    /** 正式配表群怪波次与原值。 */
    const spawn = system(100), wave = spawn.currentStageRuntime.waveList.find(value => value.isClusterWave);
    const before = structuredClone(wave);
    const normal = spawn.buildActiveWaveState(wave);
    app.combatData.isBossWaveReached = true;
    const boss = spawn.buildActiveWaveState(wave);
    assert.equal(boss.clusterSpawnAreas.length, normal.clusterSpawnAreas.length);
    assert.equal(boss.waveRuntime.clusterCount, normal.waveRuntime.clusterCount);
    boss.enemyStateList.forEach((entry, index) => assert.equal(entry.enemySpawnRuntime.count, Math.ceil(normal.enemyStateList[index].enemySpawnRuntime.count / 2)));
    assert.deepEqual(wave, before);
    const event = spawn.buildActiveWaveState({ ...wave, wave: -1 });
    assert.equal(event.enemyStateList[0].enemySpawnRuntime.count, wave.enemySpawnList[0].count);
});
test('白天开场Boss和夜晚Boss均不覆盖新波次，不启用旧30秒程序刷怪', async () => {
    for (const id of [2, 5, 200]) {
        /** 实际配表首领及状态。 */
        const spawn = system(id), wave = spawn.currentStageRuntime.waveList.find(value => value.bossWave);
        await spawn.tryBlockByBossWave(wave, {});
        assert.equal(app.combatData.isBossWaveReached, true);
        assert.equal(spawn._bossSupportElapsed, -1);
        assert.equal(spawn._bossSupportSourceWave, null);
        assert.equal(spawn.currentStageRuntime.clusterInterval, 45);
    }
});
test('计划结束后沿原45秒网格继续群怪，Boss数量减半，满人口不积攒补刷', () => {
    /** 第2关群怪90秒开始，原定300秒结束，下轮应为315秒。 */
    const spawn = system(2);
    app.combatData.isBossWaveReached = true;
    spawn.elapsedBattleTime = 314;
    spawn.updateBossSupportWaves(1);
    assert.equal(spawn.activeWaveStateList.length, 0);
    spawn.elapsedBattleTime = 315;
    spawn.updateBossSupportWaves(1);
    assert.equal(spawn.activeWaveStateList.length, 1);
    assert.equal(spawn.activeWaveStateList[0].isBossSupportCluster, true);
    assert.equal(spawn._bossSupportNextClusterTime, 360);
    assert.equal(spawn.activeWaveStateList[0].enemyStateList[0].enemySpawnRuntime.count, Math.ceil(spawn._bossSupportClusterWave.enemySpawnList[0].count / 2));
    spawn.activeWaveStateList = [];
    spawn.hasReachedEnemyMaxCount = () => true;
    spawn.elapsedBattleTime = 360;
    spawn.updateBossSupportWaves(45);
    spawn.hasReachedEnemyMaxCount = () => false;
    spawn.elapsedBattleTime = 361;
    spawn.updateBossSupportWaves(1);
    assert.equal(spawn.activeWaveStateList.length, 0);
    assert.equal(spawn._bossSupportNextClusterTime, 405);
});
test('新计划刷完源波次后仍等待群怪续刷，不提前关闭调度器', async () => {
    /** 已消耗全部配表波次的调度器。 */
    const spawn = system(2);
    spawn.nextWaveIndex = spawn.currentStageRuntime.waveList.length;
    await spawn.processActiveWaveList();
    assert.equal(spawn.isFinished, false);
    assert.equal(stage(0).clusterInterval, undefined);
});
test('30%边界丢弃受人口阻塞的散怪待刷名额，不延迟到群怪阶段生成', async () => {
    /** 尚未生成的开局普通波次。 */
    const spawn = system(2), wave = spawn.currentStageRuntime.waveList.find(value => !value.isClusterWave && value.enemySpawnList.every(entry => units[entry.enemyId].unitType === 'enemy'));
    const state = spawn.buildActiveWaveState(wave);
    spawn.elapsedBattleTime = spawn.currentStageRuntime.clusterStartTime;
    assert.equal(await spawn.processSingleWave(state), false);
    for (const entry of state.enemyStateList) assert.equal(entry.spawnedCount, entry.enemySpawnRuntime.count);
});
test('Boss阶段续局激活群怪前恢复阶段标记，保留半数量并忽略旧30秒接管字段', async () => {
    /** 恢复到Boss已出场后的下一轮群怪。 */
    const spawn = system(2), boss = spawn.currentStageRuntime.waveList.find(wave => wave.bossWave);
    const wave = spawn.currentStageRuntime.waveList.find(value => value.isClusterWave && value.startTime > boss.startTime);
    spawn.isReady = true;
    spawn.resetBossDeathSettlementState = () => {};
    spawn.restoreSavedEnemy = async () => ({});
    await spawn.resumeFromSaveWave(wave.wave, false, { entries: [{ wave: boss.wave }],
        spawnCounts: [{ wave: boss.wave, entryIndex: 0, count: 1 }], supportElapsedSeconds: 20 });
    assert.equal(app.combatData.isBossWaveReached, true);
    assert.equal(spawn._bossSupportElapsed, -1);
    const restored = spawn.activeWaveStateList.find(state => state.waveRuntime.wave === wave.wave);
    assert.equal(restored.enemyStateList[0].enemySpawnRuntime.count, Math.ceil(wave.enemySpawnList[0].count / 2));
});
test('45秒群怪使用战斗时钟，暂停和Boss死亡退散均停止推进或追加', () => {
    /** 使用正式主循环，只隔离表现、胜利查询和单只生成。 */
    const spawn = system(2);
    Object.assign(spawn, { isReady: true, _isPaused: true, elapsedBattleTime: 314,
        recycleDistantEnemies() {}, updateBossDeathSettlementDelay() {}, updateEnemyCountLog() {},
        updateBossWaveBlockState() {}, checkVictoryCondition() {}, activateReadyWaveList() {}, processActiveWaveList() {} });
    app.commonModel = { gameStatus: true };
    app.combatData.heroData = { node: {} };
    app.combatData.isBossWaveReached = true;
    spawn.processFrameTask(1);
    assert.equal(spawn.elapsedBattleTime, 314);
    assert.equal(spawn.activeWaveStateList.length, 0);
    spawn._isPaused = false;
    spawn.processFrameTask(1);
    assert.equal(spawn.elapsedBattleTime, 315);
    assert.equal(spawn.activeWaveStateList.length, 1);
    app.combatData.isEnemyRetreating = true;
    spawn.processFrameTask(45);
    assert.equal(spawn.elapsedBattleTime, 315);
    assert.equal(spawn.activeWaveStateList.length, 1);
});
