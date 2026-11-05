/** 原生测试执行器与行为断言 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
/** 正式源码读取与项目锁定的编译器 */
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
/** 提取组件中的正式生命周期方法 */
const { extractClass } = require('./phase0TestHelpers.cjs');
/** 正式计时系统转译结果，保留字段初始化 */
const clockCode = ts.transpileModule(fs.readFileSync(path.resolve(__dirname,
    '../assets/script/game/battle/systems/battleTimeSystem.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

/** 创建独立关卡，并禁止计时系统读取设备时间 */
function createBattle() {
    /** 本次关卡运行状态 */
    const app = { commonModel: { gameStatus: true }, combatData: { isBattleTransitionPlaying: false } };
    /** 正式模块导出容器 */
    const exported = {};
    new Function('require', 'exports', 'Date', clockCode)(() => ({ default: app }), exported, {
        now() { throw new Error('关卡计时禁止读取设备时间'); },
    });
    app.combatData.battleTimeSystem = new exported.BattleTimeSystem();
    return app;
}

test('关卡只累计运行帧时间，不读取设备时间', () => {
    /** 当前关卡时钟 */
    const clock = createBattle().combatData.battleTimeSystem;
    clock.reset();
    clock.update(0);
    clock.update(0.25);
    clock.update(0.5);
    assert.equal(clock.elapsedSeconds, 0.75);
    assert.equal(clock.deltaSeconds, 0.5);
});

test('不同帧率下同样的关卡运行时长累计一致', () => {
    for (const frameRate of [30, 60, 120]) {
        /** 当前帧率对应的正式时钟 */
        const clock = createBattle().combatData.battleTimeSystem;
        clock.reset();
        clock.update(0);
        for (let frameIndex = 0; frameIndex < frameRate * 10; frameIndex++) {
            clock.update(1 / frameRate);
        }
        assert.ok(Math.abs(clock.elapsedSeconds - 10) < 1e-9);
    }
});

test('暂停和过场时间均不计入关卡，恢复时不补算', () => {
    /** 当前关卡与正式时钟 */
    const app = createBattle();
    const clock = app.combatData.battleTimeSystem;
    clock.update(0);
    clock.update(2);
    app.commonModel.gameStatus = false;
    clock.update(120);
    assert.equal(clock.elapsedSeconds, 2);
    assert.equal(clock.deltaSeconds, 0);
    app.commonModel.gameStatus = true;
    clock.update(120);
    clock.update(0.5);
    app.combatData.isBattleTransitionPlaying = true;
    clock.update(60);
    assert.equal(clock.elapsedSeconds, 2.5);
    assert.equal(clock.deltaSeconds, 0);
    app.combatData.isBattleTransitionPlaying = false;
    clock.update(60);
    clock.update(0.5);
    assert.equal(clock.elapsedSeconds, 3);
});

test('续局继承已保存关卡时间，重开清零', () => {
    /** 当前关卡时钟 */
    const clock = createBattle().combatData.battleTimeSystem;
    clock.restoreElapsedSeconds(85.5);
    clock.update(120);
    clock.update(0.5);
    assert.equal(clock.elapsedSeconds, 86);
    clock.reset();
    assert.equal(clock.elapsedSeconds, 0);
    assert.equal(clock.deltaSeconds, 0);
    clock.update(120);
    clock.update(0.25);
    assert.equal(clock.elapsedSeconds, 0.25);
});

test('切回前台跳过恢复首帧，之后按正常帧时间继续，禁用时解除监听', () => {
    /** 当前关卡与已绑定的前台事件 */
    const app = createBattle();
    const listeners = new Map();
    /** 引擎前台事件边界 */
    const Game = { EVENT_SHOW: 'show' };
    const game = {
        on(event, callback, target) { listeners.set(event, () => callback.call(target)); },
        off(event) { listeners.delete(event); },
    };
    /** 实际组件的更新与前台生命周期方法 */
    const SkillSystem = extractClass('assets/script/game/battle/systems/battleSkillSystem/battleSkillSystem.ts',
        ['onEnable', 'onDisable', 'onBattleForeground', 'update'], { app, game, Game });
    /** 排除技能表现，仅保留真实战斗时钟调度 */
    const system = Object.assign(new SkillSystem(), { _isPaused: false, _skillRecordMap: new Map() });
    system.onEnable();
    system.update(0);
    system.update(10);
    listeners.get(Game.EVENT_SHOW)();
    assert.equal(app.combatData.battleTimeSystem.deltaSeconds, 0);
    system.update(120);
    assert.equal(app.combatData.battleTimeSystem.elapsedSeconds, 10);
    system.update(0.25);
    assert.equal(app.combatData.battleTimeSystem.elapsedSeconds, 10.25);
    assert.equal(app.combatData.battleTimeSystem.deltaSeconds, 0.25);
    system.onDisable();
    assert.equal(listeners.size, 0);
});
