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
    for (const name of ['talentData', 'equipmentData', 'dailyShopData', 'dailySignData']) {
        modules['./' + name] = load('assets/script/model/' + name + '.ts', () => ({}));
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
        if (name.endsWith('/appEventType')) return { AppEventType: {} };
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
    return { ...env, model, app };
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
        'shopGoodsPoolData', 'dailyShopSlotData', 'gameRules']) {
        tables[name] = JSON.parse(fs.readFileSync(path.join(__dirname, '../assets/res/gameConfig/' + name + '.json'), 'utf8'));
    }
    return tables;
}

/** 等当前同步业务调用链及云端串行锁完成，不等待真实网络 */
async function finishItemCloudSave() {
    await new Promise(resolve => setImmediate(resolve));
}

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
