/** 正式测试入口及行为断言。 */
const test = require('node:test');
const assert = require('node:assert/strict');
/** 项目源码加载器，测试直接执行正式方法。 */
const { load, extractClass, readConfig } = require('./phase0TestHelpers.cjs');
/** 正式半场配置解析和存档校验。 */
const { BASE_ENEMY_SPAWN_SCALING, readEnemySpawnScaling, validateEnemySpawnScaling } = load('assets/script/game/battle/systems/spawn/enemyStageBalance.ts');
/** 正式生态分配供常规模式装载使用。 */
const { buildClusterWaveEntries, buildEcologyCounts } = load('assets/script/game/battle/systems/spawn/monsterEcology.ts');
/** 保留独立战斗时钟，验证半场强度不再依赖时间。 */
const app = { combatData: { battleMode: 0, battleTimeSystem: { elapsedSeconds: 0 } } };
/** 正式生成器的出生倍率读取。 */
const Spawn = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', ['isFirstHalf', 'getSpawnScaling'], {
    app, BattleMode: { ENDLESS: 1 }, BASE_ENEMY_SPAWN_SCALING,
});
/** 正式单位初始化数据构建。 */
const Unit = extractClass('assets/script/game/entity/unit/unitController.ts', ['buildSpawnData'], { app });
/** 正式存档校验边界。 */
const Save = extractClass('assets/script/game/globalSystem/battleSaveSystem.ts', ['validateEnemyState'], { validateEnemySpawnScaling });
/** 正式关卡加载器与计时面板，验证二者使用相同的时长规则。 */
const Stage = extractClass('assets/script/game/battle/systems/spawn/enemySpawnData.ts', [
    'buildSpawnRuntime', 'buildWaveRuntime', 'buildStageWarmupSummary', 'sortWaveRuntime', 'sortEndlessWaveRuntime',
    'sortNumber', 'parseRequiredIntegerArray', 'parseRequiredNumber', 'parseOptionalPositiveNumber',
    'assertSameArrayLength', 'parseRequiredPositiveNumber', 'applyPhaseBudget', 'applyMonsterEcology',
], { app, BattleMode: { NORMAL: 0, ENDLESS: 1 }, ENDLESS_SPAWN_WAVE_TABLE_NAME: 'endlessData', BATTLE_CLEAR_EXTEND_SECOND: 30, readEnemySpawnScaling, buildClusterWaveEntries, buildEcologyCounts });
/** 正式倒计时配置读取，不创建引擎界面节点。 */
const Timer = extractClass('assets/script/game/battle/ui/battleCommon/timerPanel.ts', ['readMapClearTime'], {
    app, BattleMode: { ENDLESS: 1 }, ENDLESS_SPAWN_WAVE_TABLE_NAME: 'endlessData', BATTLE_CLEAR_EXTEND_SECOND: 30,
});

test('正式关卡加载器与计时面板对十关时长和倍率的解释一致', () => {
    app.dataConfig = { getTable: readConfig };
    app.combatData.battleMode = 0;
    for (let mapId = 1; mapId <= 10; mapId++) {
        /** 当前关卡的正式加载器。 */
        const stage = Object.assign(new Stage(), { _mapId: mapId, _battleMode: 0 });
        stage.buildSpawnRuntime();
        app.combatData.mapId = mapId;
        assert.equal(stage._currentStageRuntime.plannedDuration, new Timer().readMapClearTime());
        assert.equal(stage._currentStageRuntime.secondHalfScaling.experience, 1.15);
    }
});

test('旧关卡兼容倍率一，缺项、零值、负值和非法数字明确报错', () => {
    assert.equal(readEnemySpawnScaling(undefined), BASE_ENEMY_SPAWN_SCALING);
    for (const input of [[], [1, 1], [1, 0, 1, 1, 1], [1, 1, 1, -1, 1], [1, NaN, 1, 1, 1]]) {
        assert.throws(() => readEnemySpawnScaling(input), /倍率/);
    }
});

test('全部关卡按主表波数过半强化新怪，独立快照和无尽模式保持正确', () => {
    for (const map of Object.values(readConfig('mapData'))) {
        /** 当前关卡完整主表波次。 */
        const waveList = Object.values(readConfig(map.spawnWave));
        /** 当前关卡倍率缓存。 */
        const spawn = Object.assign(new Spawn(), { currentStageRuntime: { firstHalfScaling: BASE_ENEMY_SPAWN_SCALING,
        firstHalfEliteScaling: BASE_ENEMY_SPAWN_SCALING, firstHalfBossScaling: BASE_ENEMY_SPAWN_SCALING,
        secondHalfEliteScaling: readEnemySpawnScaling(map.secondHalfEliteMultiplier === undefined ? map.secondHalfMultiplier : map.secondHalfEliteMultiplier), waveList,
            secondHalfScaling: readEnemySpawnScaling(map.secondHalfMultiplier),
            secondHalfBossScaling: readEnemySpawnScaling(map.secondHalfBossMultiplier) } });
        app.combatData.enemySpawnSystems = spawn;
        app.combatData.battleMode = 0;
        spawn.nextWaveIndex = Math.ceil(waveList.length / 2);
        app.combatData.battleTimeSystem.elapsedSeconds = 9999;
        assert.equal(spawn.getSpawnScaling('enemy').health, 1);
        spawn.nextWaveIndex += 1;
        app.combatData.battleTimeSystem.elapsedSeconds = 0;
        assert.equal(spawn.getSpawnScaling('enemy').health, map.secondHalfMultiplier[0]);
        assert.equal(spawn.getSpawnScaling('elites').attack, (map.secondHalfEliteMultiplier === undefined ? map.secondHalfMultiplier : map.secondHalfEliteMultiplier)[1]);
        assert.equal(spawn.getSpawnScaling('boss').health, map.secondHalfBossMultiplier[0]);
        // 波次不变时，暂停与加时不会改变出生半场。
        assert.equal(spawn.getSpawnScaling('enemy').health, map.secondHalfMultiplier[0]);
        app.combatData.battleTimeSystem.elapsedSeconds = 9999;
        assert.equal(spawn.getSpawnScaling('enemy').health, map.secondHalfMultiplier[0]);
        app.combatData.battleMode = 1;
        assert.equal(spawn.getSpawnScaling('boss').health, 1);
    }
});

test('十波与十一波精确切换半场，时间、波次编号和重复支援不改变边界', () => {
    /** 分别验证偶数和奇数主表波数。 */
    for (const total of [10, 11]) {
        /** 使用不连续编号，半场只按主表顺序计算。 */
        const spawn = Object.assign(new Spawn(), { currentStageRuntime: {
            waveList: Array.from({ length: total }, (_, index) => ({ wave: (index + 1) * 3 })),
        } });
        /** 从尚未开波到主表末波逐项核对。 */
        for (let wave = 0; wave <= total; wave++) {
            spawn.nextWaveIndex = wave;
            app.combatData.battleTimeSystem.elapsedSeconds = wave % 2 === 0 ? 0 : 9999;
            assert.equal(spawn.isFirstHalf, wave <= Math.ceil(total / 2), `${total}波主表进入第${wave}波`);
        }
        // 主表结束后的支援不增加主表波数，持续处于下半场。
        assert.equal(spawn.isFirstHalf, false);
        assert.equal(spawn.currentStageRuntime.waveList.length, total);
    }
});

test('排队跨中场按实际初始化波次强化，已存活、配置缓存和友军召唤物不变', () => {
    /** 当前测试关卡。 */
    const spawn = Object.assign(new Spawn(), { currentStageRuntime: { firstHalfScaling: BASE_ENEMY_SPAWN_SCALING,
        firstHalfEliteScaling: BASE_ENEMY_SPAWN_SCALING, firstHalfBossScaling: BASE_ENEMY_SPAWN_SCALING,
        secondHalfEliteScaling: readEnemySpawnScaling([1.25, 1.15, 1, 1, 1.15]), waveList: Array(10),
        secondHalfScaling: readEnemySpawnScaling([1.25, 1.15, 1, 1, 1.15]),
        secondHalfBossScaling: readEnemySpawnScaling([1.1, 1.1, 1, 1, 1.15]) } });
    app.combatData.enemySpawnSystems = spawn;
    app.combatData.battleMode = 0;
    /** 尚未初始化的对象池请求。 */
    const request = { ...readConfig('unitData')['101'], battleEnemyId: 101, baseMultiplier: 2 };
    /** 正式单位入口。 */
    const unit = new Unit();
    spawn.nextWaveIndex = 5;
    /** 跨中场仍存活的怪物。 */
    const existing = unit.buildSpawnData(request);
    spawn.nextWaveIndex = 6;
    /** 同一时刻排队结束的新目标。 */
    const newborn = unit.buildSpawnData(request);
    assert.equal(existing.health, request.health);
    assert.equal(newborn.health, request.health * 1.25);
    assert.equal(newborn.attack, request.attack * 1.15);
    assert.equal(newborn.baseMultiplier, 2);
    assert.equal(request.spawnScaling, undefined);
    assert.equal(unit.buildSpawnData({ ...request, spawnScaling: BASE_ENEMY_SPAWN_SCALING }).health, request.health);
    assert.equal(unit.buildSpawnData({ ...request, spawnScaling: newborn.spawnScaling }).health, newborn.health);
    /** 套装友军没有敌方生成标记。 */
    const ally = { ...readConfig('unitData')['901'], runtimeCampId: 1 };
    assert.equal(unit.buildSpawnData(ally), ally);
});

test('存档中的出生倍率非法时拒绝恢复，旧存档保持兼容', () => {
    /** 最小合法 Boss 存档。 */
    const entry = { enemyId: 301, position: { x: 0, y: 0, z: 0 }, hp: 100, baseMultiplier: 1, hatred: true, skipBossDeathSettlement: false };
    /** 实际存档校验器。 */
    const save = new Save();
    assert.doesNotThrow(() => save.validateEnemyState(entry, 'boss', { 301: { unitType: 'boss' } }));
    assert.throws(() => save.validateEnemyState({ ...entry, spawnScaling: { health: NaN } }, 'boss', { 301: { unitType: 'boss' } }), /倍率非法/);
});

test('旧经验单位按比例换算，保留等级并限制旧曲线余量，不重复换算新存档', () => {
    /** 本次恢复后的等级和经验记录。 */
    const restored = [];
    class HeroController {}
    /** 只替换构筑与引擎组件边界，保留正式恢复方法。 */
    const restoreApp = { dataConfig: { getTable: readConfig }, heroRuntimeData: { getHeroLevelRuntimeList: () => Object.values(readConfig('expData')) },
        combatData: { heroData: { weapon: { ownedWeaponList: [] },
            stats: { heroData: { expGroupId: 1 }, restoreBattleExperience: (...args) => restored.push(args),
                restoreBattleHealth: hp => assert.equal(hp, 100) },
            node: { getComponent: () => ({ refreshHeroSkillBySources() {} }) } } } };
    /** 正式构筑恢复入口。 */
    const Restore = extractClass('assets/script/game/globalSystem/battleSaveSystem.ts', ['restoreHeroBuild'], { app: restoreApp, HeroController, BattleMode: { ENDLESS: 'endless' } });
    /** 不包含武器和词条的合法恢复数据。 */
    const snapshot = { entryList: [], weaponList: [], colorAffixId: 0, heroLevel: 10, heroExperience: 999, totalBattleExperience: 2000, heroHp: 100 };
    new Restore().restoreHeroBuild(snapshot);
    assert.deepEqual(restored[0], [10, readConfig('expData')['10'].needExp - 1, 40000]);
    new Restore().restoreHeroBuild({ ...snapshot, heroExperience: 100, experienceUnit: 20 });
    assert.deepEqual(restored[1], [10, 100, 2000]);
});
