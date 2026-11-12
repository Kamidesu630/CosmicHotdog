/** 扫荡流程使用正式业务源码，仅替换引擎和平台边界。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { loadSource, readConfig } = require('./combatPowerTestHelpers.cjs');

/** 每个用例独立加载组件与应用状态。 */
function createContext(used = 0, physical = 100) {
    /** 可观察的扣费、奖励与窗口结果。 */
    const state = { used, physical, gold: 0, ad: true, adCount: 0, emitted: [], rewards: [], windows: [], cleared: true };
    /** 引擎视图替身，保留组件生命周期标记。 */
    class BaseView {
        constructor() { this.views = {}; this.isValid = true; }
        closeSelf() { this.isValid = false; }
    }
    /** 正式源码使用的应用边界。 */
    const app = {
        dataConfig: { getTable: readConfig, ensureSpawnWaveLoaded: async () => {} },
        timeMgr: { getTodayCount: () => state.used, addTodayCount: () => ++state.used },
        userModel: {
            hasClearedMap: () => state.cleared,
            get physical() { return { physical: state.physical }; },
            tryConsumePhysical: count => { if (state.physical < count) return false; state.physical -= count; return true; },
            addGold: count => { state.gold += count; },
        },
        combatData: {
            isBattleFlowActive: false, battleGoldGain: 0,
            addBattleGoldGain(count) { this.battleGoldGain += count; },
            addBattleEquipment: (...data) => state.rewards.push(['equipment', ...data]),
            addBattleBackpackItem: (...data) => state.rewards.push(['item', ...data]),
        },
        sdkMgr: { playRewardedVideo: async placement => { state.adCount++; state.adPlacement = placement; return state.ad; } },
        uiMgr: {
            showUniqueWindow: async (event, data) => { state.windows.push({ event, data }); },
            showTopWindow: (event, data) => state.windows.push({ event, data }),
        },
        notification: { emit: (...data) => state.emitted.push(data) },
    };
    /** 正式枚举，保证测试和实现使用相同事件。 */
    const events = loadSource('assets/script/appEventType.ts').AppEventType;
    /** 转译组件时仅屏蔽未使用的引擎依赖。 */
    function loadComponent(file) {
        const container = { exports: {} };
        const compiled = ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8'), {
            compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
        }).outputText;
        new Function('require', 'exports', 'module', compiled)(name => {
            if (name === 'cc') return { _decorator: { ccclass: () => Type => Type }, Color: class {}, Vec3: class {} };
            if (name.endsWith('/app')) return { default: app };
            if (name.endsWith('/appEventType')) return { AppEventType: events };
            if (name.endsWith('/baseView')) return { BaseView };
            if (name.endsWith('/baseWindow')) return { BaseWindow: BaseView };
            if (name.endsWith('/combatData')) return { BattleMode: { NORMAL: 'normal', ENDLESS: 'endless' } };
            if (name.endsWith('/tipsPopUpWindow')) return { TipsPopUpConfirmType: { NORMAL: 0, REWARDED_AD: 1 } };
            if (name.endsWith('/sdkMgr')) return loadComponent('assets/script/framework/manager/sdkMgr.ts');
            if (name.endsWith('/enemySpawnData')) return loadComponent('assets/script/game/battle/systems/spawn/enemySpawnData.ts');
            if (name.endsWith('/monsterEcology')) return loadSource('assets/script/game/battle/systems/spawn/monsterEcology.ts');
            if (name.endsWith('/enemyStageBalance')) return loadSource('assets/script/game/battle/systems/spawn/enemyStageBalance.ts');
            if (name.endsWith('/treasureBoxRewardData')) return loadSource('assets/script/game/battle/systems/treasureBoxRewardData.ts');
            if (name.endsWith('/balanceProgression')) return loadSource('assets/script/model/balanceProgression.ts');
            return {};
        }, container.exports, container);
        return container.exports;
    }
    const { BattlePrepWindow } = loadComponent('assets/script/game/window/battlePrepWindow.ts');
    const { GameView } = loadComponent('assets/script/game/gameView.ts');
    const prep = new BattlePrepWindow();
    prep._selectedMapId = 1;
    return { state, app, prep, game: new GameView(), events, loadComponent };
}

test('免费扫荡确认前不扣费，确认后只消耗一次体力与免费额度', async () => {
    const { state, prep } = createContext();
    await prep.startSweep();
    assert.equal(state.physical, 100);
    assert.equal(state.windows[0].data.content, '今日免费扫荡次数:2/2');
    await state.windows[0].data.onConfirm();
    assert.equal(state.physical, 85);
    assert.equal(state.used, 1);
    assert.equal(state.adCount, 0);
    assert.equal(state.emitted.length, 1);
    assert.equal(prep.isValid, true);
    assert.equal(prep._selectedMapId, 1);
});

test('广告取消不扣费不结算，完整观看后正常扣体力且免费次数保持耗尽', async () => {
    for (const ad of [false, true]) {
        const { state, prep } = createContext(2);
        state.ad = ad;
        await prep.startSweep();
        assert.equal(state.windows[0].data.confirmType, 1);
        assert.equal(state.windows[0].data.content, '是否观看广告进行扫荡？');
        await state.windows[0].data.onConfirm();
        assert.equal(state.adPlacement, 35);
        assert.equal(state.physical, ad ? 85 : 100);
        assert.equal(state.used, 2);
        assert.equal(state.emitted.length, ad ? 1 : 0);
    }
});

test('冷启动扫荡等待波次加载，完成前不看广告、不扣费、不发出结算', async () => {
    /** 模拟尚未加载的正式关卡波次。 */
    const { state, app, prep } = createContext(2);
    /** 手动完成本次配置加载。 */
    let finishLoading;
    app.dataConfig.ensureSpawnWaveLoaded = table => {
        assert.equal(table, 'spawnWaveData1');
        return new Promise(resolve => { finishLoading = resolve; });
    };
    await prep.startSweep();
    /** 保持加载等待，检查依赖前没有副作用。 */
    const confirming = state.windows[0].data.onConfirm();
    assert.equal(state.adCount, 0);
    assert.equal(state.physical, 100);
    assert.equal(state.emitted.length, 0);
    finishLoading();
    await confirming;
    assert.equal(state.adCount, 1);
    assert.equal(state.physical, 85);
    assert.equal(state.emitted.length, 1);
});

test('波次加载失败显式抛错，不消耗免费额度或体力，允许重试', async () => {
    /** 首次加载失败的扫荡窗口。 */
    const { state, app, prep } = createContext();
    app.dataConfig.ensureSpawnWaveLoaded = async () => { throw new Error('波次加载失败'); };
    await prep.startSweep();
    await assert.rejects(state.windows[0].data.onConfirm(), /波次加载失败/);
    assert.equal(state.physical, 100);
    assert.equal(state.used, 0);
    assert.equal(state.emitted.length, 0);
    assert.equal(prep._isSweepProcessing, false);
});

test('体力不足和未通关关卡不启动广告或结算', async () => {
    for (const cleared of [false, true]) {
        const { state, prep } = createContext(2, 0);
        state.cleared = cleared;
        await prep.startSweep();
        assert.equal(state.adCount, 0);
        assert.equal(state.emitted.length, 0);
    }
});

test('广告期间重复确认与切换关卡只结算最初目标一次', async () => {
    const { state, app, prep } = createContext(2);
    let finishAd;
    app.sdkMgr.playRewardedVideo = () => new Promise(resolve => { finishAd = resolve; });
    await prep.startSweep();
    const first = state.windows[0].data.onConfirm();
    await state.windows[0].data.onConfirm();
    prep._selectedMapId = 2;
    finishAd(true);
    await first;
    assert.equal(state.emitted.length, 1);
    assert.equal(state.emitted[0][1], 1);
    assert.equal(state.physical, 85);
});

test('所有正式关卡复用实际波次和宝箱配置，必得全部精英首领勾玉', () => {
    const { app, game, loadComponent } = createContext();
    const { EnemySpawnData } = loadComponent('assets/script/game/battle/systems/spawn/enemySpawnData.ts');
    const { getEnemyJadeReward } = loadSource('assets/script/model/balanceProgression.ts');
    const units = readConfig('unitData');
    const originalRandom = Math.random;
    Math.random = () => 0.99;
    try {
        for (const id of Object.keys(readConfig('mapData')).map(Number).filter(id => id > 0)) {
            const spawn = new EnemySpawnData();
            spawn.initUI(id, 'normal');
            let expected = 0;
            for (const wave of spawn.getCurrentStageRuntime().waveList) for (const entry of wave.enemySpawnList) {
                const type = units[entry.enemyId].unitType;
                if (type === 'elites' || type === 'boss') expected += entry.count * getEnemyJadeReward(id, type === 'boss');
            }
            app.combatData.battleGoldGain = 0;
            game.rollSweepChestRewards(id);
            assert.ok(app.combatData.battleGoldGain >= expected, `关卡${id}丢失固定勾玉`);
        }
    } finally { Math.random = originalRandom; }
});

test('扫荡宝箱奖励按真实物品与装备类型发放，局内词条不创建窗口', () => {
    const { state, app, game } = createContext();
    game.grantSweepChestReward([{ kind: 'equipment', equipmentId: 101 }, { kind: 'item', itemId: 501, count: 40 },
        { kind: 'item', itemId: 20005, count: 1 }, { kind: 'entry', count: 1 }]);
    assert.equal(app.combatData.battleGoldGain, 40);
    assert.deepEqual(state.rewards, [['equipment', 101, 1, 'monster'], ['item', 20005, 1]]);
    assert.equal(state.emitted.length, 0);
});

test('扫荡完整结算只发奖一次，进入胜利过场并保留结算状态', () => {
    /** 正式流程组件与可观察奖励状态。 */
    const { state, app, game, events } = createContext();
    /** 装备初始化和结算完成标记。 */
    let equipmentReady = false;
    /** 背包入库次数。 */
    let committed = 0;
    Object.assign(app.combatData, {
        resetBattleRuntimeState() { this.battleGoldGain = 0; },
        beginBattleEquipment() { equipmentReady = true; },
        trySettleMapReward: () => true,
        settleBattleGoldGain() { return this.battleGoldGain; },
        settleBattleBackpack() { assert.equal(equipmentReady, true); committed++; },
    });
    /** 本次结算发出的任务事件，禁止扫荡推进通关任务。 */
    const taskEvents = [];
    app.taskSystem = { recordTaskProgressByAdd: (...event) => taskEvents.push(event) };
    app.audioMgr = { stopBgAudio() {}, playVictoryClip() {} };
    game.grantMapReward = () => { state.gold += 120; };
    game.reportCloudSaveAfterSettlement = () => {};
    game.onSweep(1);
    assert.ok(state.gold > 120);
    assert.equal(committed, 1);
    assert.deepEqual(taskEvents, [['sweepStage', 'all', 1]]);
    assert.equal(app.combatData.isSweep, true);
    assert.equal(app.combatData.isBattleFlowActive, true);
    assert.equal(state.windows[0].event, events.GAME_VICTORY_TRANSITION_WINDOW);
    assert.throws(() => game.onSweep(1), /当前状态不允许扫荡/);
    assert.equal(committed, 1);
});
