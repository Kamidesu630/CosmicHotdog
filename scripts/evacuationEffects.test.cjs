/** 测试入口、行为断言及正式方法提取 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { extractClass } = require('./phase0TestHelpers.cjs');

/** 隔离引擎绘制，使用正式蓄力、取消及离场方法 */
function createEvacuation(chargeSeconds = 3) {
    /** 特效播放、回收与奖励结算记录 */
    const events = [];
    /** 战斗时钟及脚底世界坐标 */
    const clock = { elapsedSeconds: 10 };
    const position = { x: 50, y: 70, z: 0, clone() { return { x: this.x, y: this.y, z: this.z }; } };
    /** 当前动画完成通知，取消后仍可模拟旧通知 */
    let finished;
    /** 粒子及动画节点的最小引擎接口 */
    const particle = { resetSystem: () => events.push('charge'), stopSystem: () => events.push('stopCharge') };
    const charge = { setPosition() {}, getChildByName: () => ({ getComponent: () => particle }) };
    const departure = { setWorldPosition(value) { this.position = value; } };
    /** 离场动画沿用现有播放脚本接口 */
    const effectScript = { playAnimation: () => events.push('departure'), recycleSelf: () => events.push('recycleDeparture') };
    /** 真实流程需要的运行时依赖 */
    const app = {
        commonModel: { gameStatus: true },
        combatData: { battleMode: 'normal', mapId: 5, battleTimeSystem: clock,
            heroData: { bodyBack: { worldPosition: position }, node: { active: true } }, worldRoot: { entityRoot: {} },
            consumeBattleTeleport() { events.push('consume'); return true; },
            settleBattleGoldGain: () => 20, settleBattleBackpack: () => events.push('backpack'),
            battlePauseSystem: { pause() { app.commonModel.gameStatus = false; events.push('pause'); } } },
        userModel: { addGold: count => events.push(['gold', count]) },
        uiMgr: { showTopWindow: (event, message) => events.push(message), showUniqueWindow: event => events.push(event) },
        audioMgr: { stopBgAudio() {}, stopLowHealthClip() {}, playVictoryClip() {} },
        battleSaveSystem: { clearSave() {} }, sdkMgr: { trackLevelExit() {} },
        objectPoolManager: {
            spawnImmediately(key, parent, data) {
                if (key === 'transmitting') {
                    assert.equal(parent, app.combatData.heroData.bodyBack);
                    return charge;
                }
                assert.equal(key, 'levelUpgrade');
                assert.equal(parent, app.combatData.worldRoot.entityRoot);
                assert.equal(data.ignoreGamePause, true);
                assert.equal(data.autoRecycleOnFinished, true);
                finished = data.onFinishedCallback;
                return departure;
            },
            recycle(key, node) { assert.equal(key, 'transmitting'); assert.equal(node, charge); events.push('recycleCharge'); },
            getCachedScript(node) { assert.equal(node, departure); return effectScript; },
        },
    };
    /** 正式传送流程及结算状态判定 */
    const View = extractClass('assets/script/game/gameView.ts', ['startEvacuation', 'cancelEvacuation', 'playEvacuationFinishEffect'], {
        app, BattleMode: { NORMAL: 'normal' }, BattlePauseReason: { VICTORY: 'victory' }, ParticleSystem2D: class {},
        AppEventType: { GAME_VICTORY_WINDOW: 'settlement' },
    });
    /** 组件定时器由测试推进，结构依赖不使用兜底 */
    const view = Object.assign(new View(), { _evacuationChargeSeconds: chargeSeconds, _evacuationVersion: 0,
        _evacuationCheck: null, _evacuationEffect: null, _evacuationFinishEffect: null,
        isBattleSettlementStarting: () => false, schedule() {}, unschedule() {},
        invalidateBattleSettingRequest() {}, closeBattleSettingWindow() {}, reportCloudSaveAfterSettlement() {} });
    return { app, view, events, clock, departure, finish: () => finished() };
}

test('蓄力粒子与实际配置时长同步，暂停不提前离场，动画结束后才展示结算', () => {
    /** 使用非默认时长验证没有额外写死三秒 */
    const session = createEvacuation(4.5);
    session.view.startEvacuation();
    session.view.startEvacuation();
    assert.equal(session.events.filter(event => event === 'consume').length, 1);
    assert.ok(session.events.includes('正在蓄力传送，4.5秒后撤离'));
    session.clock.elapsedSeconds = 14.4;
    session.view._evacuationCheck();
    assert.equal(session.events.includes('departure'), false);
    session.app.commonModel.gameStatus = false;
    session.clock.elapsedSeconds = 14.5;
    session.view._evacuationCheck();
    assert.equal(session.events.includes('departure'), false);
    session.app.commonModel.gameStatus = true;
    session.view._evacuationCheck();
    assert.ok(session.events.indexOf('recycleCharge') < session.events.indexOf('departure'));
    assert.equal(session.app.combatData.heroData.node.active, false);
    assert.deepEqual(session.departure.position, { x: 50, y: 70, z: 0 });
    assert.equal(session.events.includes('settlement'), false);
    assert.equal(session.app.combatData.isEvacuated, true);
    session.finish();
    assert.equal(session.events.filter(event => event === 'settlement').length, 1);
});

test('死亡或通关中断蓄力时回收粒子，不发撤离奖励或隐藏英雄', () => {
    /** 被其他结算中断的传送 */
    const session = createEvacuation();
    session.view.startEvacuation();
    session.view.isBattleSettlementStarting = () => true;
    session.view._evacuationCheck();
    assert.equal(session.view._evacuationCheck, null);
    assert.ok(session.events.includes('recycleCharge'));
    assert.equal(session.events.includes('backpack'), false);
    assert.equal(session.app.combatData.heroData.node.active, true);
});

test('离场动画期间切换对局会回收特效，旧完成通知不能打开结算', () => {
    /** 已进入离场动画的传送 */
    const session = createEvacuation();
    session.view.startEvacuation();
    session.clock.elapsedSeconds = 13;
    session.view._evacuationCheck();
    session.view.cancelEvacuation();
    assert.ok(session.events.includes('recycleDeparture'));
    session.finish();
    assert.equal(session.events.includes('settlement'), false);
});
