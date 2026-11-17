/** 无尽每日免费次数、广告入场和加载扣次回归。 */
const test = require('node:test'), assert = require('node:assert/strict');
/** 正式源码执行与配置加载。 */
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript');
const { extractClass, load } = require('./phase0TestHelpers.cjs');
const { loadSource } = require('./combatPowerTestHelpers.cjs');
/** 沿用项目允许的UTF-8编码标记。 */
const readConfig = name => JSON.parse(fs.readFileSync(path.resolve(__dirname, '../assets/res/gameConfig', name + '.json'), 'utf8').replace(/^\uFEFF/, ''));
/** 入场链路的正式模式与事件边界。 */
const BattleMode = { NORMAL: 'normal', ENDLESS: 'endless' };
const AppEventType = { GAME_BATTLE_WINDOW: 'enter', GAME_TIPS_POP_UP_WINDOW: 'confirm', GAME_BATTLE_PREP_WINDOW: 'prep' };
const TipsPopUpConfirmType = { NORMAL: 0, REWARDED_AD: 1 };
const RewardedVideoAdPlacement = { OTHER: 68, ENDLESS_ENTRY: 24 };

/** 加载完整用户模型，仅替代本地存储与应用入口。 */
function createUser() {
    /** 正式用户模型所需的只读配置与事件边界。 */
    const app = { dataConfig: { getTable: readConfig }, notification: { emit() {} } };
    const sourcePath = 'assets/script/model/userModel.ts';
    const compiled = ts.transpileModule(fs.readFileSync(sourcePath, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const module = { exports: {} };
    new Function('require', 'module', 'exports', compiled)(name => {
        if (name === '../app') return { default: app };
        if (name.endsWith('/localCacheMgr')) return { GAME_SAVE_EPOCH: 1, LocalCacheModule: { USER: 'user' } };
        return loadSource(path.relative(process.cwd(), path.resolve(path.dirname(sourcePath), name + '.ts')), app);
    }, module, module.exports);
    /** 捕获实际用户快照，验证次数随账号存档保存。 */
    let saved;
    const user = new module.exports.UserModel();
    user._localCacheMgr = { setObject(module, key, value) { saved = structuredClone(value); } };
    return { user, get saved() { return saved; } };
}

/** 执行真实启动页方法，隔离引擎节点、存档和广告平台。 */
function createWindow(free = 1) {
    /** 入口产生的可观察事件。 */
    const events = [], prompts = [], placements = [];
    const app = { userModel: { endlessFreeRemainCount: free, dailySign: { today: 1000 }, useHeroId: 1,
        equipment: { getWeaponLoadout: () => ({ entryId: 1001 }) } }, combatData: { isBattleFlowActive: false },
        battleSaveSystem: { async hasUsableSave() { return false; }, async prepareResume() { events.push('resume'); }, clearSave() { events.push('clear'); } },
        sdkMgr: { trackRewardedVideoAdPlacementShow(placement) { placements.push(['show', placement]); },
            async playRewardedVideo(placement) { placements.push(['play', placement]); events.push('ad'); return true; } },
        uiMgr: { async showUniqueWindow(event, data) { prompts.push(data); } },
        notification: { emit(event, data) { events.push({ event, data }); app.combatData.isBattleFlowActive = true; } } };
    const Window = extractClass('assets/script/game/window/startWindow.ts', [
        'openEndlessMode', 'startNewEndlessBattle', 'enterNewEndlessBattle', 'enterEndlessBattleByAd',
        'beginNewEndlessBattle', 'resumeEndlessBattleFromSave', 'refreshEndlessEntryCount',
        'abandonEndlessBattleSave',
    ], { app, BattleMode, AppEventType, TipsPopUpConfirmType, RewardedVideoAdPlacement,
        endlessModeRules: load('assets/script/game/battle/systems/spawn/endlessModeRules.ts').endlessModeRules, RichText: class {} }, true);
    const window = Object.assign(new Window(), { isValid: true, _isStartButtonOpening: false, consumeOpenActionClick: () => true });
    return { app, window, events, prompts, placements };
}

test('无尽最高完成波次随账号快照恢复，较低成绩不覆盖，保存失败回滚', () => {
    /** 完整用户模型与实际存储快照 */
    const state = createUser();
    state.user.recordEndlessWave(30);
    state.user.recordEndlessWave(6);
    assert.equal(state.user.highestEndlessWave, 30);
    assert.equal(state.saved.progress.highestEndlessWave, 30);
    /** 重开后恢复真实历史纪录 */
    const reopened = createUser();
    reopened.user.applyProgressCacheData(state.saved.progress);
    assert.equal(reopened.user.highestEndlessWave, 30);
    reopened.user._localCacheMgr.setObject = () => { throw new Error('保存失败'); };
    assert.throws(() => reopened.user.recordEndlessWave(31), /保存失败/);
    assert.equal(reopened.user.highestEndlessWave, 30);
    for (const value of [-1, 1.5, null, '0']) {
        assert.throws(() => reopened.user.applyProgressCacheData({ ...state.saved.progress, highestEndlessWave: value }), /波次存档非法/);
    }
    /** 旧账号没有无尽纪录时从零开始 */
    const progress = state.saved.progress;
    delete progress.highestEndlessWave;
    state.user.applyProgressCacheData(progress);
    assert.equal(state.user.highestEndlessWave, 0);
});

test('每日一次免费入场随完整账号快照保存，重开和时间回拨不重复发放', () => {
    /** 日期固定为本地自然日，不依赖执行测试的实际时间。 */
    const state = createUser();
    let today = new Date(2026, 10, 13).getTime();
    Object.defineProperty(state.user.dailySign, 'today', { get: () => today });
    assert.equal(state.user.endlessFreeRemainCount, 1);
    state.user.consumeEndlessFreeEntry(today);
    assert.equal(state.user.endlessFreeRemainCount, 0);
    assert.equal(state.saved.progress.endlessFreeEntryDate, today);
    /** 执行完整进度恢复，次数不能因重新创建用户模型而重置。 */
    const reopened = createUser();
    Object.defineProperty(reopened.user.dailySign, 'today', { get: () => today });
    reopened.user.applyProgressCacheData(state.saved.progress);
    assert.equal(reopened.user.endlessFreeRemainCount, 0);
    assert.throws(() => reopened.user.consumeEndlessFreeEntry(today), /已使用/);
    today -= 86400000;
    assert.equal(reopened.user.endlessFreeRemainCount, 0);
    today += 2 * 86400000;
    assert.equal(reopened.user.endlessFreeRemainCount, 1);
});

test('旧账号缺少字段时提供一次免费，非法次数存档暴露错误，保存失败回滚', () => {
    /** 使用正式新账号快照模拟旧字段缺失。 */
    const state = createUser(), progress = state.user.buildCacheSnapshot().progress;
    delete progress.endlessFreeEntryDate;
    state.user.applyProgressCacheData(progress);
    assert.equal(state.user.endlessFreeRemainCount, 1);
    for (const value of [-1, 1.5, null, '0']) {
        assert.throws(() => state.user.applyProgressCacheData({ ...progress, endlessFreeEntryDate: value }), /存档日期非法/);
    }
    state.user._localCacheMgr.setObject = () => { throw new Error('保存失败'); };
    assert.throws(() => state.user.consumeEndlessFreeEntry(state.user.dailySign.today), /保存失败/);
    assert.equal(state.user.endlessFreeRemainCount, 1);
});

test('免费和广告无尽新局均按入场自然日选择昼夜，加载期间不重新换图', async () => {
    for (const [day, mapId] of [[13, 1], [14, 2], [15, 1], [16, 2]]) {
        for (const free of [1, 0]) {
            /** 免费和广告都走正式新局授权入口。 */
            const state = createWindow(free);
            state.app.userModel.dailySign.today = new Date(2026, 10, day).getTime();
            if (free === 1) await state.window.enterNewEndlessBattle();
            else await state.window.enterEndlessBattleByAd();
            assert.equal(state.app.combatData.mapId, mapId);
            assert.equal(readConfig('mapData')[mapId].daytime, day % 2 === 0);
            /** 入场后跨午夜，当前地图保持开局时选择，不随时间改变。 */
            state.app.userModel.dailySign.today = new Date(2026, 10, day + 1).getTime();
            assert.equal(state.app.combatData.mapId, mapId);
        }
    }
});

test('连续确认弹窗不复用关闭动画中的旧窗口，仍复用尚未关闭的窗口', async () => {
    /** 正式窗口关闭状态与唯一窗口调度。 */
    const Popup = extractClass('assets/script/framework/base/baseWindow.ts', ['isClosing']);
    const Manager = extractClass('assets/script/framework/manager/uiMgr.ts', ['showUniqueWindow']);
    /** 已创建的弹窗，使用正式关闭状态访问入口。 */
    const windows = [];
    /** 只隔离资源加载，唯一窗口缓存仍执行正式代码。 */
    const manager = Object.assign(new Manager(), {
        _uniqueWindowMap: new Map(), _uniqueWindowOpeningPromiseMap: new Map(),
        async showWindow() {
            /** 当前弹窗实例，关闭动画期间节点仍有效。 */
            const window = Object.assign(new Popup(), { node: { isValid: true }, _hasWindowCloseStarted: false });
            windows.push(window);
            return window;
        },
    });
    /** 首次出战确认弹窗。 */
    const first = await manager.showUniqueWindow('confirm');
    assert.equal(await manager.showUniqueWindow('confirm'), first);
    first._hasWindowCloseStarted = true;
    assert.notEqual(await manager.showUniqueWindow('confirm'), first);
    assert.equal(windows.length, 2);
});

test('免费次数可用时先确认角色装备，确认后新开局且仅传递申请日期', async () => {
    const { window, app, events, prompts } = createWindow();
    await window.openEndlessMode();
    assert.equal(prompts.length, 1);
    assert.match(prompts[0].content, /是否使用当前装备、角色出战/);
    assert.deepEqual(events, []);
    await prompts[0].onConfirm();
    assert.deepEqual(events, ['clear', { event: 'enter', data: { endlessFreeEntryDate: 1000 } }]);
    assert.equal(app.userModel.endlessFreeRemainCount, 1);
    await window.openEndlessMode();
    assert.equal(events.length, 2);
});

test('免费次数用尽后的广告曝光和完整观看都使用无尽入场枚举24', async () => {
    const state = createWindow(0);
    await state.window.enterNewEndlessBattle();
    assert.deepEqual(state.placements, [['show', 24]]);
    await state.prompts[0].onConfirm();
    assert.deepEqual(state.placements, [['show', 24], ['play', 24]]);
});

test('免费次数用尽先询问，取消和广告未看完均不进入，不覆盖存档', async () => {
    const { window, app, events, prompts } = createWindow(0);
    await window.openEndlessMode();
    assert.match(prompts[0].content, /是否使用当前装备、角色出战/);
    assert.deepEqual(events, []);
    await prompts[0].onCancel();
    assert.deepEqual(events, []);
    await window.openEndlessMode();
    await prompts[1].onConfirm();
    assert.equal(prompts[2].content, '是否观看广告进入？');
    assert.equal(prompts[2].confirmType, TipsPopUpConfirmType.REWARDED_AD);
    await prompts[2].onCancel();
    assert.deepEqual(events, []);
    app.sdkMgr.playRewardedVideo = async () => false;
    await prompts[2].onConfirm();
    assert.deepEqual(events, []);
    assert.equal(window._isStartButtonOpening, false);
});

test('出战确认前不读取次数，未装备武器时仍可取消或确认后继续检查次数', async () => {
    /** 正式入口及弹窗记录。 */
    const { window, app, prompts, events } = createWindow(0);
    /** 次数读取次数，确保确认之前不会提前询问广告。 */
    let checks = 0;
    Object.defineProperty(app.userModel, 'endlessFreeRemainCount', { get() { checks++; return 0; } });
    app.userModel.equipment.getWeaponLoadout = () => ({ entryId: 0 });
    await window.openEndlessMode();
    assert.equal(checks, 0);
    assert.match(prompts[0].content, /未装备武器/);
    await prompts[0].onConfirm();
    assert.equal(checks, 1);
    assert.equal(prompts[1].confirmType, TipsPopUpConfirmType.REWARDED_AD);
    assert.deepEqual(events, []);
});

test('完整观看广告只启动一次，异步期间连点、页面销毁或广告异常均不会绕过校验', async () => {
    /** 保持广告未完成，用并发确认验证入口互斥。 */
    const { window, app, events } = createWindow(0);
    let complete;
    app.sdkMgr.playRewardedVideo = () => new Promise(resolve => { complete = resolve; });
    const entering = window.enterEndlessBattleByAd();
    await window.enterEndlessBattleByAd();
    assert.deepEqual(events, []);
    complete(true);
    await entering;
    assert.deepEqual(events, ['clear', { event: 'enter', data: undefined }]);
    /** 广告返回时启动页已经离场，不能再创建一局。 */
    const destroyed = createWindow(0);
    destroyed.window.isValid = false;
    await destroyed.window.enterEndlessBattleByAd();
    assert.deepEqual(destroyed.events, ['ad']);
    /** 平台抛错向上传递，并释放操作锁。 */
    const failed = createWindow(0);
    failed.app.sdkMgr.playRewardedVideo = async () => { throw new Error('广告异常'); };
    await assert.rejects(failed.window.enterEndlessBattleByAd(), /广告异常/);
    assert.equal(failed.window._isStartButtonOpening, false);
});

test('续局直接恢复原局，不检查免费次数，也不播放广告', async () => {
    const { window, app, events, prompts } = createWindow(0);
    app.battleSaveSystem.hasUsableSave = async () => true;
    await window.openEndlessMode();
    assert.match(prompts[0].content, /是否继续游戏/);
    await prompts[0].onConfirm();
    assert.deepEqual(events, ['resume', { event: 'enter', data: undefined }]);
});

test('战斗地图与HUD加载成功才扣次，加载失败和广告入场不扣免费次数', async () => {
    for (const result of ['success', 'failure', 'ad']) {
        /** 实际加载状态及扣次记录。 */
        const events = [];
        const app = { combatData: { battleMode: 'endless', isBattleFlowActive: false },
            uiMgr: { invalidateWindowRequests() {}, showLoadingGameWindow() {}, setLoadingGameWindowDescription() {},
                completeLoadingGameWindow() { events.push('ready'); }, hideLoadingGameWindow() {} },
            audioMgr: { stopBgAudio() {}, playBattleAudio() {} }, directPlayMgr: { isActive: false },
            userModel: { consumeEndlessFreeEntry(date) { events.push(['consume', date]); } } };
        const View = extractClass('assets/script/game/gameView.ts', ['startNormalGame'], { app, AppEventType, BattleMode }, true);
        const view = Object.assign(new View(), { _isBattleTransitionRunning: false, startBattleWindowResourceWarmupInBackground() {},
            async enterCurrentBattle() { if (result === 'failure') throw new Error('加载失败'); events.push('loaded'); },
            async exitCurrentBattleAndClearObjectPools() { events.push('cleanup'); } });
        if (result === 'failure') {
            await assert.rejects(view.startNormalGame({ endlessFreeEntryDate: 1000 }), /加载失败/);
            assert.deepEqual(events, ['cleanup']);
        } else {
            await view.startNormalGame(result === 'ad' ? undefined : { endlessFreeEntryDate: 1000 });
            assert.deepEqual(events, result === 'ad' ? ['loaded', 'ready'] : ['loaded', 'ready', ['consume', 1000]]);
        }
        assert.equal(view._isBattleTransitionRunning, false);
    }
});

test('跨午夜加载完成时仅扣申请日，次日仍有免费次数', () => {
    /** 使用完整用户模型提交前一天申请的免费入场。 */
    const { user } = createUser();
    const yesterday = new Date(2026, 10, 13).getTime(), today = new Date(2026, 10, 14).getTime();
    Object.defineProperty(user.dailySign, 'today', { get: () => today });
    user.consumeEndlessFreeEntry(yesterday);
    assert.equal(user.endlessFreeRemainCount, 1);
    user.consumeEndlessFreeEntry(today);
    assert.equal(user.endlessFreeRemainCount, 0);
});

test('复用现有无尽按钮和富文本，剩余次数样式与零次显示正确', () => {
    /** 验证现有预制体中的固定层级与组件，避免代码接错节点。 */
    const prefab = JSON.parse(fs.readFileSync('assets/res/lobby/ui/startWindow/prefab/window/startWindow.prefab', 'utf8'));
    const button = prefab.find(node => node._name === 'startBtn_2');
    const textNode = button._children.map(ref => prefab[ref.__id__]).find(node => node._name === 'txt');
    assert.equal(textNode._components.some(ref => prefab[ref.__id__].__type__ === 'cc.RichText'), true);
    /** 执行真实文本更新方法，检查富文本样式与次数。 */
    const { app, window } = createWindow(1), text = { string: '' };
    window.views = { startBtn_2: { getChildByName: () => ({ getComponent: () => text }) } };
    window.refreshEndlessEntryCount();
    assert.match(text.string, /<b><outline color=#000000 width=2><color=#FFFFFF>/);
    assert.match(text.string, /<color=#FFA300>1\/1<\/color>/);
    app.userModel.endlessFreeRemainCount = 0;
    window.refreshEndlessEntryCount();
    assert.match(text.string, /<color=#FFA300>0\/1<\/color>/);
});
