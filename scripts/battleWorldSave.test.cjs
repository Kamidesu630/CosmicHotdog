/** 测试入口与行为断言 */
const test = require('node:test');
const assert = require('node:assert/strict');
/** 提取正式方法，替换引擎边界 */
const { extractClass } = require('./phase0TestHelpers.cjs');
/** 正式半场倍率与存档校验依赖。 */
const { BASE_ENEMY_SPAWN_SCALING, validateEnemySpawnScaling } = require('./phase0TestHelpers.cjs').load('assets/script/game/battle/systems/spawn/enemyStageBalance.ts');
/** 测试用世界坐标 */
class Vec3 {
    constructor(x = 0, y = 0, z = 0) { Object.assign(this, { x, y, z }); }
}
/** 最小战斗上下文 */
const app = { combatData: { unitRegistrySystem: { getUnitsByType: () => [] } } };
/** 正式波次存档与恢复方法 */
const Spawn = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', [
    'resumeFromSaveWave', 'validateSaveWave', 'resetWaveState', 'resetBossDeathSettlementState',
    'buildActiveWaveState', 'buildNextSpawnTime', 'getBossSaveData', 'getEnemySaveState', 'restoreSavedEnemy',
    'spawnQuestElite', 'getSaveWaveProgress', 'activateReadyWaveList', 'hasClearedPreviousEnemyForWave',
    'activateRemainingWaveList', 'isRemainingWaveReady', 'buildSequenceWaveState',
    'tryActivateDaytimeBossAfterMainWaves', 'triggerFirstStageSkeletonQuest',
], { buildClusterWaveEntries: require('./phase0TestHelpers.cjs').load('assets/script/game/battle/systems/spawn/monsterEcology.ts').buildClusterWaveEntries, app, Vec3, BASE_ENEMY_SPAWN_SCALING, BattleMode: { NORMAL: 'normal', ENDLESS: 'endless' }, BattleUnitType: { ENEMY: 'enemy' }, ELITE_INDICATOR_ICON_PATH: 'elite' });
/** 正式宝箱读写和地块加载方法 */
const Boxes = extractClass('assets/script/game/battle/systems/treasureBoxSystem.ts', [
    'getSaveData', 'restoreSaveData', 'onChunkGenerated',
], { Vec3, app });
/** 正式支线存档方法 */
const Panel = extractClass('assets/script/game/battle/ui/battleCommon/battleQuestPanel.ts', [
    'getSideQuestSaveData',
], { app, BattleMode: { NORMAL: 'normal' }, BattleUnitType: { ENEMY: 'enemy' } });
/** 正式存档目标校验 */
const Save = extractClass('assets/script/game/globalSystem/battleSaveSystem.ts', ['validateEnemyState'], { validateEnemySpawnScaling });

/** 建立 Boss 波和后续普通波的真实调度上下文 */
function createSpawn() {
    /** Boss 及普通怪的来源波次 */
    const waves = [
        { wave: 1, startTime: 0, bossWave: true, hatred: false, isClusterWave: false,
            enemySpawnList: [{ enemyId: 301, count: 2, spawnInterval: 0 }, { enemyId: 101, count: 5, spawnInterval: 0 }] },
        { wave: 2, startTime: 20, bossWave: false, isClusterWave: false,
            enemySpawnList: [{ enemyId: 101, count: 10, spawnInterval: 0 }] },
    ];
    /** 恢复后的目标与表现记录 */
    const restored = [];
    /** 正式调度方法实例 */
    const system = Object.assign(new Spawn(), {
        isReady: true, _bossSpawnCountMap: new Map(),
        _unitAllData: { '301': { unitType: 'boss' }, '101': { unitType: 'enemy' }, '201': { unitType: 'elites' } },
        currentStageRuntime: { waveList: waves, waveMap: new Map(waves.map(wave => [wave.wave, wave])) },
        restoreSavedEnemy: async entry => { restored.push(entry); return { entry }; },
        tryBlockByBossWave: async () => {},
    });
    return { system, restored, waves };
}

/** 独立保存的 Boss 状态 */
function bossState() {
    return { enemyId: 301, position: { x: 8000, y: -1000, z: 0 }, hp: 123,
        baseMultiplier: 0.7, hatred: false, skipBossDeathSettlement: false, wave: 1, entryIndex: 0 };
}

test('Boss 波开始尚未生成时读档，保留该波生成任务', async () => {
    /** Boss 波起点恢复上下文 */
    const { system, restored } = createSpawn();
    await system.resumeFromSaveWave(1, true, { entries: [], spawnCounts: [{ wave: 1, entryIndex: 0, count: 0 }] });
    assert.equal(restored.length, 0);
    assert.equal(system.activeWaveStateList[0].enemyStateList[0].spawnedCount, 0);
    assert.equal(system.nextWaveIndex, 1);
});

test('Boss 战主动存档后恢复生命状态，跳过已生成数量并保留未生成 Boss', async () => {
    /** 部分 Boss 已生成的恢复上下文 */
    const { system, restored } = createSpawn();
    /** 本次保存的 Boss */
    const entry = bossState();
    await system.resumeFromSaveWave(1, true, { entries: [entry], spawnCounts: [{ wave: 1, entryIndex: 0, count: 1 }] });
    assert.deepEqual(restored, [entry]);
    assert.equal(system.activeWaveStateList[0].enemyStateList[0].spawnedCount, 1);
    assert.equal(system.activeWaveStateList[0].enemyStateList[1].spawnedCount, 0);
});

test('普通波存档仍恢复前置白天 Boss，不重开前置波', async () => {
    /** 跨普通波的恢复上下文 */
    const { system, restored } = createSpawn();
    await system.resumeFromSaveWave(2, false, { entries: [bossState()], spawnCounts: [{ wave: 1, entryIndex: 0, count: 2 }] });
    assert.equal(restored.length, 1);
    assert.equal(system.nextWaveIndex, 2);
    assert.equal(system.activeWaveStateList.length, 1);
    assert.equal(system.activeWaveStateList[0].waveRuntime.wave, 2);
    assert.equal(system.elapsedBattleTime, 20);
});

test('普通波开始时前置 Boss 尚未全部生成，读档仅续生成缺少的 Boss', async () => {
    /** 前置波尚有生成任务的恢复上下文 */
    const { system } = createSpawn();
    await system.resumeFromSaveWave(2, false, { entries: [bossState()], spawnCounts: [{ wave: 1, entryIndex: 0, count: 1 }] });
    assert.equal(system.activeWaveStateList.length, 2);
    assert.equal(system.activeWaveStateList[1].enemyStateList[0].spawnedCount, 1);
    assert.equal(system.activeWaveStateList[1].enemyStateList[1].spawnedCount, 5);
});

test('第200关开局触发后立即存档，恢复同时开始的小怪波且不重复恢复Boss任务', async () => {
    /** 使用正式关卡构建结果，不依赖同一时刻波次的历史编号。 */
    const runtime = require('./balanceV2.cjs').stage(200);
    /** 当前开局共同触发的普通怪波和首领波。 */
    const initialWaves = runtime.waveList.filter(wave => wave.startTime === 0);
    const bossWave = initialWaves.find(wave => wave.bossWave);
    const normalWave = initialWaves.find(wave => !wave.bossWave);
    /** 正式怪物类型配置。 */
    const units = require('./phase0TestHelpers.cjs').readConfig('unitData');
    /** 开局触发与保存上下文。 */
    const { system } = createSpawn();
    system.currentStageRuntime = runtime;
    system._unitAllData = units;
    system.resetWaveState();
    app.combatData.battleMode = 'normal';
    app.battleSaveSystem = { saveCurrentBattle() {} };
    system.activateReadyWaveList();
    /** 存档记录同一时刻最后入队的波次，不假定最后一波必为Boss。 */
    const saved = system.getSaveWaveProgress();
    assert.deepEqual(saved, { wave: initialWaves.at(-1).wave, isBossWave: initialWaves.at(-1).bossWave });
    await system.resumeFromSaveWave(saved.wave, saved.isBossWave, { entries: [], spawnCounts: [] });
    assert.deepEqual(system.activeWaveStateList.map(state => state.waveRuntime.wave), initialWaves.map(wave => wave.wave));
    /** 普通怪的恢复状态按当前实际来源定位。 */
    const ordinary = system.activeWaveStateList.find(state => state.waveRuntime.wave === normalWave.wave);
    assert.equal(ordinary.enemyStateList[0].spawnedCount, 0);
    assert.equal(ordinary.enemyStateList[0].nextSpawnTime, 0);
    assert.equal(ordinary.enemyStateList[0].enemySpawnRuntime.count, normalWave.enemySpawnList[0].count);
    system.activateReadyWaveList();
    assert.equal(system.activeWaveStateList.length, 2);
    /** 已生成Boss续局时保留进度，小怪仍从头生成。 */
    await system.resumeFromSaveWave(saved.wave, saved.isBossWave, {
        entries: [{ ...bossState(), wave: bossWave.wave }], spawnCounts: [{ wave: bossWave.wave, entryIndex: 0, count: 1 }],
    });
    assert.equal(system.activeWaveStateList.find(state => state.waveRuntime.wave === normalWave.wave).enemyStateList[0].spawnedCount, 0);
    assert.equal(system.activeWaveStateList.find(state => state.waveRuntime.wave === bossWave.wave).enemyStateList[0].spawnedCount, 1);
});

test('旧存档沿用原波次恢复，Boss 已死亡的生成进度不会重刷', async () => {
    /** 旧存档恢复实例 */
    const old = createSpawn();
    await old.system.resumeFromSaveWave(1, true);
    assert.equal(old.system.activeWaveStateList[0].enemyStateList[0].spawnedCount, 0);
    /** 已完成生成但 Boss 已死亡的恢复实例 */
    const dead = createSpawn();
    await dead.system.resumeFromSaveWave(1, true, { entries: [], spawnCounts: [{ wave: 1, entryIndex: 0, count: 2 }] });
    assert.equal(dead.restored.length, 0);
    assert.equal(dead.system.activeWaveStateList[0].enemyStateList[0].spawnedCount, 2);
});

test('独立目标恢复使用存档位置倍率血量与仇恨，不重新随机位置', async () => {
    /** 正式独立目标恢复方法实例 */
    const system = new Spawn();
    /** 对象池初始化捕获结果 */
    let created;
    /** 目标控制器 */
    const controller = { unitStats: { currentHp: 1000 } };
    system.ensureEnemyPoolLoaded = async () => {};
    system.spawnEnemyByInitData = async (id, position, multiplier, data) => { created = { id, position, multiplier, data }; return {}; };
    app.combatData.unitRegistrySystem.getUnitByNode = () => ({ controller });
    await system.restoreSavedEnemy(bossState());
    assert.deepEqual({ ...created.position }, bossState().position);
    assert.equal(created.multiplier, 0.7);
    assert.equal(created.data.hatred, false);
    assert.equal(controller.unitStats.currentHp, 123);
});

test('Boss 存档只记录存活 Boss，坐标和生成进度不会被后续运行修改', () => {
    /** 正式 Boss 保存方法实例 */
    const system = Object.assign(new Spawn(), { currentStageRuntime: { advanceByRemaining: false }, _bossSpawnCountMap: new Map([['1:0', { wave: 1, entryIndex: 0, count: 1 }]]) });
    /** 当前 Boss 的动态坐标 */
    const position = { x: 7000, y: -800, z: 0 };
    /** 存活 Boss、普通精英和已死亡 Boss */
    const controllers = ['boss', 'elites', 'boss'].map((unitType, index) => ({
        unitData: { unitType, battleEnemyId: 301, battleSpawnWave: 1, battleSpawnEntryIndex: 0 },
        unitStats: { currentHp: index === 2 ? 0 : 123 }, node: { worldPosition: position },
        baseMultiplier: 0.7, getSaveHatred: () => false,
    }));
    app.combatData.unitRegistrySystem.getUnitsByType = () => controllers.map(controller => ({ controller }));
    /** 当时生成的独立快照 */
    const snapshot = system.getBossSaveData();
    position.x = 9000;
    system._bossSpawnCountMap.get('1:0').count = 2;
    assert.equal(snapshot.entries.length, 1);
    assert.equal(snapshot.entries[0].position.x, 7000);
    assert.equal(snapshot.spawnCounts[0].count, 1);
});

test('Boss 死亡期间的主动存档恢复结算，不因没有存活 Boss 卡住关卡', async () => {
    /** 已击杀 Boss 的恢复上下文 */
    const { system } = createSpawn();
    /** 主线完成恢复次数 */
    let recorded = 0;
    /** 夜晚Boss任务恢复激活次数 */
    let activated = 0;
    /** 恢复后的HUD倒计时 */
    const displayed = [];
    app.combatData.commonBattleHUD = { refreshBossSettlementCountdown: seconds => displayed.push(seconds), activateNightBossQuest: () => activated++, recordMainQuestBossKilled: () => recorded++ };
    app.combatData.dropRegistrySystem = { hasPendingBossBoxes: false };
    await system.resumeFromSaveWave(1, true, { entries: [], spawnCounts: [{ wave: 1, entryIndex: 0, count: 2 }],
        settlement: { remainingSeconds: 5, ready: false } });
    assert.equal(system._isBossDeathSettlementActive, true);
    assert.equal(system._bossDeathSettlementRemainingTime, 5);
    assert.equal(recorded, 1);
    assert.equal(activated, 1);
    assert.deepEqual(displayed, [5]);
});

test('Boss 第十至十一秒的收取宽限期读档保留剩余时间，HUD 显示零', async () => {
    /** 进入收取宽限阶段的存档恢复环境 */
    const { system } = createSpawn();
    /** 恢复后的倒计时显示 */
    const displayed = [];
    app.combatData.commonBattleHUD = { refreshBossSettlementCountdown: seconds => displayed.push(seconds),
        activateNightBossQuest() {}, recordMainQuestBossKilled() {},
    };
    app.combatData.dropRegistrySystem = { hasPendingBossBoxes: false };
    await system.resumeFromSaveWave(1, true, { entries: [], spawnCounts: [{ wave: 1, entryIndex: 0, count: 2 }],
        settlement: { remainingSeconds: -0.25, ready: false } });
    assert.equal(system._isBossDeathSettlementActive, true);
    assert.equal(system._bossDeathSettlementRemainingTime, -0.25);
    assert.deepEqual(displayed, [0]);
    assert.equal(system.getBossSaveData().settlement.remainingSeconds, -0.25);
});

test('支线精英读档恢复原位置血量，仍绑定原任务实例', async () => {
    /** 正式精英生成方法实例 */
    const system = new Spawn();
    /** 支线精英存档 */
    const saved = { ...bossState(), enemyId: 201, baseMultiplier: 2, hp: 77 };
    /** 捕获恢复时的生成参数 */
    let created;
    /** 恢复后的精英控制器 */
    const controller = { unitStats: { currentHp: 1000 } };
    Object.assign(system, { waitUntilReady: async () => {}, ensureEnemyPoolLoaded: async () => {},
        _unitAllData: { '201': { unitType: 'elites' } }, findSpawnWorldPosition: () => { throw new Error('不应重新随机出生点'); },
        spawnEnemyByInitData: async (id, position, multiplier, data) => { created = { id, position, multiplier, data }; return {}; } });
    app.combatData.unitRegistrySystem.getUnitByNode = () => ({ controller });
    app.combatData.mapId = 1;
    app.combatData.commonBattleHUD.showTargetIndicator = async () => {};
    app.dataConfig = { getTable: () => ({ '1': { globalMultiplier: 1 } }) };
    await system.spawnQuestElite(201, 9, () => true, saved);
    assert.deepEqual({ ...created.position }, saved.position);
    assert.equal(created.multiplier, 2);
    assert.equal(created.data.battleQuestInstanceId, 9);
    assert.equal(controller.unitStats.currentHp, 77);
});

test('只记录有效任务精英，普通精英忽略，再次保存不沿用旧目标位置', () => {
    /** 当前任务保存条目 */
    const entries = [{ instanceId: 9, enemyId: 201, targetState: { hp: 999 } }];
    /** 有任务标记及无标记的精英 */
    const controllers = [{ unitData: { unitType: 'elites', battleQuestInstanceId: 9 }, unitStats: { currentHp: 77 } },
        { unitData: { unitType: 'elites' }, unitStats: { currentHp: 100 } }];
    app.combatData.battleMode = 'normal';
    app.combatData.battleTimeSystem = { elapsedSeconds: 30 };
    app.combatData.unitRegistrySystem.getUnitsByType = () => controllers.map(controller => ({ controller }));
    app.combatData.enemySpawnSystems = { getEnemySaveState: controller => ({ hp: controller.unitStats.currentHp }) };
    /** 正式面板存档实例 */
    const panel = Object.assign(new Panel(), { _sideQuestSystem: { getSaveData: () => ({ entries }) }, _obelisks: new Map(), _skeletonQuests: new Map() });
    assert.deepEqual(panel.getSideQuestSaveData().entries[0].targetState, { hp: 77 });
    app.combatData.unitRegistrySystem.getUnitsByType = () => [];
    assert.equal(panel.getSideQuestSaveData().entries[0].targetState, undefined);
});

test('已知宝箱位置和开箱状态跨存档保留，未出宝箱地块不重抽，未知地块正常抽取', () => {
    /** 保存前宝箱记录 */
    const first = Object.assign(new Boxes(), { _chunkRollMap: new Map([
        ['0,0', new Vec3(10, 20, 0)], ['1,0', new Vec3(1200, 30, 0)], ['2,0', null],
    ]), _openedChunkSet: new Set(['1,0']), _extraBoxMap: new Map() });
    /** 模拟真实 JSON 存取后的数据 */
    const snapshot = JSON.parse(JSON.stringify(first.getSaveData()));
    /** 恢复后的生成位置记录 */
    const spawned = [];
    /** 未知地块的抽取次数 */
    let rolls = 0;
    /** 读取后的宝箱系统 */
    const after = Object.assign(new Boxes(), { _chunkRollMap: new Map(), _openedChunkSet: new Set(),
        _startingChunkKey: '0,0',
        _extraBoxMap: new Map(), _extraBoxesByChunk: new Map(), _activeExtraBoxIds: new Set(),
        _rewardData: { shouldSpawn: () => { rolls++; return true; } },
        findSpawnPosition: () => new Vec3(4000, 0, 0), spawnBox: (key, id, position) => spawned.push({ key, position }) });
    after.restoreSaveData(snapshot);
    for (const x of [0, 1, 2, 3]) after.onChunkGenerated({ x, y: 0 }, x);
    assert.equal(rolls, 1);
    assert.deepEqual(spawned.map(value => value.key), ['0,0', '3,0']);
    assert.deepEqual({ ...spawned[0].position }, { x: 10, y: 20, z: 0 });
    assert.equal(after.getSaveData().find(entry => entry.chunkKey === '1,0').opened, true);
});

test('非法目标和重复宝箱存档显式报错，旧宝箱存档允许没有记录', () => {
    /** 正式目标校验实例 */
    const save = new Save();
    assert.throws(() => save.validateEnemyState({ ...bossState(), hp: 0 }, 'boss', { '301': { unitType: 'boss' } }), /状态非法/);
    assert.throws(() => save.validateEnemyState(bossState(), 'elites', { '301': { unitType: 'boss' } }), /状态非法/);
    /** 正式宝箱恢复实例 */
    const boxes = Object.assign(new Boxes(), { _chunkRollMap: new Map(), _openedChunkSet: new Set() });
    boxes.restoreSaveData(undefined);
    assert.equal(boxes._chunkRollMap.size, 0);
    assert.throws(() => boxes.restoreSaveData([{ chunkKey: '0,0', position: null, opened: false },
        { chunkKey: '0,0', position: null, opened: false }]), /宝箱存档记录非法/);
});
