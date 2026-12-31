'use strict';

/** 行为断言 */
const assert = require('node:assert/strict');
/** 自动化测试入口 */
const { test } = require('node:test');
/** 源码读取 */
const fs = require('node:fs');
/** 路径解析 */
const path = require('node:path');
/** 项目锁定的编译器 */
const ts = require('typescript');
/** 已有配置及纯逻辑模块加载工具 */
const { readConfig, load, extractClass, root } = require('./phase0TestHelpers.cjs');
/** 实际任务配置整理器 */
const { TaskRuntimeData } = load('assets/script/cfg/taskRuntimeData.ts');
/** 正式进化功能开关 */
const weaponEntryRuntime = load('assets/script/cfg/weaponEntryRuntimeData.ts');

/** 转译实际模块，仅替换应用及引擎表现依赖 */
function sourceModule(file, dependencies) {
    /** 模块导出容器 */
    const container = { exports: {} };
    /** 转译后的实际源码 */
    const compiled = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
        compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, experimentalDecorators: true },
    }).outputText;
    new Function('require', 'exports', 'module', compiled)(name => {
        assert.ok(Object.hasOwn(dependencies, name), `缺少明确的测试依赖：${name}`);
        return dependencies[name];
    }, container.exports, container);
    return container.exports;
}

/** 构建隔离账号，任务逻辑与配置直接执行正式源码 */
async function taskWorld(context, time = '2026-10-19T23:59:59') {
    /** 可控的设备本地时间 */
    let now = Date.parse(time);
    context.mock.method(Date, 'now', () => now);
    /** 实际配置缓存 */
    const tables = {};
    /** 配置读取入口 */
    const config = { async ensureLoaded() {}, getTable(name) {
        if (!Object.hasOwn(tables, name)) tables[name] = readConfig(name);
        return tables[name];
    } };
    /** 新版配置整理器 */
    const runtime = new TaskRuntimeData(config);
    /** 发放的物品记录 */
    const grants = [];
    /** 实际统一时间调度器，仅替换其缓存模块标识 */
    const { TimeMgr } = sourceModule('assets/script/framework/manager/timeMgr.ts', {
        './localCacheMgr': { LocalCacheModule: { USER: 'user' } },
    });
    /** 时间调度器使用的隔离内存缓存 */
    const cache = new Map();
    /** 实际统一时间调度实例 */
    const timeMgr = new TimeMgr({
        getString(module, key) { return cache.has(key) ? cache.get(key) : ''; },
        getNumber(module, key) { return cache.has(key) ? cache.get(key) : 0; },
        getBoolean(module, key) { return cache.has(key) ? cache.get(key) : false; },
        setString(module, key, value) { cache.set(key, value); },
        setNumber(module, key, value) { cache.set(key, value); },
        setBoolean(module, key, value) { cache.set(key, value); },
    });
    /** 可观察的账号状态 */
    const user = {
        taskProgressMap: {},
        /** 测试账号的实际通关记录，独立于击杀和解锁进度。 */
        clearedMaps: new Set(),
        hasClearedMap(mapId) { return this.clearedMaps.has(mapId); },
        taskCycleData: { weeklyLoginDayList: [], daily: { period: 0, point: 0, claimedTierList: [] }, weekly: { period: 0, point: 0, claimedTierList: [] } },
        saves: 0, slots: 0,
        equipment: { getRow: id => readConfig('equipmentData')[id], addItem: (itemId, count) => grants.push({ itemId, count }) },
        addGold: count => grants.push({ itemId: 501, count }),
        /** 已实际领取的属性词条奖励 */
        unlockedEntries: [],
        saveToLocalCache() { this.saves++; },
        syncClaimedTaskRewardAuthorization(slots) { this.slots = slots; },
        addUnlockedAttributeSlot(count) { this.slots += count; },
        grantTaskActivityReward(itemId, count) { grants.push({ itemId, count }); },
    };
    /** 应用服务及事件记录 */
    const app = {
        userModel: user, dataConfig: config, combatData: { mapId: 1 },
        timeMgr,
        notification: {
            events: 0,
            listeners: [],
            on(event, callback, target) { this.listeners.push({ event, callback, target }); },
            emit(event) {
                this.events++;
                for (const listener of this.listeners) {
                    if (listener.event === event) listener.callback.call(listener.target);
                }
            },
        },
        heroDataSystem: { unlockAvailableEntryId(id) { user.unlockedEntries.push(id); }, syncClaimedTaskHeroUnlocks() {}, getShopUpgradeConfig(id) { return { name: `属性${id}`, entryKey: `属性${id}` }; } },
        entryRuntimeData: { getEntryRuntime(id) { return { name: `词条${id}` }; } },
        weaponEntryRuntimeData: { getWeaponEntryRuntime(id) { return { name: `武器${id}` }; } },
        heroRuntimeData: { getHeroRuntime(id) { return { name: `英雄${id}` }; } },
    };
    /** 实际任务系统类 */
    const { TaskSystem } = sourceModule('assets/script/game/globalSystem/taskSystem.ts', {
        '../../app': { default: app }, '../../appEventType': { AppEventType: { UPDATE_TASK_PROGRESS_EVENT: 'task' } },
        '../../cfg/weaponEntryRuntimeData': weaponEntryRuntime,
    });
    /** 当前任务系统 */
    const system = new TaskSystem(runtime, user);
    app.taskSystem = system;
    await system.ensureInitialized();
    return { app, user, system, runtime, grants, tables, setTime(value) { now = Date.parse(value); } };
}

test('拘魂令只在实际通关30后自动发放，击杀和其他关卡不会触发，重复通关不重复发放', async context => {
    /** 正式任务系统与配置。 */
    const world = await taskWorld(context);
    world.system.recordKillEnemy('enemy_melee', 100000);
    assert.equal(world.user.taskProgressMap[9001].isClaimable, true);
    assert.equal(world.user.taskProgressMap[9002].isClaimable, false);
    assert.deepEqual(world.grants.filter(row => row.itemId === 40005), []);
    world.app.combatData = { mapId: 29 };
    world.user.clearedMaps.add(29);
    world.system.recordClearStageByCurrentMap();
    assert.equal(world.user.taskProgressMap[9002].isFinished, false);
    world.app.combatData.mapId = 30;
    world.user.clearedMaps.add(30);
    world.system.recordClearStageByCurrentMap();
    assert.deepEqual(world.grants.filter(row => row.itemId === 40005), [{ itemId: 40005, count: 1 }]);
    assert.equal(world.user.taskProgressMap[9002].isFinished, true);
    assert.deepEqual(world.user.taskProgressMap[9002].claimedStageIdList, [1]);
    world.system.recordClearStageByCurrentMap();
    world.system.claimTaskReward(9002);
    world.system.refreshAfterCloudSaveLoaded();
    assert.equal(world.grants.filter(row => row.itemId === 40005).length, 1);
});

test('拘魂令旧击杀进度不抵通关，已有30关通关记录补发且已领取不重复', async context => {
    /** 模拟旧击杀任务已达标但尚未领取。 */
    const world = await taskWorld(context);
    const progress = world.user.taskProgressMap[9002];
    progress.progressValue = 61000;
    progress.isClaimable = true;
    world.system.refreshAfterCloudSaveLoaded();
    assert.equal(progress.progressValue, 0);
    assert.equal(progress.isClaimable, false);
    assert.equal(progress.isFinished, false);
    assert.deepEqual(world.grants.filter(row => row.itemId === 40005), []);
    /** 载入历史真实通关记录后，自动补发一次。 */
    world.user.clearedMaps.add(30);
    world.system.refreshAfterCloudSaveLoaded();
    world.system.refreshAfterCloudSaveLoaded();
    assert.deepEqual(world.grants.filter(row => row.itemId === 40005), [{ itemId: 40005, count: 1 }]);
    /** 已按旧规则领过的账号即使没有30关记录，也保留领取状态和原装备。 */
    world.user.clearedMaps.clear();
    world.system.refreshAfterCloudSaveLoaded();
    assert.equal(progress.isFinished, true);
    assert.equal(world.grants.filter(row => row.itemId === 40005).length, 1);
});

test('新版配置按三类分组，修正重复任务、英雄名称和 Boss 目标，排序沿用配置', async context => {
    /** 实际任务环境 */
    const world = await taskWorld(context);
    assert.equal(world.system.getTaskDisplayDataList('daily').length, 8);
    assert.equal(world.system.getTaskDisplayDataList('weekly').length, 9);
    assert.ok(Object.values(readConfig('taskData')).every(row => !['unlockWeaponEntry', 'addWeaponSlot', 'addAttributeSlot'].includes(row.rewardKey)));
    /** 当前配置中按显示顺序排列的成就任务 */
    const achievements = Object.values(readConfig('taskData')).filter(row => row.taskType === 'achievement' && row.eventKey !== 'weaponAdvance').sort((left, right) => left.sortOrder - right.sortOrder);
    assert.deepEqual(world.system.getTaskDisplayDataList('achievement').map(row => row.taskId), achievements.map(row => row.taskId));
    assert.equal(world.runtime.getTaskLineRuntime(readConfig('taskData')[6].taskId).stageList[0].target, 'hero_1');
    assert.equal(world.runtime.getTaskLineRuntime(readConfig('taskData')[11].taskId).stageList[0].target, 'hero_2');
    assert.equal(world.runtime.getTaskLineRuntime(203).stageList[0].target, 'enemy_boss');
    for (const file of ['taskData', 'taskActivityRewardData']) {
        assert.deepEqual(readConfig(file), JSON.parse(fs.readFileSync(path.join(root, '配置表_程序/gameConfig', file + '.json'), 'utf8')));
    }
});

test('完成任务不增加活跃值，领取只增加一次，奖励仅在达标且未领取时发放', async context => {
    /** 实际任务环境 */
    const world = await taskWorld(context);
    assert.equal(world.user.taskProgressMap[101].isClaimable, true);
    assert.equal(world.user.taskCycleData.daily.point, 0);
    assert.equal(world.system.claimTaskActivityReward('daily', 1), false);
    world.system.claimTaskReward(101);
    world.system.claimTaskReward(101);
    assert.equal(world.user.taskCycleData.daily.point, 10);
    assert.equal(world.system.claimTaskActivityReward('daily', 1), false);
    world.system.recordTaskProgressByAdd('dailyShopBuy', 'all', 1);
    world.system.claimTaskReward(102);
    assert.equal(world.user.taskCycleData.daily.point, 30);
    assert.equal(world.system.claimTaskActivityReward('daily', 1), true);
    assert.equal(world.system.claimTaskActivityReward('daily', 1), false);
    assert.deepEqual(world.grants, [{ itemId: 501, count: 80 }]);
    assert.deepEqual(world.user.taskCycleData.daily.claimedTierList, [1]);
    assert.equal(world.system.getTaskDisplayDataList('daily').at(-1).isFinished, true);
});

test('进阶任务前置领取后即时显示，继承800只累计击杀，锁定期间不能直接领取', async context => {
    /** 正式任务系统与真实窗口。 */
    const world = await taskWorld(context);
    const { window } = taskWindow(world);
    world.system.recordKillEnemy('enemy_melee', 800);
    assert.equal(world.user.taskProgressMap[106].progressValue, 500);
    assert.equal(world.user.taskProgressMap[107].progressValue, 800);
    assert.equal(window._dailyVirtualList.data.some(row => row.taskId === 107), false);
    world.system.claimTaskReward(107);
    assert.equal(world.user.taskCycleData.daily.point, 0);
    world.system.claimTaskReward(106);
    /** 原有通知驱动的列表必须即时展示继承的进度。 */
    const advanced = window._dailyVirtualList.data.find(row => row.taskId === 107);
    assert.equal(advanced.progressValue, 800);
    assert.equal(advanced.targetValue, 2000);
    assert.equal(world.user.taskCycleData.daily.point, 20);
    world.system.recordKillEnemy('enemy_melee', 1200);
    world.system.claimTaskReward(107);
    world.system.claimTaskReward(107);
    assert.equal(world.user.taskCycleData.daily.point, 50);
    world.setTime('2026-10-20T00:00:00');
    world.app.timeMgr.tick();
    assert.equal(world.user.taskProgressMap[107].progressValue, 0);
    assert.equal(window._dailyVirtualList.data.some(row => row.taskId === 107), false);
});

test('周击杀2000和5000并行累计，10000依赖5000领取且云存档恢复保留进阶状态', async context => {
    /** 同一事件同时推进三档周击杀。 */
    const world = await taskWorld(context);
    world.system.recordKillEnemy('enemy_melee', 8000);
    assert.equal(world.user.taskProgressMap[201].progressValue, 2000);
    assert.equal(world.user.taskProgressMap[202].progressValue, 5000);
    assert.equal(world.user.taskProgressMap[207].progressValue, 8000);
    assert.equal(world.system.getTaskDisplayDataList('weekly').some(row => row.taskId === 207), false);
    world.system.claimTaskReward(202);
    assert.equal(world.user.taskProgressMap[201].isFinished, false);
    assert.equal(world.system.getTaskDisplayDataList('weekly').find(row => row.taskId === 207).progressValue, 8000);
    /** 模拟同一周期完整存档恢复，前置状态及累计进度都不能丢失。 */
    const saved = JSON.parse(JSON.stringify({ tasks: world.user.taskProgressMap, cycle: world.user.taskCycleData }));
    world.user.taskProgressMap = saved.tasks;
    world.user.taskCycleData = saved.cycle;
    world.system.refreshAfterCloudSaveLoaded();
    assert.equal(world.system.getTaskDisplayDataList('weekly').find(row => row.taskId === 207).progressValue, 8000);
    world.system.recordKillEnemy('enemy_melee', 2000);
    world.system.claimTaskReward(207);
    world.system.claimTaskReward(207);
    assert.equal(world.user.taskCycleData.weekly.point, 50);
    world.setTime('2026-10-26T00:00:00');
    world.app.timeMgr.tick();
    assert.equal(world.user.taskCycleData.weekly.point, 0);
    assert.equal(world.user.taskProgressMap[207].progressValue, 0);
    assert.equal(world.system.getTaskDisplayDataList('weekly').some(row => row.taskId === 207), false);
});

test('每日和每周通关进阶沿用真实通关事件，解锁前的通关次数不会丢失', async context => {
    /** 正式通关入口及任务配置。 */
    const world = await taskWorld(context);
    for (let count = 0; count < 7; count++) world.system.recordClearStageByCurrentMap();
    world.system.claimTaskReward(109);
    assert.equal(world.user.taskCycleData.daily.point, 0);
    world.system.claimTaskReward(108);
    assert.equal(world.system.getTaskDisplayDataList('daily').find(row => row.taskId === 109).isClaimable, true);
    world.system.claimTaskReward(109);
    world.system.claimTaskReward(208);
    assert.equal(world.system.getTaskDisplayDataList('weekly').find(row => row.taskId === 209).progressValue, 7);
    for (let count = 0; count < 3; count++) world.system.recordClearStageByCurrentMap();
    world.system.claimTaskReward(209);
    assert.equal(world.user.taskCycleData.daily.point, 50);
    assert.equal(world.user.taskCycleData.weekly.point, 50);
});

test('每日和每周扫荡独立累计，次数与活跃值沿用通关任务并按周期重置', async context => {
    /** 正式任务环境，通关与扫荡使用各自的事件。 */
    const world = await taskWorld(context, '2026-10-19T08:00:00');
    world.system.recordClearStageByCurrentMap();
    for (const id of [110, 111, 211, 212]) assert.equal(world.user.taskProgressMap[id].progressValue, 0);
    for (let count = 0; count < 10; count++) world.system.recordTaskProgressByAdd('sweepStage', 'all', 1);
    for (const id of [108, 109, 208, 209]) assert.equal(world.user.taskProgressMap[id].progressValue, 1);
    for (const [id, reference] of [[110, 108], [111, 109], [211, 208], [212, 209]]) {
        /** 扫荡与对应通关任务配置。 */
        const sweep = world.runtime.getTaskLineRuntime(id);
        /** 对应档位的通关任务。 */
        const clear = world.runtime.getTaskLineRuntime(reference);
        assert.equal(sweep.stageList[0].value, clear.stageList[0].value);
        assert.equal(sweep.stageList[0].activityPoint, clear.stageList[0].activityPoint);
        assert.equal(world.user.taskProgressMap[id].isClaimable, true);
    }
    world.system.claimTaskReward(111);
    assert.equal(world.user.taskCycleData.daily.point, 0);
    for (const id of [110, 111, 211, 212]) world.system.claimTaskReward(id);
    assert.equal(world.user.taskCycleData.daily.point, 50);
    assert.equal(world.user.taskCycleData.weekly.point, 50);
    world.setTime('2026-10-20T00:00:00');
    world.app.timeMgr.tick();
    assert.equal(world.user.taskProgressMap[110].progressValue, 0);
    assert.equal(world.user.taskProgressMap[111].progressValue, 0);
    assert.equal(world.user.taskProgressMap[212].isFinished, true);
    world.setTime('2026-10-26T00:00:00');
    world.app.timeMgr.tick();
    for (const id of [211, 212]) {
        assert.equal(world.user.taskProgressMap[id].progressValue, 0);
        assert.equal(world.user.taskProgressMap[id].isFinished, false);
    }
});

test('周登录按不同自然日去重，跳过日期不补记，回到已记录日期不重复，周一重置', async context => {
    /** 本周一登录只记录一次，打开列表和恢复云存档均不重复。 */
    const world = await taskWorld(context, '2026-10-19T08:00:00');
    const firstDay = world.app.timeMgr.dailyPeriod;
    for (let count = 0; count < 3; count++) {
        world.system.getTaskDisplayDataList('weekly');
        world.system.refreshAfterCloudSaveLoaded();
    }
    assert.equal(world.user.taskProgressMap[210].progressValue, 1);
    assert.deepEqual(world.user.taskCycleData.weeklyLoginDayList, [firstDay]);
    world.setTime('2026-10-21T08:00:00');
    world.app.timeMgr.tick();
    assert.equal(world.user.taskProgressMap[210].progressValue, 2);
    world.setTime('2026-10-19T09:00:00');
    world.app.timeMgr.tick();
    assert.equal(world.user.taskProgressMap[210].progressValue, 2);
    world.setTime('2026-10-23T08:00:00');
    world.app.timeMgr.tick();
    assert.equal(world.user.taskProgressMap[210].progressValue, 3);
    world.system.claimTaskReward(210);
    world.system.claimTaskReward(210);
    assert.equal(world.user.taskCycleData.weekly.point, 20);
    world.setTime('2026-10-26T00:00:00');
    world.app.timeMgr.tick();
    assert.equal(world.user.taskCycleData.weekly.point, 0);
    assert.deepEqual(world.user.taskCycleData.weeklyLoginDayList, [world.app.timeMgr.dailyPeriod]);
    assert.equal(world.user.taskProgressMap[210].progressValue, 1);
    assert.equal(world.user.taskProgressMap[210].isFinished, false);
});

test('每日240每周270全部可领取，五档门槛及经济奖励准确，超过120不截断', async context => {
    /** 完成并领取所有本周期任务。 */
    const world = await taskWorld(context);
    await world.system.completeAllTasksByGm();
    for (let id = 101; id <= 111; id++) world.system.claimTaskReward(id);
    for (let id = 201; id <= 212; id++) world.system.claimTaskReward(id);
    assert.equal(world.user.taskCycleData.daily.point, 240);
    assert.equal(world.user.taskCycleData.weekly.point, 270);
    /** 核对各档完整奖励，每日100档为随机角色碎片，其他档位保持原值。 */
    const expected = {
        daily: [[[501], [80]], [[501, 20005], [100, 1]], [[501, 20004], [120, 1]], [[501, 20007], [140, 1]], [[501, 20007], [160, 1]]],
        weekly: [[[501], [300]], [[501, 20005], [450, 1]], [[501, 20007], [600, 1]], [[501, 20004, 20007], [750, 1, 1]], [[501, 20007], [900, 3]]],
    };
    for (const type of ['daily', 'weekly']) {
        const rewards = world.system.getTaskActivityData(type).rewards;
        assert.deepEqual(rewards.map(row => row.requiredPoint), [20, 50, 80, 100, 120]);
        assert.deepEqual(rewards.map(row => [row.rewardIds, row.rewardCounts]), expected[type]);
        for (const row of rewards) {
            world.user.taskCycleData[type].point = row.requiredPoint - 1;
            assert.equal(world.system.claimTaskActivityReward(type, row.tier), false);
            world.user.taskCycleData[type].point++;
            assert.equal(world.system.claimTaskActivityReward(type, row.tier), true);
            assert.equal(world.system.claimTaskActivityReward(type, row.tier), false);
        }
    }
});

test('新增行为累计每日及每周进度，击杀事件一次保存，已达标任务不再反复保存', async context => {
    /** 实际任务环境 */
    const world = await taskWorld(context);
    for (const [event, target, id] of [['dailyShopBuy', 'all', 102], ['equipEnhance', 'all', 103], ['openChest', 'inGame', 104], ['rewardAdComplete', 'all', 105]]) {
        world.system.recordTaskProgressByAdd(event, target, 1);
        assert.equal(world.user.taskProgressMap[id].isClaimable, true);
    }
    assert.equal(world.user.taskProgressMap[204].progressValue, 1);
    assert.equal(world.user.taskProgressMap[205].progressValue, 1);
    assert.equal(world.user.taskProgressMap[206].progressValue, 1);
    /** 本次击杀前的保存次数 */
    const saves = world.user.saves;
    world.system.recordKillEnemy('enemy_boss', 5);
    assert.equal(world.user.saves, saves + 1);
    assert.equal(world.user.taskProgressMap[203].isClaimable, true);
    assert.equal(world.user.taskProgressMap[201].progressValue, 5);
    world.system.recordTaskProgressByAdd('rewardAdComplete', 'all', 4);
    /** 广告相关任务均达标后的保存次数 */
    const fullSaves = world.user.saves;
    world.system.recordTaskProgressByAdd('rewardAdComplete', 'all', 1);
    assert.equal(world.user.saves, fullSaves);
});

test('统一调度器在本地零点清空未领任务、活跃值及领取记录，周任务与永久成就保留', async context => {
    /** 零点前的实际任务环境 */
    const world = await taskWorld(context);
    world.system.claimTaskReward(101);
    world.system.claimTaskActivityReward('daily', 1);
    world.system.recordTaskProgressByAdd('equipEnhance', 'all', 1);
    world.system.recordKillEnemy('enemy_boss', 3);
    world.system.recordTaskProgressByMax('surviveTime', 'all', 240);
    world.system.claimTaskReward(4);
    /** 跨周期前已实际发放的奖励 */
    const rewardCount = world.grants.length;
    world.setTime('2026-10-20T00:00:00');
    world.app.timeMgr.tick();
    assert.equal(world.user.taskCycleData.daily.point, 0);
    assert.deepEqual(world.user.taskCycleData.daily.claimedTierList, []);
    assert.equal(world.user.taskProgressMap[103].isClaimable, false);
    assert.equal(world.user.taskProgressMap[103].progressValue, 0);
    assert.deepEqual(world.user.taskProgressMap[101].claimedStageIdList, []);
    assert.equal(world.user.taskProgressMap[101].isClaimable, true);
    assert.equal(world.user.taskProgressMap[203].progressValue, 3);
    assert.equal(world.user.taskProgressMap[4].isFinished, true);
    assert.equal(world.grants.length, rewardCount);
    assert.equal(world.user.slots, 0);
    assert.deepEqual(world.user.unlockedEntries, [113]);
});

test('进化暂停期间隐藏相关成就，已有达标进度也不能领取废弃词条', async context => {
    /** 保留任务配置与进度的实际环境 */
    const world = await taskWorld(context);
    world.system.recordTaskProgressByMax('weaponAdvance', 'all', 1);
    /** 领取前的奖励数量 */
    const rewardCount = world.grants.length;
    world.system.claimTaskReward(2);
    assert.equal(world.system.getTaskDisplayDataList('achievement').some(row => row.taskId === 2), false);
    assert.equal(world.user.taskProgressMap[2].isFinished, false);
    assert.equal(world.grants.length, rewardCount);
    assert.deepEqual(world.user.unlockedEntries, []);
});

test('旧存档已领取进化成就时清除109授权，保留有效奖励和领取记录且重登不补发', async context => {
    /** 同时包含历史进化成就与当前有效成就的账号 */
    const world = await taskWorld(context);
    world.system.recordTaskProgressByMax('surviveTime', 'all', 240);
    world.system.claimTaskReward(4);
    Object.assign(world.user.taskProgressMap[2], {
        progressValue: 1, isClaimable: false, isFinished: true, claimedStageIdList: [1],
    });
    world.user.unlockedEntries = [109, 113];
    /** 旧账号的成就领取快照与已发放奖励数量 */
    const claimedProgress = structuredClone(world.user.taskProgressMap[2]);
    const rewardCount = world.grants.length;
    /** 按正式账号接口覆盖永久授权，验证清除已落入存档的废弃编号 */
    context.mock.method(world.user, 'syncClaimedTaskRewardAuthorization', (slots, weaponSlots, entryIds) => {
        world.user.slots = slots;
        world.user.unlockedEntries = entryIds.slice();
    });
    world.system.refreshAfterCloudSaveLoaded();
    assert.deepEqual(world.user.unlockedEntries, [113]);
    assert.deepEqual(world.user.taskProgressMap[2], claimedProgress);
    assert.equal(world.grants.length, rewardCount);
    /** 重登初始化沿用同一授权迁移，重复执行不会补发历史奖励 */
    world.system._isReady = false;
    await world.system.ensureInitialized();
    assert.deepEqual(world.user.unlockedEntries, [113]);
    assert.deepEqual(world.user.taskProgressMap[2], claimedProgress);
    assert.equal(world.grants.length, rewardCount);
});

test('本地周一零点同时重置，领取前检查周期，周活跃值允许累积到一百二十', async context => {
    /** 周一零点前的实际任务环境 */
    const world = await taskWorld(context, '2026-10-18T23:59:59');
    world.system.recordKillEnemy('enemy_boss', 5000);
    world.system.recordTaskProgressByAdd('dailyShopBuy', 'all', 10);
    world.system.recordTaskProgressByAdd('openChest', 'inGame', 10);
    world.system.recordTaskProgressByAdd('rewardAdComplete', 'all', 5);
    for (let id = 201; id <= 206; id++) world.system.claimTaskReward(id);
    assert.equal(world.user.taskCycleData.weekly.point, 120);
    assert.equal(world.system.claimTaskActivityReward('weekly', 5), true);
    assert.equal(world.system.hasClaimableTaskReward(), true);
    world.setTime('2026-10-19T00:00:00');
    assert.equal(world.system.claimTaskActivityReward('weekly', 1), false);
    assert.equal(world.user.taskCycleData.weekly.point, 0);
    assert.deepEqual(world.user.taskCycleData.weekly.claimedTierList, []);
    assert.equal(world.user.taskProgressMap[201].progressValue, 0);
    assert.equal(world.user.taskProgressMap[201].isFinished, false);
    assert.equal(world.user.taskCycleData.daily.point, 0);
});

test('过期任务无法领取，云端当前周期领取记录保留，过期云端周期直接重置', async context => {
    /** 零点前的实际任务环境 */
    const world = await taskWorld(context);
    world.system.recordTaskProgressByAdd('equipEnhance', 'all', 1);
    world.setTime('2026-10-20T00:00:00');
    world.system.claimTaskReward(103);
    assert.equal(world.user.taskCycleData.daily.point, 0);
    world.system.claimTaskReward(101);
    world.system.claimTaskActivityReward('daily', 1);
    /** 当前周期完整存档 */
    const cloud = JSON.parse(JSON.stringify({ tasks: world.user.taskProgressMap, cycles: world.user.taskCycleData }));
    world.user.taskProgressMap = cloud.tasks;
    world.user.taskCycleData = cloud.cycles;
    world.system.refreshAfterCloudSaveLoaded();
    assert.equal(world.user.taskCycleData.daily.point, 10);
    assert.equal(world.system.claimTaskActivityReward('daily', 1), false);
    world.setTime('2026-10-27T00:00:00');
    world.system.refreshAfterCloudSaveLoaded();
    assert.equal(world.user.taskCycleData.daily.point, 0);
    assert.deepEqual(world.user.taskCycleData.daily.claimedTierList, []);
    assert.equal(world.user.taskCycleData.weekly.point, 0);
});

test('任务与 TimeMgr 每日次数使用相同本地零点，四点不再额外重置', async context => {
    /** 本地午夜前的实际任务环境 */
    const world = await taskWorld(context);
    world.app.timeMgr.addTodayCount('taskTest');
    world.system.claimTaskReward(101);
    world.setTime('2026-10-20T00:00:00');
    // 由业务访问推动统一调度器刷新，覆盖后台恢复后尚未执行秒级 tick 的情况。
    assert.equal(world.app.timeMgr.getTodayCount('taskTest'), 0);
    assert.equal(world.user.taskCycleData.daily.point, 0);
    assert.equal(world.user.taskCycleData.daily.period, world.app.timeMgr.dailyPeriod);
    assert.equal(world.user.taskCycleData.weekly.period, world.app.timeMgr.weeklyPeriod);
    world.system.claimTaskReward(101);
    world.app.timeMgr.addTodayCount('taskTest');
    world.setTime('2026-10-20T04:00:00');
    world.app.timeMgr.tick();
    assert.equal(world.user.taskCycleData.daily.point, 10);
    assert.equal(world.app.timeMgr.getTodayCount('taskTest'), 1);
});

test('本地日历跨夏令时和月末仍在零点切换连续周期，周日到周一仅增加一周', async context => {
    /** 夏令时结束当天的实际任务环境，时区由测试进程指定 */
    const world = await taskWorld(context, '2026-11-01T00:00:00');
    /** 切换前的日历周期 */
    const daily = world.app.timeMgr.dailyPeriod;
    /** 切换前的周周期 */
    const weekly = world.app.timeMgr.weeklyPeriod;
    world.system.claimTaskReward(101);
    world.setTime('2026-11-01T23:59:59');
    world.app.timeMgr.tick();
    assert.equal(world.user.taskCycleData.daily.point, 10);
    assert.equal(world.app.timeMgr.dailyPeriod, daily);
    world.setTime('2026-11-02T00:00:00');
    world.app.timeMgr.tick();
    assert.equal(world.app.timeMgr.dailyPeriod, daily + 1);
    assert.equal(world.app.timeMgr.weeklyPeriod, weekly + 1);
    assert.equal(world.user.taskCycleData.daily.point, 0);
    world.setTime('2026-11-30T23:59:59');
    world.app.timeMgr.tick();
    world.system.claimTaskReward(101);
    world.setTime('2026-12-01T00:00:00');
    world.app.timeMgr.tick();
    assert.equal(world.user.taskCycleData.daily.point, 0);
});

test('旧存档周期字段迁移，数组深复制，损坏的外部领取记录显式报错', () => {
    /** 实际存档复制方法 */
    const Snapshot = extractClass('assets/script/model/userModel.ts', ['cloneTaskCycleData']);
    /** 存档迁移实例 */
    const snapshot = new Snapshot();
    /** 旧存档迁移结果 */
    const initial = snapshot.cloneTaskCycleData(undefined);
    assert.deepEqual(initial, { weeklyLoginDayList: [], daily: { period: 0, point: 0, claimedTierList: [] }, weekly: { period: 0, point: 0, claimedTierList: [] } });
    initial.daily.claimedTierList.push(1);
    /** 深复制结果 */
    const copy = snapshot.cloneTaskCycleData(initial);
    copy.daily.claimedTierList.push(2);
    assert.deepEqual(initial.daily.claimedTierList, [1]);
    /** 周登录日期需要迁移、校验并隔离数组引用。 */
    const day = Date.parse('2026-10-19') / 86400000;
    initial.weekly.period = Math.floor((day - 4) / 7);
    initial.weeklyLoginDayList.push(day);
    const loggedCopy = snapshot.cloneTaskCycleData(initial);
    loggedCopy.weeklyLoginDayList.push(day + 1);
    assert.deepEqual(initial.weeklyLoginDayList, [day]);
    const legacy = JSON.parse(JSON.stringify(initial));
    delete legacy.weeklyLoginDayList;
    assert.deepEqual(snapshot.cloneTaskCycleData(legacy).weeklyLoginDayList, []);
    for (const days of [[day, day], [day + 7], [-1], ['2026-10-19'], null]) {
        assert.throws(() => snapshot.cloneTaskCycleData({ ...initial, weeklyLoginDayList: days }), /每周登录日期存档非法/);
    }
    initial.daily.claimedTierList.push(1);
    assert.throws(() => snapshot.cloneTaskCycleData(initial), /任务周期存档非法/);
});

test('前置任务不存在、跨周期、循环和非法编号均在配置加载时显式报错', async () => {
    /** 非法外部配置组合，避免运行到领取时才暴露依赖问题。 */
    const cases = [{ preTaskId: 99999 }, { preTaskId: 201 }, { preTaskId: 107 }, { preTaskId: -1 }, { preTaskId: 1.5 }];
    for (const fields of cases) {
        const tables = Object.fromEntries(['taskData', 'taskActivityRewardData', 'equipmentData', 'dropItemData', 'consumableData'].map(name => [name, readConfig(name)]));
        Object.assign(tables.taskData[107], fields);
        const runtime = new TaskRuntimeData({ async ensureLoaded() {}, getTable: name => tables[name] });
        await assert.rejects(runtime.ensureInitialized(), /前置任务|非法/);
    }
    /** 两个任务互相依赖也必须拒绝。 */
    const tables = Object.fromEntries(['taskData', 'taskActivityRewardData', 'equipmentData', 'dropItemData', 'consumableData'].map(name => [name, readConfig(name)]));
    tables.taskData[106].preTaskId = 107;
    const cycle = new TaskRuntimeData({ async ensureLoaded() {}, getTable: name => tables[name] });
    await assert.rejects(cycle.ensureInitialized(), /循环/);
    delete tables.taskData[106].preTaskId;
    const legacy = new TaskRuntimeData({ async ensureLoaded() {}, getTable: name => tables[name] });
    await legacy.ensureInitialized();
    assert.equal(legacy.getTaskLineRuntime(106).preTaskId, 0);
});

test('重复任务阶段及奖励配置错误必须暴露，不允许静默忽略', async () => {
    /** 直接加载并隔离配置 */
    const tables = Object.fromEntries(['taskData', 'taskActivityRewardData', 'equipmentData', 'dropItemData', 'consumableData'].map(name => [name, readConfig(name)]));
    tables.taskData[6].taskId = tables.taskData[11].taskId;
    /** 错误配置整理器 */
    const invalid = new TaskRuntimeData({ async ensureLoaded() {}, getTable(name) { return tables[name]; } });
    await assert.rejects(invalid.ensureInitialized(), /阶段重复/);
    tables.taskData[6].taskId = 6;
    tables.taskActivityRewardData[1].rewardCounts.pop();
    /** 奖励数组长度不符的整理器 */
    const invalidReward = new TaskRuntimeData({ async ensureLoaded() {}, getTable(name) { return tables[name]; } });
    await assert.rejects(invalidReward.ensureInitialized(), /活跃奖励配置非法/);
});

test('预制体三页与五档结构完整，标准物品图标保留，移除不匹配的公共描述组件', () => {
    /** 编辑器保存的实际任务预制体 */
    const rows = JSON.parse(fs.readFileSync(path.join(root, 'assets/res/lobby/ui/taskWindow/prefab/window/taskWindow.prefab'), 'utf8'));
    /** 按固定子节点名直接定位，缺失时断言失败 */
    const child = (node, name) => rows[node._children.find(ref => rows[ref.__id__]._name === name).__id__];
    /** 实际任务窗口根节点 */
    const window = rows[rows[0].data.__id__];
    for (const type of ['daily', 'weekly', 'achievement']) {
        /** 实际页签唯一按钮 */
        const button = child(child(child(window, 'btnLayout'), type), 'btn');
        /** 唯一按钮下的状态图片容器 */
        const image = child(button, 'img');
        assert.ok(button._components.some(ref => rows[ref.__id__].__type__ === 'cc.Button'));
        assert.equal(child(image, 'img_nor')._name, 'img_nor');
        assert.equal(child(image, 'img_pressed')._name, 'img_pressed');
    }
    for (const type of ['dailyAndWeekly', 'achievement']) {
        assert.equal(child(child(child(child(window, type), 'taskList'), 'view'), 'content')._children.length, 1);
    }
    /** 活跃奖励固定容器 */
    const layout = child(child(child(child(window, 'dailyAndWeekly'), 'activity'), 'progress'), 'layout');
    assert.equal(layout._children.length, 5);
    for (let tier = 1; tier <= 5; tier++) {
        /** 实际档位外层按钮 */
        const button = child(layout, `point_${tier}`);
        /** 实际档位内部动画节点 */
        const point = child(button, 'point');
        assert.ok(button._components.some(ref => rows[ref.__id__].__type__ === 'cc.Button'));
        assert.ok(point._components.some(ref => rows[ref.__id__].__type__ === 'cc.Animation'));
        /** 实际档位描述 */
        const desc = child(point, 'desc');
        assert.deepEqual(desc._components.map(ref => rows[ref.__id__].__type__), ['cc.UITransform', 'cc.Sprite']);
        /** 说明中的标准物品预制体引用，保留各槽位原有名称 */
        const item = rows[child(desc, 'layout')._children[0].__id__];
        assert.equal(rows[item._prefab.__id__].asset.__uuid__, '118e1163-482e-452d-a167-d33409c91774');
    }
});

/** 将实际预制体结构接入轻量引擎替身，运行真实窗口初始化与交互 */
function taskWindow(world) {
    /** 画布组件替身 */
    class Canvas {}
    /** 文本组件替身 */
    class Label {}
    /** 精灵组件替身 */
    class Sprite {}
    /** 任务图标颜色替身 */
    class Color {
        static WHITE = new Color(255, 255, 255, 255);
        constructor(r, g, b, a) { Object.assign(this, { r, g, b, a }); }
    }
    /** 布局组件替身 */
    class Layout { updateLayout() {} }
    /** 尺寸组件替身 */
    class UITransform {}
    /** 滚动组件替身 */
    class ScrollView { scrollToTop() {} }
    /** 光效状态替身 */
    class Animation {
        constructor() { this.defaultClip = { name: 'taskLightAnim' }; }
        getState() { return { isPlaying: this.playing === true }; }
        play() { this.playing = true; }
        stop() { this.playing = false; }
    }
    /** 图标展示替身，保留实际初始化参数 */
    class ItemIcon { initUI(data) { this.data = data; } }
    /** 固定节点结构替身 */
    class Node {
        static EventType = { TOUCH_START: 'start', TOUCH_END: 'end' };
        constructor(name) { this.name = name; this.children = []; this.active = true; this.components = new Map(); this.position = { x: 0 }; this.events = []; }
        getChildByName(name) { return this.children.find(node => node.name === name); }
        getComponent(type) { return this.components.get(type); }
        addChild(node) { node.parent = this; this.children.push(node); }
        on(type, callback, target, useCapture = false) { this.events.push({ type, callback, target, useCapture }); }
        off(type, callback, target, useCapture = false) {
            this.events = this.events.filter(listener => listener.type !== type || listener.callback !== callback || listener.target !== target || listener.useCapture !== useCapture);
        }
    }
    /** 序列化组件名映射 */
    const componentTypes = { 'cc.Label': Label, 'cc.Sprite': Sprite, 'cc.Layout': Layout, 'cc.UITransform': UITransform, 'cc.ScrollView': ScrollView, 'cc.Animation': Animation };
    /** 解析当前正式预制体 */
    const rows = JSON.parse(fs.readFileSync(path.join(root, 'assets/res/lobby/ui/taskWindow/prefab/window/taskWindow.prefab'), 'utf8'));
    /** 实例化预制体节点并应用标准物品嵌套预制体的名称覆盖 */
    function build(index) {
        /** 当前节点序列化数据 */
        const row = rows[index];
        /** 当前结构替身节点 */
        const node = new Node(row._name);
        if (row._name === undefined) {
            /** 标准图标的实例覆盖配置 */
            const info = rows[row._prefab.__id__];
            /** 当前图标名称覆盖 */
            const override = rows[info.instance.__id__].propertyOverrides.map(ref => rows[ref.__id__]).find(value => value.propertyPath[0] === '_name');
            node.name = override.value;
            /** 标准图标组件 */
            const icon = new ItemIcon();
            icon.node = node;
            node.components.set(ItemIcon, icon);
            return node;
        }
        for (const ref of row._components) {
            /** 已知引擎组件的序列化数据 */
            const serialized = rows[ref.__id__];
            if (Object.hasOwn(componentTypes, serialized.__type__)) {
                /** 对应测试组件类 */
                const Type = componentTypes[serialized.__type__];
                /** 对应测试组件实例 */
                const component = Object.assign(new Type(), serialized._contentSize, { node, spacingY: serialized._spacingY, paddingTop: serialized._paddingTop });
                node.components.set(Type, component);
            }
        }
        for (const ref of row._children) node.addChild(build(ref.__id__));
        return node;
    }
    /** 窗口初始化基类替身，仅替换引擎渲染与列表调度 */
    class CommonPopupWindow {
        constructor() { this.views = {}; }
        initUI() {
            /** 按项目真实规则填充预注册节点 */
            const visit = node => { for (const child of node.children) { if (this.views[child.name] === null) this.views[child.name] = child; visit(child); } };
            visit(this.node);
        }
        spawnWindowBg() { return Promise.resolve(); }
        bindClickEvent(node, callback) { node.click = callback; }
        createVerticalVirtualList(config) {
            /** 当前列表实例 */
            const list = { initialized: false, data: [], setDataList(data) {
                this.data = data;
                if (!this.initialized) { config.initItemNode(config.templateNode); this.initialized = true; }
                data.forEach((row, index) => config.renderItem(config.templateNode, row, index));
            } };
            return list;
        }
        onDestroy() {}
    }
    /** 全局输入监听注册表 */
    const listeners = new Map();
    /** 输入服务替身 */
    const input = { on(type, callback, target) { listeners.set(type, { callback, target }); }, off(type) { listeners.delete(type); } };
    /** 实例化标准物品图标替身 */
    const instantiate = source => {
        /** 新克隆物品节点 */
        const node = new Node(source.name);
        /** 新克隆图标组件 */
        const icon = new ItemIcon();
        icon.node = node;
        node.components.set(ItemIcon, icon);
        return node;
    };
    /** 缓动表现替身，现有界面回归直接推进至终点 */
    const tween = target => ({
        to(duration, properties) { this.properties = properties; return this; },
        start() { Object.assign(target, this.properties); },
    });
    world.app.audioMgr = { clicks: 0, playClickClip() { this.clicks++; }, playGetItemClip() {} };
    world.app.uiMgr = {
        opened: [],
        showWindow(event, data) { this.opened.push({ event, data }); return Promise.resolve(); },
    };
    world.app.loadResMgr = { async loadAsset() { return {}; } };
    /** 正式任务窗口类 */
    const { TaskWindow } = sourceModule('assets/script/game/window/taskWindow.ts', {
        cc: { _decorator: { ccclass: () => Type => Type }, Animation, Canvas, Color,
            director: { getScene() { return { getComponentsInChildren(type) { assert.equal(type, Canvas); return [{ node: touchRoot }]; } }; } },
            input, Input: { EventType: { TOUCH_START: 'start', MOUSE_WHEEL: 'wheel', KEY_DOWN: 'key' } },
            instantiate, isValid: () => true, Label, Layout, Node, ScrollView, Sprite, tween, Tween: { stopAllByTarget() {} }, UITransform },
        './commonPopupWindow': { CommonPopupWindow }, '../../app': { default: world.app },
        '../../appEventType': { AppEventType: { UPDATE_TASK_PROGRESS_EVENT: 'task', GAME_GET_ITEM_WINDOW: 'items' } }, '../common/itemIcon': { ItemIcon },
    });
    /** 当前窗口实例 */
    const window = new TaskWindow();
    window.node = build(rows[0].data.__id__);
    /** 实际画布祖先节点，覆盖捕获事件的注册与清理 */
    const touchRoot = new Node('Canvas');
    touchRoot.components.set(Canvas, { node: touchRoot });
    touchRoot.addChild(window.node);
    window.initUI();
    return { window, listeners, Label, touchRoot };
}

test('真实窗口初始化三页互斥，五档图标按条目复用，溢出活跃值显示满格', async context => {
    /** 实际任务环境 */
    const world = await taskWorld(context);
    /** 使用正式预制体结构的真实窗口 */
    const { window, Label } = taskWindow(world);
    assert.equal(window._dailyVirtualList.data.length, 8);
    assert.equal(window._achievementPanel.active, false);
    assert.equal(window._tabs.filter(tab => tab.pressed.active).length, 1);
    assert.deepEqual(window._activityPoints.map(point => point.items.length), [1, 2, 2, 2, 2]);
    window.views.btnLayout.getChildByName('weekly').getChildByName('btn').click();
    assert.deepEqual(window._tabs.map(tab => tab.pressed.active), [false, true, false]);
    assert.deepEqual(window._tabs.map(tab => tab.normal.active), [true, false, true]);
    assert.equal(window._dailyVirtualList.data.length, 9);
    assert.equal(window.views.dailyAndWeekly.getChildByName('title').getChildByName('txt_1').getComponent(Label).string, '每周一 0:00 刷新');
    world.user.taskCycleData.weekly.point = 120;
    window.refreshTaskList();
    assert.equal(window._activityBar.fillRange, 1);
    assert.deepEqual(window._activityPoints.map(point => point.items.length), [1, 2, 2, 3, 2]);
    assert.equal(window._activityPoints.every(point => point.light.active), true);
    window.views.btnLayout.getChildByName('achievement').getChildByName('btn').click();
    assert.deepEqual(window._tabs.map(tab => tab.pressed.active), [false, false, true]);
    assert.ok(window.views.btnLayout.children.every(tab => tab.getChildByName('btn').active));
    assert.equal(window._achievementVirtualList.data.length, Object.values(readConfig('taskData')).filter(row => row.taskType === 'achievement' && row.eventKey !== 'weaponAdvance').length);
    assert.equal(window.views.dailyAndWeekly.active, false);
    assert.equal(window._achievementPanel.active, true);
});

test('说明通过画布捕获空白点击关闭，同一手势不重开，窗口销毁注销监听', async context => {
    /** 实际任务环境 */
    const world = await taskWorld(context);
    /** 真实窗口与全局输入替身 */
    const { window, listeners, touchRoot } = taskWindow(world);
    /** 第一档活跃奖励 */
    const point = window._activityPoints[0];
    /** 打开奖励说明的触摸 */
    const event = { touch: {} };
    window.onClickActivity(point, 1, event);
    assert.equal(point.desc.active, true);
    /** 画布上的触摸捕获监听 */
    const capture = touchRoot.events.find(listener => listener.type === 'start' && listener.useCapture);
    assert.equal(listeners.has('start'), false);
    /** 下次点击空白处，事件不需要从子节点冒泡 */
    const next = { touch: {}, target: 'blank' };
    capture.callback.call(capture.target, next);
    assert.equal(point.desc.active, false);
    window.onClickActivity(point, 1, next);
    assert.equal(point.desc.active, false);
    world.system.claimTaskReward(101);
    window.refreshTaskList();
    world.system.recordTaskProgressByAdd('dailyShopBuy', 'all', 1);
    world.system.claimTaskReward(102);
    window.onClickActivity(point, 1, { touch: {} });
    assert.equal(world.user.taskCycleData.daily.claimedTierList.includes(1), true);
    window.refreshTaskList();
    window.onClickActivity(point, 1, { touch: {} });
    assert.equal(point.desc.active, true);
    /** 会阻止冒泡的控件仍先经过画布捕获，原控件交互保持可用 */
    const buttonEvent = { touch: {}, propagationStopped: false };
    capture.callback.call(capture.target, buttonEvent);
    assert.equal(point.desc.active, false);
    assert.equal(buttonEvent.propagationStopped, false);
    window.onDestroy();
    assert.equal(listeners.size, 0);
    assert.equal(touchRoot.events.length, 0);
});

test('点击任务一次领取当前页全部完成任务及进阶任务，只保存刷新一次且不跨页领取', async context => {
    /** 全部任务达标的正式任务窗口。 */
    const world = await taskWorld(context);
    const { window } = taskWindow(world);
    await world.system.completeAllTasksByGm();
    /** 操作前保存与通知次数。 */
    const saves = world.user.saves;
    const events = world.app.notification.events;
    window.onClickTaskItem({ taskId: 108 });
    assert.equal(world.user.taskCycleData.daily.point, 240);
    assert.equal(world.user.taskCycleData.weekly.point, 0);
    assert.equal(world.user.saves, saves + 1);
    assert.equal(world.app.notification.events, events + 1);
    assert.ok(Object.values(world.tables.taskData).filter(row => row.taskType === 'daily').every(row => world.user.taskProgressMap[row.taskId].isFinished));
    assert.equal(world.user.taskProgressMap[9001].isFinished, false);
    window.onClickTaskItem({ taskId: 108 });
    assert.equal(world.user.saves, saves + 1);
    assert.deepEqual(world.user.taskCycleData.daily.claimedTierList, []);
    window.selectTab('weekly');
    window.onClickTaskItem({ taskId: 208 });
    assert.equal(world.user.taskCycleData.weekly.point, 270);
});

test('成就页一次领取全部达标成就，发放勾玉及解锁奖励，不领取隐藏成就和其他页任务', async context => {
    /** 使用正式成就事件推进两个可领取成就。 */
    const world = await taskWorld(context);
    const { window } = taskWindow(world);
    world.system.recordSurviveTimeByCurrentMap(240);
    world.system.recordTaskProgressByMax('heroLevel', 'hero_1', 10);
    world.system.recordTaskProgressByMax('weaponAdvance', 'all', 1);
    window.selectTab('achievement');
    /** 批量领取前保存和通知次数。 */
    const saves = world.user.saves;
    const events = world.app.notification.events;
    window.onClickTaskItem();
    assert.equal(world.user.taskProgressMap[4].isFinished, true);
    assert.equal(world.user.taskProgressMap[6].isFinished, true);
    assert.equal(world.user.taskProgressMap[8].isFinished, false);
    assert.equal(world.user.taskProgressMap[2].isFinished, false);
    assert.deepEqual(world.user.unlockedEntries, [113, 105]);
    assert.deepEqual(world.grants, [{ itemId: 501, count: 30 }, { itemId: 501, count: 20 }]);
    assert.equal(world.user.taskCycleData.daily.point, 0);
    assert.equal(world.user.taskCycleData.weekly.point, 0);
    assert.equal(world.user.taskProgressMap[101].isFinished, false);
    assert.equal(world.user.saves, saves + 1);
    assert.equal(world.app.notification.events, events + 1);
    window.onClickTaskItem();
    assert.equal(world.grants.length, 2);
    assert.equal(world.user.saves, saves + 1);
    assert.equal(world.app.notification.events, events + 1);
});

test('活跃奖励只批量领取已达标未领档位，不跨页发放，未达标点击仍展示说明', async context => {
    /** 部分档位达标且第一档已领取的真实窗口。 */
    const world = await taskWorld(context);
    const { window } = taskWindow(world);
    world.user.taskCycleData.daily.point = 80;
    world.system.claimTaskActivityReward('daily', 1);
    world.grants.length = 0;
    window.refreshTaskList();
    window.onClickActivity(window._activityPoints[4], 5, { touch: {} });
    assert.equal(world.app.uiMgr.opened.length, 0);
    assert.equal(window._activityPoints[4].desc.active, true);
    /** 本次领取前的存档与界面通知次数。 */
    const saves = world.user.saves;
    const events = world.app.notification.events;
    window.onClickActivity(window._activityPoints[2], 3, { touch: {} });
    assert.deepEqual(world.user.taskCycleData.daily.claimedTierList, [1, 2, 3]);
    assert.deepEqual(world.user.taskCycleData.weekly.claimedTierList, []);
    assert.equal(world.user.saves, saves + 1);
    assert.equal(world.app.notification.events, events + 1);
    assert.deepEqual(world.app.uiMgr.opened, [{ event: 'items', data: { items: [
        { itemId: 501, count: 220 }, { itemId: 20005, count: 1 }, { itemId: 20004, count: 1 },
    ] } }]);
    assert.equal(world.grants.reduce((count, row) => count + (row.itemId === 501 ? row.count : 0), 0), 220);
    assert.deepEqual(world.system.claimAllTaskActivityRewards('daily'), []);
    assert.equal(world.user.saves, saves + 1);
});

test('五档达标播放动画，点击任意达标档位全部领取并合并为一次奖励弹窗', async context => {
    /** 实际任务环境 */
    const world = await taskWorld(context);
    world.system.getTaskActivityData('daily').rewards[0].rewardCounts = [3, 7];
    world.system.getTaskActivityData('daily').rewards[0].rewardIds = [501, 20001];
    /** 真实任务窗口 */
    const { window } = taskWindow(world);
    for (const point of window._activityPoints) {
        /** 当前动画的实际播放方法 */
        const play = point.animation.play.bind(point.animation);
        point.animation.play = () => {
            assert.equal(point.light.active, true);
            assert.equal(point.check.active, false);
            play();
        };
    }
    await world.system.completeAllTasksByGm();
    for (let id = 101; id <= 109; id++) world.system.claimTaskReward(id);
    assert.ok(window._activityPoints.every(point => point.animation.playing));
    /** 第一档奖励节点 */
    const first = window._activityPoints[0];
    /** 外层按钮绑定的领取事件 */
    const click = first.node.events.find(listener => listener.type === 'end');
    click.callback.call(click.target, { touch: {} });
    assert.equal(world.app.audioMgr.clicks, 1);
    assert.equal(first.animation.playing, false);
    assert.equal(first.light.active, false);
    assert.equal(first.check.active, true);
    assert.ok(window._activityPoints.every(point => !point.animation.playing && point.check.active && !point.light.active));
    assert.deepEqual(world.user.taskCycleData.daily.claimedTierList, [1, 2, 3, 4, 5]);
    assert.equal(world.grants.reduce((count, row) => count + (row.itemId === 501 ? row.count : 0), 0), 523);
    assert.deepEqual(world.app.uiMgr.opened, [{ event: 'items', data: { items: [
        { itemId: 501, count: 523 }, { itemId: 20001, count: 7 }, { itemId: 20005, count: 1 },
        { itemId: 20004, count: 1 }, { itemId: 20007, count: 2 },
    ] } }]);
    window.onClickActivity(first, 1, { touch: {} });
    assert.equal(world.app.uiMgr.opened.length, 1);
    window.selectTab('weekly');
    assert.ok(window._activityPoints.every(point => !point.animation.playing));
    window.selectTab('daily');
    assert.equal(first.animation.playing, false);
    assert.ok(window._activityPoints.every(point => !point.animation.playing));
    world.setTime('2026-10-20T00:00:00');
    world.app.timeMgr.tick();
    assert.ok(window._activityPoints.every(point => !point.animation.playing));
    assert.ok(window._activityPoints.every(point => !point.light.active && !point.check.active));
});

/** 奖励弹窗的轻量引擎环境，执行正式图标克隆及关闭生命周期 */
function rewardWindow() {
    /** 仅模拟 Cocos 视图，保留节点活跃性、回执文案和异步贴图顺序。 */
    class Node {
        constructor(name) { this.name = name; this.active = true; }
        addChild() {}
        getSiblingIndex() { return 0; }
        setSiblingIndex() {}
        setPosition() {}
        addComponent() {}
        getComponent() { return this; }
    }
    /** 捕获回执文字和图层 */
    const labels = [], images = [];
    /** 回执所需的局部贴图接口 */
    class LobbyEquipmentSkin {
        async load(keys) { assert.deepEqual(keys, ['panel', 'title', 'tag_bg']); }
        image(node, key) { images.push(key); }
        text(parent, key, value) { labels.push(value); return new Node(key); }
    }
    /** 标准物品图标替身 */
    class ItemIcon { initUI(data, cityGold) { this.data = data; this.cityGold = cityGold; } }
    /** 自动布局组件替身 */
    class Layout { updateLayout() { this.updated = true; } }
    /** 动画组件替身 */
    class Animation { play() { this.played = true; } }
    /** 粒子组件替身 */
    class ParticleSystem2D { resetSystem() { this.reset = true; } }
    /** 标准物品节点创建入口 */
    const createItem = () => {
        /** 当前图标组件 */
        const icon = new ItemIcon();
        /** 原物品底板 */
        const slot = new Node('bg');
        return { name: 'item_1', active: true, getChildByPath(key) { assert.equal(key, 'bg/bg'); return slot; },
            getComponent(type) { assert.equal(type, ItemIcon); return icon; } };
    };
    /** 预制体唯一标准图标模板 */
    const template = createItem();
    /** 固定布局组件 */
    const layoutComponent = new Layout();
    /** 物品容器及克隆节点列表 */
    const layout = {
        children: [template],
        getSiblingIndex() { return 1; },
        setPosition() {},
        getChildByName(name) { assert.equal(name, 'item_1'); return template; },
        addChild(node) { this.children.push(node); },
        getComponent(type) { assert.equal(type, Layout); return layoutComponent; },
    };
    /** 窗口入场光效 */
    const animation = new Animation();
    /** 奖励粒子 */
    const particle = new ParticleSystem2D();
    /** 固定触摸关闭节点 */
    const touch = {};
    /** 窗口基类替身，仅接管节点预注册和关闭效果 */
    class BaseWindow {
        constructor() { this.views = {}; }
        initUI() {
            assert.ok(Object.hasOwn(this.views, 'layout'));
            this.views.layout = layout;
            this.views.touch = touch;
            this.views.startParticle = { getComponent(type) { assert.equal(type, ParticleSystem2D); return particle; } };
        }
        bindClickEvent(node, callback) { node.click = callback.bind(this); }
        closeSelf() { this.closed = true; }
        onDestroy() {}
    }
    /** 获得物品音效服务 */
    const audio = { plays: 0, playGetItemClip() { this.plays++; } };
    /** 10001 为本用例携带品质和强化数值的模拟装备。 */
    const dataConfig = { getTable(name) {
        return name === 'equipmentData' ? { 10001: { name: '样本装备' } } : readConfig(name);
    } };
    /** 正式获得物品窗口 */
    const { GetItemWindow } = sourceModule('assets/script/game/window/getItemWindow.ts', {
        cc: { _decorator: { ccclass: () => Type => Type }, Animation, instantiate: createItem, Layout, ParticleSystem2D, Node, Color: { WHITE: 'white' }, isValid: () => true },
        './equipPopWindow': { LobbyEquipmentSkin },
        '../../app': { default: { audioMgr: audio, dataConfig } }, '../../framework/base/baseWindow': { BaseWindow }, '../common/itemIcon': { ItemIcon },
    });
    /** 当前奖励窗口实例 */
    const window = new GetItemWindow();
    /** 被替换的旧特效与标题 */
    const old = ['title', 'lgiht_1', 'lgiht_2', 'particle', 'tips'].map(key => new Node(key));
    window.node = new Node('window');
    window.node.getChildByName = name => old.find(n => n.name === name);
    window.node.getComponent = type => { assert.equal(type, Animation); return animation; };
    return { window, layout, layoutComponent, animation, particle, touch, audio, ItemIcon, old, labels, images };
}

test('多物品奖励弹窗按全部条目克隆，每项保留实际数量、品质及强化等级', async () => {
    /** 多奖励窗口环境 */
    const environment = rewardWindow();
    /** 含金币、碎片及装备展示字段的奖励列表 */
    const items = [{ itemId: 501, count: 123 }, { itemId: 20001, count: 7 }, { itemId: 10001, count: 1, grade: 4, enhanceLevel: 8 }];
    /** 原发放载荷不允许写入任何额外展示字段 */
    const original = structuredClone(items);
    environment.window.initUI({ items });
    assert.equal(environment.layout.children.length, items.length);
    assert.deepEqual(items, original);
    assert.deepEqual(environment.layout.children.map(node => node.getComponent(environment.ItemIcon).data),
        [original[0], { ...original[1], shop: true }, original[2]]);
    assert.deepEqual(environment.layout.children.map(node => node.getComponent(environment.ItemIcon).cityGold), [true, false, false]);
    assert.equal(environment.layoutComponent.updated, true);
    assert.equal(environment.animation.played, undefined);
    assert.equal(environment.particle.reset, undefined);
    assert.ok(environment.old.every(n => !n.active));
    assert.equal(environment.window.views.startParticle.active, false);
    assert.deepEqual(environment.labels, ['获得奖励', '金币', '姜世梅碎片', '样本装备', '点击空白处关闭']);
    assert.ok(environment.layout.children.every(n => !n.getChildByPath('bg/bg').active));
    assert.equal(await environment.window.uiReady, true);
    assert.deepEqual(environment.images, ['tag_bg', 'tag_bg', 'tag_bg', 'panel', 'title']);
    assert.ok(environment.layout.children.every(n => n.getChildByPath('bg/bg').active));
    assert.equal(environment.audio.plays, 1);
});

test('单物品奖励仍复用首个模板，商店关闭回调仅在实际销毁时执行', () => {
    /** 单奖励窗口环境 */
    const environment = rewardWindow();
    /** 实际窗口销毁通知次数 */
    let closedCount = 0;
    environment.window.initUI({ items: [{ itemId: 501, count: 5 }], onClosed() { closedCount++; } });
    assert.equal(environment.layout.children.length, 1);
    environment.touch.click();
    assert.equal(environment.window.closed, true);
    assert.equal(closedCount, 0);
    environment.window.onDestroy();
    assert.equal(closedCount, 1);
});
