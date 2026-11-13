/** 无尽关卡编号、广告位与进度上报的真实SDK入口回归。 */
const test = require('node:test'), assert = require('node:assert/strict');
/** 正式源码加载及配置读取。 */
const { loadSource } = require('./combatPowerTestHelpers.cjs');
const { readConfig, extractClass } = require('./phase0TestHelpers.cjs');

/** 仅替代平台SDK与网络上报，执行正式进度和广告逻辑。 */
function setup(endless = true) {
    /** 可观察的日志、广告和声音状态变化。 */
    const logs = [], tracking = [], audio = [], tables = [];
    const app = { combatData: { isEndlessMode: endless, isBattleFlowActive: true, mapId: 1, currentBattleWave: 37, battleGoldGain: 20 },
        userModel: { gold: 100, physical: { physical: 30 } }, taskSystem: { recordTaskProgressByAdd() {} },
        audioMgr: { pauseBgAudio() { audio.push('pause'); }, resumeBgAudio() { audio.push('resume'); } },
        dataConfig: { getTable(name) { tables.push(name); return readConfig(name); } },
        iaaMgr: { async reportAdClickLog(...args) { logs.push(['click', ...args]); },
            async reportVideoLog(...args) { logs.push(['video', ...args]); }, async recordRewardedAd() {},
            async reportEnterLevelLog(...args) { logs.push(['enter', ...args]); } } };
    /** 正式管理器字段初始化，不使用截取方法的测试替身。 */
    const { SdkMgr, RewardedVideoAdPlacement } = loadSource('assets/script/framework/manager/sdkMgr.ts', app);
    const sdk = new SdkMgr();
    sdk._sdk = { track: (event, data) => tracking.push([event, data]),
        createVideoAd(id, callback) { callback({ state: 'close', isEnded: true }); } };
    return { sdk, app, logs, tracking, audio, tables, RewardedVideoAdPlacement };
}

test('无尽第三十七波复活广告上报999关与37/420进度，不读取普通波次且完整观看成功', async () => {
    const state = setup();
    const result = await state.sdk.playRewardedVideo(state.RewardedVideoAdPlacement.REVIVE);
    assert.equal(result, true);
    assert.equal(state.logs[0][1], 999);
    assert.ok(Math.abs(state.logs[0][3] - 37 / 420 * 100) < 1e-10);
    assert.deepEqual(state.logs[1], ['video', 999, true]);
    assert.equal(state.tracking[0][1].ad_placement_name, 1);
    assert.deepEqual(state.tables, []);
    assert.deepEqual(state.audio, ['pause', 'resume']);
    assert.equal(state.app.combatData.mapId, 1);
});

test('无尽进入退出均上报999，420波达100%且后续封顶，普通存档仍按原关卡上报', () => {
    const state = setup();
    state.sdk.trackLevelEnter(1);
    state.sdk.trackLevelExit(1, 500);
    assert.deepEqual(state.logs[0], ['enter', 999]);
    assert.equal(state.tracking[0][1].level_id, 999);
    assert.equal(state.tracking[1][1].level_id, 999);
    assert.equal(state.tracking[1][1].enter_level_id, 37 / 420);
    for (const wave of [0, 420, 1000]) {
        state.app.combatData.currentBattleWave = wave;
        assert.equal(state.sdk.getCurrentLevelProgressPercent(1), wave === 0 ? 0 : 100);
    }
    /** 主页选择无尽时放弃普通模式存档，不误改成999。 */
    const waveTable = readConfig(readConfig('mapData')[1].spawnWave);
    const wave = Number(Object.keys(waveTable).sort((a, b) => Number(a) - Number(b))[1]);
    state.sdk.trackSavedLevelExit(1, 100, wave, 5, 2);
    assert.equal(state.tracking.at(-1)[1].level_id, 1);
    assert.ok(state.tracking.at(-1)[1].enter_level_id > 0);
});

test('无尽次数广告使用枚举24和999关，入场前进度为0；主线非法波次仍显式报错', async () => {
    const state = setup(false);
    state.app.combatData.isBattleFlowActive = false;
    assert.equal(state.RewardedVideoAdPlacement.ENDLESS_ENTRY, 24);
    assert.equal(await state.sdk.playRewardedVideo(state.RewardedVideoAdPlacement.ENDLESS_ENTRY), true);
    assert.deepEqual(state.logs[0], ['click', 999, '24', 0]);
    assert.equal(state.tracking[0][1].ad_placement_name, 24);
    assert.equal(state.tracking[1][1].ad_placement_name, 24);
    state.app.combatData.isBattleFlowActive = true;
    assert.throws(() => state.sdk.getCurrentLevelProgressPercent(1), /当前波次不存在于关卡配置/);
});

test('关卡与挑战完成日志统一使用999和无尽实际进度，地图编号保持不变', () => {
    const state = setup();
    state.app.commonModel = { battleElapsedSecond: 123 };
    state.app.userModel.useHeroId = 1;
    state.app.sdkMgr = state.sdk;
    state.app.heroRuntimeData = { getHeroRuntime: () => ({ name: '角色' }) };
    state.app.iaaMgr.reportLevelLog = async data => { state.logs.push(['result', data]); };
    state.app.iaaMgr.reportLevelFinishLog = async (...args) => { state.logs.push(['finish', ...args]); };
    const View = extractClass('assets/script/game/gameView.ts', ['reportLevelLog', 'reportLevelFinishLog'], { app: state.app }, true);
    const view = new View();
    view.reportLevelLog(false);
    view.reportLevelFinishLog(false);
    assert.equal(state.logs[0][1].levelId, '999');
    assert.equal(state.logs[0][1].level, 999);
    assert.ok(Math.abs(state.logs[0][1].levelProgress - 37 / 420 * 100) < 1e-10);
    assert.equal(state.logs[1][1], 999);
    assert.ok(Math.abs(state.logs[1][2] - 37 / 420 * 100) < 1e-10);
    assert.equal(state.app.combatData.mapId, 1);
});

test('普通模式广告保留实际关卡与原波次进度，不改成999或无尽比例', async () => {
    const state = setup(false);
    const table = readConfig(readConfig('mapData')[1].spawnWave);
    const waves = Object.keys(table).sort((a, b) => Number(a) - Number(b));
    state.app.combatData.currentBattleWave = Number(waves[2]);
    const rate = Math.round(2 / waves.length * 100);
    assert.equal(await state.sdk.playRewardedVideo(state.RewardedVideoAdPlacement.REVIVE), true);
    assert.deepEqual(state.logs[0], ['click', 1, 'REVIVE', rate]);
    assert.deepEqual(state.logs[1], ['video', 1, true]);
});
