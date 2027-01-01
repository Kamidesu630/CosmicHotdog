'use strict';
/** 标准断言、测试及实际源码编译工具 */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
/** 正式源码编译入口，仅替换引擎与应用服务边界 */
function load(file, app, dependencies) {
    /** 当前源码编译结果 */
    const source = ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8'), {
        compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true},
    }).outputText;
    /** 独立模块导出 */
    const container = {exports: {}};
    new Function('require', 'module', 'exports', source)(name => {
        if (name.endsWith('/app')) return {default: app};
        if (Object.hasOwn(dependencies, name)) return dependencies[name];
        throw new Error(`测试依赖未声明: ${name}`);
    }, container, container.exports);
    return container.exports;
}
/** 不依赖场景的界面基类替身 */
class BaseWindow { constructor() { this.views = {}; } initUI() {} }
/** 实际界面所需的英雄控制器类型 */
class HeroController {}
/** 实际组件的装饰器与坐标依赖 */
const cc = {_decorator: {ccclass: () => Type => Type}, Vec3: class {}, Color: class {}, Sprite: class {}, isValid: () => true};
/** 加载正式玩家库存方法，测试不执行其他局外系统的构造逻辑 */
function inventory() {
    /** 记录保存和通知的边界 */
    const app = {notification: {emit() {}}, combatData: { isBattleFlowActive: false }};
    /** 玩家模型引用的模块清单 */
    const dependencies = {'../appEventType': {AppEventType: {}}, './talentData': {}, './trainingModel': {}, '../cfg/dataConfig': {},
        '../cfg/shopUpgradeConfig': {}, '../framework/manager/localCacheMgr': {}, '../game/battle/config/gameRulesConfig': {},
        './equipmentData': {}, './dailyShopData': {}, './dailySignData': {}};
    /** 正式玩家模型原型 */
    const {UserModel} = load('assets/script/model/userModel.ts', app, dependencies);
    /** 隔离的库存实例，不初始化无关局外系统 */
    const user = Object.create(UserModel.prototype);
    user._consumableCounts = {};
    user.saveToLocalCache = () => {};
    return user;
}
/** 执行正式复活流程，保留库存扣除与次数变更 */
function reviveWindow(coins, count, rewarded = true, endless = false, coinUses = 0) {
    /** 可观察的服务调用次数 */
    const calls = {ads: 0, revived: 0, closed: 0, exposed: 0, saves: 0};
    /** 实际库存扣除对象 */
    const user = inventory();
    user._consumableCounts[20005] = coins;
    /** 英雄表现服务 */
    const hero = new HeroController();
    hero.heroMoveScript = {teleportToWorldPosition() {}};
    hero.reviveWithInvincible = () => { calls.revived++; };
    /** 复活服务边界 */
    const app = {userModel: user, gameRulesConfig: {maxReviveCount: 1},
        sdkMgr: {isGmNoAdMode: false, async playRewardedVideo() {calls.ads++; return rewarded;}, trackRewardedVideoAdPlacementShow() {calls.exposed++;}},
        combatData: {gameOverReason: 'dead', reviveCount: count, reviveCoinUseCount: coinUses, isEndlessMode: endless,
            heroData: {node: {getComponent: () => hero}}, battlePauseSystem: {resume() {}},
            addReviveCount() {this.reviveCount++;}, addReviveCoinUseCount() {this.reviveCoinUseCount++;}},
        audioMgr: {resumeTargetBgm() {}}, battleSaveSystem: {saveCurrentBattle() {calls.saves++;}}};
    /** 正式界面脚本与明确的依赖 */
    const {OverWindow} = load('assets/script/game/window/overWindow.ts', app, {'cc': cc,
        './citySettlement': {CitySettlement: {get active() { return !app.combatData.isEndlessMode; }} },
        '../../framework/base/baseWindow': {BaseWindow}, '../../appEventType': {AppEventType: {}},
        '../../model/combatData': {GameOverReason: {HERO_DEAD: 'dead', NONE: 'none'}},
        '../battle/systems/unitRegistrySystem': {BattleUnitType: {}}, '../entity/hero/heroController': {HeroController},
        '../entity/unit/unitController': {}, '../battle/systems/battlePauseSystem': {BattlePauseReason: {}},
        '../../framework/manager/sdkMgr': {RewardedVideoAdPlacement: {}}, '../../model/userModel': {REVIVE_COIN_ITEM_ID: 20005}});
    /** 真实窗口，替换与复活规则无关的场景表现 */
    const window = new OverWindow();
    window.isValid = true;
    window.setActionButtonInteractable = () => {};
    window.executeReviveCleanup = () => {};
    window.closeSelf = () => {calls.closed++;};
    for (const name of Object.keys(window.views)) window.views[name] = {active: true, getComponent: () => ({})};
    /** 预制体新增的固定复活币图标节点 */
    const reviveCoinIcon = {active: false};
    window.views.reviveText.getChildByName = name => {assert.equal(name, 'icon'); return reviveCoinIcon;};
    return {window, app, calls, user};
}

test('库存为空时不消耗，最后一枚扣除后清理库存键', () => {
    /** 正式库存方法 */
    const user = inventory();
    assert.equal(user.reviveCoinCount, 0);
    assert.equal(user.consumeReviveCoin(), false);
    user._consumableCounts[20005] = 1;
    assert.equal(user.consumeReviveCoin(), true);
    assert.equal(user.reviveCoinCount, 0);
    assert.equal(Object.hasOwn(user._consumableCounts, 20005), false);
});
test('存档失败恢复复活币并向调用方暴露错误', () => {
    /** 模拟持久化失败的正式库存 */
    const user = inventory();
    user._consumableCounts[20005] = 2;
    user.saveToLocalCache = () => {throw new Error('存储失败');};
    assert.throws(() => user.consumeReviveCoin(), /存储失败/);
    assert.equal(user.reviveCoinCount, 2);
});
test('广告次数用尽时仍能用复活币，快速连点只扣一枚', async () => {
    /** 广告次数已耗尽且持有两枚道具 */
    const battle = reviveWindow(2, 1);
    battle.window.refreshReviveButtonState();
    assert.equal(battle.window.views.btn_2.active, true);
    assert.equal(battle.window.views.reviveText.getChildByName('icon').active, true);
    assert.equal(battle.window.views.revivePlayAd.active, false);
    assert.equal(battle.calls.exposed, 0);
    await Promise.all([battle.window.reviveHero(), battle.window.reviveHero()]);
    assert.equal(battle.calls.ads, 0);
    assert.equal(battle.calls.revived, 1);
    assert.equal(battle.calls.closed, 1);
    assert.equal(battle.user.reviveCoinCount, 1);
    assert.equal(battle.app.combatData.reviveCount, 1);
});
test('没有复活币时完整观看广告才增加复活次数', async () => {
    /** 广告复活尚未使用 */
    const battle = reviveWindow(0, 0);
    battle.window.refreshReviveButtonState();
    assert.equal(battle.window.views.reviveText.getChildByName('icon').active, false);
    assert.equal(battle.window.views.revivePlayAd.active, true);
    await battle.window.reviveHero();
    assert.equal(battle.calls.ads, 1);
    assert.equal(battle.calls.revived, 1);
    assert.equal(battle.app.combatData.reviveCount, 1);
});
test('取消广告不复活、不计次，按钮恢复可操作状态', async () => {
    /** 模拟玩家未完整观看广告 */
    const battle = reviveWindow(0, 0, false);
    await battle.window.reviveHero();
    assert.equal(battle.calls.revived, 0);
    assert.equal(battle.app.combatData.reviveCount, 0);
    assert.equal(battle.window._isActionProcessing, false);
});
test('无道具且广告次数用尽时不允许复活或请求广告', async () => {
    /** 所有复活资源耗尽 */
    const battle = reviveWindow(0, 1);
    battle.window.refreshReviveButtonState();
    assert.equal(battle.window.views.btn_2.active, false);
    await battle.window.reviveHero();
    assert.equal(battle.calls.ads, 0);
    assert.equal(battle.calls.revived, 0);
});

test('无尽每局只使用一枚复活币和两次广告，库存仍有币也不能超额复活', async () => {
    /** 初始五枚复活币，两类次数均未使用。 */
    const battle = reviveWindow(5, 0, true, true);
    for (let attempt = 0; attempt < 4; attempt++) {
        battle.app.combatData.gameOverReason = 'dead';
        battle.window._isActionProcessing = false;
        battle.window.refreshReviveButtonState();
        assert.equal(battle.window.views.btn_2.active, attempt < 3);
        assert.equal(battle.window.views.reviveText.getChildByName('icon').active, attempt === 0);
        await battle.window.reviveHero();
    }
    assert.equal(battle.user.reviveCoinCount, 4);
    assert.equal(battle.app.combatData.reviveCoinUseCount, 1);
    assert.equal(battle.app.combatData.reviveCount, 2);
    assert.equal(battle.calls.ads, 2);
    assert.equal(battle.calls.revived, 3);
    assert.equal(battle.calls.saves, 3);
});

test('无尽续局已用复活币时转广告，取消广告不计次，额度耗尽不再请求广告', async () => {
    /** 续局已使用一次复活币与一次广告。 */
    const battle = reviveWindow(5, 1, false, true, 1);
    battle.window.refreshReviveButtonState();
    assert.equal(battle.window.views.reviveText.getChildByName('icon').active, false);
    await battle.window.reviveHero();
    assert.equal(battle.app.combatData.reviveCount, 1);
    assert.equal(battle.calls.saves, 0);
    assert.equal(battle.user.reviveCoinCount, 5);
    battle.app.combatData.reviveCount = 2;
    battle.window.refreshReviveButtonState();
    await battle.window.reviveHero();
    assert.equal(battle.window.views.btn_2.active, false);
    assert.equal(battle.calls.ads, 1);
});

/** 精英与 Boss 展示使用正式血条脚本，提供最小场景边界 */
function unitDisplay() {
    /** 出池和回收记录 */
    const calls = {spawns: [], recycled: []};
    /** 实际生命属性的最小替身 */
    class BattleAttributeStats { get currentHp() { return this._currentHealth; } get maxHealth() { return this._baseMaxHealth; } }
    /** 真实脚本共用的应用入口 */
    const app = {combatData: {worldRoot: {uiRoot: {}}, commonBattleHUD: {refreshBossHp() {}}}, objectPoolManager: {
        async spawnAndInit(key, data) {
            calls.spawns.push({key, data});
            return {};
        },
        getCachedScript() {return {refreshHp() {}, recycleSelf() {calls.recycled.push('stale');}};},
        recycle(key) {calls.recycled.push(key);},
    }};
    /** 正式单位血条拥有方 */
    const {UnitStats} = load('assets/script/game/entity/unit/unitStats.ts', app, {cc,
        '../../../model/balanceProgression': require('./phase0TestHelpers.cjs').load('assets/script/model/balanceProgression.ts'),
        './enemySkillConfig': load('assets/script/game/entity/unit/enemySkillConfig.ts', app, {}),
        '../../../appEventType': {AppEventType: {}}, '../../battle/common/dropItem': {},
        '../../battle/systems/battleSkillSystem/bossSkill/baseEnemySkill': {}, '../../battle/ui/showNumber': {},
        '../common/battleAttributeStats': {BattleAttributeStats}});
    /** 已初始化的单位数值 */
    const stats = new UnitStats();
    stats._baseMaxHealth = 100;
    stats._currentHealth = 100;
    stats._hpPosNode = {getWorldPosition(position) {position.x = 25;}};
    stats.unitController = {unitType: 'enemy', unitData: {}};
    return {stats, app, calls};
}

test('普通怪物受击不触发血条创建流程', () => {
    /** 正式普通怪物数值实例 */
    const battle = unitDisplay();
    battle.stats.showHpUi = () => {throw new Error('普通怪物不应创建血条');};
    battle.stats.onCurrentHealthChanged();
    assert.equal(battle.calls.spawns.length, 0);
});
test('精英与 Boss 满血时可分别创建血条与独立标识', async () => {
    /** 两种特殊怪物依次执行正式创建入口 */
    for (const [type, pool] of [['elites', 'enemyHpBar'], ['boss', 'marking']]) {
        /** 本次怪物生命周期 */
        const battle = unitDisplay();
        battle.stats.unitController.unitType = type;
        await battle.stats.showHpUi();
        assert.equal(battle.calls.spawns[0].key, pool);
        assert.equal(battle.calls.spawns[0].data.curHp, 100);
        assert.notEqual(battle.stats.hpUiNode, null);
    }
});

test('友军召唤物满血初始化即创建头顶HP，生命变化刷新，中立士兵不显示', async () => {
    /** 正式属性初始化只隔离基础数值读取，保留血条创建与生命周期 */
    const battle = unitDisplay();
    battle.stats.unitController.campId = 1;
    battle.stats.unitController.unitData.brainTypeOverride = 'summon';
    battle.stats.readBaseMultiplier = () => 1;
    battle.stats.readUnitNumber = name => name === 'health' ? 100 : 1;
    battle.stats.readUnitOptionalNumber = () => 0;
    battle.stats._resetBattleAttributeState = () => {};
    battle.stats.initUnitAttribute();
    await Promise.resolve();
    assert.equal(battle.calls.spawns.length, 1);
    assert.equal(battle.calls.spawns[0].key, 'enemyHpBar');
    assert.equal(battle.calls.spawns[0].data.isPlayerSummon, true);
    assert.equal(battle.calls.spawns[0].data.target, battle.stats._hpPosNode);
    assert.equal(battle.calls.spawns[0].data.curHp, 100);
    /** 受伤和回血通过原有属性通知刷新，不增加逐帧数值更新 */
    const values = [];
    battle.stats.hpUiNode.script.refreshHp = (hp, maxHp) => values.push([hp, maxHp]);
    battle.stats._currentHealth = 45;
    battle.stats.onCurrentHealthChanged();
    battle.stats._currentHealth = 60;
    battle.stats.onCurrentHealthChanged();
    assert.deepEqual(values, [[45, 100], [60, 100]]);
    battle.stats.recycleHpUi();
    battle.stats.unitController.campId = 3;
    battle.stats.unitController.unitData.brainTypeOverride = 'neutral';
    await battle.stats.showHpUi();
    assert.equal(battle.calls.spawns.length, 1);
});

test('召唤物只刷新绿色血条进度，回池再用于精英时恢复红色', () => {
    /** 仅提供血条固定节点，不提供数值标签或动态节点创建能力 */
    const battle = unitDisplay();
    class Color { constructor(r, g, b, a) { Object.assign(this, { r, g, b, a }); } }
    const { EnemyHpBar } = load('assets/script/game/battle/ui/enemyHpBar.ts', battle.app,
        { cc: { ...cc, Color }, '../../../framework/base/baseWindow': { BaseWindow } });
    const bar = new EnemyHpBar();
    const fill = {};
    bar.node = { layer: 1, setWorldPosition() {} };
    bar.views.hpFill = { getComponent: () => fill };
    bar.views.marking = {};
    const data = { target: battle.stats._hpPosNode, ownerStats: battle.stats, maxHp: 300, curHp: 250,
        isBoss: false, showMarking: false, isPlayerSummon: true };
    bar.initUI(data);
    assert.equal(fill.fillRange, 250 / 300);
    assert.equal(fill.color.g, 210);
    bar.refreshHp(120, 300);
    assert.equal(fill.fillRange, 0.4);
    bar.refreshHp(350, 300);
    assert.equal(fill.fillRange, 1);
    bar.recycleSelf();
    bar.initUI({ ...data, isPlayerSummon: false, showMarking: true });
    assert.equal(fill.color.r, 255);
    assert.equal(fill.color.g, 0);
    bar.initUI(data);
    assert.equal(fill.color.g, 210);
});
test('异步创建期间怪物被回收时，旧血条不会附着到新生命周期', async () => {
    /** 正在创建精英血条的单位 */
    const battle = unitDisplay();
    battle.stats.unitController.unitType = 'elites';
    /** 原创建请求与跨帧生命周期切换 */
    const pending = battle.stats.showHpUi();
    battle.stats.recycleHpUi();
    await pending;
    assert.equal(battle.stats.hpUiNode, null);
    assert.deepEqual(battle.calls.recycled, ['stale']);
});
test('支线精英血条显示标识、按比例更新生命，并归还精英池', () => {
    /** 正式场景服务与血条组件 */
    const battle = unitDisplay();
    const {EnemyHpBar} = load('assets/script/game/battle/ui/enemyHpBar.ts', battle.app, {cc, '../../../framework/base/baseWindow': {BaseWindow}});
    const bar = new EnemyHpBar();
    /** 可观察的填充图像 */
    const fill = {};
    bar.views.hpFill = {getComponent: () => fill};
    bar.views.marking = {active: false};
    bar.node = {setWorldPosition() {}};
    bar.initUI({target: battle.stats._hpPosNode, ownerStats: battle.stats, maxHp: 100, curHp: 60, isBoss: false, showMarking: true});
    assert.equal(fill.fillRange, 0.6);
    assert.equal(bar.views.marking.active, true);
    for (let frame = 0; frame < 300; frame++) bar.lateUpdate();
    assert.equal(battle.calls.recycled.length, 0);
    battle.stats.hpUiNode = {node: bar.node, script: bar};
    bar.recycleSelf();
    assert.equal(battle.stats.hpUiNode, null);
    assert.deepEqual(battle.calls.recycled, ['enemyHpBar']);
});
test('Boss 标识不依赖血条子节点，持续跟随并归还标识池', () => {
    /** 无血条子节点的 Boss 标识预制体 */
    const battle = unitDisplay();
    const {EnemyHpBar} = load('assets/script/game/battle/ui/enemyHpBar.ts', battle.app, {cc, '../../../framework/base/baseWindow': {BaseWindow}});
    const bar = new EnemyHpBar();
    bar.node = {setWorldPosition() {}};
    bar.initUI({target: battle.stats._hpPosNode, ownerStats: battle.stats, maxHp: 100, curHp: 100, isBoss: true});
    bar.refreshHp(20, 100);
    for (let frame = 0; frame < 300; frame++) bar.lateUpdate();
    assert.equal(battle.calls.recycled.length, 0);
    bar.recycleSelf();
    assert.deepEqual(battle.calls.recycled, ['marking']);
});

test('波次精英不显示标识，支线精英显示；血条复用后正确重置显隐', async () => {
    /** 正式单位与血条组件 */
    const battle = unitDisplay();
    const {EnemyHpBar} = load('assets/script/game/battle/ui/enemyHpBar.ts', battle.app, {cc, '../../../framework/base/baseWindow': {BaseWindow}});
    /** 连续复用的精英血条 */
    const bar = new EnemyHpBar();
    bar.views.hpFill = {getComponent: () => ({})};
    bar.views.marking = {active: true};
    bar.node = {setWorldPosition() {}};
    battle.stats.unitController.unitType = 'elites';
    for (const isQuestElite of [false, true, false]) {
        battle.stats.unitController.unitData = isQuestElite ? {battleQuestInstanceId: 7} : {};
        await battle.stats.showHpUi();
        /** 本次正式血条创建参数 */
        const data = battle.calls.spawns.at(-1).data;
        assert.equal(data.showMarking, isQuestElite);
        bar.initUI(data);
        assert.equal(bar.views.marking.active, isQuestElite);
        battle.stats.recycleHpUi();
    }
});

