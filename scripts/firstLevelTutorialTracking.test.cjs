'use strict';
/** 原生测试与行为断言 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
/** 执行正式埋点与结算方法 */
const { extractClass } = require('./phase0TestHelpers.cjs');

/** 已跳过第0关的新账号，保留独立的第一关开始与结束记录 */
function createTracking() {
    /** 实际事件上报及结算云存档记录 */
    const events = [];
    const cloud = [];
    /** 独立埋点标记的正式模型方法 */
    const Model = extractClass('assets/script/model/userModel.ts', [
        'hasReportedTutorialStart', 'hasReportedTutorialFinish', 'markTutorialStartReported',
        'markTutorialFinishReported', 'applyTutorialCacheData',
    ]);
    /** 账号与上次保存的标记快照 */
    let snapshot;
    const model = Object.assign(new Model(), {
        _hasCompletedTutorial: true, _hasReportedTutorialStart: false, _hasReportedTutorialFinish: false,
        _level: 1, _clearedMapIdSet: new Set(), _mapHighestUnlockedLevelMap: new Map(),
        saveToLocalCache() { snapshot = { hasCompletedTutorial: true, hasCompletedFirstGameEntry: true,
            hasReportedTutorialStart: this.hasReportedTutorialStart, hasReportedTutorialFinish: this.hasReportedTutorialFinish }; },
        recordMapClear: () => true,
    });
    /** 引擎、表现和网络边界，结算及去重判断使用正式源码 */
    const app = { userModel: model, directPlayMgr: { isActive: false }, commonModel: { gameStatus: true, battleElapsedSecond: 20 },
        combatData: { isBattleFlowActive: true, useCityRifle: true, mapId: 1, battleMode: 'normal',
            battlePauseSystem: { pause() { app.commonModel.gameStatus = false; } },
            settleBattleGoldGain: () => 0, trySettleMapReward: () => false, settleBattleBackpack() {} },
        sdkMgr: { trackTutorialStart() { model.markTutorialStartReported(); events.push('start'); },
            trackTutorialFinish() { model.markTutorialFinishReported(); events.push('finish'); },
            trackLevelPass() {}, trackLevelLose() {} },
        audioMgr: { stopBgAudio() {}, stopLowHealthClip() {}, playVictoryClip() {}, playDefeatClip() {} },
        battleSaveSystem: { clearSave() {} }, taskSystem: { recordClearStageByCurrentMap() {} },
        uiMgr: { showUniqueWindow: () => events.push('结算界面') },
    };
    /** 正式战斗开始、胜利及确认失败入口 */
    const View = extractClass('assets/script/game/gameView.ts', [
        'trackFirstLevelTutorialStart', 'trackFirstLevelTutorialFinish', 'isCityBattleActive', 'onGameVictory', 'onGameOver', 'onGameFailureConfirmed',
    ], { app, GameOverReason: { NONE: '' }, BattleMode: { NORMAL: 'normal', ENDLESS: 'endless' }, BattlePauseReason: {}, AppEventType: {} });
    const view = Object.assign(new View(), { cancelEvacuation() {}, reportLevelLog() {}, reportLevelFinishLog() {},
        isBattleSettlementStarting: () => false, invalidateBattleSettingRequest() {}, closeBattleSettingWindow() {},
        reportCloudSaveAfterSettlement() { cloud.push({ ...snapshot }); } });
    return { app, model, view, events, cloud, get snapshot() { return snapshot; } };
}

test('跳过第0关不等于埋点完成，第一关开始后重开和存档恢复不重复上报', () => {
    /** 已跳过旧教程但尚未上报第一关开始的用户 */
    const env = createTracking();
    env.view.trackFirstLevelTutorialStart();
    assert.deepEqual(env.events, ['start']);
    assert.equal(env.model.hasReportedTutorialFinish, false);
    env.model.applyTutorialCacheData(env.snapshot);
    env.view.trackFirstLevelTutorialStart();
    assert.deepEqual(env.events, ['start']);
    assert.equal(env.model.hasReportedTutorialFinish, false);
});

test('第一关胜利结算上报结束，并在结算云同步前保存结束标记', () => {
    /** 当前正在进行的新用户第一关 */
    const env = createTracking();
    env.view.trackFirstLevelTutorialStart();
    env.view.onGameVictory();
    env.view.onGameVictory();
    assert.deepEqual(env.events, ['start', 'finish', '结算界面']);
    assert.equal(env.cloud[0].hasReportedTutorialFinish, true);
    env.model.applyTutorialCacheData(env.snapshot);
    env.view.trackFirstLevelTutorialFinish();
    assert.equal(env.events.filter(event => event === 'finish').length, 1);
});

test('死亡后等待复活选择不结束，确认放弃复活的失败结算才上报一次结束', () => {
    /** 第一次失败、尚未选择是否复活的用户 */
    const env = createTracking();
    env.view.trackFirstLevelTutorialStart();
    env.app.combatData.gameOverReason = 'hero_dead';
    env.view.onGameOver();
    assert.deepEqual(env.events, ['start', '结算界面']);
    assert.equal(env.model.hasReportedTutorialFinish, false);
    env.view.onGameFailureConfirmed();
    env.view.onGameFailureConfirmed();
    assert.equal(env.events.filter(event => event === 'finish').length, 1);
    assert.equal(env.cloud[0].hasReportedTutorialFinish, true);
});

test('第0关、其他关卡、无尽与直玩均不触发新手引导埋点', () => {
    for (const [mapId, mode, direct] of [[0, 'normal', false], [2, 'normal', false], [1, 'endless', false], [1, 'normal', true]]) {
        /** 不属于新用户第一关的战斗 */
        const env = createTracking();
        env.app.combatData.mapId = mapId;
        env.app.combatData.battleMode = mode;
        env.app.directPlayMgr.isActive = direct;
        env.view.trackFirstLevelTutorialStart();
        env.view.trackFirstLevelTutorialFinish();
        assert.deepEqual(env.events, []);
    }
});
