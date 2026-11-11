'use strict';
/** 原生断言与测试执行器 */
const assert = require('node:assert/strict');
const { test } = require('node:test');
/** 使用正式源码和配置的测试工具 */
const { extractClass, readConfig, load } = require('./phase0TestHelpers.cjs');
/** 普通与无尽战斗模式 */
const BattleMode = { NORMAL: 'normal', ENDLESS: 'endless' };
/** 尚未结算的游戏状态 */
const GameOverReason = { NONE: 'none' };
/** 当前测试共享的应用入口 */
const app = {};
/** 实际任务调度器 */
const { BattleSideQuestSystem } = load('assets/script/game/battle/systems/battleSideQuestSystem.ts');
/** 正式任务面板方法，节点由测试容器承接 */
const Panel = extractClass('assets/script/game/battle/ui/battleCommon/battleQuestPanel.ts', [
    'addListener', 'createItem', 'activateNightBossQuest', 'recordBossKilled', 'completeMainQuest',
    'isMainQuestCompleted', 'isNightBossQuestCompleted',
], { app, BattleMode, GameOverReason, BattleSideQuestSystem, BattleUnitType: { ENEMY: 'enemy' }, AppEventType: { TRIGGER_REWARD_THREE_EVENT: 'reward' },
    BattleQuestItem: class {}, instantiate: () => ({ addComponent: () => ({
        initUI(data) { this.data = data; }, refreshProgress(count) { this.count = count; },
        node: { destroy() { this.destroyed = true; } },
    }) }) });

/** 建立使用真实配置的昼夜任务面板 */
function setup(daytime = false, overrides = {}, mapId = 2) {
    /** 本次任务配置副本 */
    const quests = readConfig('questData');
    Object.assign(quests, overrides);
    /** 独立支线配置及本次测试覆盖 */
    const sideQuests = Object.assign(readConfig('sideQuestData'), overrides);
    /** 发出的奖励或胜利事件 */
    const events = [];
    app.combatData = { battleMode: BattleMode.NORMAL, mapId, gameOverReason: GameOverReason.NONE,
        isTargetRangeActive: false, battleTimeSystem: { elapsedSeconds: 0, deltaSeconds: 1 },
        enemySpawnSystems: { spawnQuestElite: async () => {} },
        isEnemyRetreating: false, unitRegistrySystem: { getUnitsByType: () => [] } };
    app.commonModel = { gameStatus: true };
    app.dataConfig = { getTable: name => name === 'questData' ? quests
        : name === 'sideQuestData' ? sideQuests
        : name === 'sideQuestRules' ? readConfig(name)
        : { [mapId]: { daytime, ecologyMonsterIds: [201], eliteStartTime: 0 } } };
    app.notification = { on() {}, emit: (...args) => events.push(args) };
    /** 正式面板承载对象 */
    const panel = Object.assign(new Panel(), { node: {}, views: { quest_1: {}, questLayout: {} },
        _nextItemIndex: 1, _sideItemMap: new Map(), _obelisks: new Map(), _nightBossQuest: null,
        _nightBossItem: null, _isMainQuestCompleted: false, _isNightBossQuestCompleted: false });
    app.combatData.commonBattleHUD = {
        showEnemyWaveWarning() {},
        refreshBossSettlementCountdown() {},
        activateNightBossQuest: () => panel.activateNightBossQuest(),
        recordMainQuestBossKilled: isFinalElite => panel.recordBossKilled(isFinalElite), showEventNotice() {},
        get isMainQuestCompleted() { return panel.isMainQuestCompleted; },
        get isNightBossQuestCompleted() { return panel.isNightBossQuestCompleted; },
    };
    panel.addListener();
    return { panel, quests, events };
}

test('第一关只完成最后精英目标，不再激活夜晚存活或隐藏Boss任务', () => {
    /** 夜晚任务面板及原主线显示项 */
    const { panel } = setup(false, {}, 1);
    const mainItem = panel._mainItem;
    panel.recordBossKilled();
    assert.equal(panel.isNightBossQuestCompleted, false);
    panel.activateNightBossQuest();
    panel.activateNightBossQuest();
    assert.equal(panel._nextItemIndex, 2);
    assert.equal(panel._nightBossItem, null);
    panel.recordBossKilled(true);
    assert.equal(panel.isNightBossQuestCompleted, false);
    assert.equal(panel.isMainQuestCompleted, true);
    assert.equal(mainItem.data.quest.description, '击杀最后一只精英怪物');
});

test('第二关起昼夜均使用首领主线，不再创建隐藏Boss条目', () => {
    /** 显示任务的配置与面板 */
    const visible = { ...readConfig('questData')['1003'], hideInUI: false };
    const { panel } = setup(false, { '1003': visible });
    panel.activateNightBossQuest();
    panel.activateNightBossQuest();
    assert.equal(panel._nextItemIndex, 2);
    panel.recordBossKilled();
    assert.equal(panel._nightBossItem, null);
    assert.equal(panel.isMainQuestCompleted, true);
    /** 白天主线与夜晚隐藏任务互不混用 */
    const day = setup(true).panel;
    day.activateNightBossQuest();
    assert.equal(day._nightBossQuest, null);
    day.recordBossKilled();
    assert.equal(day.isMainQuestCompleted, true);
    assert.equal(day._mainItem.count, 1);
});

test('靶场、无尽和普通模式均不启用已取消的隐藏夜晚任务', () => {
    /** 夜晚任务面板 */
    const { panel, quests } = setup();
    app.combatData.isTargetRangeActive = true;
    panel.activateNightBossQuest();
    assert.equal(panel._nightBossQuest, null);
    app.combatData.isTargetRangeActive = false;
    app.combatData.battleMode = BattleMode.ENDLESS;
    panel.activateNightBossQuest();
    assert.equal(panel._nightBossQuest, null);
    app.combatData.battleMode = BattleMode.NORMAL;
    quests['1003'].completionAction = 'reward';
    panel.activateNightBossQuest();
    assert.equal(panel._nightBossQuest, null);
});

test('通用隐藏字段不影响普通精英支线计时、超时移除及完成奖励', async () => {
    /** 隐藏精英配置与正式调度器 */
    const hidden = { ...readConfig('sideQuestData')['3003'], hideInUI: true };
    const { panel, events } = setup(false, { '3003': hidden,
        '3001': { ...readConfig('sideQuestData')['3001'], weight: 0 },
        '3004': { ...readConfig('sideQuestData')['3004'], weight: 0 } });
    await panel._sideQuestSystem.triggerByGm(0);
    assert.equal(panel._sideItemMap.get(1), null);
    panel._sideQuestSystem.tick(1);
    panel._sideQuestSystem.completeTarget(1, 1);
    assert.deepEqual(events, [['reward', '支线奖励']]);
    assert.equal(panel._sideItemMap.size, 0);
    await panel._sideQuestSystem.triggerByGm(2);
    panel._sideQuestSystem.tick(92);
    assert.equal(panel._sideItemMap.size, 0);
    assert.equal(events.length, 1);
});

test('夜晚Boss击杀后复用10秒拾取窗口，倒计时到日出也不会抢先结算', () => {
    /** 完成夜晚Boss任务的真实面板及事件记录 */
    const { panel, events } = setup();
    panel.activateNightBossQuest();
    /** 真实Boss死亡和胜利结算入口 */
    const Spawn = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', [
        '_onBossDead', 'updateBossDeathSettlementDelay', 'finishBossDeathSettlementWait', 'checkVictoryCondition',
    ], { app, BattleMode, AppEventType: { GAME_VICTORY_EVENT: 'win' },
        BOSS_DEATH_SETTLEMENT_DELAY: 10, BOSS_DEATH_PICKUP_TRIGGER_REMAINING_TIME: 1 });
    /** 磁吸调用次数与最终强制收取次数 */
    let pickupCount = 0;
    let finishCount = 0;
    app.combatData.dropRegistrySystem = { hasPendingBossPickup: true, pickupAllDropsByHero() { pickupCount++; },
        finishBossMagnet() { finishCount++; }, stopPickupAllDrops() {} };
    /** 本次Boss结算状态 */
    const spawn = Object.assign(new Spawn(), { _bossDeathSettlementVersion: 0,
        _isBossWaveBlocked: false, _hasTriggeredVictory: false });
    spawn._onBossDead(1);
    assert.equal(panel.isMainQuestCompleted, true);
    spawn.updateBossDeathSettlementDelay(8);
    spawn.checkVictoryCondition();
    assert.deepEqual(events, []);
    spawn.updateBossDeathSettlementDelay(1);
    assert.equal(pickupCount, 1);
    spawn.checkVictoryCondition();
    assert.deepEqual(events, []);
    /** 真实计时方法，保证击杀后不会触发日出退散 */
    const Timer = extractClass('assets/script/game/battle/ui/battleCommon/timerPanel.ts', ['tick'], { app, BattleMode });
    const timer = Object.assign(new Timer(), { _recordedBattleElapsedSecond: 0, _isWarningShowing: false });
    app.combatData.battleRemainTime = 0.1;
    timer.tick();
    assert.equal(app.combatData.battleRemainTime, 0.1);
    spawn.updateBossDeathSettlementDelay(1);
    spawn.checkVictoryCondition();
    assert.equal(finishCount, 0);
    assert.deepEqual(events, []);
    spawn.updateBossDeathSettlementDelay(1);
    spawn.checkVictoryCondition();
    spawn.checkVictoryCondition();
    assert.equal(finishCount, 1);
    assert.deepEqual(events, [['win']]);
});

test('昼夜Boss胜利都让残余小怪和精英退散，重复死亡通知不重复触发；无尽和靶场保持战斗', () => {
    for (const daytime of [true, false]) {
        /** 当前昼夜任务面板与退散记录 */
        const { panel } = setup(daytime);
        const fled = [];
        app.combatData.unitRegistrySystem.getUnitsByType = () => ['enemy', 'elites'].map(unitType => ({
            controller: { unitType, fleeFromHero() { fled.push(unitType); } },
        }));
        if (!daytime) panel.activateNightBossQuest();
        panel.recordBossKilled();
        panel.recordBossKilled();
        assert.equal(app.combatData.isEnemyRetreating, true);
        assert.equal(app.combatData.isSunriseVictoryPending, undefined);
        assert.deepEqual(fled, ['enemy', 'elites']);
    }
    for (const mode of ['endless', 'targetRange']) {
        /** 无尽或靶场下的Boss死亡事件 */
        const { panel } = setup(true);
        if (mode === 'endless') app.combatData.battleMode = BattleMode.ENDLESS;
        else app.combatData.isTargetRangeActive = true;
        panel.recordBossKilled();
        assert.equal(app.combatData.isEnemyRetreating, false);
    }
});

test('胜利退散持续沿玩家反方向移动，绕过硬控和追击；终止技能后不会重新攻击', () => {
    setup();
    app.combatData.isEnemyRetreating = true;
    /** 测试向量仅实现正式退散算法需要的运算 */
    class Vec3 {
        constructor(x = 0, y = 0, z = 0) { Object.assign(this, { x, y, z }); }
        set(value) { Object.assign(this, value); return this; }
        subtract(value) { this.x -= value.x; this.y -= value.y; this.z -= value.z; return this; }
        add(value) { this.x += value.x; this.y += value.y; this.z += value.z; return this; }
        multiplyScalar(value) { this.x *= value; this.y *= value; this.z *= value; return this; }
        lengthSqr() { return this.x ** 2 + this.y ** 2 + this.z ** 2; }
        normalize() { return this.multiplyScalar(1 / Math.sqrt(this.lengthSqr())); }
    }
    /** 当前怪物和玩家坐标 */
    const position = new Vec3(10, 0, 0);
    const heroPosition = new Vec3();
    app.combatData.heroData = { node: { getWorldPosition: out => out.set(heroPosition) } };
    app.combatData.battleEffectSystem = { isUnitHardControlled() { throw Error('退散不应进入常规硬控与追击分支'); } };
    /** 正式退散移动入口 */
    const Move = extractClass('assets/script/game/entity/unit/unitMove.ts', ['processMovement', 'processSunriseFlee'], { app });
    const move = Object.assign(new Move(), { node: { getWorldPosition: out => out.set(position) },
        _worldPosition: new Vec3(), _targetWorldPosition: new Vec3(), _moveDirection: new Vec3(), _nextWorldPosition: new Vec3(),
        unitStats: { speed: 5, unitController: { campId: 2 } }, _unitRuntime: { unitId: 1 },
        applyWorldPosition: value => position.set(value), updateFacingByX() {} });
    move.processMovement(1);
    assert.equal(position.x, 15);
    heroPosition.x = 30;
    move.processMovement(1);
    assert.equal(position.x, 10);
    /** 退散起手记录与正式攻击入口 */
    const calls = [];
    const Unit = extractClass('assets/script/game/entity/unit/unitController.ts', ['fleeFromHero', 'executeAttack'], { app });
    const unit = Object.assign(new Unit(), { _campId: 2, node: { worldPosition: position },
        cancelEnemySkills: () => calls.push('cancel'), unitBrain: { onRecycle: () => calls.push('stopAI') },
        unitMove: { setLocalFlowNavigationEnabled: () => calls.push('stopFlow'), moveTo: () => calls.push('move') },
        unitAnimation: { playRunAnimation: () => calls.push('run') } });
    unit.fleeFromHero();
    unit.executeAttack();
    assert.deepEqual(calls, ['cancel', 'stopAI', 'stopFlow', 'move', 'run']);
});

test('Boss退散期间刷怪调度继续推进拾取结算，并停止新增波次', () => {
    setup();
    app.combatData.isEnemyRetreating = true;
    app.combatData.heroData = { node: {} };
    /** 本帧调度记录 */
    const calls = [];
    const Spawn = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', ['processFrameTask'], { app });
    const spawn = Object.assign(new Spawn(), { isReady: true, _isPaused: false,
        recycleDistantEnemies() {}, updateBossDeathSettlementDelay: () => calls.push('pickup'), updateEnemyCountLog() {},
        updateBossWaveBlockState() {}, checkVictoryCondition: () => calls.push('victory'),
        activateDueWaves() { throw Error('退散期间不应生成新波次'); } });
    spawn.processFrameTask(1);
    assert.deepEqual(calls, ['pickup', 'victory']);
});

test('Boss击杀立即显示10秒，同一整秒不重复写文本，提前拾完隐藏倒计时', () => {
    setup(true);
    /** 正式HUD刷新方法及文本写入记录 */
    const HUD = extractClass('assets/script/game/battle/ui/battleCommon/battleCommon.ts', ['refreshBossSettlementCountdown']);
    const displayed = [];
    const root = { active: false };
    const hud = Object.assign(new HUD(), { views: { settlementDate: root }, _displaySettlementSecond: -1,
        _settlementCountdownLabel: { set string(value) { displayed.push(value); } } });
    app.combatData.commonBattleHUD.refreshBossSettlementCountdown = seconds => hud.refreshBossSettlementCountdown(seconds);
    /** 真实Boss拾取流程 */
    const Spawn = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', [
        '_onBossDead', 'updateBossDeathSettlementDelay', 'finishBossDeathSettlementWait', 'resetBossDeathSettlementState',
    ], { app, BattleMode, BOSS_DEATH_SETTLEMENT_DELAY: 10, BOSS_DEATH_PICKUP_TRIGGER_REMAINING_TIME: 1 });
    app.combatData.dropRegistrySystem = { hasPendingBossPickup: true, stopPickupAllDrops() {} };
    const spawn = Object.assign(new Spawn(), { _bossDeathSettlementVersion: 0 });
    spawn._onBossDead(1);
    assert.equal(root.active, true);
    assert.deepEqual(displayed, ['10']);
    spawn.updateBossDeathSettlementDelay(0.1);
    spawn.updateBossDeathSettlementDelay(0.4);
    assert.deepEqual(displayed, ['10']);
    spawn.updateBossDeathSettlementDelay(1);
    assert.deepEqual(displayed, ['10', '9']);
    spawn._remainingBossDropCount = 0;
    app.combatData.dropRegistrySystem.hasPendingBossPickup = false;
    spawn.updateBossDeathSettlementDelay(0.1);
    assert.equal(root.active, false);
    assert.equal(spawn._isBossDeathSettlementReady, true);
    app.combatData.dropRegistrySystem.hasPendingBossPickup = true;
    spawn._onBossDead(1);
    assert.equal(root.active, true);
    spawn.resetBossDeathSettlementState();
    assert.equal(root.active, false);
});
