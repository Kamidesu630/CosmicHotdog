'use strict';
/** 转译完整控制器，保留内部调用和字段初始化，只有引擎与外部服务使用替身。 */
const test = require('node:test'), assert = require('node:assert/strict');
const ts = require('typescript'), fs = require('node:fs'), path = require('node:path');
const { load, readConfig } = require('./phase0TestHelpers.cjs');
/** 所有样机共用编译结果，不共享应用或存档。 */
const compiled = new Map();
const normal = 'normal', endless = 'endless', key = 'battle_save', oldKey = 'endless_battle_save';
const events = { GAME_STARTGAME_WINDOW: '大厅窗口', GAME_BATTLE_WINDOW: '进场', GAME_BATTLE_PREP_WINDOW: '备战', GAME_TIPS_POP_UP_WINDOW: '确认',
    GAME_RESTART_EVENT: '重玩', GAME_INIT_GAME: '首页', GAME_VICTORY_TRANSITION_WINDOW: '结算', GAME_OVER_WINDOW: '失败', GAME_CONFIRM_FAILURE_EVENT: '确认失败' };

/** 根据第一波正式配置构造空构筑的城市局。 */
function snapshot(changes = {}) {
    return JSON.stringify({ version: 8, combatValueScale: 10, battleMode: normal, useCityRifle: true,
        mapId: 1, heroId: 2, cityHeroId: 2, cityWeapon: 'rifle', wave: 1,
        isBossWave: readConfig('spawnWaveData1')[1].bossWave === true,
        battleElapsedSeconds: 100, battleRemainTime: 380, heroHp: 5000, heroLevel: 1,
        heroExperience: 0, totalBattleExperience: 0, battleGoldGain: 0, rewardedAdCount: 0,
        affixRerollRemainCount: 0, affixAdRerollRemainCount: 0, takeAllAdRemainCount: 0,
        entryList: [], weaponList: [], colorAffixId: 0, ...changes });
}

function device(raw) {
    /** 同一存储保留独立无尽档，记录每次删除、写入、扣费与事件。 */
    const storage = new Map([[oldKey, snapshot({ battleMode: endless })]]);
    if (raw !== undefined) storage.set(key, raw);
    const actions = [], prompts = [], waves = [];
    const cache = { has: (_, id) => storage.has(id), getString: (_, id) => storage.get(id) || '',
        setString(_, id, value) { actions.push('写档'); storage.set(id, value); },
        remove(_, id) { actions.push('删档'); storage.delete(id); } };
    /** 实际读取首关资源，不连接远程账号。 */
    const runtime = { ensureInitialized() {}, getHeroRuntime: id => readConfig('heroData')[id] };
    const app = {
        userModel: { useHeroId: 1, level: 50, highestClearedMapId: 49, tryConsumePhysical() { actions.push('扣费'); return true; },
            recordMapClear(id) { actions.push('通关' + id); return true; }, equipment: { getWeaponLoadout: () => ({ entryId: 1 }) } },
        combatData: { mapId: 1, battleMode: normal, isBattleFlowActive: false, isSweep: false, useCityRifle: true,
            gameOverReason: '', battlePauseSystem: { pause() {}, hasReason: () => true } },
        commonModel: { gameStatus: true }, directPlayMgr: { isActive: false },
        dataConfig: { ensureLoaded() {}, ensureSpawnWaveLoaded(name) { waves.push(name); }, getTable: readConfig },
        entryRuntimeData: runtime, weaponEntryRuntimeData: runtime, colorAffixRuntimeData: runtime, heroRuntimeData: runtime,
        heroDataSystem: { getHeroPower: () => ({ totalPower: 100000 }) },
        sdkMgr: { trackSavedLevelExit() { actions.push('放弃'); } },
        uiMgr: { showTopWindow() {}, async showWindow(name) { actions.push(name); },
            async showUniqueWindow(name, data) { if (name === '确认') prompts.push(data); else actions.push(name); return {}; } },
        notification: { emit(name) { actions.push(name); } },
    };
    /** 正式窗口继承关系只替换场景节点及关闭动作。 */
    class Window { views = {}; node = {}; closeSelf() { this.isClosing = true; } }
    const deps = {
        app: { default: app }, appEventType: { AppEventType: events }, baseView: { BaseView: Window },
        commonPopupWindow: { CommonPopupWindow: Window }, baseWindow: { BaseWindow: Window },
        combatData: { BattleMode: { NORMAL: normal, ENDLESS: endless },
            GameOverReason: { NONE: '', HERO_DEAD: 'hero_dead', TIME_OUT: 'time_out' } },
        localCacheMgr: { LocalCacheModule: { BATTLE: 'battle' } }, tipsPopUpWindow: { TipsPopUpConfirmType: { NORMAL: 0 } },
        battlePauseSystem: { BattlePauseReason: { VICTORY: 'victory', GAME_OVER: 'gameOver' } },
        cc: { _decorator: { ccclass: () => ctor => ctor }, Color: class {}, isValid: node => !!node },
        trainingModel: load('assets/script/model/trainingModel.ts'),
    };
    /** 依赖按同名模块定位，未用到的渲染与平台模块不执行。 */
    function target(name) {
        if (!compiled.has(name)) {
            const source = fs.readFileSync(path.join(__dirname, '../assets/script/game', name + '.ts'), 'utf8');
            const code = ts.transpileModule(source, { compilerOptions: {
                target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, experimentalDecorators: true,
            } }).outputText;
            compiled.set(name, new Function('require', 'exports', 'console', 'wx', code + '\nreturn exports;'));
        }
        return compiled.get(name)(id => deps[path.basename(id)] || {}, {}, { warn() {}, error: console.error }, app.wx);
    }
    for (const name of ['monsterEcology', 'enemyStageBalance', 'endlessModeRules']) {
        deps[name] = load('assets/script/game/battle/systems/spawn/' + name + '.ts');
    }
    deps.enemySpawnData = target('battle/systems/spawn/enemySpawnData');
    deps.citySettlement = target('window/citySettlement');
    const { BattleSaveSystem } = target('globalSystem/battleSaveSystem');
    const save = app.battleSaveSystem = new BattleSaveSystem(cache);
    /** 训练另有专项，使用只读的初始进度。 */
    app.userModel.trainingSource = { read: () => ({ training: { v: 1, catalog: 1, rev: 0, owned: [] }, totals: {} }) };
    const home = Object.assign(new (target('window/startWindow').StartWindow)(), {
        page: { text() {} }, consumeOpenActionClick: () => true,
    });
    const prep = Object.assign(new (target('window/battlePrepWindow').BattlePrepWindow)(), {
        _selectedMapId: 1, consumeOpenActionClick: () => true,
    });
    const game = new (target('gameView').GameView)();
    return { app, save, game, prep, home, actions, prompts, storage, waves, target };
}

/** 原窗口单测也经由真实控制器接收通知，截在加载边界。 */
function bindCityEntry(d) {
    /** 仍由 GameView 核对请求及扣费，保留原有事件次序断言。 */
    const game = scene(d);
    game.enterCurrentBattle = async () => { d.actions.push('进场'); };
    d.app.notification.emit = (name, data) => {
        assert.equal(name, events.GAME_BATTLE_WINDOW);
        return game.startNormalGame(data);
    };
}

test('合法首关存档可从首页继续，保留原角色和原文，不扣费或覆盖大厅选择', async () => {
    /** 普通首关完整校验与同一份存储。 */
    const raw = snapshot(), d = device(raw);
    bindCityEntry(d);
    assert.equal(await d.save.hasUsableSave(normal), true);
    await d.home.openSceleMap();
    assert.equal(d.prompts.length, 1);
    await d.prompts[0].onConfirm();
    assert.deepEqual(d.actions, ['进场']);
    assert.equal(d.save.pendingHeroId, 2);
    assert.equal(d.save.canStartCityBattle(), true);
    assert.equal(d.app.userModel.useHeroId, 1);
    assert.equal(d.storage.get(key), raw);
    assert.ok(d.waves.every(name => name === 'spawnWaveData1'));
});

test('取消、替换、冻结、明确二次放弃与重复确认分开处理', async () => {
    for (const action of ['取消', '替换', '冻结', '放弃']) {
        /** 已校验过的首关档只能由本次请求处理。 */
        const d = device(snapshot()), before = new Map(d.storage);
        await d.home.openSceleMap();
        const prompt = d.prompts[0];
        if (action === '取消') {
            await prompt.onCancel();
            await prompt.onConfirm();
            await prompt.restart.onConfirm();
        } else {
            if (action === '替换') {
                d.storage.set(key, snapshot({ heroHp: 99 }));
                before.set(key, d.storage.get(key));
            }
            if (action === '冻结') d.app.userModel.trainingWriteBlocked = true;
            await prompt.restart.onConfirm();
            await prompt.restart.onConfirm();
            await prompt.onConfirm();
        }
        if (action === '放弃') before.delete(key);
        assert.deepEqual(d.actions, action === '放弃' ? ['删档', '放弃', '备战'] : []);
        assert.deepEqual(d.storage, before);
    }
});

test('保护旧关、教学、无尽、非城市、低版本及损坏档，首页、首启与强制调用都不改原文', async () => {
    for (const raw of ['{', 'null', snapshot({ mapId: 0 }), snapshot({ mapId: 2 }), snapshot({ mapId: 99999 }),
        snapshot({ battleMode: endless }), snapshot({ useCityRifle: false }), snapshot({ useCityRifle: undefined }),
        snapshot({ heroId: 3 }), snapshot({ version: 7 }), snapshot({ heroHp: -1 }), snapshot({ cityTraining: {} }), '']) {
        /** 与合法无尽键一起保护，不能误开新局覆盖。 */
        const d = device(raw), before = new Map(d.storage);
        await assert.rejects(d.save.hasUsableSave(normal));
        await assert.rejects(d.save.prepareResume(normal));
        assert.throws(() => d.save.abandonSave(normal));
        assert.throws(() => d.save.abandonSave(endless));
        d.save.clearSave(normal);
        d.save.clearSave(endless);
        await d.home.openSceleMap();
        assert.equal(d.prompts.length, 0);
        d.game.initHome = async () => d.actions.push('首页');
        await d.game.startFirstGameBattle();
        assert.deepEqual(d.actions, ['首页']);
        d.prep.enterSelectedBattle();
        assert.equal(await d.game.startNormalGame(), false);
        assert.deepEqual(d.actions, ['首页']);
        assert.equal(d.save.hasPendingResume, false);
        assert.deepEqual(d.storage, before);
        assert.ok(d.waves.every(name => name === 'spawnWaveData1'));
    }
});

test('波次加载时换档或退出，迟到校验不得占用续局或删除原文', async () => {
    for (const replace of [true, false]) {
        /** 在真实波次校验的等待点更改档案或撤回请求。 */
        const d = device(snapshot());
        let finish;
        d.app.dataConfig.ensureSpawnWaveLoaded = () => new Promise(resolve => { finish = resolve; });
        const pending = d.save.prepareResume(normal);
        await Promise.resolve();
        if (replace) d.storage.set(key, snapshot({ mapId: 4 }));
        else d.save.cancelResume();
        const before = new Map(d.storage);
        finish();
        assert.equal(await pending, false);
        d.save.clearSave();
        assert.equal(d.save.hasPendingResume, false);
        assert.deepEqual(d.storage, before);
        assert.deepEqual(d.actions, []);
    }
});

test('首页与备战只开放第一关，取消、重复确认、替换档、旧关和扫荡不能误扣体力', async () => {
    for (const action of ['进入', '取消', '替换', '关闭', '旧关', '教学', '无尽', '扫荡', '冻结']) {
        /** 老账号有多关进度也只能从城市备战开局。 */
        const d = device(), { prep, app, home } = d;
        bindCityEntry(d);
        assert.equal(home.openEndlessMode, undefined);
        assert.equal(prep.startSweep, undefined);
        assert.equal(d.game.onSweep, undefined);
        await home.openBattleEntry(endless);
        await home.openNewBattle(endless);
        await home.resolveSaveChoice(endless, d.storage.get(oldKey), true);
        assert.deepEqual(d.actions, []);
        await home.openSceleMap();
        assert.deepEqual(d.actions, ['备战']);
        prep.selectLevel(5);
        assert.equal(prep._selectedMapId, 1);
        app.userModel.equipment.getWeaponLoadout = () => ({ entryId: 0 });
        await prep.startGame();
        const prompt = d.prompts[0];
        if (action === '取消') {
            prompt.onCancel();
            prompt.onConfirm();
        } else {
            if (action === '替换') d.storage.set(key, snapshot());
            if (action === '关闭') prep.isClosing = true;
            if (action === '旧关') prep._selectedMapId = 9;
            if (action === '教学') app.combatData.mapId = 0;
            if (action === '无尽') app.combatData.battleMode = endless;
            if (action === '扫荡') app.combatData.isSweep = true;
            if (action === '冻结') app.userModel.trainingWriteBlocked = true;
            prompt.onConfirm();
            prompt.onConfirm();
        }
        assert.deepEqual(d.actions, action === '进入' ? ['备战', '扣费', '进场'] : ['备战'], action);
        if (action === '替换') assert.equal(d.storage.get(key), snapshot());
    }
});

/** 仅截住实际加载引擎场景的边界，校验启动、重开与首局的完整控制流。 */
function scene(d) {
    const { app, game, actions } = d;
    Object.assign(app.uiMgr, { invalidateWindowRequests() {}, showLoadingGameWindow() {},
        setLoadingGameWindowDescription() {}, completeLoadingGameWindow() {}, hideLoadingGameWindow() {} });
    app.audioMgr = { stopBgAudio() {}, playBattleAudio() {}, playDefeatClip() {}, stopLowHealthClip() {}, playVictoryClip() {}, playTransferClip() {} };
    Object.assign(app.userModel, { completeTutorial() { actions.push('教学完成'); }, completeFirstGameEntry() { actions.push('首启完成'); } });
    Object.assign(game, {
        addListener() {}, reportHeroPowerChange() {}, reportSavedRankData() {}, startBattleWindowResourceWarmupInBackground() {},
        startFirstGameHomeResourceWarmup() {}, async initHome() { actions.push('首页'); },
        async enterCurrentBattle() {
            assert.equal(app.combatData.mapId, 1);
            assert.equal(app.combatData.battleMode, normal);
            assert.equal(d.save.useCityRifle, true);
            actions.push('加载城市');
        },
        async exitCurrentBattleAndClearObjectPools() { app.combatData.isBattleFlowActive = false; },
    });
    return game;
}

test('首启跳过教学，已有合法城市档优先恢复；开发入口及完成教学的老号进入首页', async () => {
    for (const action of ['新局', '续局', '开发', '老号']) {
        const d = device(action === '续局' ? snapshot() : undefined);
        d.app.developmentAccess = action === '开发';
        d.app.userModel.hasCompletedTutorial = action === '老号';
        d.app.combatData.mapId = 0;
        await scene(d).initUI();
        assert.deepEqual(d.actions, action === '新局' ? ['扣费', '加载城市', '教学完成', '首启完成']
            : action === '续局' ? ['加载城市', '教学完成', '首启完成'] : ['首页'], action);
    }
});

test('直玩忽略外部关卡参数，不安装旧关或触碰本地档', async () => {
    for (const level of ['1', '2', '0', '99999', 'bad', undefined]) {
        /** 仅构造本地启动参数，不访问平台。 */
        const d = device(snapshot({ mapId: 5 })), before = new Map(d.storage);
        d.app.wx = { getEnterOptionsSync: () => ({ query: { direct: '1', level } }) };
        const direct = d.app.directPlayMgr = new (d.target('../framework/manager/directPlayMgr').DirectPlayMgr)();
        direct.initialize();
        assert.equal(direct.levelId, 1);
        direct.prepareMapConfig({ getTable: () => Object.freeze({ 1: readConfig('mapData')[1] }) });
        d.save._isEnabled = false;
        d.app.combatData.mapId = 99999;
        d.app.combatData.battleMode = endless;
        await scene(d).initUI();
        assert.deepEqual(d.actions, ['加载城市']);
        assert.deepEqual(d.storage, before);
        assert.equal(direct.isBattleReady, true);
    }
});

/** 正式结算控制流，记录是否执行了奖励入口，不写真实账号。 */
function battle(d) {
    const { app, actions } = d;
    const game = scene(d), paused = new Set();
    Object.assign(app.combatData, {
        isBattleFlowActive: true, battleTimeSystem: { elapsedSeconds: 0 },
        battlePauseSystem: { pause(reason) { paused.add(reason); }, hasReason: reason => paused.has(reason) },
        settleBattleGoldGain: () => 0, settleBattleBackpack() { actions.push('带出'); },
        trySettleMapReward: () => true, tryDoubleMapReward: () => true,
    });
    Object.assign(app.sdkMgr, { trackLevelPass() {}, trackLevelLose() {}, trackLevelExit() {} });
    app.taskSystem = { recordClearStageByCurrentMap() { actions.push('任务'); } };
    Object.assign(game, {
        reportLevelLog() {}, reportLevelFinishLog() {}, reportCloudSaveAfterSettlement() {},
        trackFirstLevelTutorialFinish() {}, grantMapReward() { actions.push('关卡奖励'); },
    });
    return game;
}

test('控制器拒绝教学、第二关、扫荡、无尽及残留的无尽入场请求，不能通过重玩或结算绕行', async () => {
    for (const patch of [{ mapId: 0 }, { mapId: 2 }, { mapId: '1' }, { battleMode: endless }, { isSweep: true }]) {
        const d = device(), game = battle(d), data = d.app.combatData;
        Object.assign(data, patch, { isBattleFlowActive: false });
        assert.equal(await game.startNormalGame(), false, JSON.stringify(patch));
        data.isBattleFlowActive = true;
        await game.restartGame();
        game.onGameVictory();
        game.onGameOver();
        game.onGameFailureConfirmed();
        game.startEvacuation();
        game.doubleMapReward();
        d.save.saveCurrentBattle();
        assert.deepEqual(d.actions, []);
        assert.equal(game.unlockNextMapLevel, undefined);
        assert.equal(game.settleNoviceVictory, undefined);
        assert.equal(game.settleEndlessVictory, undefined);
    }
    const d = device();
    assert.equal(await scene(d).startNormalGame({ endlessFreeEntryDate: 123 }), false);
    assert.deepEqual(d.actions, []);
});

test('失败返回首页无发奖，合法重玩仍仅一次扣费，存在异档或冻结则拒绝重玩', async () => {
    const d = device(), game = battle(d);
    d.app.combatData.gameOverReason = 'hero_dead';
    game.onGameOver();
    game.onGameFailureConfirmed();
    game.onGameVictory();
    const over = Object.assign(new (d.target('window/overWindow').OverWindow)(), { isValid: true, _clock: d.app.combatData.battleTimeSystem, setActionButtonInteractable() {} });
    await over.onClickHome();
    assert.deepEqual(d.actions, ['失败', '确认失败', '首页']);
    for (const state of ['重玩', '异档', '冻结']) {
        const replay = device(state === '异档' ? snapshot({ mapId: 7 }) : undefined);
        replay.app.userModel.trainingWriteBlocked = state === '冻结';
        const view = battle(replay);
        await Promise.all([view.restartGame(), view.restartGame()]);
        assert.deepEqual(replay.actions, state === '重玩' ? ['扣费', '加载城市'] : []);
    }
});

test('通关只记录第一关，撤离不发通关奖励，结算无下一关，返回只派发一次首页事件', async () => {
    for (const action of ['胜利', '撤离', '直玩']) {
        const d = device(), game = battle(d), { app, actions } = d;
        app.directPlayMgr.isActive = action === '直玩';
        if (action === '撤离') {
            /** 只模拟传送演出和战斗时钟。 */
            const particle = { resetSystem() {}, stopSystem() {} };
            app.objectPoolManager = { spawnImmediately: () => ({ setPosition() {},
                getChildByName: () => ({ getComponent: () => particle }) }), recycle() {} };
            Object.assign(app.combatData, { consumeBattleTeleport: () => true, heroData: {}, heroWorldVelocity: { set() {} } });
            Object.assign(game, { schedule() {}, unschedule() {}, async playEvacuationFinishEffect() { actions.push('结算'); } });
            game.startEvacuation();
            app.combatData.battleTimeSystem.elapsedSeconds = 100;
            await game._evacuationCheck();
            assert.equal(app.combatData.isEvacuated, true);
            game.doubleMapReward();
        }
        game.onGameVictory();
        game.onGameVictory();
        const victory = Object.assign(new (d.target('window/victoryWindow').VictoryWindow)(), {
            isValid: true, _clock: app.combatData.battleTimeSystem, setActionButtonInteractable() {},
        });
        assert.equal(victory.nextLevel, undefined);
        assert.equal(victory.enterNextLevel, undefined);
        if (action !== '胜利') {
            app.combatData.settledMapGoldReward = 100;
            await victory.doubleReward();
        }
        app.exitDirectPlayMode = async () => {};
        await victory.onClickHome();
        await victory.onClickHome();
        assert.deepEqual(actions, action === '胜利' ? ['通关1', '关卡奖励', '带出', '任务', '结算', '首页']
            : action === '撤离' ? ['带出', '结算', '首页'] : ['结算', '首页'], action);
    }
});

/** 引擎状态只提供保存所需的基础字段，存档组装、校验、所有权管理均走正式系统。 */
function running(d) {
    battle(d);
    const data = d.app.combatData;
    Object.assign(data, {
        heroData: { node: { worldPosition: { x: 0, y: 0, z: 0 } },
            stats: { entryLevelMap: new Map(), currentHp: 100, currentLevel: 1, currentExperience: 0, currentTotalBattleExperience: 0 },
            weapon: { ownedWeaponList: [], initialWeaponLoadout: { entryId: 0, skillDamageBonusPercent: 0 },
                magazine: { snapshot() {} } } },
        autoPlay: { enabled: true }, cityHeroId: 1, cityWeapon: 'rifle', battleEquipment: { snapshot() {} },
        enemySpawnSystems: { getSaveWaveProgress: () => ({ wave: 1, isBossWave: false }), getBossSaveData() {} },
        dropRegistrySystem: { getLogicalRewardSaveData() {}, getTreasureBoxSaveData() {}, treasureLocation: { getSaveData() {} } },
        commonBattleHUD: { getSideQuestSaveData() {} }, getBattleBackpackSaveData() {}, battleGoldGain: 0,
        battleBuffs: [], spawnChunk: { x: 0, y: 0 }, battleRemainTime: 380, affixRerollRemainCount: 0,
        affixAdRerollRemainCount: 0, takeAllAdRemainCount: 0, colorAffixId: 0,
    });
    d.app.sdkMgr.currentLevelRewardedAdCount = 0;
    const settings = new (d.target('window/settingWindow').SettingWindow)();
    return Object.assign(settings, { isValid: true, _clock: data.battleTimeSystem, reportCloudSaveAfterSettlement() {},
        closeWindow() { this.isClosing = true; } });
}

test('设置窗口保存一次，取消不退出，异档不覆盖或强清，主动放弃只删除本局', async () => {
    for (const mode of ['保存', '取消', '替换', '放弃']) {
        const d = device(), settings = running(d);
        if (mode !== '保存') d.save.saveCurrentBattle();
        if (mode === '替换') d.storage.set(key, snapshot({ mapId: 5 }));
        await settings.confirmExit(mode !== '放弃');
        const prompt = d.prompts[0];
        if (mode === '取消') {
            prompt.onCancel();
            prompt.onConfirm();
        } else {
            prompt.onConfirm();
            prompt.onConfirm();
        }
        if (mode === '替换') {
            assert.throws(() => d.save.saveCurrentBattle(), /覆盖/);
            d.save.clearSave();
            assert.equal(d.storage.get(key), snapshot({ mapId: 5 }));
            assert.deepEqual(d.actions, ['写档']);
        } else if (mode === '放弃') {
            assert.deepEqual(d.actions, ['写档', '删档', '首页']);
            assert.equal(d.storage.has(key), false);
        } else {
            assert.deepEqual(d.actions, mode === '保存' ? ['写档', '首页'] : ['写档']);
            assert.equal(await device(d.storage.get(key)).save.hasUsableSave(), true);
        }
        assert.ok(d.storage.has(oldKey));
    }
});

test('迟到的恢复失败保留原档与其他对局，允许重新走首页继续', async () => {
    const raw = snapshot(), d = device(raw);
    assert.equal(await d.save.prepareResume(normal), true);
    d.save.clearSave(normal);
    d.save.saveCurrentBattle();
    assert.equal(d.storage.get(key), raw);
    d.save.restoreHeroBuild = () => { throw new Error('模拟引擎恢复失败'); };
    await assert.rejects(d.save.restorePendingBattle(), /模拟引擎恢复失败/);
    assert.equal(d.save.hasPendingResume, false);
    d.save.clearSave();
    await d.home.openSceleMap();
    assert.equal(d.prompts.length, 1);
    assert.equal(d.storage.get(key), raw);
    assert.deepEqual(d.actions, []);
});

/** 失败恢复联测，用真实监听器、入场扣费和大厅恢复流程，场景装载边界可注入失败。 */
function recoveryDevice(mode) {
    /** 每台设备独立存储，直玩设备上也保留已有普通档。 */
    const d = device(['续局', '直玩'].includes(mode) ? snapshot() : undefined);
    /** 本局控制器与存档。 */
    const { app, game, save } = d;
    /** 真实通知同步派发，另记异步任务供断言等待。 */
    const handlers = new Map(), jobs = [], receipts = [], balances = [], tips = [];
    if (mode === '重玩') running(d);
    else scene(d);
    delete game.addListener;
    delete game.initHome;
    app.audioMgr.cancelStartAudioThenBgm = () => {};
    app.globalObjectPoolManager = { registerConfigByPath() {} };
    app.notification = {
        on(name, listener, owner) { if (name) handlers.set(name, listener.bind(owner)); },
        emit(name, data) {
            if (name === events.GAME_BATTLE_WINDOW) receipts.push(data);
            if (handlers.has(name)) jobs.push(handlers.get(name)(data));
            // 大厅后于场景注册监听，只有当前请求接管成功才能关闭。
            if (name === events.GAME_BATTLE_WINDOW) d.home.closeStartWindow(data);
        },
    };
    /** 提取正式体力方法，存储和上报只在本次测试内记录。 */
    const Model = require('./phase0TestHelpers.cjs').extractClass('assets/script/model/userModel.ts',
        ['tryConsumePhysical', 'addPhysical'], { app, AppEventType: events }, true);
    Object.assign(app.userModel, {
        _physical: { physical: 70, maxPhysical: 100, time: 0 }, dailySign: { rewards: [] },
        tryConsumePhysical: Model.prototype.tryConsumePhysical, addPhysical: Model.prototype.addPhysical,
        saveToLocalCache() {}, reportIaaItemChange(_kind, _name, _why, balance) { balances.push(balance); },
    });
    Object.defineProperty(app.userModel, 'physical', {
        get() { return this._physical; }, set(value) { this._physical = value; },
    });
    /** 还原每次重返大厅新建的窗口，只跳过美术资源和触摸节流。 */
    Object.assign(app.uiMgr, {
        async showResidenWindow(name) {
            assert.equal(name, events.GAME_STARTGAME_WINDOW);
            d.actions.push('首页');
            d.home = Object.assign(new d.home.constructor(), { page: { text() {} }, consumeOpenActionClick: () => true });
        },
        showTopWindow(_name, message) { tips.push(message); },
    });
    if (mode === '直玩') {
        app.directPlayMgr.isActive = true;
        save._isEnabled = false;
        app.exitDirectPlayMode = async () => {
            d.actions.push('退出直玩');
            app.directPlayMgr.isActive = false;
            save.enable();
        };
    }
    /** 仅模拟加载世界失败，不替换控制器的失败处理或重试方法。 */
    const enter = game.enterCurrentBattle;
    Object.assign(game, {
        preloadStartWindowHeroResources() {}, startHomeWindowWarmup() {},
        async enterCurrentBattle(training) {
            d.actions.push('尝试');
            if (d.fail) throw new Error('模拟首关世界资源加载失败');
            return enter.call(game, training);
        },
    });
    if (mode !== '新手' && mode !== '直玩') game.addListener();
    return Object.assign(d, {
        receipts, balances, tips, fail: true,
        async settle() { await Promise.all(jobs.splice(0)); },
        async startFromLobby() {
            await d.home.openSceleMap();
            if (d.storage.has(key)) {
                await d.prompts.at(-1).onConfirm();
            } else {
                assert.equal(d.actions.at(-1), '备战');
                d.prep = Object.assign(new d.prep.constructor(), { _selectedMapId: 1, consumeOpenActionClick: () => true });
                await d.prep.startGame();
            }
            await d.settle();
        },
    });
}

test('备战、新手与重玩失败退一次，续局和直玩零退，回到大厅能重新操作并成功进场', async () => {
    /** 每种入口各自失败一次，再从真实首页走一次。 */
    for (const mode of ['备战', '新手', '重玩', '续局', '直玩']) {
        /** 体力余额按第一关实际配置核算。 */
        const d = recoveryDevice(mode), { app, game } = d, before = new Map(d.storage);
        /** 扣费后的余额。 */
        const paid = 70 - readConfig('mapData')[1].physical;
        /** 只有实际扣费的新局才退款。 */
        const expected = before.has(key) ? [] : [paid, 70];
        if (mode === '新手' || mode === '直玩') await game.initUI();
        else if (mode === '重玩') app.notification.emit(events.GAME_RESTART_EVENT, app.combatData.battleTimeSystem);
        else await d.startFromLobby();
        await d.settle();
        assert.deepEqual(d.balances, expected, mode);
        assert.equal(app.userModel.physical.physical, 70, mode);
        assert.equal(d.actions.filter(x => x === '首页').length, 1, mode);
        assert.equal(d.actions.filter(x => x === '尝试').length, 1, mode);
        assert.equal(d.actions.includes('教学完成') || d.actions.includes('首启完成'), false);
        assert.equal(app.directPlayMgr.isActive, false);
        assert.equal(app.combatData.isBattleFlowActive, false);
        assert.equal(game._isBattleTransitionRunning, false);
        assert.equal(d.save.hasPendingResume, false);
        assert.deepEqual(d.storage, before);
        assert.match(d.tips.join(''), /重试|重新|再试/, mode);
        if (d.receipts.length) {
            app.notification.emit(events.GAME_BATTLE_WINDOW, d.receipts[0]);
            await d.settle();
            assert.deepEqual(d.balances, expected);
            assert.equal(d.actions.filter(x => x === '尝试').length, 1);
        }
        d.fail = false;
        await d.startFromLobby();
        assert.equal(app.combatData.isBattleFlowActive, true, mode);
        if (mode === '新手') assert.deepEqual(d.actions.slice(-3), ['加载城市', '教学完成', '首启完成']);
        else assert.equal(d.actions.at(-1), '加载城市', mode);
        assert.deepEqual(d.balances, before.has(key) ? [] : [...expected, paid]);
        assert.deepEqual(d.storage, before);
    }
});

test('伪造退款、无凭证进场、重复派发和过期重玩不能改变余额', async () => {
    /** 监听来自正式 GameView，伪造数据不能触发加载或退款。 */
    const d = recoveryDevice('备战'), { app, game } = d;
    for (const payload of [undefined, {}, { cityTraining: null, physicalCost: 999, refund: 999 }]) {
        app.notification.emit(events.GAME_BATTLE_WINDOW, payload);
        assert.equal(await game.startNormalGame(payload), false);
    }
    await d.settle();
    assert.deepEqual(d.balances, []);
    assert.deepEqual(d.actions, []);
    /** 同步重复发送同一对象，再验证窗口关闭后不能重放。 */
    assert.equal(Boolean(d.home.isClosing), false);
    d.receipts.length = 0;
    const emit = app.notification.emit;
    app.notification.emit = (name, data) => {
        emit(name, data);
        if (name === events.GAME_BATTLE_WINDOW) emit(name, data);
    };
    await d.startFromLobby();
    assert.equal(d.receipts.length, 2);
    assert.equal(d.actions.filter(x => x === '尝试').length, 1);
    assert.deepEqual(d.balances, [70 - readConfig('mapData')[1].physical, 70]);
    /** 旧局时钟与未带时钟的通知都无权重开新局。 */
    const replay = recoveryDevice('重玩');
    replay.app.notification.emit(events.GAME_RESTART_EVENT, { elapsedSeconds: 0 });
    replay.app.notification.emit(events.GAME_RESTART_EVENT);
    await replay.settle();
    assert.deepEqual(replay.balances, []);
    assert.deepEqual(replay.actions, []);
});

test('战斗已进场后音效或预热抛错，不能退费或把玩家送回首页', async () => {
    /** 在首关成功创建后分别注入两种非关键资源错误。 */
    for (const step of ['音效', '预热']) {
        const d = recoveryDevice('备战');
        d.fail = false;
        /** 注入时记录是否实际执行。 */
        const fail = () => { d.actions.push(step); throw new Error('模拟' + step + '失败'); };
        if (step === '音效') d.app.audioMgr.playBattleAudio = fail;
        else d.game.startBattleWindowResourceWarmupInBackground = fail;
        await d.startFromLobby();
        assert.equal(d.actions.includes(step), true);
        assert.equal(d.actions.includes('首页'), false);
        assert.equal(d.app.combatData.isBattleFlowActive, true);
        assert.deepEqual(d.balances, [70 - readConfig('mapData')[1].physical]);
    }
});

test('体力不足保留备战，补足后加载期间禁止保存半局或再次扣款', async () => {
    /** 同一备战页面先遇到余额不足，再用同一按钮发起有效请求。 */
    const d = recoveryDevice('备战'), { app, game, prep, save } = d;
    app.userModel.physical.physical = 0;
    await d.home.openSceleMap();
    await prep.startGame();
    await d.settle();
    assert.deepEqual(d.balances, []);
    assert.match(d.tips.join(''), /体力不足/);
    assert.equal(Boolean(prep.isClosing || prep.entering || d.home.isClosing), false);
    app.userModel.physical.physical = 70;
    /** 挂起世界节点加载，模拟此时收到切后台、重复进入和重复重开。 */
    let rejectLoad;
    game.enterCurrentBattle = () => new Promise((_, reject) => { rejectLoad = reject; });
    await prep.startGame();
    assert.equal(save.loadingCityBattle, true);
    assert.equal(d.home.isClosing, true);
    assert.equal(prep.isClosing, true);
    assert.equal(save.requestCityEntry(), false);
    save.saveCurrentBattle();
    assert.equal(d.storage.has(key), false);
    app.notification.emit(events.GAME_BATTLE_WINDOW, d.receipts.at(-1));
    await game.restartGame();
    assert.deepEqual(d.balances, [70 - readConfig('mapData')[1].physical]);
    rejectLoad(new Error('模拟资源稍后加载失败'));
    await d.settle();
    assert.equal(save.loadingCityBattle, false);
    assert.equal(d.storage.has(key), false);
    assert.deepEqual(d.balances, [70 - readConfig('mapData')[1].physical, 70]);
});

test('退款前账户被冻结或退款写入后抛错，只提示核对，旧事件不得补退第二次', async () => {
    /** 两种写入结果无法互相替代，以实际余额与调用数分别验证。 */
    for (const freeze of [true, false]) {
        /** 已完成扣费，世界仍在异步装载。 */
        const d = recoveryDevice('备战'), user = d.app.userModel;
        /** 记录真实退款后异常，不模拟第二次入账。 */
        const credit = user.addPhysical;
        /** 异步资源拒绝回调与实际退款次数。 */
        let attempts = 0, rejectLoad;
        user.addPhysical = function (...args) {
            attempts++;
            credit.apply(this, args);
            throw new Error('模拟退款写入后上报失败');
        };
        d.game.enterCurrentBattle = () => new Promise((_, reject) => { rejectLoad = reject; });
        await d.prep.startGame();
        user.trainingWriteBlocked = freeze;
        rejectLoad(new Error('模拟异步失败'));
        await d.settle();
        assert.match(d.tips.join(''), /核对/);
        assert.equal(d.actions.filter(x => x === '首页').length, 1);
        user.trainingWriteBlocked = false;
        d.app.notification.emit(events.GAME_BATTLE_WINDOW, d.receipts[0]);
        await d.settle();
        assert.equal(attempts, freeze ? 0 : 1);
        assert.equal(user.physical.physical, freeze ? 70 - readConfig('mapData')[1].physical : 70);
        assert.equal(Boolean(d.home.isClosing), false);
    }
});

test('重玩在新世界成功前保留本局存档，失败可从大厅原样继续，成功只清本局', async () => {
    /** 从真实写档的运行中场景发起重玩。 */
    for (const fail of [true, false]) {
        /** 已启动且有权写入本局的控制器。 */
        const d = recoveryDevice('重玩');
        d.save.saveCurrentBattle();
        assert.equal(d.storage.has(key), true);
        /** 留存两类存档原文，用于核对交接时机。 */
        const original = new Map(d.storage), enter = d.game.enterCurrentBattle;
        /** 进入世界时读取到的存档。 */
        let during;
        d.game.enterCurrentBattle = async (...args) => {
            during = new Map(d.storage);
            return enter(...args);
        };
        d.fail = fail;
        await d.game.restartGame();
        assert.deepEqual(during, original);
        assert.equal(d.storage.get(oldKey), original.get(oldKey));
        if (fail) {
            assert.deepEqual(d.storage, original);
            d.fail = false;
            await d.startFromLobby();
            assert.equal(d.actions.at(-1), '加载城市');
            assert.deepEqual(d.balances, [70 - readConfig('mapData')[1].physical, 70]);
        } else {
            assert.equal(d.storage.has(key), false);
            assert.equal(d.actions.filter(x => x === '删档').length, 1);
            assert.deepEqual(d.balances, [70 - readConfig('mapData')[1].physical]);
        }
    }
});

test('新手首启和第一次重试都失败，直到再次从大厅进场成功才写一次完成标记', async () => {
    /** 保留同一控制器，防止失败后的意图丢失或标记被提前写入。 */
    const d = recoveryDevice('新手');
    await d.game.initUI();
    await d.startFromLobby();
    assert.equal(d.actions.includes('教学完成') || d.actions.includes('首启完成'), false);
    assert.equal(d.app.userModel.physical.physical, 70);
    d.fail = false;
    await d.startFromLobby();
    assert.deepEqual(d.actions.slice(-3), ['加载城市', '教学完成', '首启完成']);
    d.app.notification.emit(events.GAME_BATTLE_WINDOW, d.receipts.at(-1));
    await d.settle();
    assert.equal(d.actions.filter(x => x === '首启完成').length, 1);
    assert.equal(d.actions.filter(x => x === '教学完成').length, 1);
});

test('成功入场后宝图写入异常也要关闭加载界面，不退款、不回厅', async () => {
    /** 模拟地图已建立，只有宝图落盘失败。 */
    const d = recoveryDevice('备战');
    d.fail = false;
    d.game._currentMapInitSystems = { finishCityEntry() {
        d.actions.push('宝图');
        throw new Error('模拟宝图写入失败');
    } };
    d.app.uiMgr.completeLoadingGameWindow = d.app.uiMgr.hideLoadingGameWindow = () => d.actions.push('关闭加载');
    await d.startFromLobby();
    assert.equal(d.actions.includes('宝图'), true);
    assert.equal(d.actions.includes('关闭加载'), true);
    assert.equal(d.actions.includes('首页'), false);
    assert.equal(d.game._isBattleTransitionRunning, false);
    assert.equal(d.app.combatData.isBattleFlowActive, true);
    assert.deepEqual(d.balances, [70 - readConfig('mapData')[1].physical]);
});

test('音效和预热均未返回时仍须完成进场，迟到的失败不影响已接管的战斗', async () => {
    /** 两项后台工作同时挂起，到下一轮事件循环再失败。 */
    const d = recoveryDevice('备战'), pending = [];
    /** 等待测试释放的后台任务。 */
    const delay = () => new Promise((_, reject) => pending.push(reject));
    d.fail = false;
    d.app.audioMgr.playBattleAudio = delay;
    d.game.startBattleWindowResourceWarmupInBackground = delay;
    /** 请求不能依赖后台任务完成。 */
    const result = d.startFromLobby();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(d.game._isBattleTransitionRunning, false);
    assert.equal(d.save.loadingCityBattle, false);
    assert.equal(pending.length, 2);
    for (const reject of pending) reject(new Error('模拟后台异步失败'));
    await result;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(d.actions.includes('首页'), false);
    assert.equal(d.app.combatData.isBattleFlowActive, true);
    assert.deepEqual(d.balances, [70 - readConfig('mapData')[1].physical]);
});
