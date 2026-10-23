'use strict';
/** 测试断言工具 */
const assert = require('node:assert/strict');
/** 原生测试执行器 */
const { test } = require('node:test');
/** 正式无引擎模块加载器 */
const { load, readConfig, extractClass } = require('./phase0TestHelpers.cjs');
/** 正式奖励任务调度器 */
const { BattleSideQuestSystem } = load('assets/script/game/battle/systems/battleSideQuestSystem.ts');

test('v3真实配置包含方尖碑和精英，方尖碑按权重触发且不用精英随机编号', async () => {
    /** 真实 v3 候选系统 */
    const { system, calls } = setup({ includeObelisk: true });
    assert.equal(await system.triggerByGm(0), 'started');
    assert.equal(calls.spawned[0].enemyId, 1099);
    assert.equal(calls.added[0].questId, '3001');
    assert.equal(calls.added[0].isNewTask, true);
    system.completeTarget(1, 5);
    assert.equal(calls.rewards, 1);
    system.tick(30);
    assert.equal(calls.added[1].questId, '3001');
    assert.equal(calls.added[1].isNewTask, true);
    /** 权重选择精英的稳定序列 */
    const samples = [0.9, 0.999];
    /** GM 同样能够抽到精英 */
    const elite = setup({ includeObelisk: true, random: () => samples.shift() });
    await elite.system.triggerByGm(0);
    assert.equal(elite.calls.added[0].questId, '3003');
    assert.equal(elite.calls.spawned[0].enemyId, 203);
});

test('v3限时内修复额外奖励一次，超时修复不再发任务奖励，允许方尖碑不限时恢复', async () => {
    /** 只有修复任务的配置 */
    const table = { '3001': readConfig('questData')['3001'] };
    /** 修复任务系统 */
    const { system, calls } = setup({ table, includeObelisk: true, random: () => 0.9 });
    await system.triggerByGm(0);
    system.completeTarget(1, 59.99);
    system.completeTarget(1, 59.99);
    assert.equal(calls.rewards, 1);
    await system.triggerByGm(60);
    system.tick(120);
    system.completeTarget(2, 125);
    assert.equal(calls.rewards, 1);
    assert.deepEqual(calls.removed, [1, 2]);
    table['3001'].duration = -1;
    /** 不限时方尖碑恢复系统 */
    const restored = setup({ table, includeObelisk: true });
    await restored.system.restore({ nextCheckSecond: 150, nextInstanceId: 4, entries: [{ instanceId: 3, questId: '3001', enemyId: 1099, remainSeconds: -1 }] }, 120);
    assert.equal(restored.calls.spawned[0].enemyId, 1099);
    restored.system.completeTarget(3, 999);
    assert.equal(restored.calls.rewards, 1);
});

/** 捕获组件正式方法的模拟引擎依赖 */
const captureApp = { commonModel: { gameStatus: true }, combatData: { battleTimeSystem: { deltaSeconds: 1 }, heroData: { node: { getWorldPosition: position => Object.assign(position, { x: 0, y: 0, z: 0 }) } } }, notification: { emit() {} }, taskSystem: { recordTaskProgressByAdd() {} } };
/** 使用正式占点算法，不在测试中重写计算规则 */
const CaptureMethods = extractClass('assets/script/game/entity/building/capturePointBuilding.ts', ['update', 'updateCaptureProgress', 'finishCapture'], { app: captureApp, AppEventType: { HIDE_CAPTURE_PROGRESS_EVENT: 'hide', UPDATE_CAPTURE_PROGRESS_EVENT: 'update', BATTLE_OBELISK_REPAIRED: 'repaired', TRIGGER_REWARD_THREE_EVENT: 'reward' }, Vec3: { distance: (a, b) => Math.hypot(a.x - b.x, a.y - b.y) } });

test('实际修复算法：五秒完成，离开每秒回退0.25，暂停冻结，返回续修，最低为零', () => {
    /** 正式方法载体 */
    const capture = new CaptureMethods();
    /** 占点中心，可切换玩家是否在范围内 */
    const center = { x: 0, y: 0, z: 0 };
    Object.assign(capture, { _isFinished: false, _steleNode: {}, _isCapturing: false, _ringRadius: 150, _captureDuration: 5, _captureElapsedTime: 0, _heroWorldPosition: {}, _captureCenterWorldPosition: {}, node: { getWorldPosition: position => Object.assign(position, center) }, buildingController: { mapDropLifeController: null, battleQuestInstanceId: 1 }, setVisualCulled() {}, playSteleRepairAnimation() {}, syncRepairAnimation() {}, playSteleCompleteAnimation() {} });
    captureApp.commonModel.gameStatus = true;
    capture.update(); capture.update();
    assert.equal(capture._captureElapsedTime, 2);
    center.x = 300;
    capture.update();
    assert.equal(capture._captureElapsedTime, 1.75);
    assert.equal(capture._isFinished, false);
    captureApp.commonModel.gameStatus = false;
    capture.update();
    assert.equal(capture._captureElapsedTime, 1.75);
    captureApp.commonModel.gameStatus = true;
    center.x = 0;
    capture.update();
    assert.equal(capture._captureElapsedTime, 2.75);
    center.x = 300;
    for (let i = 0; i < 20; i++) capture.update();
    assert.equal(capture._captureElapsedTime, 0);
    center.x = 0;
    for (let i = 0; i < 5; i++) capture.update();
    assert.equal(capture._captureElapsedTime, 5);
    assert.equal(capture._isFinished, true);
});

test('实际修复完成入口：自身奖励一次，限时额外奖励独立排队，超时仍给自身奖励', async () => {
    /** 正式任务系统及其事件记录 */
    const { system, calls } = setup({ includeObelisk: true });
    await system.triggerByGm(0);
    /** 本轮固有奖励次数 */
    let inherentRewards = 0;
    /** 模拟正式通知连接任务完成和奖励队列 */
    captureApp.notification.emit = (event, id) => { if (event === 'repaired') system.completeTarget(id, captureApp.combatData.battleTimeSystem.elapsedSeconds); if (event === 'reward') inherentRewards++; };
    /** 创建已完成五秒修复的组件 */
    const create = id => Object.assign(new CaptureMethods(), { _isFinished: false, node: {}, buildingController: { battleQuestInstanceId: id }, playSteleCompleteAnimation() {} });
    captureApp.combatData.battleTimeSystem.elapsedSeconds = 5;
    /** 第一座未超时方尖碑 */
    const first = create(1);
    first.finishCapture(true); first.finishCapture(true);
    assert.equal(calls.rewards, 1); assert.equal(inherentRewards, 1);
    await system.triggerByGm(10);
    captureApp.combatData.battleTimeSystem.elapsedSeconds = 71;
    create(2).finishCapture(true);
    assert.equal(calls.rewards, 1); assert.equal(inherentRewards, 2);
    captureApp.notification.emit = () => {};
});

/** 创建可控概率、真实配置和场景回调记录 */
function setup({ table = readConfig('questData'), random = () => 0, spawn = async () => {}, includeObelisk = false } = {}) {
    // 精英回归用例固定精英候选池，v3 用例显式保留方尖碑候选。
    if (!includeObelisk) delete table['3001'];
    /** 场景操作记录 */
    const calls = { added: [], removed: [], refreshes: [], rewards: 0, spawned: [], errors: [] };
    /** 正式任务系统实例 */
    const system = new BattleSideQuestSystem(table, [201, 202, 203], {
        spawnTarget: async (data, isCurrent) => { calls.spawned.push({ ...data }); await spawn(data, isCurrent); },
        addItem: (data, row, isNewTask) => calls.added.push({ ...data, description: row.description, isNewTask }),
        refreshItem: (id, remain) => calls.refreshes.push({ id, remain }),
        removeItem: id => calls.removed.push(id),
        grantReward: () => calls.rewards++,
        reportError: error => calls.errors.push(error),
    }, random);
    return { system, calls };
}

test('实际HUD多方尖碑进度显示最近目标，一座离开不隐藏另一座', () => {
    /** HUD正式显示逻辑的最小依赖 */
    const app = { combatData: { heroData: { node: { worldPosition: { x: 0, y: 0 } } } } };
    /** 正式HUD方法载体 */
    const Hud = extractClass('assets/script/game/battle/ui/battleCommon/battleCommon.ts', ['updateCaptureProgressBar', 'hideCaptureProgressBar', 'refreshCaptureProgressTarget'], { app, Vec3: { squaredDistance: (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 } });
    /** 当前HUD显示记录 */
    const display = { visible: false, progress: 0 };
    /** HUD实例 */
    const hud = Object.assign(new Hud(), { _captureProgressTargets: new Map(), _captureProgressBar: { show: () => display.visible = true, hide: () => display.visible = false, showProgress: value => display.progress = value } });
    /** 近处和远处的两个方尖碑 */
    const near = { isValid: true, worldPosition: { x: 10, y: 0 } }, far = { isValid: true, worldPosition: { x: 100, y: 0 } };
    hud.updateCaptureProgressBar(0.8, near);
    hud.updateCaptureProgressBar(0.2, far);
    assert.equal(display.progress, 0.8);
    hud.hideCaptureProgressBar(near);
    assert.equal(display.visible, true);
    assert.equal(display.progress, 0.2);
    hud.hideCaptureProgressBar(far);
    assert.equal(display.visible, false);
});

test('实际方尖碑存档包含已超时目标；恢复位置进度，活动任务与超时目标不重复生成', async () => {
    /** 使用正式任务倒计时的系统 */
    const first = setup({ includeObelisk: true, table: { '3001': readConfig('questData')['3001'] } });
    await first.system.triggerByGm(0);
    await first.system.triggerByGm(30);
    /** 面板正式方法的应用依赖 */
    const app = { combatData: { battleMode: 'normal', battleTimeSystem: { elapsedSeconds: 65 }, unitRegistrySystem: { getUnitsByType: () => [] } }, dataConfig: { getTable: () => ({ '1099': { captureDuration: 5 } }) } };
    /** 面板正式存档方法 */
    const Panel = extractClass('assets/script/game/battle/ui/battleCommon/battleQuestPanel.ts', ['getSideQuestSaveData', 'restoreSideQuests'], { app, BattleMode: { NORMAL: 'normal' }, BattleUnitType: { ENEMY: 'enemy' } });
    /** 两座方尖碑各自的当前位置和进度 */
    const obelisks = new Map([1, 2].map(id => [id, { node: { isValid: true, worldPosition: { x: id * 100, y: 20, z: 0 } }, capturePoint: { isFinished: false, captureSeconds: id } }]));
    /** 保存前面板 */
    const before = Object.assign(new Panel(), { _sideQuestSystem: first.system, _obelisks: obelisks });
    /** 实际存档结果 */
    const snapshot = before.getSideQuestSaveData();
    assert.deepEqual(snapshot.entries.map(entry => entry.instanceId), [2]);
    assert.deepEqual(snapshot.obelisks.map(entry => entry.instanceId), [1, 2]);
    /** 恢复后建筑生成记录 */
    const spawned = [];
    /** 恢复后面板 */
    const after = Object.assign(new Panel(), { _obelisks: new Map(), _restoreObelisks: new Map(), _disposed: false });
    after.spawnObelisk = async data => { spawned.push({ id: data.instanceId, saved: after._restoreObelisks.get(data.instanceId) }); after._obelisks.set(data.instanceId, {}); };
    after._sideQuestSystem = new BattleSideQuestSystem({ '3001': readConfig('questData')['3001'] }, [], { spawnTarget: data => after.spawnObelisk(data), addItem() {}, refreshItem() {}, removeItem() {}, grantReward() {}, reportError: error => { throw error; } });
    await after.restoreSideQuests(snapshot, 65);
    assert.deepEqual(spawned.map(entry => entry.id).sort(), [1, 2]);
    assert.equal(spawned.find(entry => entry.id === 1).saved.captureSeconds, 1);
    assert.deepEqual(spawned.find(entry => entry.id === 2).saved.position, { x: 200, y: 20, z: 0 });
    assert.equal(after._restoreObelisks.size, 0);
    assert.equal(after._sideQuestSystem.getSaveData(65).entries[0].remainSeconds, 25);
    snapshot.obelisks[0].captureSeconds = -1;
    await assert.rejects(after.restoreSideQuests(snapshot, 65), /方尖碑存档非法/);
});

test('实际引导按最近未修复且范围外的方尖碑选择，完成一座继续指向另一座', () => {
    /** 英雄位置 */
    const hero = { x: 0, y: 0 };
    /** 建筑运行时列表 */
    const buildings = [100, 300, 500].map((x, index) => ({ controller: { buildingId: 1099, buildingData: { ring: 150 }, capturePoint: { isFinished: false } }, node: { x, y: 0, index } }));
    /** 正式引导的单位注册依赖 */
    const app = { combatData: { heroData: { node: hero }, unitRegistrySystem: { getUnitsByType: () => buildings, getUnitWorldPositionByNode: (node, result) => Object.assign(result, node) } } };
    /** 正式引导搜索方法 */
    const Guide = extractClass('assets/script/game/battle/ui/battleCommon/guideArrowSystem.ts', ['findTargetBuildingController'], { app, BattleUnitType: { BUILDING: 4 } });
    /** 引导搜索实例 */
    const guide = Object.assign(new Guide(), { _heroWorldPosition: {}, _targetWorldPosition: {} });
    /** 同类型箭头运行时 */
    const runtime = { targetBuildingId: 1099 };
    guide.findTargetBuildingController(runtime);
    assert.equal(runtime.targetNode.index, 1);
    buildings[1].controller.capturePoint.isFinished = true;
    guide.findTargetBuildingController(runtime);
    assert.equal(runtime.targetNode.index, 2);
    buildings[2].controller.capturePoint.isFinished = true;
    guide.findTargetBuildingController(runtime);
    assert.equal(runtime.targetNode, null);
});

test('实际波次事件入口忽略旧方尖碑及治疗包事件字段', () => {
    /** 正式地图事件数据方法 */
    const Data = extractClass('assets/script/game/battle/systems/spawn/mapDropData.ts', ['buildWaveRuntime', 'assertSameArrayLength'], { resolveMapDropSpawnType: () => { throw Error('不应解析旧事件'); } });
    /** 明确保留旧配置也不触发事件 */
    const result = new Data().buildWaveRuntime('1', { startTime: 0, eventPool: [1099, 501], eventCount: [2, 3], eventDuration: [0, 0], eventDuration_1: [60, 60] });
    assert.deepEqual(result.spawnList, []);
    assert.equal(result.totalCount, 0);
});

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
    assert.deepEqual(second.calls.added.map(item => item.isNewTask), [false, false]);
    second.system.tick(179);
    assert.equal(second.calls.added.length, 2);
    second.system.completeTarget(1, 179);
    second.system.tick(180);
    assert.equal(second.calls.added[2].instanceId, 3);
    assert.equal(second.calls.added[2].isNewTask, true);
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
    /** 任务精英创建的方向指示记录 */
    const indicators = [];
    /** 生成时使用的场景依赖 */
    const app = { dataConfig: { getTable: readConfig }, combatData: { mapId: 1, unitRegistrySystem: {},
        commonBattleHUD: { showTargetIndicator: async data => indicators.push(data) } } };
    /** 从正式脚本提取的实际精英生成方法 */
    const Spawn = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', ['spawnQuestElite'],
        { app, ELITE_INDICATOR_ICON_PATH: 'img/icon_battle_elite/spriteFrame' });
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
    assert.equal(calls[1][3], 1);
    assert.equal(calls[1][4].battleQuestInstanceId, 7);
    assert.equal(calls[1][4].skipBossDeathSettlement, true);
    assert.equal(calls[1][4].canBeExecuted, false);
    assert.equal(indicators.length, 1);
    assert.equal(indicators[0].iconPath, 'img/icon_battle_elite/spriteFrame');
    await assert.rejects(spawn.spawnQuestElite(301, 8, () => true), /非精英单位/);
});

test('实际死亡入口读取本次实例标记，精英奖励不调用主线Boss完成逻辑', () => {
    /** 真实任务系统和目标生成 */
    const { system, calls } = setup();
    system.tick(120);
    /** 当前死亡目标关联的运行时信息 */
    const runtime = { controller: { unitData: { battleQuestInstanceId: 1 } } };
    /** 死亡时移除的任务目标指示 */
    const removedIndicators = [];
    /** 死亡入口所需的场景依赖 */
    const app = { combatData: { unitRegistrySystem: { getUnitByNode: () => runtime }, gameOverReason: '',
        isTargetRangeActive: false, battleTimeSystem: { elapsedSeconds: 130 },
        commonBattleHUD: { removeTargetIndicator: node => removedIndicators.push(node) } } };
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
    assert.equal(removedIndicators.length, 2);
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
