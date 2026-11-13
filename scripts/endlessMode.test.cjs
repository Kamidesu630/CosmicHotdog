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
/** 只隔离引擎与资源边界，调度和波次状态执行正式代码。 */
const app = { dataConfig: { getTable: readConfig }, commonModel: { gameStatus: true },
    combatData: { mapId: 1, battleMode: 'endless', isEndlessMode: true, currentBattleWave: 0,
        endlessRewardMapId: 1, isEnemyRetreating: false, commonBattleHUD: {
            refreshEndlessWave() {}, showEnemyWaveWarning() {}, refreshBossSettlementCountdown() {},
            async showBossWaveIndicator() {}, async startBossBattle() {},
        } }, battleSaveSystem: { saveCurrentBattle() {} } };
/** 当前波配置的正式构建器。 */
const Stage = extractClass('assets/script/game/battle/systems/spawn/enemySpawnData.ts',
    ['buildEndlessRuntime', 'prepareEndlessWave', 'getCurrentStageRuntime'],
    { app, endlessModeRules: rules, readEnemySpawnScaling });
/** 正式生成、考核阻塞、快照与恢复方法。 */
const Spawn = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', [
    'activateReadyWaveList', 'activateEndlessWave', 'setEndlessWave', 'buildActiveWaveState', 'isWaveFinished',
    'processSingleWave', 'buildNextSpawnTime', 'tryBlockByBossWave', 'getBossSaveData', 'getEnemySaveState',
    'getSaveWaveProgress', 'resumeEndlessWave', 'resumeFromSaveWave', 'resetWaveState', 'updateBossWaveBlockState',
], { app, BattleMode, endlessModeRules: rules, readEnemySpawnScaling, BattleUnitType: { ENEMY: 'enemy' } });

/** 初始化真实状态，只替代对象池、出生坐标及引擎表现。 */
function createSystem(wave = 1) {
    /** 实际登记的敌方单位。 */
    const live = [];
    app.combatData.currentBattleWave = 0;
    app.combatData.isBossWaveReached = false;
    app.combatData.unitRegistrySystem = { getUnitsByType: () => live,
        getUnitByNode: node => live.find(entry => entry.node === node) || null };
    /** 当前波只缓存一份模板。 */
    const data = new Stage();
    data._mapId = 1;
    data.buildEndlessRuntime(maps);
    data.prepareEndlessWave(wave);
    /** 正式调度器状态。 */
    const system = Object.assign(new Spawn(), {
        enemySpawnData: data, currentStageRuntime: data.getCurrentStageRuntime(), _unitAllData: units,
        _bossSpawnCountMap: new Map(), _bossSupportClusterInterval: 30, isReady: true,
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
        system._endlessWaveState = system.buildActiveWaveState(data.prepareEndlessWave(wave));
        system.activeWaveStateList.push(system._endlessWaveState);
        system.nextWaveIndex = 1;
    }
    /** 击杀使用与正式单位注册表相同的出生人口扣减。 */
    function kill(runtime) {
        if (runtime.population) runtime.population.remaining -= 1;
        live.splice(live.indexOf(runtime), 1);
    }
    return { system, data, live, kill };
}

/** 使用正式单波生成方法完成当前即时集群。 */
async function spawnCurrent(system) {
    /** 当前正式主波。 */
    const state = system._endlessWaveState;
    for (let count = 0; !system.isWaveFinished(state); count++) {
        assert.ok(count < 2000, '当前波应完成生成');
        assert.equal(await system.processSingleWave(state), true);
    }
}

test('五波难度、物种过渡、全物种混搭以及战力锚点保持设计口径', () => {
    assert.equal(rules.getPower(50), 10000);
    assert.equal(rules.getPower(100), 20000);
    assert.equal(rules.getPower(200), 30000);
    assert.equal(rules.getPower(300), 40000);
    assert.equal(rules.getPower(400), 50000);
    assert.equal(rules.getPower(6), rules.getPower(10));
    assert.deepEqual([50, 100, 200, 300].map(wave => rules.getMapId(wave, maps)), [25, 50, 75, 100]);
    assert.equal(rules.buildWave(1, maps, elites).isClusterWave, false);
    assert.equal(rules.buildWave(2, maps, elites).clusterCount, 1);
    assert.deepEqual(rules.buildWave(6, maps, elites).enemySpawnList.map(entry => [entry.enemyId, entry.count]), [[110, 5], [101, 5]]);
    assert.deepEqual(rules.buildWave(11, maps, elites).enemySpawnList.map(entry => entry.enemyId), [101]);
    assert.deepEqual(rules.buildWave(16, maps, elites).enemySpawnList.map(entry => entry.enemyId), [101, 108]);
    assert.equal(rules.buildWave(86, maps, elites).enemySpawnList.some(entry => entry.enemyId === 110), false);
    assert.ok(rules.buildWave(111, maps, elites).clusterCount > rules.buildWave(86, maps, elites).clusterCount);
    assert.throws(() => rules.buildWave(0, maps, elites), /波次非法/);
});

test('小考核按主线精英顺序轮换并累加组合，大考核常规集群只带一只首领', () => {
    for (let index = 0; index < elites.length; index++) {
        /** 本轮小考核，首领考核不消耗精英序号。 */
        const wave = rules.buildWave(5 + index * 10, maps, elites);
        assert.deepEqual(wave.enemySpawnList.filter(entry => units[entry.enemyId].unitType === 'elites').map(entry => entry.enemyId), [elites[index]]);
    }
    assert.equal(rules.buildWave(5 + elites.length * 10, maps, elites).enemySpawnList
        .filter(entry => units[entry.enemyId].unitType === 'elites').length, 2);
    for (const wave of [10, 20, 100, 300, 1000]) {
        /** 首领与常规集群同波，不能按群数复制首领。 */
        const row = rules.buildWave(wave, maps, elites);
        assert.equal(row.bossWave, true);
        assert.deepEqual(row.enemySpawnList.filter(entry => units[entry.enemyId].unitType === 'boss').map(entry => entry.count), [1]);
        assert.ok(row.enemySpawnList.some(entry => units[entry.enemyId].unitType === 'enemy'));
    }
    assert.deepEqual([10, 20, 30].map(wave => rules.getBossLevel(wave)), [1, 4, 7]);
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
    await spawnCurrent(current);
    current._endlessWaveState.population.remaining = 4;
    current.elapsedBattleTime = 10;
    current.activateReadyWaveList();
    assert.equal(app.combatData.currentBattleWave, 7);
    assert.equal(current.currentStageRuntime.waveMap.size, 1);
    assert.equal(system.getSaveWaveProgress().wave, 1001);
});

test('常规波自然刷新45秒，精英仍存活时即使超时也不能进入下一波', async () => {
    /** 常规集群没有达到提前比例，满45秒才刷新。 */
    const normal = createSystem(6).system;
    await spawnCurrent(normal);
    normal.elapsedBattleTime = 44.9;
    normal.activateReadyWaveList();
    assert.equal(app.combatData.currentBattleWave, 6);
    normal.elapsedBattleTime = 45;
    normal.activateReadyWaveList();
    assert.equal(app.combatData.currentBattleWave, 7);
    /** 清完普通怪仍需等待考核精英。 */
    const { system, live, kill } = createSystem(5);
    await spawnCurrent(system);
    for (const runtime of [...live]) if (runtime.controller.unitType === 'enemy') kill(runtime);
    system.elapsedBattleTime = 100;
    system.activateReadyWaveList();
    assert.equal(app.combatData.currentBattleWave, 5);
    kill(live.find(runtime => runtime.controller.unitType === 'elites'));
    system.activateReadyWaveList();
    assert.equal(app.combatData.currentBattleWave, 6);
});

test('首领波先生成常规集群再生成一只首领，支援不加波数，拾取完成才进下一波', async () => {
    /** 使用真实混合波逐只出生，验证小怪不会提前锁成首领节点。 */
    const { system, live, kill } = createSystem(10);
    await system.processSingleWave(system._endlessWaveState);
    assert.equal(system._isBossWaveBlocked, false);
    await spawnCurrent(system);
    assert.equal(system._isBossWaveBlocked, true);
    assert.equal(system._blockingBossNode.id, 301);
    assert.equal(live.filter(entry => entry.controller.unitType === 'boss').length, 1);
    system.elapsedBattleTime = 45;
    system.activateReadyWaveList();
    assert.ok(system._endlessBossSupportState);
    assert.equal(system._endlessBossSupportState.waveRuntime.bossWave, false);
    assert.equal(app.combatData.currentBattleWave, 10);
    kill(live.find(entry => entry.controller.unitType === 'boss'));
    system._isBossDeathSettlementActive = true;
    system.updateBossWaveBlockState();
    system.activateReadyWaveList();
    assert.equal(app.combatData.currentBattleWave, 10);
    system._isBossDeathSettlementActive = false;
    system._endlessBossPickupFinished = true;
    system.updateBossWaveBlockState();
    system.activateReadyWaveList();
    assert.equal(app.combatData.currentBattleWave, 11);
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
        assert.equal(resumed.live.length, saved.entries.length + saved.endlessWave.elites.length);
        await spawnCurrent(resumed.system);
        assert.equal(resumed.live.filter(entry => entry.controller.unitType === 'elites').length, saved.endlessWave.elites.length);
        assert.equal(resumed.live.filter(entry => entry.controller.unitType === 'boss').length, saved.entries.length);
        assert.equal(resumed.system.getSaveWaveProgress().wave, wave);
    }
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
    assert.deepEqual(first.system.getBossSaveData().endlessWave, { spawnedCounts: [0], elites: [] });
    assert.deepEqual(first.system.getSaveWaveProgress(), { wave: 1, isBossWave: false });
    /** 首领入场时实际HUD可能触发跨帧暂停或切后台存档。 */
    const { system } = createSystem(10);
    const original = app.combatData.commonBattleHUD.showBossWaveIndicator;
    app.combatData.commonBattleHUD.showBossWaveIndicator = async () => {
        /** 表现内部取得的正式快照。 */
        const saved = system.getBossSaveData();
        assert.equal(saved.entries.length, 1);
        assert.equal(saved.endlessWave.spawnedCounts.at(-1), 1);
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

test('恢复首领拾取阶段只等待剩余拾取，不重新生成该波常规怪', async () => {
    /** 首领死亡时的正式快照。 */
    const original = createSystem(10);
    await spawnCurrent(original.system);
    original.kill(original.live.find(entry => entry.controller.unitType === 'boss'));
    original.system._isBossDeathSettlementActive = true;
    original.system._bossDeathSettlementRemainingTime = 3;
    const saved = original.system.getBossSaveData();
    /** 拾取阶段直接恢复，不能再刷出整批普通怪。 */
    const resumed = createSystem();
    await resumed.system.resumeFromSaveWave(10, true, saved);
    assert.equal(resumed.system._isBossDeathSettlementActive, true);
    assert.equal(resumed.system._bossDeathSettlementRemainingTime, 3);
    assert.equal(resumed.system.isWaveFinished(resumed.system._endlessWaveState), true);
    assert.equal(resumed.live.length, 0);
    resumed.system._isBossDeathSettlementActive = false;
    resumed.system._endlessBossPickupFinished = true;
    resumed.system.activateReadyWaveList();
    assert.equal(app.combatData.currentBattleWave, 11);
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

test('无尽存档拒绝重复精英与首领生成进度矛盾，避免重刷奖励', async () => {
    /** 使用正式校验方法处理外部存档边界。 */
    const Validator = extractClass('assets/script/game/globalSystem/battleSaveSystem.ts',
        ['validateEndlessWaveState', 'validateEnemyState'], { validateEnemySpawnScaling });
    const validator = new Validator();
    /** 精英存活快照不能超过已经生成的名额。 */
    const elite = createSystem(5);
    await spawnCurrent(elite.system);
    const snapshot = { bosses: elite.system.getBossSaveData() };
    const wave = rules.buildWave(5, maps, elites);
    validator.validateEndlessWaveState(snapshot, wave, units);
    snapshot.bosses.endlessWave.elites.push({ ...snapshot.bosses.endlessWave.elites[0] });
    assert.throws(() => validator.validateEndlessWaveState(snapshot, wave, units), /存活精英/);
    /** 首领记录的生成数量必须和当前波进度一致。 */
    const boss = createSystem(10);
    await spawnCurrent(boss.system);
    const bossSnapshot = { bosses: boss.system.getBossSaveData() };
    bossSnapshot.bosses.spawnCounts[0].count = 0;
    assert.throws(() => validator.validateEndlessWaveState(bossSnapshot, rules.buildWave(10, maps, elites), units), /进度不一致/);
});
