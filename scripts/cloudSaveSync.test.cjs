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
            uploads.push(data.ext); cloud = data.ext;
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
            cloud = { saveEpoch: epoch, saveVersion: 1, migrationVersion: 3, saveRevision: revision,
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
    assert.equal(env.uploads[0].migrationVersion, 3);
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
    assert.equal(reinstalled.uploads.length, 0);
    await reinstalled.manager.synchronizeCloudSaveOnStartup();
    assert.equal(reinstalled.uploads.length, 0);
});

test('新版云端空数组只表示空库存，非空数组和空值仍报错且不覆盖存档', async () => {
    for (const counts of [[20005], null, '']) {
        /** 库存协议异常的新批次云档 */
        const env = createEnvironment();
        env.setCloud(100, 20);
        env.cloud.data.progress.consumableCounts = counts;
        await assert.rejects(env.manager.synchronizeCloudSaveOnStartup(), /消耗品库存格式非法/);
        assert.equal(env.snapshot.progress.gold, 10);
        assert.equal(env.uploads.length, 0);
    }
});
