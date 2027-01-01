'use strict';
/** 测试入口、断言及正式源码隔离执行依赖 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
/** 编译正式逻辑，仅替换网络和小游戏平台 */
function load(file, dependencies) {
    /** 正式源码及独立执行环境 */
    const source = fs.readFileSync(path.join(__dirname, '../', file), 'utf8');
    const sandbox = { exports: {}, console, require: dependencies };
    vm.runInNewContext(ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText, sandbox);
    return sandbox.exports;
}
/** 创建真实缓存管理器，所有数据仅存于内存 */
function createCache() {
    /** 模拟设备持久化数据 */
    const storage = new Map();
    /** 正式缓存模块及平台存储接口 */
    const module = load('assets/script/framework/manager/localCacheMgr.ts', () => ({ sys: { localStorage: {
        getItem: key => storage.has(key) ? storage.get(key) : null,
        setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key),
    } } }));
    return { cache: new module.LocalCacheMgr(), module };
}
/** 创建单设备与云端，不访问真实账号 */
function createEnvironment() {
    /** 正式缓存及云同步管理器 */
    const { cache, module } = createCache();
    const { IaaMgr } = load('assets/script/framework/manager/iaaMgr.ts', () => module);
    const manager = Object.create(IaaMgr.prototype);
    /** 本地快照、云端快照与上传记录 */
    let snapshot = { saveEpoch: 1, version: 1, progress: { level: 1, gold: 10, consumableCounts: {} } };
    let cloud = null;
    const uploads = [];
    Object.assign(manager, {
        _isBusinessDataEnabled: true, _cloudSaveLock: Promise.resolve(), _localCacheMgr: cache,
        _userModel: {
            takeInitialAccount: () => null,
            updateIaaLoginStatistics: () => false, exportCacheSnapshot: () => snapshot,
            validateCloudCacheSnapshot: value => {
                if (value.saveEpoch !== 1 || value.version !== 1) throw new Error('存档版本不匹配');
                for (const count of Object.values(value.progress.consumableCounts)) {
                    if (!Number.isSafeInteger(count) || count <= 0) throw new Error('消耗品数量非法');
                }
            },
            applyCloudCacheSnapshot: value => { snapshot = value; },
        },
        ensureLogin: async () => ({ uid: 1, token: 'test', gameId: 10, ext: null }),
        post: async (url, data) => {
            if (url === '/client/userInfo') return { code: 0, data: { ext: cloud } };
            assert.equal(url, '/client/reportGame');
            assert.equal(typeof data.ext.data, 'string');
            uploads.push({ ...data.ext, data: JSON.parse(data.ext.data) });
            cloud = JSON.parse(JSON.stringify(data.ext));
            return { code: 0 };
        },
    });
    return {
        manager, cache, uploads,
        get snapshot() { return snapshot; }, get cloud() { return cloud; }, set cloud(value) { cloud = value; },
        baseline(revision = 5) {
            /** 上次成功同步时的双方共同内容 */
            const hash = manager.buildContentHash(snapshot);
            manager.saveCloudSaveState(1, revision, hash);
        },
        setCloud(gold, revision = 5, epoch = 1) {
            cloud = { saveEpoch: epoch, saveVersion: 1, migrationVersion: 4, saveRevision: revision,
                updateTime: 1, contentHash: '', data: { ...snapshot, progress: { ...snapshot.progress, gold } } };
        },
    };
}

test('旧本地用户数据及全部模式续关离线清理一次，新版重启保留进度', () => {
    /** 持有旧档的设备 */
    const { cache } = createCache();
    cache.setObject('user', 'snapshot', { version: 1, gold: 999 });
    cache.setObject('user', 'iaaCloudSaveState_1', { saveRevision: 999 });
    cache.setObject('battle', 'normal', { wave: 5 });
    cache.setObject('battle', 'endless', { wave: 100 });
    cache.setString('other', 'preference', '保留');
    cache.prepareGameSave();
    for (const [module, key] of [['user', 'snapshot'], ['user', 'iaaCloudSaveState_1'], ['battle', 'normal'], ['battle', 'endless']]) {
        assert.equal(cache.has(module, key), false);
    }
    assert.equal(cache.getString('other', 'preference'), '保留');
    cache.setObject('user', 'snapshot', { saveEpoch: 1, gold: 20 });
    cache.setObject('battle', 'normal', { wave: 2 });
    cache.prepareGameSave();
    assert.equal(cache.getObject('user', 'snapshot', null).gold, 20);
    assert.equal(cache.has('battle', 'normal'), true);
});

test('历史客户端写回无批次档仍会清理，未来批次不能被删除', () => {
    /** 已执行新版清档的设备 */
    const { cache } = createCache();
    cache.prepareGameSave();
    cache.setObject('user', 'snapshot', { version: 1 });
    cache.prepareGameSave();
    assert.equal(cache.has('user', 'snapshot'), false);
    cache.setObject('user', 'snapshot', { saveEpoch: 2, gold: 99 });
    assert.throws(() => cache.prepareGameSave(), /批次不兼容/);
    assert.equal(cache.getObject('user', 'snapshot', null).gold, 99);
});

test('所有同步入口丢弃旧云档，无批次和高修订号也不能恢复旧玩法', async () => {
    for (const entry of ['synchronizeCloudSaveOnStartup', 'loadCloudSaveManually', 'reportCloudSave']) {
        for (const epoch of [undefined, 0]) {
            /** 新版已有离线进度的设备 */
            const env = createEnvironment();
            env.snapshot.progress.gold = 25;
            env.setCloud(999, 9999, epoch);
            if (epoch === undefined) delete env.cloud.saveEpoch;
            env.cloud.data = { obsolete: true };
            await env.manager[entry]();
            assert.equal(env.snapshot.progress.gold, 25);
            assert.equal(env.uploads[0].saveEpoch, 1);
            assert.equal(env.uploads[0].saveRevision, 1);
            await env.manager[entry]();
            assert.equal(env.uploads.length, 1);
        }
    }
});

test('云端无档上传新版离线档，网络失败不会清空或上传', async () => {
    /** 尚未上传过进度的用户 */
    const env = createEnvironment();
    const originalPost = env.manager.post;
    env.manager.post = async () => { throw new Error('网络失败'); };
    await assert.rejects(env.manager.synchronizeCloudSaveOnStartup(), /网络失败/);
    assert.equal(env.snapshot.progress.gold, 10);
    assert.equal(env.uploads.length, 0);
    env.manager.post = originalPost;
    await env.manager.synchronizeCloudSaveOnStartup();
    assert.equal(env.uploads[0].data.progress.gold, 10);
});

test('本地离线变化沿用修订号递增，自动上传且不重复上传', async () => {
    /** 上次同步后继续离线游玩的用户 */
    const env = createEnvironment();
    env.baseline(); env.setCloud(10); env.snapshot.progress.gold = 30;
    await env.manager.synchronizeCloudSaveOnStartup();
    assert.equal(env.uploads[0].data.progress.gold, 30);
    assert.equal(env.uploads[0].saveRevision, 6);
    await env.manager.synchronizeCloudSaveOnStartup();
    assert.equal(env.uploads.length, 1);
});

test('其他设备修订号更新或同修订号内容不同时自动使用云端，不展示选择', async () => {
    for (const revision of [6, 20]) {
        /** 本地和其他设备均产生变化的用户 */
        const env = createEnvironment();
        env.baseline(); env.snapshot.progress.gold = 30; env.setCloud(100, revision);
        env.cache.setObject('battle', 'battle_save', { wave: 3 });
        await env.manager.synchronizeCloudSaveOnStartup();
        assert.equal(env.snapshot.progress.gold, 100);
        assert.equal(env.uploads.length, 0);
        assert.equal(env.cache.has('battle', 'battle_save'), false);
    }
});

test('新设备没有本地同步状态时自动恢复新版云端', async () => {
    /** 没有历史同步记录的新设备 */
    const env = createEnvironment();
    env.setCloud(100, 20);
    await env.manager.synchronizeCloudSaveOnStartup();
    assert.equal(env.snapshot.progress.gold, 100);
    assert.equal(env.uploads.length, 0);
});

test('下载和结算入口也只自动使用较新修订号，不恢复旧档或增加交互', async () => {
    for (const entry of ['loadCloudSaveManually', 'reportCloudSave']) {
        /** 其他设备已有更新云档的用户 */
        const env = createEnvironment();
        env.baseline(); env.setCloud(100, 20);
        await env.manager[entry]();
        assert.equal(env.snapshot.progress.gold, 100);
        assert.equal(env.uploads.length, 0);
    }
});

test('未来批次及损坏云档显式报错，保留双方数据', async () => {
    for (const entry of ['synchronizeCloudSaveOnStartup', 'loadCloudSaveManually', 'reportCloudSave']) {
        for (const invalid of ['future', 'counts', 'json']) {
            /** 无法安全读取的云档 */
            const env = createEnvironment();
            env.setCloud(100, 20);
            if (invalid === 'future') env.cloud.saveEpoch = 2;
            if (invalid === 'counts') env.cloud.data.progress.consumableCounts = { 20005: -1 };
            if (invalid === 'json') env.cloud = '{invalid';
            await assert.rejects(env.manager[entry](), /更新游戏|消耗品数量非法|JSON 解析失败/);
            assert.equal(env.snapshot.progress.gold, 10);
            assert.equal(env.uploads.length, 0);
        }
    }
});

test('上传失败不推进已保存的修订号，锁正常释放且可重试', async () => {
    /** 本地已有离线进度的用户及正常接口 */
    const env = createEnvironment();
    const originalPost = env.manager.post;
    env.baseline(); env.setCloud(10); env.snapshot.progress.gold = 30;
    env.manager.post = async (url, data) => url === '/client/reportGame'
        ? { code: 500, message: '测试上传失败' } : originalPost(url, data);
    await assert.rejects(env.manager.reportCloudSave(), /云存档上报失败/);
    assert.equal(env.cache.getObject('user', 'iaaCloudSaveState_1', null).saveRevision, 5);
    assert.equal(env.snapshot.progress.gold, 30);
    env.manager.post = originalPost;
    await env.manager.reportCloudSave();
    assert.equal(env.uploads[0].saveRevision, 6);
});

test('同批次兼容迁移保留进度并只升级一次', async () => {
    /** 只有新增兼容字段的本批次云档 */
    const env = createEnvironment();
    env.baseline(); env.setCloud(100, 20);
    env.cloud.migrationVersion = 2;
    env.cloud.data.progress.consumableCounts = [];
    await env.manager.synchronizeCloudSaveOnStartup();
    assert.equal(env.snapshot.progress.gold, 100);
    assert.equal(Array.isArray(env.snapshot.progress.consumableCounts), false);
    assert.equal(env.uploads[0].migrationVersion, 4);
    assert.equal(env.uploads[0].saveRevision, 21);
    await env.manager.synchronizeCloudSaveOnStartup();
    assert.equal(env.uploads.length, 1);
});

test('新版微信云档空库存返回数组时，完成教程清缓存重装仍恢复教程及金币', async () => {
    /** 首次进入游戏的新号，使用正式同步和上传流程 */
    const first = createEnvironment();
    first.snapshot.hasCompletedTutorial = false;
    first.snapshot.hasCompletedFirstGameEntry = false;
    await first.manager.synchronizeCloudSaveOnStartup();
    first.snapshot.hasCompletedTutorial = true;
    first.snapshot.hasCompletedFirstGameEntry = true;
    first.snapshot.progress.gold = 2580;
    await first.manager.reportCloudSave();
    /** 服务端返回的完整云档，模拟空映射被序列化为空数组 */
    const savedCloud = JSON.parse(JSON.stringify(first.cloud));
    savedCloud.data = JSON.parse(savedCloud.data);
    savedCloud.migrationVersion = 3;
    savedCloud.data.progress.consumableCounts = [];
    /** 清理所有本地数据后重新安装的新设备环境 */
    const reinstalled = createEnvironment();
    reinstalled.cache.prepareGameSave();
    reinstalled.snapshot.hasCompletedTutorial = false;
    reinstalled.snapshot.hasCompletedFirstGameEntry = false;
    reinstalled.cloud = savedCloud;
    await reinstalled.manager.synchronizeCloudSaveOnStartup();
    assert.equal(reinstalled.snapshot.hasCompletedTutorial, true);
    assert.equal(reinstalled.snapshot.hasCompletedFirstGameEntry, true);
    assert.equal(reinstalled.snapshot.progress.gold, 2580);
    assert.equal(Array.isArray(reinstalled.snapshot.progress.consumableCounts), false);
    assert.equal(reinstalled.uploads.length, 1);
    await reinstalled.manager.synchronizeCloudSaveOnStartup();
    assert.equal(reinstalled.uploads.length, 1);
});

test('新版云端空数组只表示空库存，非空数组和空值仍报错且不覆盖存档', async () => {
    for (const counts of [[20005], null, '']) {
        /** 库存协议异常的新批次云档 */
        const env = createEnvironment();
        env.setCloud(100, 20);
        env.cloud.data.progress.consumableCounts = counts;
        await assert.rejects(env.manager.synchronizeCloudSaveOnStartup(), /映射格式非法.*consumableCounts/);
        assert.equal(env.snapshot.progress.gold, 10);
        assert.equal(env.uploads.length, 0);
    }
});

/** 使用正式用户模型及全部存档子模块，避免用简化模型漏掉嵌套装备校验 */
function createFullEnvironment(tables = {}) {
    /** 正式数据模型依赖，只隔离配置读取和界面通知 */
    const modules = {};
    /** 商城抽取与训练都依赖正式纯模块，不能注入空对象。 */
    const { loadSource } = require('./combatPowerTestHelpers.cjs');
    for (const name of ['talentData', 'equipmentData', 'dailyShopData', 'dailySignData', 'trainingModel']) {
        modules['./' + name] = loadSource('assets/script/model/' + name + '.ts');
    }
    /** 内存设备与正式用户模型类型 */
    const env = createEnvironment();
    /** 共享应用依赖，入库云同步仍调用正式管理器，业务配置由当前用例提供 */
    const app = { notification: { emit() {} }, iaaMgr: env.manager,
        dataConfig: { getTable: name => tables[name] },
        equipmentGrowthData: { getGrowth: grade => tables.equipmentGrowthData[grade] },
        taskSystem: { recordTaskProgressByAdd() {} },
    };
    const { UserModel } = load('assets/script/model/userModel.ts', name => {
        if (Object.hasOwn(modules, name)) return modules[name];
        if (name.endsWith('/localCacheMgr')) return createCache().module;
        if (name.endsWith('/app')) return { default: app };
        if (name.endsWith('/appEventType')) return { AppEventType: { GAME_UPDATE_GOLD: 'gold' } };
        if (name.endsWith('/shopUpgradeConfig')) return loadSource('assets/script/cfg/shopUpgradeConfig.ts');
        if (name.endsWith('/gameRulesConfig')) return { BATTLE_ENTRY_SLOT_CAPACITY: 6, BATTLE_WEAPON_SLOT_CAPACITY: 6 };
        return {};
    });
    /** 本次设备的正式模型，教程、装备、商城及任务均执行实际恢复逻辑 */
    const model = new UserModel();
    env.cache.prepareGameSave();
    model.loadFromLocalCache(env.cache);
    // 此处只验证快照传输与恢复，不让日期变化额外触发统计上报。
    model.updateIaaLoginStatistics = () => false;
    model.reportIaaItemChange = () => {};
    env.manager._userModel = model;
    // 保留云端读写访问器，替换模拟响应时仍能更新 post 读取的同一份数据。
    return Object.assign(env, { model, app });
}

test('第一关引导开始和结束独立保存，跳过第0关后重启及云端恢复不能提前标记结束', () => {
    /** 成功进入第一关、已保存跳过第0关流程状态的新用户 */
    const first = createFullEnvironment();
    first.model.completeTutorial();
    first.model.completeFirstGameEntry();
    first.model.loadFromLocalCache(first.cache);
    assert.equal(first.model.hasReportedTutorialStart, false);
    assert.equal(first.model.hasReportedTutorialFinish, false);
    first.model.markTutorialStartReported();
    first.model.loadFromLocalCache(first.cache);
    assert.equal(first.model.hasReportedTutorialStart, true);
    assert.equal(first.model.hasReportedTutorialFinish, false);
    /** 另一设备恢复尚未结算的第一关账号快照 */
    const restored = createFullEnvironment();
    restored.model.applyCloudCacheSnapshot(first.model.exportCacheSnapshot());
    assert.equal(restored.model.hasReportedTutorialFinish, false);
    restored.model.markTutorialFinishReported();
    restored.model.loadFromLocalCache(restored.cache);
    assert.equal(restored.model.hasReportedTutorialFinish, true);
    /** 旧版跳过第0关但未产生埋点的账号，不补造完成记录 */
    const skipped = first.model.exportCacheSnapshot();
    skipped.hasReportedTutorialStart = false;
    delete skipped.hasReportedTutorialFinish;
    restored.model.applyCloudCacheSnapshot(skipped);
    assert.equal(restored.model.hasReportedTutorialStart, false);
    assert.equal(restored.model.hasReportedTutorialFinish, false);
    /** 历史已完成旧教程且上报过开始的账号不重复进入新统计 */
    restored.model.applyCloudCacheSnapshot({ ...skipped, hasReportedTutorialStart: true });
    assert.equal(restored.model.hasReportedTutorialFinish, true);
    assert.throws(() => restored.model.applyCloudCacheSnapshot({ ...skipped, hasReportedTutorialFinish: 1 }), /上报记录非法/);
});

test('启动界面功能教程分别持久化，本地重启及云端恢复只保留已展示项', () => {
    /** 首次进入启动界面的正式账号 */
    const first = createFullEnvironment();
    for (const flag of [1, 2, 4]) assert.equal(first.model.hasShownHomeTutorial(flag), false);
    first.model.markHomeTutorialShown(1);
    first.model.markHomeTutorialShown(4);
    first.model.loadFromLocalCache(first.cache);
    assert.equal(first.model.hasShownHomeTutorial(1), true);
    assert.equal(first.model.hasShownHomeTutorial(2), false);
    assert.equal(first.model.hasShownHomeTutorial(4), true);
    /** 从云端恢复完整快照的新设备 */
    const restored = createFullEnvironment();
    restored.model.applyCloudCacheSnapshot(first.model.exportCacheSnapshot());
    assert.equal(restored.model.hasShownHomeTutorial(1), true);
    assert.equal(restored.model.hasShownHomeTutorial(2), false);
    assert.equal(restored.model.hasShownHomeTutorial(4), true);
    /** 缺少新版字段的历史存档需要补弹全部已解锁引导 */
    const legacy = first.model.exportCacheSnapshot();
    delete legacy.homeTutorialCompletedMask;
    restored.model.applyCloudCacheSnapshot(legacy);
    for (const flag of [1, 2, 4]) assert.equal(restored.model.hasShownHomeTutorial(flag), false);
    /** 损坏记录必须显式报错，不能覆盖当前存档 */
    assert.throws(() => restored.model.applyCloudCacheSnapshot({ ...legacy, homeTutorialShownMask: 8 }), /教程展示记录非法/);
    assert.throws(() => restored.model.applyCloudCacheSnapshot({ ...legacy, homeTutorialCompletedMask: 8 }), /教程完成记录非法/);
    /** 本地写入失败不能错误地将教程记录为已经展示 */
    restored.model.saveToLocalCache = () => { throw new Error('模拟存储失败'); };
    assert.throws(() => restored.model.markHomeTutorialShown(2), /模拟存储失败/);
    assert.equal(restored.model.hasShownHomeTutorial(2), false);
});

test('旧版关闭天赋后直接退出，重启迁移保留天赋完成并补弹角色和装备', () => {
    /** 旧版已通关到装备解锁关卡，天赋关闭后角色刚切入就退出 */
    const previous = createFullEnvironment();
    previous.model.recordMapClear(5);
    /** 旧版同时记录了天赋和刚弹出的角色，无法证明角色已主动关闭 */
    const legacy = previous.model.exportCacheSnapshot();
    delete legacy.homeTutorialCompletedMask;
    legacy.homeTutorialShownMask = 3;
    /** 新版启动先恢复旧存档，再按独立完成记录决定补弹 */
    const restarted = createFullEnvironment();
    restarted.cache.setObject('user', 'snapshot', legacy);
    restarted.model.loadFromLocalCache(restarted.cache);
    assert.equal(restarted.model.highestClearedMapId, 5);
    assert.equal(restarted.model.hasShownHomeTutorial(1), true);
    assert.equal(restarted.model.hasShownHomeTutorial(2), false);
    assert.equal(restarted.model.hasShownHomeTutorial(4), false);
    assert.equal(restarted.model.exportCacheSnapshot().homeTutorialCompletedMask, 1);
    assert.equal(restarted.cache.getObject('user', 'snapshot', {}).homeTutorialCompletedMask, 1);
    restarted.model.loadFromLocalCache(restarted.cache);
    assert.equal(restarted.model.hasShownHomeTutorial(1), true);
    assert.equal(restarted.model.hasShownHomeTutorial(2), false);
    restarted.model.markHomeTutorialShown(2);
    restarted.model.loadFromLocalCache(restarted.cache);
    assert.equal(restarted.model.hasShownHomeTutorial(1), true);
    assert.equal(restarted.model.hasShownHomeTutorial(2), true);
    assert.equal(restarted.model.hasShownHomeTutorial(4), false);
});

/** 模拟云端将对象中的空映射重新编码为空数组，JSON 文本保持原样 */
function reencodeEmptyMaps(value) {
    if (Array.isArray(value)) return value.map(reencodeEmptyMaps);
    if (value === null || typeof value !== 'object') return value;
    if (Object.keys(value).length === 0) return [];
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, reencodeEmptyMaps(item)]));
}

test('正式用户模型恢复历史云档全部空映射，保留教程、仓库实例与角色装备槽', async () => {
    for (const equipped of [false, true]) {
        /** 完成教程且持有装备的正式用户 */
        const first = createFullEnvironment();
        first.model._gold = 2580;
        first.model.markTutorialStartReported();
    first.model.markTutorialHelpClosed();
    first.model.completeTutorial();
        first.model.completeFirstGameEntry();
        first.model.equipment.restore({ version: 2, nextUid: 3,
            warehouse: [{ uid: 1, itemId: 30031, enhanceLevel: 2 }],
            heroes: equipped ? { 1: [null, null, null, { uid: 2, itemId: 30031, enhanceLevel: 3 }, null, null] } : {},
            starterWeaponHeroIds: [],
        });
        await first.manager.reportCloudSave();
        /** 迁移前的对象格式云档，所有空映射均经历服务端重新编码 */
        const cloud = reencodeEmptyMaps({ ...first.uploads[0], migrationVersion: 3 });
        /** 清理本地缓存后重新下载，实际执行全部用户数据及装备恢复 */
        const reinstalled = createFullEnvironment();
        reinstalled.manager.post = async (url, data) => {
            if (url === '/client/userInfo') return { code: 0, data: { ext: cloud } };
            assert.equal(typeof data.ext.data, 'string');
            reinstalled.uploads.push(data.ext);
            Object.assign(cloud, reencodeEmptyMaps(data.ext));
            return { code: 0 };
        };
        await reinstalled.manager.synchronizeCloudSaveOnStartup();
        assert.equal(reinstalled.model.hasCompletedTutorial, true);
        assert.equal(reinstalled.model.isFirstGameEntry, false);
        assert.equal(reinstalled.model.gold, 2580);
        assert.deepEqual(JSON.parse(JSON.stringify(reinstalled.model.equipment.snapshot())), first.uploads[0].data.progress.equipment);
        assert.equal(Array.isArray(reinstalled.model.exportCacheSnapshot().progress.taskProgressMap), false);
        assert.equal(Array.isArray(reinstalled.model.exportCacheSnapshot().progress.mapHighestUnlockedLevelRecord), false);
        assert.equal(reinstalled.uploads.length, 1);
        await reinstalled.manager.synchronizeCloudSaveOnStartup();
        assert.equal(reinstalled.uploads.length, 1);
    }
});

test('新传输格式经过服务端重编码仍完整保留映射与数组，重装恢复不重复迁移', async () => {
    /** 已完成教程的本批次账号 */
    const first = createFullEnvironment();
    first.model.markTutorialStartReported();
    first.model.markTutorialHelpClosed();
    first.model.completeTutorial();
    first.model.completeFirstGameEntry();
    await first.manager.reportCloudSave();
    /** 实际上线格式：外层协议仍为对象，完整用户快照为 JSON 文本 */
    const cloud = reencodeEmptyMaps({ ...first.uploads[0], migrationVersion: 4,
        data: JSON.stringify(first.uploads[0].data) });
    assert.equal(typeof cloud.data, 'string');
    /** 清除本地后的新设备 */
    const reinstalled = createFullEnvironment();
    reinstalled.manager.post = async url => {
        assert.equal(url, '/client/userInfo');
        return { code: 0, data: { ext: cloud } };
    };
    await reinstalled.manager.synchronizeCloudSaveOnStartup();
    assert.equal(reinstalled.model.hasCompletedTutorial, true);
    assert.equal(reinstalled.model.isFirstGameEntry, false);
    assert.deepEqual(JSON.parse(JSON.stringify(reinstalled.model.exportCacheSnapshot())), first.uploads[0].data);
    await reinstalled.manager.synchronizeCloudSaveOnStartup();
});

test('映射非空数组、损坏 JSON 和非法装备结构仍报错，不能静默变为空存档', async () => {
    for (const field of ['taskProgressMap', 'mapHighestUnlockedLevelRecord', 'heroes', 'equipment', 'json']) {
        /** 待恢复的异常云档及保留的本地进度 */
        const env = createEnvironment();
        env.setCloud(100, 20);
        if (field === 'json') env.cloud.data = '{invalid';
        else if (field === 'equipment') env.cloud.data.progress.equipment = [];
        else if (field === 'heroes') env.cloud.data.progress.equipment = { version: 2, nextUid: 1, warehouse: [], heroes: [null] };
        else env.cloud.data.progress[field] = [null];
        await assert.rejects(env.manager.synchronizeCloudSaveOnStartup(), /映射格式非法|快照 JSON 解析失败|装备结构非法/);
        assert.equal(env.snapshot.progress.gold, 10);
        assert.equal(env.uploads.length, 0);
    }
});

/** 入库与购买同步测试使用项目正式配置 */
function itemSyncTables() {
    /** 本轮业务所需的配置表 */
    const tables = {};
    for (const name of ['equipmentData', 'equipmentGrowthData', 'consumableData', 'dailySignData',
        'shopGoodsPoolData', 'dailyShopSlotData', 'gameRules', 'talentData']) {
        tables[name] = JSON.parse(fs.readFileSync(path.join(__dirname, '../assets/res/gameConfig/' + name + '.json'), 'utf8'));
    }
    return tables;
}

/** 等当前同步业务调用链及云端串行锁完成，不等待真实网络 */
async function finishItemCloudSave() {
    await new Promise(resolve => setImmediate(resolve));
}

test('训练沿用统一账号云序列化，重复请求不上传，延迟旧档不覆盖训练与战斗', async () => {
    /** 正式同步锁与本地缓存，仅服务端响应使用内存。 */
    const env = createFullEnvironment(itemSyncTables());
    env.model.gold = 500;
    env.model.recordMapClear(2);
    await env.manager.reportCloudSave();
    const previous = structuredClone(env.cloud);
    const source = env.model.trainingSource;
    const quote = { nodeId: 'guard.001', expectedRev: 0, quotedPrice: 130 };
    assert.equal((await source.buy(quote)).status, 'success');
    await finishItemCloudSave();
    assert.equal(env.uploads.length, 2);
    assert.equal(env.uploads[1].data.progress.gold, 370);
    assert.deepEqual(env.uploads[1].data.progress.training.owned, ['guard.001']);
    assert.equal((await source.buy(quote)).status, 'stale');
    await finishItemCloudSave();
    assert.equal(env.uploads.length, 2);
    env.cache.setString('battle','mock','保留');
    env.cloud = { ...previous, saveRevision: 99 };
    await assert.rejects(env.manager.reportCloudSave(), /训练.*冲突/);
    assert.equal(env.cache.getString('battle','mock'),'保留');
    assert.equal(source.read().gold, 370);
    assert.equal(env.uploads.length, 2);
});

test('消耗品连续入库只上传一次完整库存，失败发奖不触发同步', async () => {
    /** 使用正式入库、落盘和云端上传逻辑的用户 */
    const env = createFullEnvironment(itemSyncTables());
    env.model.addConsumableItem(20005, 2);
    env.model.addConsumableItem(20005, 3);
    assert.equal(env.uploads.length, 0);
    await finishItemCloudSave();
    assert.equal(env.uploads.length, 1);
    assert.equal(env.uploads[0].data.progress.consumableCounts[20005], 5);
    assert.throws(() => env.model.addConsumableItem(20005, -1), /发放数据非法/);
    await finishItemCloudSave();
    assert.equal(env.uploads.length, 1);
});

test('装备单件及批量入库触发合并上传，上传保留全部独立实例', async () => {
    /** 正式装备入库回调与用户快照 */
    const tables = itemSyncTables();
    /** 正式配置中的有效装备编号 */
    const itemId = Number(Object.keys(tables.equipmentData)[0]);
    /** 当前待发放用户 */
    const env = createFullEnvironment(tables);
    env.model.equipment.addItem(itemId);
    env.model.equipment.addItems([itemId, itemId]);
    await finishItemCloudSave();
    assert.equal(env.uploads.length, 1);
    assert.equal(env.uploads[0].data.progress.equipment.warehouse.length, 3);
    assert.equal(new Set(env.uploads[0].data.progress.equipment.warehouse.map(item => item.uid)).size, 3);
});

test('商城成功购买上传一次，快照同时包含扣费、物品、限购及本次任务进度', async () => {
    /** 正式商城与实际商品抽取结果 */
    const env = createFullEnvironment(itemSyncTables());
    env.model._gold = 1000000;
    env.model.dailyShop.ensureToday();
    const offer = env.model.dailyShop.getOffers().find(value => value.isEquipment);
    assert.ok(offer);
    /** 购买任务在发奖之后更新，上传必须等完整调用链结束 */
    env.app.taskSystem.recordTaskProgressByAdd = () => {
        env.model._taskProgressMap[901] = { taskId: 901, currentStageId: 1, progressValue: 1,
            isClaimable: false, claimedStageIdList: [] };
        env.model.saveToLocalCache();
    };
    assert.equal(env.model.dailyShop.buy(offer.slotId, env.model.dailyShop.revision), 'success');
    await finishItemCloudSave();
    assert.equal(env.uploads.length, 1);
    assert.equal(env.uploads[0].data.progress.gold, 1000000 - offer.price);
    assert.equal(env.uploads[0].data.progress.equipment.warehouse.length, offer.quantity);
    assert.equal(env.uploads[0].data.progress.dailyShop.slots.find(slot => slot.slotId === offer.slotId).boughtCount, 1);
    assert.equal(env.uploads[0].data.progress.taskProgressMap[901].progressValue, 1);
    env.model._gold = 0;
    assert.equal(env.model.dailyShop.buy(offer.slotId, env.model.dailyShop.revision),
        offer.remainingCount === 1 ? 'soldOut' : 'insufficientGold');
    await finishItemCloudSave();
    assert.equal(env.uploads.length, 1);
});

test('签到金币及装备领取都上传一次完整快照，重复领取不触发上传', async () => {
    /** 正式七天签到与可推进的本地日期 */
    const env = createFullEnvironment(itemSyncTables());
    let today = new Date(2026, 10, 2).getTime();
    Object.defineProperty(env.model.dailySign, 'today', { get: () => today });
    const goldReward = env.model.dailySign.claim(1);
    await finishItemCloudSave();
    assert.equal(env.uploads.length, 1);
    assert.equal(env.uploads[0].data.progress.dailySign.claimedDays, 1);
    assert.equal(env.uploads[0].data.progress.gold, goldReward.rewardCounts);
    assert.equal(env.model.dailySign.claim(1), null);
    await finishItemCloudSave();
    assert.equal(env.uploads.length, 1);
    for (let day = 2; day <= 4; day++) {
        today += 86400000;
        assert.ok(env.model.dailySign.claim(day));
        await finishItemCloudSave();
        assert.equal(env.uploads.length, day);
        assert.equal(env.uploads[day - 1].data.progress.dailySign.claimedDays, day);
    }
    assert.equal(env.uploads[3].data.progress.equipment.warehouse.length, 1);
});

test('本地保存失败不安排上传，云端失败保留本地并明确记录且下次可再同步', async t => {
    /** 用错误记录替身观察云同步失败 */
    const warnings = [];
    t.mock.method(console, 'warn', (...args) => warnings.push(args));
    const env = createFullEnvironment(itemSyncTables());
    /** 本地存储失败时必须回滚库存，不能提交云端 */
    const originalSave = env.model.saveToLocalCache;
    env.model.saveToLocalCache = () => { throw new Error('本地保存失败'); };
    assert.throws(() => env.model.addConsumableItem(20005, 1), /本地保存失败/);
    env.model.saveToLocalCache = originalSave;
    await finishItemCloudSave();
    assert.equal(env.uploads.length, 0);
    /** 云端失败不能撤销已经成功保存的库存 */
    env.app.iaaMgr.reportCloudSave = () => Promise.reject(new Error('网络失败'));
    env.model.addConsumableItem(20005, 2);
    await finishItemCloudSave();
    assert.equal(warnings.length, 1);
    assert.match(String(warnings[0][1]), /网络失败/);
    assert.equal(env.cache.getObject('user', 'snapshot', null).progress.consumableCounts[20005], 2);
    env.app.iaaMgr.reportCloudSave = () => Promise.resolve();
    env.model.addConsumableItem(20005, 1);
    await finishItemCloudSave();
    assert.equal(env.model._itemCloudSavePending, false);
});

/** 以正式首次登录和拉取链路运行，所有平台、网络和持久化均为隔离夹具。 */
function startupDevice(useRuntime = false) {
    const env = createFullEnvironment(itemSyncTables());
    const mgr = env.manager;
    const post = mgr.post;
    const events = [], requests = [];
    env.app.notification.emit = name => events.push(name);
    delete mgr.ensureLogin;
    mgr._loginPromise = null;
    mgr._session = null;
    mgr._userProfile = null;
    mgr.getLoginPlatform = () => ({ gameId: 10, loginType: 2, platform: {} });
    mgr.requestPlatformLoginCode = async () => ({ code: 'fixture' });
    mgr.post = async (url, data) => {
        requests.push(url);
        if (url === '/client/login') return { code: 0, data: { uid: 1, game_id: 10, token: 'test', websocket: '', ext: null } };
        assert.equal(data.uid, 1);
        assert.equal(data.token, 'test');
        assert.equal(data.game_id, 10);
        if (url === '/client/userInfo' && env.onRequest) env.onRequest();
        return post(url, data);
    };
    /** 模拟规则落盘、任务初始化、再进入登录的启动顺序。 */
    if (!useRuntime) {
        env.model.applyGameRules({ defaultGold: 99, maxStamina: 120 });
        env.model.taskCycleData.weekly.period = 5;
        env.model.taskCycleData.weeklyLoginDayList.push(42);
        env.model.saveToLocalCache();
    }
    return Object.assign(env, { events, requests, raw: () => env.cache.getString('user','snapshot') });
}

/** 用正式训练购买和正式上传序列化生成当前版本云档。 */
async function currentCloud() {
    const source = createFullEnvironment(itemSyncTables());
    source.model.gold = 500;
    source.model.recordMapClear(2);
    source.model.completeTutorial();
    source.model.completeFirstGameEntry();
    source.model.markTutorialHelpClosed();
    source.model.talent.restore(7);
    source.model.addConsumableItem(20005, 2);
    await finishItemCloudSave();
    const result = await source.model.trainingSource.buy({ nodeId: 'fire.001', expectedRev: 0, quotedPrice: 130 });
    assert.equal(result.status, 'success');
    await finishItemCloudSave();
    assert.equal(JSON.parse(source.cloud.data).progress.training.rev, 1);
    return structuredClone(source.cloud);
}

test('全新设备首次登录同账号，按完整云原文恢复，重开与重复同步不再发布', async () => {
    const env = startupDevice();
    env.cloud = await currentCloud();
    const before = env.cloud.data;
    let writes = 0;
    const save = env.cache.setString.bind(env.cache);
    env.cache.setString = (module,key,value) => {
        if (key === 'snapshot') writes++;
        return save(module,key,value);
    };
    await env.manager.synchronizeCloudSaveOnStartup();
    assert.deepEqual(env.requests, ['/client/login','/client/userInfo']);
    assert.equal(writes, 1);
    assert.equal(env.raw(),before);
    assert.equal(env.model.trainingSource.read().gold,370);
    assert.equal(env.model.talent.level,7);
    assert.equal(env.uploads.length,0);
    assert.equal(env.events.length,12);
    env.cache.prepareGameSave();
    env.model.loadFromLocalCache(env.cache);
    await env.manager.synchronizeCloudSaveOnStartup();
    assert.equal(env.raw(),before);
    assert.equal(env.events.length,12);
    assert.equal(env.uploads.length,0);
    assert.equal(env.model.trainingSource.read().rev,1);
});

test('同一训练云档不能覆盖已有无训练设备、基线、战斗、请求中变化或变更会话', async () => {
    const cloud = await currentCloud();
    for (const kind of ['old','gold','baseline','battle','during','session','manual','epoch','disabled','lateBattle','task']) {
        const env = startupDevice();
        env.cloud = cloud;
        if (kind === 'old') { env.cache.prepareGameSave(); env.model.loadFromLocalCache(env.cache); }
        if (kind === 'gold') env.model.gold = 0;
        if (kind === 'task') {
            env.model.taskCycleData.daily.point = 10;
            env.model.saveToLocalCache();
        }
        if (kind === 'baseline') env.manager.saveCloudSaveState(1,1,'旧基线');
        if (kind === 'battle') env.cache.setString('battle','battle_save','保护');
        if (kind === 'during') env.onRequest = () => { env.model.gold = 123; };
        if (kind === 'session') env.onRequest = () => { env.manager._session = null; };
        if (kind === 'epoch') env.onRequest = () => env.cache.remove('saveControl','epoch');
        if (kind === 'disabled') env.onRequest = () => env.cache.disableModule('battle');
        if (kind === 'lateBattle') env.onRequest = () => env.cache.setString('battle','endless_battle_save','保护');
        const before = env.raw();
        const sync = kind === 'manual' ? 'loadCloudSaveManually' : 'synchronizeCloudSaveOnStartup';
        await assert.rejects(env.manager[sync](), /训练/, kind);
        if (kind === 'during') assert.equal(JSON.parse(env.raw()).progress.gold,123);
        else assert.equal(env.raw(),before,kind);
        if (kind === 'battle') assert.equal(env.cache.getString('battle','battle_save'),'保护');
        if (kind === 'lateBattle') assert.equal(env.cache.getString('battle','endless_battle_save'),'保护');
        assert.equal(env.uploads.length,0);
        assert.equal(env.cloud,cloud);
    }
});

test('首次恢复拒绝未知训练、错误摘要及损坏子模块，不发布部分状态', async () => {
    const cloud = await currentCloud();
    for (const kind of ['version','hash','equipment','migration']) {
        const env = startupDevice(), data = JSON.parse(cloud.data);
        if (kind === 'version') data.progress.training.v = 2;
        if (kind === 'equipment') data.progress.equipment.nextUid = -1;
        env.cloud = { ...cloud, data: JSON.stringify(data), migrationVersion: kind === 'migration' ? 3 : 4,
            contentHash: kind === 'hash' ? 'bad' : env.manager.buildContentHash(data) };
        const before = env.raw();
        await assert.rejects(env.manager.synchronizeCloudSaveOnStartup());
        assert.equal(env.raw(),before);
        assert.equal(env.model.gold,99);
        assert.equal(env.events.length,0);
        assert.equal(env.uploads.length,0);
    }
});

test('首次云恢复写前失败、写后抛错、中断及半写，重开只认完整旧新档', async () => {
    const cloud = await currentCloud();
    for (const kind of ['before','after','paused','partial']) {
        const env = startupDevice(), before = env.raw();
        env.cloud = cloud;
        const write = env.cache.setString.bind(env.cache), read = env.cache.getString.bind(env.cache);
        let blocked = false;
        env.cache.setString = (module,key,value) => {
            if (key !== 'snapshot') return write(module,key,value);
            if (kind === 'before') throw Error('样机写前故障');
            write(module,key,kind === 'partial' ? '{"progress":{} }' : value);
            if (kind === 'after') throw Error('样机写后故障');
            blocked = kind === 'paused';
        };
        env.cache.getString = (module,key,fallback) => {
            if (blocked && key === 'snapshot') throw Error('样机不可读');
            return read(module,key,fallback);
        };
        if (kind === 'after') await env.manager.synchronizeCloudSaveOnStartup();
        else await assert.rejects(env.manager.synchronizeCloudSaveOnStartup());
        assert.equal(env.uploads.length,0);
        env.cache.setString = write;
        env.cache.getString = read;
        if (kind === 'partial') {
            assert.throws(() => env.cache.prepareGameSave());
            assert.throws(() => env.model.saveToLocalCache());
            assert.equal(env.cache.has('user','trainingPending'),true);
            continue;
        }
        env.cache.prepareGameSave();
        env.model.loadFromLocalCache(env.cache);
        assert.equal(env.raw(),kind === 'before' ? before : cloud.data);
        assert.equal(env.model.trainingSource.read().rev,kind === 'before' ? 0 : 1);
        assert.equal(env.events.length,kind === 'after' ? 12 : 0);
    }
});

test('正式规则、任务配置和周期初始化后仍可首次恢复，登录统计更新保留训练与统一金币', async () => {
    /** 保留当前游戏真实任务配置及初始化调用，替换平台和英雄显示边界。 */
    const env = startupDevice(true);
    const { loadSource, readConfig } = require('./combatPowerTestHelpers.cjs');
    const { TaskRuntimeData } = loadSource('assets/script/cfg/taskRuntimeData.ts');
    const { TimeMgr } = load('assets/script/framework/manager/timeMgr.ts', () => ({ LocalCacheModule: { USER:'user' } }));
    const { TaskSystem } = load('assets/script/game/globalSystem/taskSystem.ts', name => {
        if (name.endsWith('/app')) return { default: env.app };
        if (name.endsWith('/appEventType')) return { AppEventType: {} };
        return loadSource('assets/script/cfg/weaponEntryRuntimeData.ts');
    });
    const config = { getTable: readConfig, async ensureLoaded() {} };
    Object.assign(env.app, { timeMgr: new TimeMgr(env.cache), userModel: env.model, dataConfig: config,
        heroDataSystem: { syncClaimedTaskHeroUnlocks(ids) { assert.equal(ids.length,0); } } });
    env.model.normalizeShopUpgradeLevelsByConfig(config);
    env.model.applyGameRules(readConfig('gameRules')['1']);
    env.app.taskSystem = new TaskSystem(new TaskRuntimeData(config),env.model);
    await env.app.taskSystem.ensureInitialized();
    assert.ok(Object.keys(env.model.taskProgressMap).length > 0);
    assert.equal(env.model.gold, 0);
    delete env.model.updateIaaLoginStatistics;
    env.cloud = await currentCloud();
    await env.manager.synchronizeCloudSaveOnStartup();
    env.app.taskSystem.refreshAfterCloudSaveLoaded();
    assert.equal(env.events.filter(name => name === 'gold').length,1);
    assert.equal(env.uploads.length,1);
    assert.equal(env.uploads[0].data.progress.gold,370);
    assert.deepEqual(env.uploads[0].data.progress.training.owned,['fire.001']);
    assert.equal(env.model.trainingSource.read().rev,1);
    assert.equal(env.model.gold,370);
});

test('恢复通知不能重入训练，监听异常不阻断同步基线，已有同级分叉保留战斗', async () => {
    /** 以已恢复设备再收到同级不同路线的较高云修订为例。 */
    const env = startupDevice();
    env.cloud = await currentCloud();
    let nested;
    env.app.notification.emit = name => {
        if (name !== 'gold') return;
        nested = env.model.trainingSource.buy({ nodeId:'guard.001', expectedRev:1, quotedPrice:150 });
        throw Error('样机监听异常');
    };
    await env.manager.synchronizeCloudSaveOnStartup();
    await assert.rejects(nested,/重入/);
    assert.equal(env.model.gold,370);
    assert.equal(env.cache.has('user',env.manager.buildCloudSaveStateCacheKey(1)),true);
    env.cache.setString('battle','battle_save','保留');
    const before = env.raw(), fork = JSON.parse(before);
    fork.progress.training.owned = ['guard.001'];
    env.cloud = { ...env.cloud, saveRevision:99, data:JSON.stringify(fork), contentHash:env.manager.buildContentHash(fork) };
    await assert.rejects(env.manager.loadCloudSaveManually(),/冲突/);
    assert.equal(env.raw(),before);
    assert.equal(env.cache.getString('battle','battle_save'),'保留');
    assert.equal(env.uploads.length,0);
});

test('V1 城市入口保护本地记录，跨批次或云端替换前中止，不动账号与旧档', async () => {
    for (const key of ['battle_save', 'endless_battle_save']) {
        /** 不依赖旧业务结构，损坏的原文也不能先删后验。 */
        const original = '{"mapId":5';
        /** 启动批次与账号同时落后。 */
        const { cache } = createCache();
        cache.setObject('user', 'snapshot', { saveEpoch: 0, gold: 7 });
        cache.setString('battle', key, original);
        assert.throws(() => cache.prepareGameSave(), /保留原档/);
        assert.equal(cache.getString('battle', key), original);
        assert.equal(cache.getObject('user', 'snapshot', null).gold, 7);
        /** 仅用内存中的同步替身验证自动下载分支。 */
        const env = createEnvironment();
        env.baseline();
        env.snapshot.progress.gold = 30;
        env.setCloud(100, 20);
        env.cache.setString('battle', key, original);
        await assert.rejects(env.manager.synchronizeCloudSaveOnStartup(), /保留双方进度/);
        assert.equal(env.cache.getString('battle', key), original);
        assert.equal(env.snapshot.progress.gold, 30);
        assert.equal(env.uploads.length, 0);
    }
});

test('V1 城市入口保护不会把删除最后一份战斗档留下的空索引视为对局', () => {
    /** 真实缓存键删除后仍有空索引，不能阻塞既有批次初始化。 */
    const { cache } = createCache();
    cache.setString('battle', 'battle_save', '{}');
    cache.remove('battle', 'battle_save');
    cache.prepareGameSave();
    assert.equal(cache.getNumber('saveControl', 'epoch', 0), 1);
    assert.equal(cache.has('battle', 'battle_save'), false);
});

test('V1 城市入口保护旧批次独立账号，即使没有战斗档也不得清除', () => {
    /** 不兼容账号在任何初始化写入前停止。 */
    const { cache } = createCache();
    cache.setObject('user', 'snapshot', { saveEpoch: 0, gold: 7 });
    assert.throws(() => cache.prepareGameSave(), /保留原档/);
    assert.equal(cache.getObject('user', 'snapshot', null).gold, 7);
    assert.equal(cache.has('saveControl', 'epoch'), false);
});

test('V1 城市入口保护进行中、冻结及仍有任一战斗档的账号，调试清理不能绕过', () => {
    /** 只读取按钮业务方法，所有数据保存在内存。 */
    const { extractClass } = require('./phase0TestHelpers.cjs');
    for (const state of ['battle_save', 'endless_battle_save', '冻结', '进行中']) {
        const { cache } = createCache();
        cache.setString('user', 'snapshot', '原文');
        if (state.endsWith('_save')) cache.setString('battle', state, '待核对');
        const app = { localCacheMgr: cache, userModel: { trainingWriteBlocked: state === '冻结' },
            combatData: { isBattleFlowActive: state === '进行中' } };
        const Window = extractClass('assets/script/game/window/gmWindow.ts', ['onClickClearUserCache'],
            { app, LocalCacheModule: { USER: 'user', BATTLE: 'battle' } });
        new Window().onClickClearUserCache();
        assert.equal(cache.getString('user', 'snapshot'), '原文');
    }
});
