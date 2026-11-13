/** 抖音无尽原生榜入口、分区与串行上报回归 */
const test = require('node:test');
/** 严格断言 */
const assert = require('node:assert/strict');
/** 直接编译完整管理器，隔离平台接口 */
const fs = require('node:fs'), ts = require('typescript');

/** 注入抖音平台边界，执行完整正式类及字段初始化 */
function createManager(tt) {
    /** 正式源码编译结果 */
    const compiled = ts.transpileModule(fs.readFileSync('assets/script/framework/manager/douyinRankMgr.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    /** 管理器模块导出容器 */
    const exports = {};
    new Function('tt', 'exports', compiled)(tt, exports);
    return new exports.DouyinRankMgr();
}

test('三种排行榜入口对应独立分区，无尽榜标题与波次后缀正确', async () => {
    for (const [index, zone, title, suffix] of [[0, 'default', '关卡排行榜', '关'],
        [1, 'endless', '无尽排行榜', '波'], [2, 'power', '战力排行榜', '战力']]) {
        /** 平台调用顺序及原生榜参数 */
        const events = [];
        /** 仅替代抖音回调 */
        const manager = createManager({
            showActionSheet(options) {
                assert.deepEqual(options.itemList, ['关卡榜', '无尽榜', '战力榜']);
                options.success({ tapIndex: index });
            },
            login(options) { events.push('login'); options.success(); },
            getImRankList(options) {
                events.push('open');
                assert.equal(options.zoneId, zone);
                assert.equal(options.rankTitle, title);
                assert.equal(options.suffix, suffix);
                assert.equal(options.rankType, 'all');
                options.success();
            },
        });
        await manager.openRank();
        assert.deepEqual(events, ['login', 'open']);
    }
});

test('无尽成绩按顺序写入独立分区，失败向上传递且不阻断后续上报', async () => {
    /** 等待平台完成的实际写入请求 */
    const writes = [];
    /** 模拟异步平台响应 */
    const manager = createManager({
        login(options) { options.success(); },
        setImRankData(options) { writes.push(options); },
    });
    /** 第一条失败由调用方接收，第二条仍应正常发送 */
    const first = manager.reportEndlessRank(29);
    const failed = assert.rejects(first, /上报抖音排行榜失败/);
    const second = manager.reportEndlessRank(30);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(writes.length, 1);
    assert.equal(writes[0].zoneId, 'endless');
    assert.equal(writes[0].value, '29');
    writes[0].fail({ errMsg: '网络失败' });
    await failed;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(writes.length, 2);
    assert.equal(writes[1].value, '30');
    writes[1].success();
    await second;
    for (const value of [0, -1, 1.5, NaN, 2147483647]) {
        assert.throws(() => manager.reportEndlessRank(value), /波次非法/);
    }
});
