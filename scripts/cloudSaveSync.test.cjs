'use strict';
/** 行为断言与测试入口 */
const assert = require('node:assert/strict');
const { test } = require('node:test');
/** 源码读取、隔离执行与本地类型编译器 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
/** 正式云存档管理器源码 */
const source = fs.readFileSync(path.join(__dirname, '../assets/script/framework/manager/iaaMgr.ts'), 'utf8');
/** 保留正式同步、协议解析和上传逻辑的编译结果 */
const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
/** 仅隔离运行时缓存依赖的执行环境 */
const sandbox = { exports: {}, console: { log() {} }, require: () => ({ LocalCacheModule: { USER: 'user' } }) };
vm.runInNewContext(compiled, sandbox);

/** 创建独立账号环境，上传接口只记录请求，不连接真实服务 */
function createEnvironment(localGold = 10, localRevision = 5) {
    /** 当前本地完整快照 */
    let snapshot = { version: 1, progress: { gold: localGold, consumableCounts: {} } };
    /** 正式管理器实例与账号缓存 */
    const manager = Object.create(sandbox.exports.IaaMgr.prototype);
    const cache = new Map();
    /** 上传请求记录与云端内容 */
    const uploads = [];
    let cloud = null;
    Object.assign(manager, {
        _isBusinessDataEnabled: true,
        _cloudSaveLock: Promise.resolve(),
        _localCacheMgr: {
            getObject: (module, key, defaultValue) => cache.has(key) ? cache.get(key) : defaultValue,
            setObject: (module, key, value) => cache.set(key, value),
        },
        _userModel: {
            updateIaaLoginStatistics: () => false,
            exportCacheSnapshot: () => snapshot,
            validateCloudCacheSnapshot: value => {
                if (value.version !== 1) throw new Error('云端存档版本不匹配');
                for (const count of Object.values(value.progress.consumableCounts || {})) {
                    if (!Number.isSafeInteger(count) || count <= 0) throw new Error('消耗品数量非法');
                }
            },
            applyCloudCacheSnapshot: value => { snapshot = value; },
        },
        ensureLogin: async () => ({ uid: 1, token: 'test', gameId: 10, ext: cloud }),
        post: async (url, data) => {
            assert.equal(url, '/client/reportGame');
            uploads.push(data.ext);
            cloud = data.ext;
            return { code: 0 };
        },
    });
    if (localRevision !== null) {
        manager.saveCloudSaveState(1, localRevision, manager.buildContentHash(snapshot));
    }
    return {
        manager, uploads,
        get snapshot() { return snapshot; },
        get cloud() { return cloud; },
        setCloud(gold, revision, version = 1, counts = {}, migrationVersion = 3) {
            cloud = {
                saveVersion: version, migrationVersion, saveRevision: revision,
                updateTime: 1, contentHash: '',
                data: { version: 1, progress: { gold, consumableCounts: counts } },
            };
        },
    };
}

test('同格式按修订号同步，云端较新及同修订号冲突时保留云端进度', async () => {
    for (const revision of [5, 20]) {
        /** 云端进度优于本地的账号环境 */
        const environment = createEnvironment();
        environment.setCloud(100, revision);
        await environment.manager.synchronizeCloudSaveOnStartup();
        assert.equal(environment.snapshot.progress.gold, 100);
        assert.equal(environment.uploads.length, 0);
    }
});

test('本地修订号较新时上传本地，相同内容不重复上传', async () => {
    /** 本地更新的账号环境 */
    const environment = createEnvironment();
    environment.setCloud(1, 2);
    await environment.manager.synchronizeCloudSaveOnStartup();
    assert.equal(environment.uploads.length, 1);
    assert.equal(environment.uploads[0].data.progress.gold, 10);
    await environment.manager.synchronizeCloudSaveOnStartup();
    assert.equal(environment.uploads.length, 1);
});

test('新设备没有同步状态时恢复云端，不用默认本地档覆盖', async () => {
    /** 没有本地同步状态的新设备 */
    const environment = createEnvironment(0, null);
    environment.setCloud(100, 20);
    await environment.manager.synchronizeCloudSaveOnStartup();
    assert.equal(environment.snapshot.progress.gold, 100);
    assert.equal(environment.uploads.length, 0);
});

test('旧格式缺失库存或空数组无损迁移，保留云端进度且只迁移一次', async () => {
    for (const counts of [undefined, []]) {
        /** 持有旧格式云存档的账号环境 */
        const environment = createEnvironment();
        environment.setCloud(100, 20, 1, counts, 2);
        if (counts === undefined) delete environment.cloud.data.progress.consumableCounts;
        await environment.manager.synchronizeCloudSaveOnStartup();
        assert.equal(environment.snapshot.progress.gold, 100);
        assert.equal(Array.isArray(environment.snapshot.progress.consumableCounts), false);
        assert.equal(environment.uploads.length, 1);
        assert.equal(environment.uploads[0].saveVersion, 1);
        assert.equal(environment.uploads[0].migrationVersion, 3);
        assert.equal(environment.uploads[0].saveRevision, 21);
        await environment.manager.synchronizeCloudSaveOnStartup();
        assert.equal(environment.uploads.length, 1);
    }
});

test('不兼容格式及非法库存自动用本地覆盖，成功后不重复修复', async () => {
    for (const [version, counts] of [[2, {}], [1, null], [1, [1]], [1, []], [1, { 20005: -1 }]]) {
        /** 协议不兼容的账号环境 */
        const environment = createEnvironment();
        environment.setCloud(100, 20, version, counts);
        await environment.manager.synchronizeCloudSaveOnStartup();
        assert.equal(environment.snapshot.progress.gold, 10);
        assert.equal(environment.uploads.length, 1);
        assert.equal(environment.uploads[0].saveRevision, 21);
        assert.equal(environment.uploads[0].data.progress.gold, 10);
        await environment.manager.synchronizeCloudSaveOnStartup();
        assert.equal(environment.uploads.length, 1);
    }
});

test('无法解析的云端文本用本地覆盖，网络失败继续报告', async () => {
    /** 云端响应文本损坏的账号环境 */
    const environment = createEnvironment();
    environment.manager.ensureLogin = async () => ({ uid: 1, token: 'test', gameId: 10, ext: '{invalid' });
    await environment.manager.synchronizeCloudSaveOnStartup();
    assert.equal(environment.uploads.length, 1);
    assert.equal(environment.uploads[0].saveRevision, 6);
    environment.manager.post = async () => { throw new Error('网络失败'); };
    await assert.rejects(environment.manager.synchronizeCloudSaveOnStartup(), /网络失败/);
    assert.equal(environment.snapshot.progress.gold, 10);
});

test('上传接口失败不推进同步状态，后续调用仍可成功上传', async () => {
    /** 本地较新的账号环境及原上传接口 */
    const environment = createEnvironment();
    const originalPost = environment.manager.post;
    environment.setCloud(1, 2);
    environment.manager.post = async () => ({ code: 500, message: '测试上传失败' });
    await assert.rejects(environment.manager.synchronizeCloudSaveOnStartup(), /云存档上报失败/);
    assert.equal(environment.snapshot.progress.gold, 10);
    environment.manager.post = originalPost;
    await environment.manager.synchronizeCloudSaveOnStartup();
    assert.equal(environment.uploads.length, 1);
});
