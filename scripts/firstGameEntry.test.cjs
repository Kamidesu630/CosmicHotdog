'use strict';
/** 原生测试与断言 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
/** 提取正式业务方法，隔离引擎与平台服务 */
const { extractClass, readConfig } = require('./phase0TestHelpers.cjs');

/** 首次进入与设置恢复均使用正式用户模型方法 */
const Model = extractClass('assets/script/model/userModel.ts', [
    'createDefaultCacheSnapshot', 'applySettingCacheData', 'applyTutorialCacheData',
    'completeTutorial', 'completeFirstGameEntry', 'hasCompletedTutorial', 'isFirstGameEntry', 'isCastModeAuto',
], { UserModel: { CACHE_VERSION: 1 }, GAME_SAVE_EPOCH: 1 });

/** 模拟首次加载成功、失败或已经存在可恢复对局 */
function createEntry({ saved = false, fail = false, physical = 120 } = {}) {
    /** 首次进入相关操作的实际调用记录 */
    const calls = [];
    /** 本次测试中由模型写入的账号存档 */
    let snapshot;
    /** 具备真实默认设置及持久化标记方法的用户 */
    const model = Object.assign(new Model(), {
        _physical: { physical, maxPhysical: 120, time: 0 },
        _level: 1, _clearedMapIdSet: new Set(), _mapHighestUnlockedLevelMap: new Map(),
        saveToLocalCache() {
            snapshot = { ...snapshot, hasCompletedTutorial: this.hasCompletedTutorial,
                hasCompletedFirstGameEntry: !this.isFirstGameEntry };
            calls.push('保存标记');
        },
        tryConsumePhysical(cost) {
            if (this._physical.physical < cost) return false;
            this._physical.physical -= cost;
            calls.push(['扣体力', cost]);
            return true;
        },
        addPhysical(cost) { this._physical.physical += cost; calls.push(['退体力', cost]); },
    });
    snapshot = model.createDefaultCacheSnapshot();
    model.applySettingCacheData(snapshot.setting);
    model.applyTutorialCacheData(snapshot);
    /** 只替换实际资源加载、声音和续局存储接口 */
    const app = { userModel: model, directPlayMgr: { isActive: false }, combatData: {},
        dataConfig: { getTable: () => readConfig('mapData') },
        battleSaveSystem: {
            hasPendingResume: saved, hasUsableSave: async () => saved, canStartCityBattle: () => true, cancelResume() {},
            async prepareResume() { app.combatData.mapId = 1; calls.push('恢复存档'); return true; },
            clearSave() { throw new Error('首局入口不能清除续局存档'); },
        },
        uiMgr: { invalidateWindowRequests() {}, showLoadingGameWindow() {}, setLoadingGameWindowDescription() {},
            completeLoadingGameWindow() {}, hideLoadingGameWindow() {}, showTopWindow: (_, message) => calls.push(message) },
        audioMgr: { stopBgAudio() {}, playBattleAudio() {} },
    };
    /** 执行真实首局路由、入场流程和体力检查 */
    const View = extractClass('assets/script/game/gameView.ts', [
        'initUI', 'startFirstGameBattle', 'startNormalGame', 'launchCityBattle',
    ], { app, BattleMode: { NORMAL: 'normal', ENDLESS: 'endless' }, AppEventType: {} });
    const view = Object.assign(new View(), {
        addListener() {}, reportHeroPowerChange() {}, reportSavedRankData() {},
        initHome: async () => calls.push('进入主页'),
        async enterCurrentBattle() {
            assert.equal(model.hasCompletedTutorial, false);
            assert.equal(model.isFirstGameEntry, true);
            calls.push(['加载战斗', app.combatData.mapId, model.isCastModeAuto]);
            if (fail) throw new Error('模拟地图加载失败');
        },
        exitCurrentBattleAndClearObjectPools: async () => calls.push('清理失败战斗'),
        startBattleWindowResourceWarmupInBackground() {},
        startFirstGameHomeResourceWarmup: () => calls.push('预热主页'),
    });
    return { app, model, view, calls, get snapshot() { return snapshot; } };
}

test('新用户直接进入第1关，默认自动技能开启，只扣一次配置体力，成功后保存跳过教程标记', async () => {
    /** 无任何账号或战斗存档的新用户 */
    const env = createEntry();
    await env.view.initUI();
    assert.equal(env.app.combatData.mapId, 1);
    assert.equal(env.model.isCastModeAuto, true);
    assert.equal(env.model._physical.physical, 120 - readConfig('mapData')[1].physical);
    assert.deepEqual(env.calls, [['扣体力', 15], ['加载战斗', 1, true], '保存标记', '保存标记', '预热主页']);
    assert.equal(env.snapshot.hasCompletedTutorial, true);
    assert.equal(env.snapshot.hasCompletedFirstGameEntry, true);
    // 重新加载已保存标记后，应进入主页，不再清理或自动新开第一关。
    env.model.applyTutorialCacheData(env.snapshot);
    await env.view.initUI();
    assert.equal(env.calls.at(-1), '进入主页');
    assert.equal(env.calls.filter(call => Array.isArray(call) && call[0] === '扣体力').length, 1);
});

test('首局加载失败退还体力，不保存首次完成标记，下次可以重新进入', async () => {
    /** 资源加载失败的新用户 */
    const env = createEntry({ fail: true });
    // 首版在退款后抛出；恢复入口必须自行处理异步失败。
    await env.view.initUI();
    assert.equal(env.model._physical.physical, 120);
    assert.equal(env.model.hasCompletedTutorial, false);
    assert.equal(env.model.isFirstGameEntry, true);
    assert.equal(env.app.combatData.isBattleFlowActive, false);
    assert.equal(env.calls.includes('保存标记'), false);
    assert.deepEqual(env.calls.slice(-3, -1), [['退体力', 15], '进入主页']);
    assert.match(env.calls.at(-1), /重试/);
});

test('首次进入状态未写入但已有正式续局时恢复对局，不重复扣体力', async () => {
    /** 在标记保存前退出、但已保存战斗进度的账号 */
    const env = createEntry({ saved: true, physical: 3 });
    await env.view.initUI();
    assert.equal(env.calls[0], '恢复存档');
    assert.equal(env.model._physical.physical, 3);
    assert.equal(env.model.isFirstGameEntry, false);
    assert.equal(env.calls.some(call => Array.isArray(call) && call[0] === '扣体力'), false);
});

test('首次进入时体力不足则进入主页，不消耗体力或提前保存完成状态', async () => {
    /** 尚未进入过正式战斗且体力不足的历史账号 */
    const env = createEntry({ physical: 14 });
    await env.view.initUI();
    assert.deepEqual(env.calls, ['体力不足', '进入主页']);
    assert.equal(env.model._physical.physical, 14);
    assert.equal(env.model.isFirstGameEntry, true);
});

test('新用户自动技能默认值直接作用于第1关，老用户手动关闭设置仍被保留', () => {
    /** 使用默认设置的账号及技能同步记录 */
    const env = createEntry();
    const enabled = [];
    env.app.combatData.mapId = 1;
    env.app.combatData.heroData = { node: {} };
    env.app.combatData.battleSkillSystem = { setManualSkillAutoCastEnabled: (node, id, auto) => enabled.push([id, auto]) };
    /** 正式技能面板模式同步方法 */
    const Panel = extractClass('assets/script/game/battle/ui/battleCommon/skillPanel.ts', ['syncManualSkillCastMode'], { app: env.app });
    const panel = Object.assign(new Panel(), { _skillSlotRuntimeList: [{ skillButton: { skillId: 102 } }] });
    panel.syncManualSkillCastMode();
    assert.deepEqual(enabled, [[102, true]]);
    env.model.applySettingCacheData({ ...env.snapshot.setting, isCastModeAuto: false });
    panel.syncManualSkillCastMode();
    assert.deepEqual(enabled, [[102, true], [102, false]]);
});

test('开发试玩首次进入大厅不写进度或消耗体力，已有续局由大厅选择', async () => {
    for (const saved of [false, true]) {
        /** 有无续局都由大厅决定，不在首登时强制切角或开局。 */
        const env = createEntry({ saved });
        env.app.developmentAccess = true;
        env.model.useHeroId = 2;
        await env.view.initUI();
        assert.deepEqual(env.calls, ['进入主页']);
        assert.equal(env.model.useHeroId, 2);
        assert.equal(env.model._physical.physical, 120);
        assert.equal(env.model.hasCompletedTutorial, false);
        assert.equal(env.model.isFirstGameEntry, true);
    }
});
