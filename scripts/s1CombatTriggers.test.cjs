/** S1-02 只记录正式提交点，不接入音频设备。 */
const { test } = require('node:test');
/** 断言与正式脚本加载器。 */
const assert = require('node:assert/strict');
const { extractClass } = require('./phase0TestHelpers.cjs');
const { loadSource } = require('./combatPowerTestHelpers.cjs');

test('续局换弹经过暂停、首帧和长帧，无目标也恰好提示一次，不补发开仓声', async () => {
    /** 只替换游戏总线与场景节点。 */
    const cues = [];
    const app = { combatData: {}, commonModel: { gameStatus: true },
        audioMgr: { playReloadReady() { cues.push('ready'); } } };
    /** 正式战斗时钟、弹匣和施放循环。 */
    const { BattleTimeSystem } = loadSource('assets/script/game/battle/systems/battleTimeSystem.ts', app);
    const { WeaponMagazine } = loadSource('assets/script/game/entity/hero/heroWeapon.ts', app);
    const Loop = extractClass('assets/script/game/battle/systems/battleSkillSystem/skill/runeStrike.ts',
        ['runAutoCastLoop'], { app, RIFLE_INTERVAL: 0.1 }, true);
    /** 本次战斗和上次存档。 */
    const clock = app.combatData.battleTimeSystem = new BattleTimeSystem();
    const old = new WeaponMagazine(30, 1.5);
    old.restore({ rounds: 1, reloadRemaining: 0 });
    assert.ok(old.tryFire());
    assert.equal(old.tryFire(), false);
    clock.update(0);
    clock.update(1);
    const saved = old.snapshot();
    assert.deepEqual(saved, { rounds: 0, reloadRemaining: 0.5 });
    /** 加载新弹匣，不复用上局提示位。 */
    const magazine = new WeaponMagazine(30, 1.5);
    app.combatData.heroData = { weapon: { magazine } };
    magazine.restore(saved);
    assert.equal(magazine.takeReloadReadyCue(), false);
    app.commonModel.gameStatus = false;
    clock.update(99);
    app.commonModel.gameStatus = true;
    clock.update(99);
    assert.deepEqual(magazine.snapshot(), saved);
    /** 无目标时退出本次测试循环，下一次注册继续使用原弹匣。 */
    const loop = Object.assign(new Loop(), {
        _autoCastLoopVersion: 1, _rifleController: {}, isAutoCastLoopActive: () => true,
        waitForGameRunning: async () => true, lockRifleTarget: () => false, waitForSeconds: async () => false,
    });
    await loop.runAutoCastLoop({}, 1);
    clock.update(2);
    assert.equal(magazine.rounds, 30);
    await loop.runAutoCastLoop({}, 0);
    assert.deepEqual(cues, []);
    await loop.runAutoCastLoop({}, 1);
    await loop.runAutoCastLoop({}, 1);
    magazine.restore(magazine.snapshot());
    await loop.runAutoCastLoop({}, 1);
    assert.deepEqual(cues, ['ready']);
});

test('空袭和扫射的预览、取消、自动选点及重复提交只在成功时回执', () => {
    /** 仅替换画面、寻敌及声音接收端。 */
    const cues = [];
    const data = { isBattleFlowActive: true, hasCityAirstrike: true, cityAutoSupport: true,
        battleTimeSystem: { elapsedSeconds: 5 }, heroData: { node: { worldPosition: { x: 0, y: 0 } } },
        airstrikeRemaining: 0, strafeRemaining: 0, airstrikeCooldown: 150, strafeCooldown: 20 };
    const app = { combatData: data, commonModel: { gameStatus: true }, battleSaveSystem: { hasPendingResume: false },
        audioMgr: { playSupportCast(kind) { cues.push(kind); } } };
    /** 正式支援条件、自动选点和手动松手方法。 */
    const Panel = extractClass('assets/script/game/battle/ui/battleCommon/skillPanel.ts',
        ['strikeReady', 'launchAirstrike', 'launchStrafe', 'tickAirstrike'], { app, citySupportCooldown: value => value }, true);
    const Aim = extractClass('assets/script/game/battle/ui/battleCommon/citySupportAim.ts',
        ['aiming', 'end', 'cancel'], { Node: { EventType: { TOUCH_END: 'end' } }, isValid: Boolean }, true);
    /** 固定可用目标和临时手动指示器。 */
    const effect = { tick() {}, cast: () => true, autoTarget: () => ({ x: 50, y: 20 }), axis: () => 'x' };
    const aim = Object.assign(new Aim(), { tick() {}, move() {}, touchId: 4, axis: effect.axis, target: { x: 50, y: 20 } });
    const panel = Object.assign(new Panel(), { strike: effect, strafe: effect, supportAim: aim, secondaryAim: { tick() {} },
        nextSupportSearch: 0, strikeButton: { refreshCooldown() {} }, secondaryButton: { refreshCooldown() {} } });
    aim.release = panel.launchAirstrike.bind(panel);
    /** 系统取消与滑入取消区都不提交。 */
    const end = { getID: () => 4, getEventCode: () => 'end' };
    panel.tickAirstrike(0);
    aim.end({ ...end, getEventCode: () => 'cancel' });
    aim.touchId = 4;
    aim.cancelling = true;
    aim.end(end);
    assert.deepEqual(cues, []);
    panel.tickAirstrike(0);
    panel.tickAirstrike(1);
    panel.launchAirstrike(0, 0, 'x');
    panel.launchStrafe(0, 100);
    assert.deepEqual(cues, ['airstrike', 'strafe']);
});
