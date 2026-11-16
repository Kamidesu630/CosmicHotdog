'use strict';
/** 测试入口与严格断言 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
/** 正式配置解析方法提取器 */
const { extractClass } = require('./phase0TestHelpers.cjs');
/** 执行正式的远端及缓存解析代码 */
const DataConfig = extractClass('assets/script/cfg/dataConfig.ts', ['parseRemoteTable', 'validateRawTable', 'getErrorMessage', 'loadCachedTableList'], {
    REMOTE_CONFIG_CACHE_MODULE: 'remoteConfig',
    REMOTE_CONFIG_CONTENT_PREFIX: 'content:',
}, true);

test('远端配置兼容有BOM和无BOM的UTF-8正文，保留字段内的编码字符', () => {
    /** 正式解析器与包含合法字段字符的配置正文 */
    const config = new DataConfig();
    const content = '{"2":{"name":"符箓","desc":"前\\uFEFF后","level":1}}';
    assert.deepEqual(config.parseRemoteTable('runeStrike', '\uFEFF' + content), JSON.parse(content));
    assert.deepEqual(config.parseRemoteTable('runeStrike', content), JSON.parse(content));
});

test('历史缓存带BOM时仍视为完整有效配置', () => {
    /** 缓存解析器及带编码标记的既有缓存 */
    const config = new DataConfig();
    const content = '\uFEFF{"2":{"level":1}}';
    config._localCacheMgr = { getString: () => content };
    const tables = config.loadCachedTableList(['runeStrike']);
    assert.equal(tables.length, 1);
    assert.deepEqual(tables[0].rawTable, { 2: { level: 1 } });
    assert.equal(tables[0].content, content);
});

test('BOM处理不会接受损坏JSON或非法根节点，异常仍标明表名', () => {
    /** 正式解析器及真正非法的外部内容 */
    const config = new DataConfig();
    for (const content of ['\uFEFF{"2":}', '\uFEFFnull', '\uFEFF123', '\uFEFF\uFEFF{}']) {
        assert.throws(() => config.parseRemoteTable('runeStrike', content), /配置表 JSON 非法: table=runeStrike/);
    }
});

test('启动配置诊断区分远程下载与旧缓存回退，并保留更新失败原因', async () => {
    /** 正式启动加载和诊断方法，仅隔离网络与持久化边界。 */
    const Loader = extractClass('assets/script/cfg/dataConfig.ts', ['loadFromRemoteConfig', 'getLoadDiagnostics', 'getErrorMessage'], {
        REMOTE_CONFIG_TABLE_NAME_LIST: ['skillData'], GAME_CONFIG_CDN_URL: '测试配置地址',
        console: { warn() {} },
    }, true);
    /** 完整的已有缓存及远程返回配置。 */
    const cached = [{ tableName: 'skillData', rawTable: { 1002: {} } }];
    /** 分别执行远程成功及失败回退分支。 */
    for (const failed of [false, true]) {
        /** 只运行一次启动加载的独立实例。 */
        const loader = Object.assign(new Loader(), {
            _localCacheMgr: {}, _configUpdateError: '',
            notifyLoadProgress() {}, loadCachedTableList: () => cached,
            async loadRemoteTableList() { if (failed) throw new Error('请求超时'); return cached; },
            buildDataConfigCache: () => ({ tableMap: {}, idMapByTable: {} }),
            persistChangedTableList() {},
        });
        await loader.loadFromRemoteConfig();
        assert.equal(loader._loaded, true);
        assert.deepEqual(loader.getLoadDiagnostics(), {
            source: failed ? '本地缓存' : '远程下载', cdnUrl: '测试配置地址', updateError: failed ? '请求超时' : '',
        });
    }
});
