/** 无尽波次成绩协议与切榜异步行为回归。 */
const test = require('node:test');
/** 严格断言。 */
const assert = require('node:assert/strict');
/** 从正式源码执行接口和窗口方法。 */
const { extractClass } = require('./phase0TestHelpers.cjs');
/** 不依赖引擎的正式排行榜接口。 */
const Manager = extractClass('assets/script/framework/manager/iaaMgr.ts',
    ['loadTotalRank', 'reportEndlessWaveLog', 'reportPowerLog']);

test('无尽成绩写入经验字段，战力日志保持独立，读取使用经验榜', async () => {
    /** 捕获实际日志和请求。 */
    const logs = [], requests = [];
    /** 仅隔离登录与网络边界。 */
    const manager = Object.assign(new Manager(), {
        _isBusinessDataEnabled: true,
        ensureLogin: async () => ({ uid: 1, token: 'test', gameId: 2 }),
        reportLog: async (name, log) => logs.push({ name, log }),
        post: async (url, data) => { requests.push({ url, data }); return { code: 0, data: { list: [] } }; },
        parseTotalRankData: data => data,
    });
    await manager.reportEndlessWaveLog('角色', 29);
    await manager.reportPowerLog('角色', 10000);
    await manager.loadTotalRank('exp');
    assert.deepEqual(logs, [
        { name: 'log_power', log: { job: '角色', exp: 29 } },
        { name: 'log_power', log: { job: '角色', power: 10000 } },
    ]);
    assert.deepEqual(requests, [{ url: '/client/top', data: { uid: 1, token: 'test', game_id: 2, type: 'exp' } }]);
    for (const wave of [0, -1, 1.5, NaN, Infinity]) {
        assert.throws(() => manager.reportEndlessWaveLog('角色', wave), /波次非法/);
    }
    assert.equal(logs.length, 2);
});

test('无尽标签请求经验榜，切换后迟到结果不会覆盖新榜单', async () => {
    /** 记录各次请求及其完成入口。 */
    const requests = [];
    /** 只替代网络，保留正式窗口请求序号判断。 */
    const app = { iaaMgr: { loadTotalRank: type => new Promise(resolve => requests.push({ type, resolve })) } };
    /** 正式窗口加载和数据转换方法。 */
    const Window = extractClass('assets/script/game/window/rankPopWindow.ts',
        ['loadRankView', 'convertIaaRankItem'], { app });
    /** 实际渲染结果。 */
    const rendered = [];
    /** 排行榜窗口测试实例。 */
    const window = Object.assign(new Window(), {
        _modeIndex: 1, _rankRequestVersion: 0, _rankStyleTask: Promise.resolve(),
        renderRankList: list => rendered.push(list),
    });
    /** 尚未返回的无尽榜请求。 */
    const endlessTask = window.loadRankView();
    await Promise.resolve();
    window._modeIndex = 2;
    /** 切换后的战力榜请求。 */
    const powerTask = window.loadRankView();
    await Promise.resolve();
    assert.deepEqual(requests.map(request => request.type), ['exp', 'power']);
    requests[1].resolve({ list: [{ uid: 2, nickname: '玩家', profile: '', value: 10000, rank: 1 }] });
    await powerTask;
    requests[0].resolve({ list: [{ uid: 1, nickname: '旧榜', profile: '', value: 29, rank: 1 }] });
    await endlessTask;
    assert.equal(rendered.length, 1);
    assert.equal(rendered[0][0].value, 10000);
});
