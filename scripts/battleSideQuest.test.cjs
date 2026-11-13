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

test('限时内修复奖励一次，超时不发奖，兼容旧不限时任务恢复', async () => {
    /** 只有修复任务的配置 */
    const table = { '3001': readConfig('sideQuestData')['3001'] };
    /** 修复任务系统 */
    const { system, calls } = setup({ table, includeObelisk: true, random: () => 0.9 });
    await system.triggerByGm(0);
    system.completeTarget(1, 59.99);
    system.completeTarget(1, 59.99);
    assert.equal(calls.rewards, 1);
    await system.triggerByGm(60);
    system.tick(150);
    system.completeTarget(2, 155);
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
const captureApp = { commonModel: { gameStatus: true }, combatData: { enemySpawnSystems: { spawnObeliskWolfClusters() {} }, battleTimeSystem: { deltaSeconds: 1 }, heroData: { node: { getWorldPosition: position => Object.assign(position, { x: 0, y: 0, z: 0 }) } } }, notification: { emit() {} }, taskSystem: { recordTaskProgressByAdd() {} } };
/** 使用正式占点算法，不在测试中重写计算规则 */
const CaptureMethods = extractClass('assets/script/game/entity/building/capturePointBuilding.ts', ['update', 'updateCaptureProgress', 'finishCapture', 'triggerRepairWaves', 'repairWaveStage', 'captureSeconds'], { app: captureApp, AppEventType: { HIDE_CAPTURE_PROGRESS_EVENT: 'hide', UPDATE_CAPTURE_PROGRESS_EVENT: 'update', BATTLE_OBELISK_REPAIRED: 'repaired', TRIGGER_REWARD_THREE_EVENT: 'reward' }, Vec3: { distance: (a, b) => Math.hypot(a.x - b.x, a.y - b.y) } });
/** 正式组件初始化时缓存的数值配置 */
CaptureMethods.prototype._sideQuestRules = readConfig('sideQuestRules')['1'];

test('实际修复算法：三十点完成，每秒增加一点，离开每秒回退0.5，暂停冻结且返回续修', () => {
    /** 正式方法载体 */
    const capture = new CaptureMethods();
    capture._repairWaveStage = 0;
    /** 占点中心，可切换玩家是否在范围内 */
    const center = { x: 0, y: 0, z: 0 };
    Object.assign(capture, { _isFinished: false, _steleNode: {}, _isCapturing: false, _ringRadius: 150, _captureDuration: readConfig('buildingData')['1099'].captureDuration, _captureElapsedTime: 0, _heroWorldPosition: {}, _captureCenterWorldPosition: {}, node: { getWorldPosition: position => Object.assign(position, center) }, buildingController: { mapDropLifeController: null, battleQuestInstanceId: 1, repairSecondWaveClusters: 0 }, playSteleRepairAnimation() {}, syncRepairAnimation() {}, playSteleCompleteAnimation() {} });
    assert.equal(capture._captureDuration, 30);
    captureApp.commonModel.gameStatus = true;
    capture.update(); capture.update();
    assert.equal(capture._captureElapsedTime, 2);
    center.x = 300;
    capture.update();
    assert.equal(capture._captureElapsedTime, 1.5);
    assert.equal(capture._isFinished, false);
    captureApp.commonModel.gameStatus = false;
    capture.update();
    assert.equal(capture._captureElapsedTime, 1.5);
    captureApp.commonModel.gameStatus = true;
    center.x = 0;
    capture.update();
    assert.equal(capture._captureElapsedTime, 2.5);
    center.x = 300;
    for (let i = 0; i < 20; i++) capture.update();
    assert.equal(capture._captureElapsedTime, 0);
    center.x = 0;
    for (let i = 0; i < 29; i++) capture.update();
    assert.equal(capture._isFinished, false);
    capture.update();
    assert.equal(capture._captureElapsedTime, 30);
    assert.equal(capture._isFinished, true);
});

test('v1离开占领圈后持续显示回退进度，归零才隐藏，归零后不重复发事件', () => {
    /** 本轮实际进度通知记录 */
    const events = [];
    /** 临时记录正式组件发出的事件，结束后恢复共享环境 */
    const originalEmit = captureApp.notification.emit;
    captureApp.notification.emit = (...args) => events.push(args);
    /** 玩家在圈外且已有两点修复进度 */
    const capture = Object.assign(new CaptureMethods(), {
        _isFinished: false, _steleNode: {}, _isCapturing: true, _ringRadius: 150,
        _captureDuration: 30, _captureElapsedTime: 2, _heroWorldPosition: {}, _captureCenterWorldPosition: {},
        node: { getWorldPosition: position => Object.assign(position, { x: 300, y: 0, z: 0 }) },
        syncRepairAnimation() {},
    });
    captureApp.commonModel.gameStatus = true;
    captureApp.combatData.battleTimeSystem.deltaSeconds = 1;
    try {
        capture.update();
        assert.equal(capture._captureElapsedTime, 1.5);
        assert.equal(capture._isCapturing, false);
        assert.deepEqual(events, [['update', 1.5 / 30, capture.node]]);
        capture.update();
        capture.update();
        assert.equal(events.some(event => event[0] === 'hide'), false);
        capture.update();
        assert.equal(capture._captureElapsedTime, 0);
        assert.deepEqual(events.at(-1), ['hide', capture.node]);
        assert.equal(events.length, 4);
        capture.update();
        assert.equal(events.length, 4);
    } finally {
        captureApp.notification.emit = originalEmit;
    }
});

test('实际修复完成入口：限时内只发一次支线词条，组件不再重复发固有奖励', async () => {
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
    assert.equal(calls.rewards, 1); assert.equal(inherentRewards, 0);
    await system.triggerByGm(10);
    captureApp.combatData.battleTimeSystem.elapsedSeconds = 101;
    create(2).finishCapture(true);
    assert.equal(calls.rewards, 1); assert.equal(inherentRewards, 0);
    captureApp.notification.emit = () => {};
});

/** 创建可控概率、真实配置和场景回调记录 */
function setup({ table = readConfig('sideQuestData'), rules = readConfig('sideQuestRules')['1'], random = () => 0, spawn = async () => {}, includeObelisk = false, isCountdownPaused = () => false } = {}) {
    // 原精英与方尖碑用例固定旧候选集合，傀儡任务由独立用例覆盖。
    if (table['3004'] !== undefined && table['3004'].objectiveType === 'recruitSkeleton') delete table['3004'];
    // 精英回归用例固定精英候选池，v3 用例显式保留方尖碑候选。
    if (!includeObelisk) delete table['3001'];
    /** 场景操作记录 */
    const calls = { added: [], removed: [], refreshes: [], rewards: 0, spawned: [], errors: [], expired: [] };
    /** 正式任务系统实例 */
    const system = new BattleSideQuestSystem(table, [201, 202, 203], {
        spawnTarget: async (data, isCurrent) => { calls.spawned.push({ ...data }); await spawn(data, isCurrent); },
        addItem: (data, row, isNewTask) => calls.added.push({ ...data, description: row.description, isNewTask }),
        refreshItem: (id, remain) => calls.refreshes.push({ id, remain }),
        isCountdownPaused,
        expireTarget: data => calls.expired.push(data.instanceId),
        removeItem: id => calls.removed.push(id),
        grantReward: () => calls.rewards++,
        reportError: error => calls.errors.push(error),
    }, rules, random);
    return { system, calls };
}

test('支线判定间隔、概率和并发上限可调，非法配置直接报错', () => {
    /** 本用例使用较短间隔、必定触发和一条并发 */
    const rules = { ...readConfig('sideQuestRules')['1'], checkInterval: 5, eventProbability: 1, maxTaskCount: 1 };
    const world = setup({ rules, includeObelisk: true });
    world.system.tick(4);
    assert.equal(world.calls.spawned.length, 0);
    world.system.tick(5);
    world.system.tick(10);
    assert.equal(world.calls.spawned.length, 1);
    assert.throws(() => setup({ rules: { ...rules, eventProbability: 2 } }), /配置非法/);
    assert.throws(() => setup({ rules: { ...rules, skeletonCountMin: 5, skeletonCountMax: 2 } }), /配置非法/);
    assert.throws(() => setup({ rules: { ...rules, skeletonCountMax: undefined } }), /配置非法/);
});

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

test('旧方尖碑存档只恢复有效任务的位置和进度，不恢复已超时目标', async () => {
    /** 使用正式任务倒计时的系统 */
    const first = setup({ includeObelisk: true, table: { '3001': readConfig('sideQuestData')['3001'] } });
    await first.system.triggerByGm(0);
    await first.system.triggerByGm(30);
    /** 面板正式方法的应用依赖 */
    const app = { combatData: { battleMode: 'normal', battleTimeSystem: { elapsedSeconds: 95 }, unitRegistrySystem: { getUnitsByType: () => [] } }, dataConfig: { getTable: readConfig } };
    /** 面板正式存档方法 */
    const Panel = extractClass('assets/script/game/battle/ui/battleCommon/battleQuestPanel.ts', ['getSideQuestSaveData', 'restoreSideQuests'], { app, BattleMode: { NORMAL: 'normal' }, BattleUnitType: { ENEMY: 'enemy' } });
    /** 两座方尖碑各自的当前位置和进度 */
    const obelisks = new Map([1, 2].map(id => [id, { node: { isValid: true, worldPosition: { x: id * 100, y: 20, z: 0 } }, capturePoint: { isFinished: false, captureSeconds: id } }]));
    /** 保存前面板 */
    const before = Object.assign(new Panel(), { _sideQuestSystem: first.system, _obelisks: obelisks, _skeletonQuests: new Map() });
    /** 实际存档结果 */
    const snapshot = before.getSideQuestSaveData();
    assert.deepEqual(snapshot.entries.map(entry => entry.instanceId), [2]);
    assert.deepEqual(snapshot.obelisks.map(entry => entry.instanceId), [1, 2]);
    /** 恢复后建筑生成记录 */
    const spawned = [];
    /** 恢复后面板 */
    const after = Object.assign(new Panel(), { _obelisks: new Map(), _restoreObelisks: new Map(), _disposed: false });
    after.spawnObelisk = async data => { spawned.push({ id: data.instanceId, saved: after._restoreObelisks.get(data.instanceId) }); after._obelisks.set(data.instanceId, {}); };
    after._sideQuestSystem = new BattleSideQuestSystem({ '3001': readConfig('sideQuestData')['3001'] }, [], { spawnTarget: data => after.spawnObelisk(data), addItem() {}, refreshItem() {}, removeItem() {}, isCountdownPaused: () => false, expireTarget() {}, grantReward() {}, reportError: error => { throw error; } }, readConfig('sideQuestRules')['1']);
    await after.restoreSideQuests(snapshot, 95);
    assert.deepEqual(spawned.map(entry => entry.id), [2]);
    assert.equal(spawned[0].saved.captureSeconds, 2);
    assert.deepEqual(spawned.find(entry => entry.id === 2).saved.position, { x: 200, y: 20, z: 0 });
    assert.equal(after._restoreObelisks.size, 0);
    assert.equal(after._sideQuestSystem.getSaveData(95).entries[0].remainSeconds, 25);
    snapshot.obelisks[0].captureSeconds = -1;
    await assert.rejects(after.restoreSideQuests(snapshot, 95), /方尖碑存档非法/);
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
    assert.equal(calls.added[0].remainSeconds, 90);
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
    const table = readConfig('sideQuestData');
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
    const table = readConfig('sideQuestData');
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

test('任务满90秒失败移除；超时后击杀及普通精英死亡不发奖', () => {
    /** 实际任务系统 */
    const { system, calls } = setup();
    system.tick(120);
    system.tick(209.5);
    assert.equal(calls.removed.length, 0);
    system.completeTarget(1, 210);
    system.completeTarget(999, 210);
    assert.deepEqual(calls.removed, [1]);
    assert.equal(calls.rewards, 0);
    assert.equal(system.getSaveData(211).entries.some(entry => entry.instanceId === 1), false);
});

test('正常tick到期失败、非击杀回收失败、过期存档不留任务', () => {
    /** 实际任务系统 */
    const { system, calls } = setup();
    system.tick(120);
    system.tick(150);
    system.failTarget(2);
    assert.equal(calls.rewards, 0);
    assert.equal(system.getSaveData(211).entries.length, 0);
    system.tick(210);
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
    assert.deepEqual(snapshot.entries.map(entry => entry.remainSeconds), [45, 75]);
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
    const table = readConfig('sideQuestData');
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
        { app, BattleMode: { NORMAL: 'normal', ENDLESS: 'endless' }, ELITE_INDICATOR_ICON_PATH: 'img/icon_battle_elite/spriteFrame' });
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
    assert.equal(calls[1][3], readConfig('mapData')[app.combatData.mapId].globalMultiplier);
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
    assert.equal(calls.added[0].remainSeconds, 90);
    assert.equal(calls.spawned[0].enemyId, 203);
    assert.equal(system.getSaveData(0).nextCheckSecond, 30);
    assert.equal(await system.triggerByGm(0), 'started');
    assert.equal(await system.triggerByGm(0), 'limit');
    assert.equal(calls.spawned.length, 2);
    system.completeTarget(1, 10);
    assert.equal(calls.rewards, 1);
    assert.equal(await system.triggerByGm(10), 'started');
});

test('方尖碑范围内暂停独立倒计时，离开继续，暂停时间与修复进度均可保存恢复', async () => {
    /** 可切换的范围状态，仅暂停第一座方尖碑 */
    let inside = false;
    /** 仅保留方尖碑候选，关闭随机触发以便验证到期边界 */
    const table = { '3001': readConfig('sideQuestData')['3001'] };
    const { system, calls } = setup({ table, includeObelisk: true, random: () => 0.9,
        isCountdownPaused: data => inside && data.instanceId === 1 });
    await system.triggerByGm(0);
    await system.triggerByGm(0);
    system.tick(10);
    assert.deepEqual(system.getSaveData(10).entries.map(row => row.remainSeconds), [80, 80]);
    inside = true;
    system.tick(40);
    assert.deepEqual(system.getSaveData(40).entries.map(row => row.remainSeconds), [80, 50]);
    /** 保存和完成入口也同步范围内的暂停时间，不依赖先调用tick */
    const saved = system.getSaveData(45);
    assert.deepEqual(saved.entries.map(row => row.remainSeconds), [80, 45]);
    inside = false;
    system.tick(90);
    assert.deepEqual(calls.expired, [2]);
    assert.equal(system.getSaveData(90).entries[0].remainSeconds, 35);
    assert.equal(system.completeTarget(1, 124.9), true);
    assert.equal(calls.rewards, 1);
    /** 恢复至存档局内时间后，计时从剩余时间延续 */
    const restored = setup({ table, includeObelisk: true, random: () => 0.9 });
    await restored.system.restore(saved, 45);
    restored.system.tick(90);
    assert.deepEqual(restored.calls.expired, [2]);
    assert.equal(restored.system.getSaveData(90).entries[0].remainSeconds, 35);
    restored.system.tick(125);
    assert.deepEqual(restored.calls.expired, [2, 1]);
    assert.equal(restored.calls.rewards, 0);
});

test('方尖碑超时取消修复并销毁，异步视觉尚未生成也能安全结束', () => {
    /** 面板调用的目标指示移除记录 */
    const removedIndicators = [];
    const app = { combatData: { commonBattleHUD: { removeTargetIndicator: node => removedIndicators.push(node) } } };
    /** 正式超时清理入口 */
    const Panel = extractClass('assets/script/game/battle/ui/battleCommon/battleQuestPanel.ts', ['expireObelisk'], { app });
    /** 复用捕获组件正式结束算法 */
    const capture = Object.assign(new CaptureMethods(), { _isFinished: false, _steleNode: null, node: {},
        finishCaptureBuildingLife() { this.destroyed = true; } });
    /** 已生成占点圈但视觉资源仍在加载的控制器 */
    const controller = { node: capture.node, capturePoint: { expireCapture: () => capture.finishCapture(false) } };
    const panel = Object.assign(new Panel(), { _obelisks: new Map([[1, controller]]) });
    panel.expireObelisk(1);
    assert.equal(capture._isFinished, true);
    assert.equal(capture.destroyed, true);
    assert.equal(panel._obelisks.size, 0);
    assert.deepEqual(removedIndicators, [capture.node]);
    panel.expireObelisk(2);
    assert.equal(removedIndicators.length, 1);
});

test('方尖碑限时完成只给一次词条和一个中心常规宝箱，精英超时无额外词条', async () => {
    /** 正式任务调度及中心掉落记录 */
    const world = setup({ includeObelisk: true, table: { '3001': readConfig('sideQuestData')['3001'] }, random: () => 0.9 });
    await world.system.triggerByGm(0);
    const boxes = [];
    const position = { x: 123, y: 456, z: 0 };
    /** 面板的地图与奖励依赖 */
    const app = { combatData: { battleTimeSystem: { elapsedSeconds: 30 }, isTargetRangeActive: false, gameOverReason: 'none',
        commonBattleHUD: { removeTargetIndicator() {} }, dropRegistrySystem: { spawnDroppedTreasureBox: (...args) => boxes.push(args) } } };
    const Panel = extractClass('assets/script/game/battle/ui/battleCommon/battleQuestPanel.ts', ['onObeliskRepaired'], { app, GameOverReason: { NONE: 'none' } });
    const panel = Object.assign(new Panel(), { _sideQuestSystem: world.system,
        _obelisks: new Map([[1, { node: { worldPosition: { clone: () => ({ ...position }) } } }]]) });
    panel.onObeliskRepaired(1);
    assert.equal(world.calls.rewards, 1);
    assert.deepEqual(boxes, [[position, false, position]]);
    assert.equal(panel._obelisks.size, 0);
    /** 精英独立倒计时在完成入口判断期限，无需等待下一次tick */
    const elite = setup({ random: () => 0.9 });
    await elite.system.triggerByGm(0);
    assert.equal(elite.system.completeTarget(1, 90), false);
    assert.equal(elite.calls.rewards, 0);
});

test('支线倒计时显示分秒，整秒未变化时不重复写富文本', () => {
    /** 直接执行任务显示脚本的正式格式化方法 */
    const Item = extractClass('assets/script/game/battle/ui/battleCommon/battleQuestItem.ts', ['refreshProgress']);
    let writes = 0;
    let displayed = '';
    const item = Object.assign(new Item(), { _displayCount: -1, _displaySecond: -2, _quest: { description: '修复方尖碑', targetCount: 1 },
        _text: { set string(value) { writes++; displayed = value; } } });
    item.refreshProgress(0, 90);
    assert.ok(displayed.includes('（1:30）'));
    item.refreshProgress(0, 60);
    assert.ok(displayed.includes('（1:00）'));
    item.refreshProgress(0, 59.1);
    assert.equal(writes, 2);
    item.refreshProgress(0, 9);
    assert.ok(displayed.includes('（0:09）'));
    item.refreshProgress(1);
    assert.ok(!displayed.includes('（'));
});

test('实际面板回调按玩家所在范围暂停倒计时，超时只移除方尖碑，奖励标题统一', () => {
    /** 捕获正式面板注册的任务系统回调 */
    let callbacks;
    /** 任务奖励事件与过期方尖碑记录 */
    const events = [];
    const expired = [];
    const app = { combatData: { battleMode: 'normal', mapId: 1 }, dataConfig: {
        getTable: name => name === 'mapData' ? { '1': { daytime: true, ecologyMonsterIds: [201], eliteStartTime: 0 } } : readConfig(name),
    }, notification: { on() {}, emit: (...args) => events.push(args) } };
    /** 保留正式回调构造，仅隔离场景加载 */
    const Panel = extractClass('assets/script/game/battle/ui/battleCommon/battleQuestPanel.ts', ['addListener'], {
        app, BattleMode: { NORMAL: 'normal' }, AppEventType: { TRIGGER_REWARD_THREE_EVENT: 'reward' },
        BattleSideQuestSystem: class { constructor(table, ids, registered) { callbacks = registered; } },
    });
    const panel = Object.assign(new Panel(), { node: {}, views: { quest_1: {} }, createItem() {},
        _obelisks: new Map([[1, { capturePoint: { isPlayerInRange: true } }]]), expireObelisk: id => expired.push(id) });
    panel.addListener();
    assert.equal(callbacks.isCountdownPaused({ instanceId: 1, enemyId: 1099 }), true);
    panel._obelisks.get(1).capturePoint.isPlayerInRange = false;
    assert.equal(callbacks.isCountdownPaused({ instanceId: 1, enemyId: 1099 }), false);
    assert.equal(callbacks.isCountdownPaused({ instanceId: 2, enemyId: 1099 }), false);
    assert.equal(callbacks.isCountdownPaused({ instanceId: 3, enemyId: 201 }), false);
    callbacks.expireTarget({ instanceId: 1, enemyId: 1099 });
    callbacks.expireTarget({ instanceId: 3, enemyId: 201 });
    assert.deepEqual(expired, [1]);
    callbacks.grantReward();
    assert.deepEqual(events, [['reward', '支线奖励']]);
});

test('视觉裁剪不访问方尖碑组件，精英继续使用原有裁剪入口', () => {
    /** 普通单位标记与精英裁剪记录 */
    class UnitController {}
    let eliteRefreshes = 0;
    /** 方尖碑节点若被查询裁剪组件则立即暴露测试错误 */
    const app = { combatData: { heroData: { node: { getWorldPosition() {} } },
        unitRegistrySystem: { getAllUnits: () => [{ controller: {}, node: { getComponent() { throw Error('方尖碑不应参与裁剪'); } } },
            { controller: new UnitController(), node: {} }] },
        dropRegistrySystem: { getAllDrops: () => [], getTreasureBoxes: () => [] } } };
    const Culling = extractClass('assets/script/game/battle/systems/battleVisualCullingSystem.ts', ['refreshUnitVisualState'], {
        app, UnitController, view: { getVisibleSize: () => ({ width: 100, height: 100 }) },
    });
    const culling = Object.assign(new Culling(), { _mainCamera: { orthoHeight: 100, node: { getWorldPosition() {} } },
        _cameraPadding: 0, _visualPauseDistance: 1000, refreshRvoCameraRangeByVisibleSize() {}, refreshTerrainVisualStateIfNeeded() {},
        refreshUnitVisualStateByController() { eliteRefreshes++; } });
    culling.refreshUnitVisualState();
    assert.equal(eliteRefreshes, 1);
});

test('有效支线限时统一为90秒，精英沿用普通精英掉落池', () => {
    /** 正式任务表与精英掉落池 */
    const table = readConfig('sideQuestData');
    const units = readConfig('unitData');
    assert.equal(table['3001'].duration, 90);
    assert.equal(table['3003'].duration, 90);
    for (const row of Object.values(table)) {
        if (row.completionAction === 'reward') assert.equal(row.duration, 90);
    }
    for (const id of [201, 202, 203]) assert.equal(units[id].dropPoolId, 104);
});

test('下半场方尖碑使用锁定档位，回退重进及读档不重复触发', () => {
    /** 当前追加集群记录，结束后恢复共享测试环境 */
    const groups = [];
    const originalSpawn = captureApp.combatData.enemySpawnSystems.spawnObeliskWolfClusters;
    captureApp.combatData.enemySpawnSystems.spawnObeliskWolfClusters = count => groups.push(count);
    try {
        /** 第一座方尖碑的独立阶段记录 */
        const first = Object.assign(new CaptureMethods(), { _repairWaveStage: 0, _captureElapsedTime: 9.99, buildingController: { repairSecondWaveClusters: 3 } });
        first.triggerRepairWaves();
        assert.deepEqual(groups, []);
        first._captureElapsedTime = 10;
        first.triggerRepairWaves();
        assert.deepEqual(groups, [1]);
        first._captureElapsedTime = 3;
        first.triggerRepairWaves();
        first._captureElapsedTime = 10;
        first.triggerRepairWaves();
        assert.deepEqual(groups, [1]);
        first._captureElapsedTime = 20;
        first.triggerRepairWaves();
        assert.deepEqual(groups, [1, 3]);
        /** 保存后进度已回退到十点以下，阶段仍恢复为二 */
        const restored = Object.assign(new CaptureMethods(), { _repairWaveStage: first.repairWaveStage, _captureElapsedTime: 5, buildingController: first.buildingController });
        restored.triggerRepairWaves();
        restored._captureElapsedTime = 25;
        restored.triggerRepairWaves();
        assert.deepEqual(groups, [1, 3]);
        /** 第二座独立方尖碑即使单帧跨过两个节点也各触发一次 */
        const second = Object.assign(new CaptureMethods(), { _repairWaveStage: 0, _captureElapsedTime: 21, buildingController: { repairSecondWaveClusters: 3 } });
        second.triggerRepairWaves();
        second.triggerRepairWaves();
        assert.deepEqual(groups, [1, 3, 1, 3]);
    } finally {
        captureApp.combatData.enemySpawnSystems.spawnObeliskWolfClusters = originalSpawn;
    }
});

test('上半场方尖碑跨半场修复仍只追加十秒档一组', () => {
    /** 本座事件的追加集群记录 */
    const groups = [];
    /** 恢复共享测试环境所需的生成入口 */
    const originalSpawn = captureApp.combatData.enemySpawnSystems.spawnObeliskWolfClusters;
    captureApp.combatData.enemySpawnSystems.spawnObeliskWolfClusters = count => groups.push(count);
    try {
        /** 上半场事件锁定零组二十秒档，即使一次跨过两个节点也只生成一组 */
        const capture = Object.assign(new CaptureMethods(), { _repairWaveStage: 0, _captureElapsedTime: 21,
            buildingController: { repairSecondWaveClusters: 0 } });
        capture.triggerRepairWaves();
        capture._captureElapsedTime = 5;
        capture.triggerRepairWaves();
        capture._captureElapsedTime = 25;
        capture.triggerRepairWaves();
        assert.deepEqual(groups, [1]);
        assert.equal(capture.repairWaveStage, 2);
    } finally {
        captureApp.combatData.enemySpawnSystems.spawnObeliskWolfClusters = originalSpawn;
    }
});

test('方尖碑半场边界及十关档位正确，三十一关起最多四组', () => {
    /** 正式生成器读取的主表波次与关卡 */
    const app = { dataConfig: { getTable: readConfig }, combatData: { mapId: 1, battleTimeSystem: { elapsedSeconds: 149.99 } } };
    /** 复用正式半场及档位算法 */
    const Spawn = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', ['isFirstHalf', 'getObeliskSecondWaveClusters'],
        { app, BattleMode: { NORMAL: 'normal', ENDLESS: 'endless' } });
    /** 十波主表的第五波仍为上半场，第六波进入下半场 */
    const spawn = Object.assign(new Spawn(), { nextWaveIndex: 5, currentStageRuntime: { waveList: Array(10) } });
    assert.equal(spawn.getObeliskSecondWaveClusters(), 0);
    spawn.nextWaveIndex = 6;
    for (const [mapId, expected] of [[1,1],[10,1],[11,2],[20,2],[21,3],[30,3],[31,4],[40,4],[41,4],[200,4]]) {
        app.combatData.mapId = mapId;
        assert.equal(spawn.getObeliskSecondWaveClusters(), expected, `关卡${mapId}`);
    }
});

test('方尖碑触发进度及第一档组数读取配置，不再固定为十秒一组', () => {
    /** 临时调整进度节点与第一档组数 */
    const rules = { ...readConfig('sideQuestRules')['1'], obeliskFirstWaveTime: 5, obeliskSecondWaveTime: 12, obeliskFirstWaveClusters: 2 };
    /** 本座方尖碑的实际追加记录 */
    const groups = [];
    /** 恢复共享生成入口 */
    const originalSpawn = captureApp.combatData.enemySpawnSystems.spawnObeliskWolfClusters;
    captureApp.combatData.enemySpawnSystems.spawnObeliskWolfClusters = count => groups.push(count);
    try {
        /** 执行正式修复阶段判断 */
        const capture = Object.assign(new CaptureMethods(), { _sideQuestRules: rules, _repairWaveStage: 0,
            _captureElapsedTime: 4.99, buildingController: { repairSecondWaveClusters: 4 } });
        capture.triggerRepairWaves();
        assert.deepEqual(groups, []);
        capture._captureElapsedTime = 5;
        capture.triggerRepairWaves();
        assert.deepEqual(groups, [2]);
        capture._captureElapsedTime = 12;
        capture.triggerRepairWaves();
        assert.deepEqual(groups, [2, 4]);
    } finally {
        captureApp.combatData.enemySpawnSystems.spawnObeliskWolfClusters = originalSpawn;
    }
});

test('方尖碑锁定组数随任务存档恢复，上半场零组不会被重新计算', async () => {
    for (const count of [0, 1, 2, 3, 4]) {
        /** 只启用方尖碑的真实任务配置 */
        const table = { '3001': readConfig('sideQuestData')['3001'] };
        /** 新事件生成时写入本次锁定组数 */
        const before = setup({ table, includeObelisk: true, spawn: async data => { data.obeliskSecondWaveClusters = count; } });
        await before.system.triggerByGm(120);
        /** 模拟跨半场后的读档时间，保留有效期限 */
        const snapshot = before.system.getSaveData(151);
        const after = setup({ table, includeObelisk: true });
        await after.system.restore(snapshot, 151);
        assert.equal(after.calls.spawned[0].obeliskSecondWaveClusters, count);
    }
});

test('方尖碑存档保存已触发阶段，低进度读档不丢阶段，旧存档按现有进度迁移', () => {
    /** 已触发二十点敌群但当前已回退的方尖碑 */
    const capture = Object.assign(new CaptureMethods(), { _repairWaveStage: 2, _captureElapsedTime: 3 });
    /** 正式面板存档依赖 */
    const app = { combatData: { battleMode: 'normal', battleTimeSystem: { elapsedSeconds: 50 },
        unitRegistrySystem: { getUnitsByType: () => [] } } };
    const Panel = extractClass('assets/script/game/battle/ui/battleCommon/battleQuestPanel.ts', ['getSideQuestSaveData'], {
        app, BattleMode: { NORMAL: 'normal' }, BattleUnitType: { ENEMY: 'enemy' },
    });
    const panel = Object.assign(new Panel(), { _sideQuestSystem: { getSaveData: () => ({ entries: [] }) },
        _obelisks: new Map([[1, { node: { isValid: true, worldPosition: { x: 1, y: 2, z: 0 } }, capturePoint: capture }]]) });
    const saved = panel.getSideQuestSaveData().obelisks[0];
    assert.equal(saved.captureSeconds, 3);
    assert.equal(saved.repairWaveStage, 2);
    /** 正式建筑初始化缓存，不替换存档字段处理逻辑 */
    const Building = extractClass('assets/script/game/entity/building/buildingController.ts', ['initBuildingData'], {
        app: { dataConfig: { getTable: readConfig }, combatData: {
            heroData: { node: {} }, unitRegistrySystem: { getUnitByNode: () => ({ campId: 1 }) },
        } },
    });
    const controller = Object.assign(new Building(), { _registerBuildingUnit() {}, _initByType() {} });
    controller.initBuildingData({ buildingId: 1099, captureSeconds: saved.captureSeconds, repairWaveStage: saved.repairWaveStage });
    assert.equal(controller.repairWaveStage, 2);
    controller.initBuildingData({ buildingId: 1099, captureSeconds: 15 });
    assert.equal(controller.repairWaveStage, 1);
    controller.initBuildingData({ buildingId: 1099, captureSeconds: 25 });
    assert.equal(controller.repairWaveStage, 2);
    controller.initBuildingData({ buildingId: 1099 });
    assert.equal(controller.repairWaveStage, 0);
});

test('方尖碑追加狼群沿用普通强度与集群调度，不改变常规波次时间和预算', async () => {
    /** 正式追加波次及生成流程 */
    const Spawn = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', [
        'spawnObeliskWolfClusters', 'buildActiveWaveState', 'buildNextSpawnTime', 'processSingleWave', 'isWaveFinished',
    ], { app: { dataConfig: { getTable: readConfig }, combatData: { battleMode: 'normal', isEnemyRetreating: false } },
        BattleMode: { NORMAL: 'normal', ENDLESS: 'endless' } });
    /** 处于Boss波期间，追加狼群仍取最近普通波强度 */
    const waves = [{ wave: 1, startTime: 0, baseMultiplier: 0.2, bossWave: false },
        { wave: 2, startTime: 30, baseMultiplier: 10, bossWave: true },
        { wave: 3, startTime: 60, baseMultiplier: 0.4, bossWave: false }];
    const before = structuredClone(waves);
    const spawned = [];
    const spawn = Object.assign(new Spawn(), { _obeliskWolfCountPerCluster: 15, elapsedBattleTime: 50, nextWaveIndex: 2,
        currentStageRuntime: { waveList: waves }, _bossSpawnCountMap: new Map(), activeWaveStateList: [],
        _unitAllData: { '101': { unitType: 'enemy' } }, _isEnemyTargetRangeActive: false,
        buildClusterWaveSpawnAreas: count => Array.from({ length: count }, (_, index) => ({ index })),
        findClusterWaveSpawnWorldPosition: area => ({ cluster: area.index }), waitUntilGameResumed: async () => {},
        hasReachedEnemyMaxCount: () => false, showClusterWaveArrival() {}, tryBlockByBossWave: async () => {},
        spawnEnemy: async (...args) => { spawned.push(args); return {}; } });
    spawn.spawnObeliskWolfClusters(1);
    spawn.spawnObeliskWolfClusters(3);
    assert.equal(spawn.activeWaveStateList[0].enemyStateList[0].enemySpawnRuntime.count, 15);
    assert.equal(spawn.activeWaveStateList[1].enemyStateList[0].enemySpawnRuntime.count, 45);
    assert.deepEqual(spawn.activeWaveStateList.map(wave => wave.clusterSpawnAreas.length), [1, 3]);
    for (const wave of spawn.activeWaveStateList) {
        while (!spawn.isWaveFinished(wave)) assert.equal(await spawn.processSingleWave(wave), true);
    }
    assert.equal(spawned.length, 60);
    assert.ok(spawned.every(args => args[0] === 101 && args[2] === 0.2 && args[4] === undefined));
    assert.deepEqual(waves, before);
    assert.equal(spawn.elapsedBattleTime, 50);
    assert.equal(spawn.nextWaveIndex, 2);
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
