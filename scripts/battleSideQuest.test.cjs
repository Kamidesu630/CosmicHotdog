'use strict';
/** 测试断言工具 */
const assert = require('node:assert/strict');
/** 原生测试执行器 */
const { test } = require('node:test');
/** 正式无引擎模块加载器 */
const { load, readConfig, extractClass } = require('./phase0TestHelpers.cjs');
/** 正式奖励任务调度器 */
const { BattleSideQuestSystem } = load('assets/script/game/battle/systems/battleSideQuestSystem.ts');

/** 创建可控概率、真实配置和场景回调记录 */
function setup({ table = readConfig('questData'), random = () => 0, spawn = async () => {} } = {}) {
    /** 场景操作记录 */
    const calls = { added: [], removed: [], refreshes: [], rewards: 0, spawned: [], errors: [] };
    /** 正式任务系统实例 */
    const system = new BattleSideQuestSystem(table, [201, 202, 203], {
        spawnTarget: async (data, isCurrent) => { calls.spawned.push({ ...data }); await spawn(data, isCurrent); },
        addItem: (data, row) => calls.added.push({ ...data, description: row.description }),
        refreshItem: (id, remain) => calls.refreshes.push({ id, remain }),
        removeItem: id => calls.removed.push(id),
        grantReward: () => calls.rewards++,
        reportError: error => calls.errors.push(error),
    }, random);
    return { system, calls };
}

test('开始时间门槛120秒；每30秒抽取一次；第一版只抽已实现的奖励精英任务', () => {
    /** 当前真实配置下的任务系统 */
    const { system, calls } = setup();
    system.tick(119);
    assert.equal(calls.added.length, 0);
    system.tick(120);
    assert.equal(calls.added.length, 1);
    assert.equal(calls.added[0].questId, '3003');
    assert.equal(calls.added[0].enemyId, 201);
    assert.equal(calls.added[0].remainSeconds, 60);
    system.tick(149.9);
    assert.equal(calls.added.length, 1);
    system.tick(150);
    assert.equal(calls.added.length, 2);
});

test('5%概率门槛未命中时不生成精英或任务', () => {
    /** 概率判定恰好等于边界，不能触发事件 */
    const { system, calls } = setup({ random: () => 0.05 });
    system.tick(180);
    assert.equal(calls.added.length, 0);
    assert.equal(calls.spawned.length, 0);
});

test('按已达到开始时间的候选权重抽取，不抽未来任务', () => {
    /** 配置复制，加入不同权重和未来候选 */
    const table = readConfig('questData');
    table['3004'] = { ...table['3003'], weight: 70 };
    table['3005'] = { ...table['3003'], weight: 999, startTime: 300 };
    /** 概率、权重和精英选择的稳定随机序列 */
    const samples = [0, 0, 0, 0, 0.3, 0.999];
    /** 可控权重抽取任务系统 */
    const { system, calls } = setup({ table, random: () => samples.shift() });
    system.tick(120);
    assert.equal(calls.added[0].questId, '3004');
    assert.equal(calls.added[0].enemyId, 203);
});

test('异步生成也占用名额，最多同时两个支线；目标完成独立发奖', () => {
    /** 永不限时的精英任务配置 */
    const table = readConfig('questData');
    table['3003'].duration = -1;
    /** 阻止异步目标生成结束的等待任务 */
    const neverFinished = new Promise(() => {});
    /** 实际调度系统和调用记录 */
    const { system, calls } = setup({ table, spawn: () => neverFinished });
    system.tick(210);
    assert.equal(calls.added.length, 2);
    assert.equal(calls.spawned.length, 2);
    system.completeTarget(1, 210);
    system.completeTarget(1, 210);
    assert.equal(calls.rewards, 1);
    assert.deepEqual(system.getSaveData(210).entries.map(entry => entry.instanceId), [2]);
    system.tick(240);
    assert.equal(calls.added.length, 3);
    assert.equal(system.getSaveData(240).entries.length, 2);
});

test('任务满60秒失败移除；超时后击杀及普通精英死亡不发奖', () => {
    /** 实际任务系统 */
    const { system, calls } = setup();
    system.tick(120);
    system.tick(179.5);
    assert.equal(calls.removed.length, 0);
    system.completeTarget(1, 180);
    system.completeTarget(999, 180);
    assert.deepEqual(calls.removed, [1]);
    assert.equal(calls.rewards, 0);
    assert.equal(system.getSaveData(181).entries.some(entry => entry.instanceId === 1), false);
});

test('正常tick到期失败、非击杀回收失败、过期存档不留任务', () => {
    /** 实际任务系统 */
    const { system, calls } = setup();
    system.tick(120);
    system.tick(150);
    system.failTarget(2);
    assert.equal(calls.rewards, 0);
    assert.equal(system.getSaveData(181).entries.length, 0);
    system.tick(180);
    assert.deepEqual(calls.removed, [2, 1]);
    assert.equal(calls.rewards, 0);
});

test('存档恢复保留剩余秒数、目标配置、唯一编号和下一次判定时间', async () => {
    /** 保存前任务系统 */
    const first = setup();
    first.system.tick(120);
    first.system.tick(150);
    /** 真实系统输出的任务存档 */
    const snapshot = first.system.getSaveData(165);
    assert.deepEqual(snapshot.entries.map(entry => entry.remainSeconds), [15, 45]);
    assert.equal(snapshot.nextCheckSecond, 180);
    /** 恢复后的任务系统 */
    const second = setup();
    await second.system.restore(snapshot, 165);
    assert.equal(second.calls.spawned.length, 2);
    second.system.tick(179);
    assert.equal(second.calls.added.length, 2);
    second.system.completeTarget(1, 179);
    second.system.tick(180);
    assert.equal(second.calls.added[2].instanceId, 3);
    assert.equal(second.calls.rewards, 1);
});

test('不限时任务可恢复；旧存档不补抽历史任务；非法存档显式报错', async () => {
    /** 不限时任务配置 */
    const table = readConfig('questData');
    table['3003'].duration = -1;
    /** 不限时任务系统 */
    const first = setup({ table });
    first.system.tick(120);
    /** 不限时任务恢复系统 */
    const second = setup({ table });
    await second.system.restore(first.system.getSaveData(150), 150);
    assert.equal(second.system.getSaveData(150).entries[0].remainSeconds, -1);
    /** 兼容旧存档的任务系统 */
    const old = setup();
    await old.system.restore(undefined, 165);
    old.system.tick(179);
    assert.equal(old.calls.added.length, 0);
    old.system.tick(180);
    assert.equal(old.calls.added.length, 1);
    await assert.rejects(setup().system.restore({ nextCheckSecond: 0, nextInstanceId: 1, entries: [] }, 165), /存档结构非法/);
});

test('生成失败移除任务并报错，退出本局后异步目标不再有效', async () => {
    /** 模拟异步资源加载失败 */
    const failed = setup({ spawn: async () => { throw new Error('资源加载失败'); } });
    failed.system.tick(120);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(failed.calls.removed, [1]);
    assert.equal(failed.calls.errors.length, 1);
    assert.equal(failed.calls.rewards, 0);
    /** 捕获异步目标的生命周期检查回调 */
    let isCurrent;
    /** 创建尚未完成生成的任务系统 */
    const pending = setup({ spawn: async (_data, current) => { isCurrent = current; } });
    pending.system.tick(120);
    assert.equal(isCurrent(), true);
    pending.system.dispose();
    assert.equal(isCurrent(), false);
    pending.system.tick(150);
    assert.equal(pending.calls.added.length, 1);
});

test('实际精英生成入口复用出生点和地图倍率，携带独立任务标记且不进入Boss流程', async () => {
    /** 生成时使用的场景依赖 */
    const app = { dataConfig: { getTable: readConfig }, combatData: { mapId: 1, unitRegistrySystem: {} } };
    /** 从正式脚本提取的实际精英生成方法 */
    const Spawn = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', ['spawnQuestElite'], { app });
    /** 精英生成调用参数记录 */
    const calls = [];
    /** 正式方法的最小运行环境 */
    const spawn = new Spawn();
    spawn._unitAllData = readConfig('unitData');
    spawn.waitUntilReady = async () => {};
    spawn.ensureEnemyPoolLoaded = async id => calls.push(['pool', id]);
    spawn.findSpawnWorldPosition = id => ({ x: id, y: 0, z: 0 });
    spawn.spawnEnemyByInitData = async (...args) => { calls.push(['spawn', ...args]); return {}; };
    await spawn.spawnQuestElite(201, 7, () => true);
    assert.equal(calls[1][1], 201);
    assert.equal(calls[1][3], 0.8);
    assert.equal(calls[1][4].battleQuestInstanceId, 7);
    assert.equal(calls[1][4].skipBossDeathSettlement, true);
    assert.equal(calls[1][4].canBeExecuted, false);
    await assert.rejects(spawn.spawnQuestElite(301, 8, () => true), /非精英单位/);
});

test('实际死亡入口读取本次实例标记，精英奖励不调用主线Boss完成逻辑', () => {
    /** 真实任务系统和目标生成 */
    const { system, calls } = setup();
    system.tick(120);
    /** 当前死亡目标关联的运行时信息 */
    const runtime = { controller: { unitData: { battleQuestInstanceId: 1 } } };
    /** 死亡入口所需的场景依赖 */
    const app = { combatData: { unitRegistrySystem: { getUnitByNode: () => runtime }, gameOverReason: '',
        isTargetRangeActive: false, battleTimeSystem: { elapsedSeconds: 130 } } };
    /** 从正式面板提取的死亡处理方法 */
    const Panel = extractClass('assets/script/game/battle/ui/battleCommon/battleQuestPanel.ts', ['onEnemyDead'],
        { app, GameOverReason: { NONE: '' } });
    /** 正式面板方法的最小运行环境 */
    const panel = new Panel();
    panel._sideQuestSystem = system;
    panel.onEnemyDead({});
    panel.onEnemyDead({});
    assert.equal(calls.rewards, 1);
    runtime.controller.unitData.battleQuestInstanceId = undefined;
    panel.onEnemyDead({});
    assert.equal(calls.rewards, 1);
});
test('GM开局立即触发，跳过5%概率和120秒门槛，保留独立倒计时及两条上限', async () => {
    /** 正常概率判定不会命中的任务系统 */
    const { system, calls } = setup({ random: () => 0.99 });
    assert.equal(await system.triggerByGm(0), 'started');
    assert.equal(calls.added[0].questId, '3003');
    assert.equal(calls.added[0].remainSeconds, 60);
    assert.equal(calls.spawned[0].enemyId, 203);
    assert.equal(system.getSaveData(0).nextCheckSecond, 30);
    assert.equal(await system.triggerByGm(0), 'started');
    assert.equal(await system.triggerByGm(0), 'limit');
    assert.equal(calls.spawned.length, 2);
    system.completeTarget(1, 10);
    assert.equal(calls.rewards, 1);
    assert.equal(await system.triggerByGm(10), 'started');
});

test('GM生成失败显式抛错并释放名额，任务系统退出后不可触发', async () => {
    /** 模拟真实目标生成失败 */
    const failed = setup({ spawn: async () => { throw new Error('精英资源加载失败'); } });
    await assert.rejects(failed.system.triggerByGm(0), /精英资源加载失败/);
    assert.deepEqual(failed.calls.removed, [1]);
    assert.equal(failed.system.getSaveData(0).entries.length, 0);
    failed.system.dispose();
    assert.equal(await failed.system.triggerByGm(0), 'unavailable');
});