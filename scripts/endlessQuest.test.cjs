/** 无尽主线显示、随机支线与续局的正式行为回归。 */
const test = require('node:test'), assert = require('node:assert/strict');
/** 正式源码与配置读取。 */
const { load, extractClass, readConfig } = require('./phase0TestHelpers.cjs');
/** 正式随机任务调度器和无尽精英池。 */
const { BattleSideQuestSystem } = load('assets/script/game/battle/systems/battleSideQuestSystem.ts');
const { endlessModeRules } = load('assets/script/game/battle/systems/spawn/endlessModeRules.ts');
/** 模式和事件边界，不加载引擎。 */
const BattleMode = { NORMAL: 'normal', ENDLESS: 'endless' }, GameOverReason = { NONE: 'none' };
const AppEventType = { ENEMY_DEAD_EVENT: 'dead', TRIGGER_REWARD_THREE_EVENT: 'reward' };
/** 多个恢复实例复用的应用边界。 */
const app = {};
/** 富文本刷新执行正式代码。 */
const Item = extractClass('assets/script/game/battle/ui/battleCommon/battleQuestItem.ts', ['refreshProgress']);
/** 只替代引擎节点克隆，保留真实任务项格式。 */
const instantiate = () => ({ addComponent() {
    /** 当前克隆的任务显示项。 */
    const item = Object.assign(new Item(), { _displayCount: -1, _displaySecond: -2, _text: { string: '' },
        node: { destroy() {} }, initUI(data) { this._quest = data.quest; this.refreshProgress(data.count, data.remainSeconds); } });
    return item;
} });
/** 正式初始化、调度、击杀统计和存档入口。 */
const Panel = extractClass('assets/script/game/battle/ui/battleCommon/battleQuestPanel.ts', [
    'addListener', 'createItem', 'tick', 'onEnemyDead', 'getSideQuestSaveData', 'restoreSideQuests', 'recordBossKilled', 'triggerSideQuestByGm',
], { app, BattleMode, GameOverReason, AppEventType, BattleSideQuestSystem, endlessModeRules, instantiate,
    BattleQuestItem: Item, BattleUnitType: { ENEMY: 'enemy' } }, true);

/** 创建无尽面板，任务概率与目标生成使用可观察边界。 */
function setup() {
    /** 存活单位、任务生成及警告记录。 */
    const units = new Map(), spawned = [], warnings = [], notices = [], events = [];
    app.dataConfig = { getTable: readConfig };
    app.commonModel = { gameStatus: true };
    app.notification = { on() {}, emit: (...args) => events.push(args) };
    app.combatData = { isEndlessMode: true, battleMode: BattleMode.ENDLESS, mapId: 1, currentBattleWave: 5,
        gameOverReason: GameOverReason.NONE, battleTimeSystem: { elapsedSeconds: 0 },
        unitRegistrySystem: { getUnitByNode: node => units.get(node), getUnitsByType: () => [...units.values()] },
        enemySpawnSystems: { async spawnQuestElite(id, instanceId) { spawned.push(['elite', id, instanceId]); } },
        commonBattleHUD: { showEnemyWaveWarning: (...args) => warnings.push(args), showEventNotice: text => notices.push(text),
            removeTargetIndicator() {} } };
    /** 真实面板状态，不调用Cocos生命周期。 */
    const panel = Object.assign(new Panel(), { node: {}, views: { quest_1: {}, questLayout: {} },
        _nextItemIndex: 1, _sideItemMap: new Map(), _obelisks: new Map(), _restoreObelisks: new Map(), _skeletonQuests: new Map(),
        _endlessKillCount: 0, _isMainQuestCompleted: false, _isNightBossQuestCompleted: false,
        updateSkeletonQuests() {}, expireObelisk() {}, async spawnObelisk(data) { spawned.push(['obelisk', data.instanceId]); },
        async spawnSkeletonQuest(data) { spawned.push(['skeleton', data.instanceId]); } });
    panel.addListener();
    /** 发出真实敌人死亡通知，召唤物及友方可独立设置。 */
    function die(type = 'enemy', extra = {}, campId = 2) {
        /** 本次死亡实例及其控制器。 */
        const node = {};
        units.set(node, { controller: { campId, unitData: { unitType: type, ...extra } } });
        panel.onEnemyDead(node);
        units.delete(node);
    }
    return { panel, die, spawned, warnings, notices, events };
}

test('无尽任务面板显示累计击杀，普通怪精英Boss均计数，友军和召唤物不计数且不触发胜利', () => {
    /** 首帧主线显示零击杀。 */
    const state = setup();
    assert.equal(state.panel.node.active, true);
    assert.match(state.panel._mainItem._text.string, /击杀敌人.*（0）/);
    for (const type of ['enemy', 'elites', 'boss']) state.die(type);
    state.die('enemy', { summonerUnitId: 9 });
    state.die('enemy', {}, 1);
    state.die('neutral', {}, 0);
    assert.equal(state.panel._endlessKillCount, 3);
    assert.match(state.panel._mainItem._text.string, /（3）/);
    assert.doesNotMatch(state.panel._mainItem._text.string, /3\/0/);
    state.panel.recordBossKilled();
    assert.equal(state.panel._isMainQuestCompleted, false);
    assert.deepEqual(state.events, []);
});

test('无尽按原概率周期抽取支线并显示任务，精英支线不弹精英警告，完成奖励一次', async () => {
    /** 明确命中概率和首个方尖碑候选。 */
    const state = setup();
    state.panel._sideQuestSystem._random = () => 0;
    app.combatData.battleTimeSystem.elapsedSeconds = 30;
    state.panel.tick();
    await Promise.resolve();
    assert.equal(state.spawned[0][0], 'obelisk');
    assert.equal(state.panel._sideItemMap.size, 1);
    assert.equal(state.notices.length, 1);
    /** 到精英开放时间后只参与精英候选，仍执行正式概率抽取。 */
    state.panel._sideQuestSystem._candidates = state.panel._sideQuestSystem._candidates.filter(candidate => candidate.row.objectiveType === 'killElite');
    app.combatData.battleTimeSystem.elapsedSeconds = 120;
    state.panel.tick();
    await Promise.resolve();
    assert.ok(state.spawned.some(entry => entry[0] === 'elite'));
    assert.deepEqual(state.warnings, []);
    /** 以任务实例完成精英，重复事件不重复奖励。 */
    const entry = state.panel.getSideQuestSaveData().entries.find(entry => entry.enemyId !== 1099 && entry.enemyId !== 901);
    state.die('elites', { battleQuestInstanceId: entry.instanceId });
    state.die('elites', { battleQuestInstanceId: entry.instanceId });
    assert.equal(state.events.filter(event => event[0] === 'reward').length, 1);
});

test('无尽续局保留击杀数量、支线剩余时间和下次判定，旧存档从零继续且非法计数报错', async () => {
    /** 保存已有击杀和进行中的随机方尖碑。 */
    const state = setup();
    state.die();
    state.die('elites');
    state.panel._sideQuestSystem._random = () => 0;
    app.combatData.battleTimeSystem.elapsedSeconds = 30;
    state.panel.tick();
    await Promise.resolve();
    const saved = state.panel.getSideQuestSaveData();
    assert.equal(saved.endlessKillCount, 2);
    /** 恢复时不重新抽任务，不显示新任务警告。 */
    const resumed = setup();
    app.combatData.battleTimeSystem.elapsedSeconds = 30;
    await resumed.panel.restoreSideQuests(saved, 30);
    assert.match(resumed.panel._mainItem._text.string, /（2）/);
    const restored = resumed.panel.getSideQuestSaveData();
    assert.equal(restored.entries[0].remainSeconds, saved.entries[0].remainSeconds);
    assert.equal(restored.nextCheckSecond, saved.nextCheckSecond);
    assert.deepEqual(resumed.notices, []);
    resumed.die('boss');
    assert.equal(resumed.panel._endlessKillCount, 3);
    await assert.rejects(resumed.panel.restoreSideQuests({ ...saved, endlessKillCount: -1 }, 30), /击杀数量非法/);
    const legacy = setup();
    await legacy.panel.restoreSideQuests(undefined, 30);
    assert.equal(legacy.panel._endlessKillCount, 0);
});

test('支线精英动态遵守波次解锁，第五波前不可抽取，跨阶段立即开放新种类', async () => {
    /** 强制仅保留精英任务，取最大随机值检查已解锁池的末项。 */
    const state = setup();
    const pool = endlessModeRules.getEliteOrder(readConfig('mapData'), readConfig('monsterEcologyData'));
    state.panel._sideQuestSystem._candidates = state.panel._sideQuestSystem._candidates.filter(candidate => candidate.row.objectiveType === 'killElite');
    state.panel._sideQuestSystem._random = () => 0.999999;
    for (const wave of [4, 5, 9, 10, 15, 25, 45, 1000]) {
        app.combatData.currentBattleWave = wave;
        if (wave === 4) {
            /** 已达到精英支线开放时间，未达到解锁波次时仍不得生成。 */
            app.combatData.battleTimeSystem.elapsedSeconds = 120;
            state.panel._sideQuestSystem._random = () => 0;
            state.panel.tick();
            assert.deepEqual(state.spawned, []);
            state.panel._sideQuestSystem._random = () => 0.999999;
        }
        const result = await state.panel.triggerSideQuestByGm();
        if (wave < 5) {
            assert.equal(result, 'unavailable');
            assert.deepEqual(state.spawned, []);
        } else {
            assert.equal(result, 'started');
            assert.equal(state.spawned.at(-1)[1], pool[Math.min(pool.length, Math.floor(wave / 5)) - 1]);
            const entry = state.panel.getSideQuestSaveData().entries[0];
            state.panel._sideQuestSystem.completeTarget(entry.instanceId, app.combatData.battleTimeSystem.elapsedSeconds);
        }
    }
});
