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
        combatData: { battleMode: 'normal', mapId: 1, isBattleFlowActive: true, useCityRifle: true, battleTimeSystem: clock,
            isEvacuationCharging: false, heroWorldVelocity: { set() {} },
            heroData: { bodyBack: { worldPosition: position, parent: { active: true } }, node: { active: true, getComponent: () => ({ playHeroBlinkAnimation: async () => events.push('heroDeparture') }) } }, worldRoot: { entityRoot: {} },
            consumeBattleTeleport() { events.push('consume'); return true; },
            settleBattleGoldGain: () => 20, settleBattleBackpack: () => events.push('backpack'),
            battlePauseSystem: { pause() { app.commonModel.gameStatus = false; events.push('pause'); } } },
        directPlayMgr: { isActive: false }, userModel: { hasReportedTutorialFinish: true, addGold: count => events.push(['gold', count]) },
        uiMgr: { showTopWindow: (event, message) => events.push(message), showUniqueWindow: event => events.push(event) },
        audioMgr: { stopBgAudio() {}, stopLowHealthClip() {}, playVictoryClip() {}, playTransferClip: () => events.push('transferSound') },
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
    const View = extractClass('assets/script/game/gameView.ts', ['isCityBattleActive', 'startEvacuation', 'cancelEvacuation', 'playEvacuationFinishEffect', 'trackFirstLevelTutorialFinish'], {
        app, BattleMode: { NORMAL: 'normal' }, BattlePauseReason: { VICTORY: 'victory' }, ParticleSystem2D: class {}, HeroEffect: class {},
        AppEventType: { GAME_VICTORY_TRANSITION_WINDOW: 'transition', GAME_VICTORY_WINDOW: 'settlement' },
    });
    /** 组件定时器由测试推进，结构依赖不使用兜底 */
    const view = Object.assign(new View(), { _evacuationChargeSeconds: chargeSeconds, _evacuationVersion: 0,
        _evacuationCheck: null, _evacuationEffect: null, _evacuationFinishEffect: null,
        isBattleSettlementStarting: () => false, schedule() {}, unschedule() {},
        invalidateBattleSettingRequest() {}, closeBattleSettingWindow() {}, reportCloudSaveAfterSettlement() {} });
    return { app, view, events, clock, departure, finish: () => finished() };
}

test('蓄力与暂停计时同步，离场保留相机，动画结束后进入胜利过场', async () => {
    /** 使用非默认时长验证没有额外写死三秒 */
    const session = createEvacuation(4.5);
    session.view.startEvacuation();
    assert.equal(session.app.combatData.isEvacuationCharging, true);
    session.view.startEvacuation();
    assert.equal(session.app.combatData.isEvacuationCharging, true);
    assert.equal(session.events.filter(event => event === 'consume').length, 1);
    assert.equal(session.events.filter(event => event === 'transferSound').length, 1);
    assert.equal(session.events.some(event => typeof event === 'string' && event.includes('正在蓄力传送')), false);
    session.clock.elapsedSeconds = 14.4;
    await session.view._evacuationCheck();
    assert.equal(session.events.includes('departure'), false);
    session.app.commonModel.gameStatus = false;
    session.clock.elapsedSeconds = 14.5;
    await session.view._evacuationCheck();
    assert.equal(session.events.includes('departure'), false);
    session.app.commonModel.gameStatus = true;
    await session.view._evacuationCheck();
    assert.ok(session.events.indexOf('recycleCharge') < session.events.indexOf('departure'));
    assert.equal(session.app.combatData.heroData.bodyBack.parent.active, true);
    assert.equal(session.events.filter(event => event === 'heroDeparture').length, 1);
    assert.equal(session.app.combatData.heroData.node.active, true);
    assert.deepEqual(session.departure.position, { x: 50, y: 70, z: 0 });
    assert.equal(session.events.includes('transition'), false);
    assert.equal(session.events.includes('settlement'), false);
    assert.equal(session.app.combatData.isEvacuated, true);
    assert.equal(session.app.combatData.isEvacuationCharging, false);
    session.finish();
    assert.equal(session.events.filter(event => event === 'transition').length, 1);
    assert.equal(session.events.includes('settlement'), false);
});

test('死亡或通关中断蓄力时回收粒子，不发撤离奖励或隐藏英雄', async () => {
    /** 被其他结算中断的传送 */
    const session = createEvacuation();
    session.view.startEvacuation();
    assert.equal(session.app.combatData.isEvacuationCharging, true);
    session.view.isBattleSettlementStarting = () => true;
    await session.view._evacuationCheck();
    assert.equal(session.view._evacuationCheck, null);
    assert.ok(session.events.includes('recycleCharge'));
    assert.equal(session.app.combatData.isEvacuationCharging, false);
    assert.equal(session.events.includes('backpack'), false);
    assert.equal(session.app.combatData.heroData.node.active, true);
});

test('离场动画期间切换对局会回收特效，旧完成通知不能打开结算', async () => {
    /** 已进入离场动画的传送 */
    const session = createEvacuation();
    session.view.startEvacuation();
    assert.equal(session.app.combatData.isEvacuationCharging, true);
    session.clock.elapsedSeconds = 13;
    await session.view._evacuationCheck();
    session.view.cancelEvacuation();
    assert.ok(session.events.includes('recycleDeparture'));
    session.finish();
    assert.equal(session.events.includes('transition'), false);
    assert.equal(session.events.includes('settlement'), false);
});

test('传送蓄力阻止持续摇杆输入，暂停恢复不会解除锁定，取消后恢复移动', async () => {
    /** 复用正式传送流程与同一份战斗数据 */
    const session = createEvacuation();
    /** 实际移动调用次数，锁定期间必须保持不变 */
    let moveCount = 0;
    session.app.combatData.joystickData = { joystickRawDir: { length: () => 1 } };
    /** 提取正式移动入口，保留摇杆输入与暂停判断 */
    const Move = extractClass('assets/script/game/entity/hero/heroMove.ts', ['execute', 'onGamePause', 'onGameStart'], { app: session.app });
    /** 使用持续输入，验证锁定真正阻止位移而非只清空一次摇杆 */
    const move = Object.assign(new Move(), { _isPaused: false, _isMoving: true, executeMove() { moveCount++; } });
    move.execute(0.016);
    assert.equal(moveCount, 1);
    session.view.startEvacuation();
    move.execute(0.016);
    assert.equal(moveCount, 1);
    assert.equal(move._isMoving, false);
    move.onGamePause();
    move.onGameStart();
    move.execute(0.016);
    assert.equal(moveCount, 1);
    session.view.cancelEvacuation();
    move.execute(0.016);
    assert.equal(moveCount, 2);
    assert.equal(move._isMoving, true);
});

test('传送粒子及离场动画的绘制层均在战斗相机可见范围内', async () => {
    /** 读取实际资源，防止流程测试通过但相机过滤掉特效 */
    const fs = require('node:fs');
    /** 正式战斗相机预制体 */
    const player = JSON.parse(fs.readFileSync('assets/resources/prefab/battle/entity/player.prefab', 'utf8'));
    /** 战斗相机的实际可见层掩码 */
    const visibility = player.find(row => row.__type__ === 'cc.Camera')._visibility;
    for (const effectName of ['transmitting', 'levelUpgrade']) {
        /** 正式特效资源中的节点及绘制组件 */
        const prefab = JSON.parse(fs.readFileSync(`assets/res/battle/battleCommon/prefab/effect/${effectName}.prefab`, 'utf8'));
        for (const renderer of prefab.filter(row => row.__type__ === 'cc.ParticleSystem2D' || row.__type__ === 'cc.Sprite')) {
            assert.notEqual(prefab[renderer.node.__id__]._layer & visibility, 0, `${effectName} 被战斗相机过滤`);
        }
    }
});

test('离场动画资源等待期间切换对局，不继续创建旧离场特效或过场', async () => {
    /** 尚未加载完动画的传送流程 */
    const session = createEvacuation();
    /** 手动完成动画加载，模拟跨帧退出战斗 */
    let completeLoad;
    /** 等待中的动画资源任务 */
    const loading = new Promise(resolve => { completeLoad = resolve; });
    session.app.combatData.heroData.node.getComponent = () => ({ playHeroBlinkAnimation: () => loading });
    session.view.startEvacuation();
    session.clock.elapsedSeconds = 13;
    /** 当前尚未完成的离场流程 */
    const departure = session.view._evacuationCheck();
    session.view.cancelEvacuation();
    completeLoad();
    await departure;
    assert.equal(session.events.includes('departure'), false);
    assert.equal(session.events.includes('transition'), false);
});

test('heroBlinkAnim 从 player 包动态加载并注册，资源就绪后按名称播放', async () => {
    /** 动画注册与播放顺序记录 */
    const events = [];
    /** 真实加载入口使用的资源类型 */
    class AnimationClip {}
    /** 延迟返回的动画资源 */
    let completeLoad;
    /** 动态加载任务 */
    const loading = new Promise(resolve => { completeLoad = resolve; });
    /** 检查正式资源路径与资源包 */
    const app = { loadResMgr: { loadAsset(path, type, bundle) {
        assert.equal(path, 'common/anim/heroBlinkAnim');
        assert.equal(type, AnimationClip);
        assert.equal(bundle, 'player');
        return loading;
    } } };
    /** 提取正式动态加载及播放方法 */
    const Effect = extractClass('assets/script/game/entity/hero/heroEffect.ts', ['loadHeroBlinkAnimation', 'playHeroBlinkAnimation'], {
        app, AnimationClip, HERO_BLINK_ANIM: 'heroBlinkAnim',
    });
    /** 复用动画组件，不依赖预制体默认剪辑 */
    const effect = Object.assign(new Effect(), { isValid: true, _heroInvincibleBlinkAnimation: {
        addClip(clip, name) { events.push(['register', clip, name]); },
        play(name) { events.push(['play', name]); },
    } });
    effect._heroBlinkAnimationLoadTask = effect.loadHeroBlinkAnimation();
    /** 请求播放时资源仍在加载 */
    const playing = effect.playHeroBlinkAnimation();
    assert.deepEqual(events, []);
    completeLoad('clip');
    await playing;
    assert.deepEqual(events, [['register', 'clip', 'heroBlinkAnim'], ['play', 'heroBlinkAnim']]);
});
