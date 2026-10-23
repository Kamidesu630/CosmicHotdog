'use strict';
/** 测试入口、断言及正式源码执行工具。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { extractClass, readConfig } = require('./phase0TestHelpers.cjs');
const { loadSource } = require('./combatPowerTestHelpers.cjs');
/** 共享配置读取器的正式模块位置。 */
const configPath = 'assets/script/game/entity/unit/enemySkillConfig.ts';

/** 仅替换数据入口，参数解析与缓存仍执行正式代码。 */
function createContext(overrides = {}) {
    const app = { dataConfig: { getTable: name => Object.hasOwn(overrides, name) ? overrides[name] : readConfig(name) } };
    return { app, ...loadSource(configPath, app) };
}

/** 运行普通特殊怪真实初始化，隔离普通追踪脑的引擎依赖。 */
function createBrain(unitId, context = createContext()) {
    const Brain = extractClass('assets/script/game/entity/unit/specialEnemyBrain.ts', ['addListener','cancelSpecialBehavior'], context);
    Object.setPrototypeOf(Brain.prototype, { addListener() {} });
    const brain = Object.assign(new Brain(), { _castRemaining: 0, _castVersion: 0, _indicator: null,
        unitController: { unitData: readConfig('unitData')[unitId] } });
    return brain;
}

test('普通怪技能参数由分表读取，单位表不再持有旧技能字段', () => {
    const units = readConfig('unitData');
    for (const unit of Object.values(units)) {
        for (const field of ['triggerRange','castDuration','effectRadius','behaviorCooldown','skillDamageMultiplier','resistanceType']) {
            assert.equal(Object.hasOwn(unit, field), false);
        }
    }
    const witch = createBrain(104);
    witch.addListener();
    assert.equal(witch._behavior, 'summoner');
    assert.equal(witch._castDuration, 3);
    assert.equal(witch._cooldownSeconds, 12);
    assert.deepEqual(witch._summonUnitIds, [101]);
    assert.deepEqual(witch._summonCounts, [2]);
    const lantern = createBrain(152);
    lantern.addListener();
    assert.equal(lantern._damageMultiplier, 2);
    assert.equal(lantern._triggerRangeSq, 10000);
    const bell = createBrain(103);
    bell.addListener();
    assert.equal(bell._slowPercent, 30);
    assert.equal(bell._slowDuration, 5);
});

test('修改召唤目标与次数立即作用于初始化，非法目标及错位数量明确报错', () => {
    const row = readConfig('summonUnits')[1];
    const configured = { ...row, summonUnitIds: [101,152], summonCounts: [4,2], spawnRadius: 75, cooldown: 7 };
    const witch = createBrain(104, createContext({ summonUnits: { 1: configured } }));
    witch.addListener();
    assert.deepEqual(witch._summonUnitIds, [101,152]);
    assert.deepEqual(witch._summonCounts, [4,2]);
    assert.equal(witch._spawnRadius, 75);
    assert.equal(witch._cooldownSeconds, 7);
    for (const fields of [ { summonUnitIds: [999999] }, { summonCounts: [1,2] }, { summonCounts: [0] },
        { summonCounts: [1.5] }, { summonUnitIds: [301] }, { spawnRadius: -1 } ]) {
        assert.throws(() => createBrain(104, createContext({ summonUnits: { 1: { ...row, ...fields } } })).addListener(), /召唤目标、数量或出生半径非法/);
    }
});

test('编号与等级共用缓存，缺失、重复或错误激活方式不静默忽略', () => {
    let reads = 0;
    const app = { dataConfig: { getTable(name) { reads++; return readConfig(name); } } };
    const { getEnemySkillConfig } = loadSource(configPath, app);
    const first = getEnemySkillConfig(302);
    assert.equal(getEnemySkillConfig(302), first);
    assert.equal(reads, 2);
    assert.throws(() => getEnemySkillConfig(302, 2), /缺少技能等级配置/);
    assert.throws(() => getEnemySkillConfig(302, 0), /正整数/);
    const row = readConfig('summonUnits')[1];
    const duplicate = createContext({ summonUnits: { a: row, b: row } });
    assert.throws(() => duplicate.getEnemySkillConfig(302), /等级配置重复/);
    const index = readConfig('enemySkillData');
    index[302].activationType = 'UNKNOWN';
    assert.throws(() => createContext({ enemySkillData: index }).getEnemySkillConfig(302), /技能索引配置非法/);
});

test('减伤读取表内比例且对象池重用重置，被动不进入精英主动施法列表', async () => {
    const table = readConfig('damageResistance');
    table[2].reductionPercent = 25;
    const context = createContext({ damageResistance: table });
    const Stats = extractClass('assets/script/game/entity/unit/unitStats.ts', ['initializePassiveSkills'], context);
    const stats = Object.assign(new Stats(), { unitController: { unitData: readConfig('unitData')[106] } });
    stats.initializePassiveSkills();
    assert.equal(stats._rangedDamageMultiplier, 0.75);
    assert.equal(stats._meleeDamageMultiplier, 1);
    stats.unitController.unitData = readConfig('unitData')[105];
    stats.initializePassiveSkills();
    assert.equal(stats._rangedDamageMultiplier, 1);
    assert.equal(stats._meleeDamageMultiplier, 0.5);
    stats.unitController.unitData = readConfig('unitData')[101];
    stats.initializePassiveSkills();
    assert.equal(stats._meleeDamageMultiplier, 1);
    const Elite = extractClass('assets/script/game/entity/unit/eliteBrain.ts', ['initializeEliteSkillRuntime'], context);
    const loaded = [];
    const elite = Object.assign(new Elite(), { _runtimeVersion: 1, readUseSkillIdList: () => [201,305],
        loadEliteSkillRuntime: async id => { loaded.push(id); return { skillId: id }; } });
    await elite.initializeEliteSkillRuntime(1);
    assert.deepEqual(loaded, [201]);
    assert.equal(elite._eliteSkillRuntimeList.length, 1);
});

test('混合目标按配置生成且满员仍召唤，异步等待期间施法者消失则停止', async () => {
    const owner = { node: { worldPosition: { clone: () => ({ x:0,y:0,z:0 }) } }, unitStats: { isDead: false }, baseMultiplier: 2 };
    const runtime = { unitId: 1, node: owner.node };
    let alive = true;
    const registry = { getUnitByNode: () => runtime, getUnit: () => alive ? runtime : undefined };
    const app = { combatData: { unitRegistrySystem: registry } };
    const Spawn = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', ['spawnSummonedUnits'], { app });
    const generated = [];
    const loaded = [];
    const spawn = Object.assign(new Spawn(), { _enemyMaxCount: 0, ensureEnemyPoolLoaded: async id => loaded.push(id),
        spawnEnemyByInitData: async (id, position, multiplier, data) => { generated.push({ id,position,multiplier,data }); return {}; } });
    await spawn.spawnSummonedUnits(owner, [101,152], [4,2], 60);
    assert.deepEqual(generated.map(row => row.id), [101,101,101,101,152,152]);
    assert.deepEqual(loaded, [101,152]);
    for (const row of generated) {
        assert.ok(Math.abs(Math.hypot(row.position.x,row.position.y)-60)<1e-8);
        assert.equal(row.multiplier, 2);
        assert.equal(row.data.summonerUnitId, 1);
        assert.equal(row.data.dropPoolId, 0);
        assert.equal(row.data.excludeFromVictoryCondition, true);
    }
    let finishLoad;
    spawn.ensureEnemyPoolLoaded = () => new Promise(resolve => { finishLoad=resolve; });
    const pending = spawn.spawnSummonedUnits(owner, [152], [2], 40);
    alive = false;
    finishLoad();
    await pending;
    assert.equal(generated.length, 6);
});
