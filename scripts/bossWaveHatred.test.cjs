/** 标准测试入口。 */
const test = require('node:test');
/** 行为断言。 */
const assert = require('node:assert/strict');
/** 从正式源码提取方法，替换引擎边界。 */
const { extractClass } = require('./phase0TestHelpers.cjs');
/** 测试战斗模式。 */
const BattleMode = { NORMAL: 0, ENDLESS: 1 };
/** 玩家节点。 */
const heroNode = {};
/** Boss 警告、指示器和战斗表现的触发记录。 */
const bossPresentationEvents = [];
/** 受控战斗上下文。 */
const app = {
    dataConfig: { getTable: () => ({ 2: { daytime: false } }) },
    commonModel: { gameStatus: true },
    combatData: {
        mapId: 2,
        heroData: { node: heroNode },
        unitRegistrySystem:{getUnitWorldPositionByNode:()=>({})},
        battleMode: BattleMode.NORMAL,
        commonBattleHUD: {
            showEnemyWaveWarning() { bossPresentationEvents.push('warning'); },
            async showBossWaveIndicator() { bossPresentationEvents.push('indicator'); },
            async startBossBattle() { bossPresentationEvents.push('battle'); },
            async startBossBattleByHatred() { bossPresentationEvents.push('awaken'); },
        },
        battleEffectSystem: { isUnitHardControlled: () => false },
    },
    battleSaveSystem: { saveCurrentBattle() {} },
    audioMgr: { playEnemyHurtClip() {}, playEnemyCriticalHitClip() {} },
};
/** 波次解析的正式方法。 */
const WaveData = extractClass('assets/script/game/battle/systems/spawn/enemySpawnData.ts', [
    'buildWaveRuntime', 'parseRequiredIntegerArray', 'parseRequiredNumber', 'assertSameArrayLength',
], { BattleMode });
/** 波次调度的正式方法。 */
const SpawnSystem = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', [
    'activateReadyWaveList', 'tryBlockByBossWave', 'spawnEnemy', 'spawnBossByGm',
    'triggerFirstStageSkeletonQuest',
], { buildClusterWaveEntries: require('./phase0TestHelpers.cjs').load('assets/script/game/battle/systems/spawn/monsterEcology.ts').buildClusterWaveEntries, app, BattleMode });
/** Boss 状态常量。 */
const UnitStatus = { DIE: 'die', IDLE: 'idle', CHASE: 'chase', ATTACK: 'attack' };
/** 可控随机数，保留其他正式数学运算。 */
const skillMath = Object.create(Math);
skillMath.random = () => 0.5;
/** Boss 与精英共用的初始化、决策与施法方法。 */
const EnemyBrain = extractClass('assets/script/game/entity/unit/enemyBrain.ts', [
    'addListener','processFrameTask','castSkill','onRecycle',
], {app,UnitStatus,BaseEnemySkill:class{},Vec3:{squaredDistance:()=>10000},Math:skillMath});
/** 精英仅提供策略，基础流程来自正式普通脑。 */
const EliteBrain = extractClass('assets/script/game/entity/unit/eliteBrain.ts', [
    'addListener','tryCastReadySkill','updateDecisionTimers','onSkillFinished','usesEliteCombatRules',
    'unregisterFromCurrentAiScheduler', 'selectReadySkill',
], {app,Vec3:{squaredDistance:()=>10000},Math:skillMath});
Object.setPrototypeOf(EliteBrain.prototype,EnemyBrain.prototype);
EliteBrain.prototype.registerToCurrentAiScheduler=function(){this.registrations++;};
/** Boss 仇恨激活及过场控制的正式方法。 */
const BossBrain = extractClass('assets/script/game/entity/unit/bossBrain.ts', [
    'addListener', 'activateHatredByPlayerAttack', 'processFrameTask', 'registerToCurrentAiScheduler', 'processDaytimeWander',
], { app, UnitStatus });
// 恢复正式源码的继承关系，使 super 调用进入真实精英方法。
Object.setPrototypeOf(BossBrain.prototype, EliteBrain.prototype);
/** 单位受击的正式方法；锁血模式只隔离父类扣血。 */
const UnitStats = extractClass('assets/script/game/entity/unit/unitStats.ts', ['takeDamage'], {
    app, ShowNumber: { showDamage() {} },
});
/** 正式控制器桥接，避免数值脚本新增 Boss 模块循环依赖。 */
const UnitController = extractClass('assets/script/game/entity/unit/unitController.ts', [
    'activateBossHatredByPlayerAttack',
], { app, BossBrain });

/** 创建使用正式初始化方法的 Boss，替换资源加载和引擎组件。 */
function createBoss(hatred) {
    /** 本次 Boss。 */
    const boss = new BossBrain();
    Object.assign(boss, {
        unitController: {
            unitData: { hatred }, getCurrentStatus: () => UnitStatus.IDLE,
            unitMove:{setLocalFlowNavigationEnabled(){}},isBusy: () => false, setStatus(status) { boss.lastStatus = status; },
        },
        unitStats: { attackInterval: 1, attackRange: 10, isDead:false },
        node: { activeInHierarchy: true, isValid:true, worldPosition: {}, getComponents:()=>[] },
        _selfWorldPosition:{},
        _skills: [], _runtimeVersion: 0,
        _minSkillCastInterval: 3, _maxSkillCastInterval: 6,
        registrations: 0,
        readUseHeroFallback: () => true, cancelExistingEnemySkillComponents() {},
        initializeSkills:async()=>{},
        refreshAttackTarget() { this._attackTarget = heroNode; },
        shouldChaseCurrentTarget: () => true,
        _getAttackTargetWorldPosition: () => ({}), readTargetWorldPosition:()=>({}),
    });
    boss.addListener();
    return boss;
}

test('hatred 支持显式开关和旧表缺省值，非法类型明确报错', () => {
    /** 基础波次配置。 */
    const row = { startTime: 2, enemyId: [301], count: [1], duration: 0, baseMultiplier: 1, bossWave: true };
    /** 正式解析器。 */
    const data = new WaveData();
    assert.equal(data.buildWaveRuntime('1', row, 1).hatred, true);
    assert.equal(data.buildWaveRuntime('1', { ...row, hatred: true }, 1).hatred, true);
    assert.equal(data.buildWaveRuntime('1', { ...row, hatred: false }, 1).hatred, false);
    assert.throws(() => data.buildWaveRuntime('1', { ...row, hatred: 'false' }, 1), /布尔值/);
});

test('普通模式 Boss 波不阻塞，同时激活到时的后续波；无尽仍阻塞', async () => {
    for (const mode of [BattleMode.NORMAL, BattleMode.ENDLESS]) {
        app.combatData.battleMode = mode;
        /** 到时的 Boss 波和普通波。 */
        const waves = [{ wave: 1, startTime: 2, bossWave: true }, { wave: 2, startTime: 3, bossWave: false }];
        /** 本轮波次调度。 */
        const system = Object.assign(new SpawnSystem(), { currentStageRuntime: {} });
        Object.assign(system, {
            _isBossWaveBlocked: false, _blockingBossNode: null, nextWaveIndex: 0,
            elapsedBattleTime: 4, currentStageRuntime: { waveList: waves }, activeWaveStateList: [],
            buildActiveWaveState: waveRuntime => ({ waveRuntime }),
        });
        system.activateReadyWaveList();
        assert.equal(system.nextWaveIndex, mode === BattleMode.NORMAL ? 2 : 1);
        await system.tryBlockByBossWave(waves[0], {});
        assert.equal(system._isBossWaveBlocked, mode === BattleMode.ENDLESS);
        assert.equal(app.combatData.currentBattleWave, mode === BattleMode.NORMAL ? 2 : 1);
    }
    app.combatData.battleMode = BattleMode.NORMAL;
});

test('波次 hatred 确实传入对象池初始化数据', async () => {
    /** 正式生成入口。 */
    const system = new SpawnSystem();
    /** 捕获本次覆盖数据。 */
    let overrideData;
    system.getEnemyObject = async (_id, _position, _multiplier, data) => {
        overrideData = data;
        return { setWorldPosition() {} };
    };
    app.combatData.sorting2DSystem = { markSiblingOrderDirty() {} };
    await system.spawnEnemy(301, {}, 1, false);
    assert.equal(overrideData.hatred, false);
});

test('未激活 Boss 不注册 AI，其他来源攻击不激活，玩家首次攻击只激活一次', () => {
    bossPresentationEvents.length = 0;
    /** 未激活 Boss。 */
    const boss = createBoss(false);
    assert.equal(boss.registrations, 0);
    assert.equal(boss._skillCastIntervalRemaining, 0);
    boss.activateHatredByPlayerAttack({});
    boss.activateHatredByPlayerAttack(undefined);
    assert.equal(boss.registrations, 0);
    boss.activateHatredByPlayerAttack(heroNode);
    boss.activateHatredByPlayerAttack(heroNode);
    assert.equal(boss.registrations, 1);
    assert.deepEqual(bossPresentationEvents, ['awaken']);
    boss._skillsReady = true;
    boss.processFrameTask(0.5);
    assert.equal(boss._attackTimer, 1.5);
    assert.equal(boss.lastStatus, UnitStatus.CHASE);
});

test('主动 Boss 沿用原流程，复用初始化重新清除仇恨与施法间隔', () => {
    /** 初始主动 Boss。 */
    const boss = createBoss(true);
    assert.equal(boss.registrations, 1);
    boss._skillCastIntervalRemaining = 5;
    boss._isSkillCastPending = true;
    boss.unitController.unitData.hatred = false;
    boss.addListener();
    assert.equal(boss._hasHatred, false);
    assert.equal(boss._skillCastIntervalRemaining, 0);
    assert.equal(boss._isSkillCastPending, false);
    assert.equal(boss.registrations, 1);
    boss.activateHatredByPlayerAttack(heroNode);
    assert.equal(boss.registrations, 2);
});

test('Boss 排除冷却中及超范围技能，施法完成后等待随机间隔且继续追击', async () => {
    /** 共用正式决策方法的 Boss。 */
    const boss = createBoss(true);
    /** 本次技能的实际触发记录。 */
    const casts = [];
    /** 创建具有独立冷却、范围与结果的技能运行时。 */
    const skill = (id, ready, range, completed = true) => ({
        configReactionDuration: 2,
            isCasting: false, configSearchRange: range,
            isSkillReady: () => ready,
            triggerByTargetNode: async (...args) => { casts.push([id, ...args]); return completed; },
    });
    boss._skills = [skill(101, false, 200), skill(107, true, 50), skill(103, true, 200)];
    boss._skillsReady = true;
    boss.resolveEnemySkillTarget = () => heroNode;
    boss.readTargetWorldPosition = () => ({});
    boss.unitController.unitMove = { faceTarget() {}, setLocalFlowNavigationEnabled(){} };
    boss.processFrameTask(0.1);
    await Promise.resolve();
    assert.deepEqual(casts, [[103, heroNode]]);
    assert.equal(boss._skillCastIntervalRemaining, 4.5);
    boss._skills[0] = skill(101, true, 200);
    boss.processFrameTask(4.4);
    assert.equal(casts.length, 1);
    assert.equal(boss.lastStatus, UnitStatus.CHASE);
    boss.processFrameTask(0.2);
    await Promise.resolve();
    assert.equal(casts[1][0], 101);
    assert.equal(boss._skillCastIntervalRemaining, 4.5);
    boss._skills = [skill(103, true, 200, false)];
    boss.processFrameTask(4.5);
    await Promise.resolve();
    // 未完成的施法沿当前规则不追加成功施法间隔。
    assert.equal(boss._skillCastIntervalRemaining, 0);
});

test('精英与 Boss 共用随机选技规则，并覆盖施法间隔的上下界', async () => {
    for (const Brain of [EliteBrain, BossBrain]) {
        /** 共用正式施法方法的单位。 */
        const brain = createBoss(true);
        Object.setPrototypeOf(brain, Brain.prototype);
        /** 本轮实际选中的技能编号。 */
        const chosen = [];
        brain.resolveEnemySkillTarget = () => heroNode;
        brain.unitController.unitMove = { faceTarget() {}, setLocalFlowNavigationEnabled(){} };
        brain.readTargetWorldPosition = () => ({});
        brain._skillsReady = true;
        brain._skills = [101, 103, 104].map(id => ({ configReactionDuration:1,
            isCasting: false, isSkillReady: () => true, configSearchRange: 200,
            triggerByTargetNode: async () => { chosen.push(id); return true; },
        }));
        skillMath.random = () => 0;
        brain.processFrameTask(0.1);
        await Promise.resolve();
        assert.deepEqual(chosen, [104]);
        assert.equal(brain._skillCastIntervalRemaining, 3);
        skillMath.random = () => 0.999999;
        brain.processFrameTask(3);
        await Promise.resolve();
        assert.deepEqual(chosen, [104, 101]);
        assert.ok(brain._skillCastIntervalRemaining > 5.99 && brain._skillCastIntervalRemaining < 6);
    }
    skillMath.random = () => 0.5;
});

test('Boss 过场与阻塞施法期间不启动其他技能，异步完成不能污染回收状态', async () => {
    /** 正式 Boss 决策上下文。 */
    const boss = createBoss(true);
    /** 延迟返回的技能完成回调。 */
    let finishCast;
    /** 技能启动次数。 */
    let casts = 0;
    /** 可阻塞其他技能的异步技能。 */
    const component = {
        isCasting: false, shouldBlockOtherSkillsDuringCasting: true, configSearchRange: 0,
        isSkillReady: () => true,
        triggerByTargetNode: () => { casts++; return new Promise(resolve => { finishCast = resolve; }); },
    };
    boss._skills = [component,component];
    boss._skillsReady = true;
    boss.resolveEnemySkillTarget = () => heroNode;
    boss.unitController.unitMove = { faceTarget() {}, setLocalFlowNavigationEnabled() {} };
    app.combatData.isBattleTransitionPlaying = true;
    boss.processFrameTask(1);
    assert.equal(casts, 0);
    app.combatData.isBattleTransitionPlaying = false;
    component.isCasting = true;
    boss.processFrameTask(1);
    assert.equal(casts, 0);
    component.isCasting = false;
    boss.processFrameTask(1);
    assert.equal(casts, 1);
    component.shouldBlockOtherSkillsDuringCasting = false;
    boss.processFrameTask(10);
    assert.equal(casts, 1);
    boss._registeredBattleFrameScheduler = null;
    boss.onRecycle();
    finishCast(true);
    await Promise.resolve();
    assert.equal(boss._skillCastIntervalRemaining, 0);
});

test('正式受击入口仅用玩家正伤害激活 Boss', () => {
    /** 未激活 Boss。 */
    const boss = createBoss(false);
    /** 隔离扣血和表现后的受击入口。 */
    const stats = new UnitStats();
    /** 受击目标的正式控制器桥接。 */
    const controller = new UnitController();
    controller.unitBrain = boss;
    // 正式单位控制器始终携带单位配置，首领不配置分类抗性。
    controller.unitData = {};
    Object.assign(stats, {
        _meleeDamageMultiplier: 1, _rangedDamageMultiplier: 1,
        unitController: controller, armor: 0, armorConstant: 100,
        getIncomingDamageBonusPercent: () => 0, calculateTakenDamage: damage => damage,
        hitFlashRed() {}, isGmLockHpEnabled: () => true,
    });
    stats.takeDamage(10, {});
    stats.takeDamage(0, heroNode);
    assert.equal(boss.registrations, 0);
    stats.takeDamage(10, heroNode);
    assert.equal(boss.registrations, 1);
});

test('被动 Boss 出生仅显示指示器，主动 Boss 保留警告和血条', async () => {
    for (const hatred of [false, true]) {
        bossPresentationEvents.length = 0;
        /** 本轮 Boss 波表现入口。 */
        const system = Object.assign(new SpawnSystem(), { currentStageRuntime: {} });
        await system.tryBlockByBossWave({ bossWave: true, hatred }, {});
        assert.deepEqual(bossPresentationEvents, hatred ? ['warning', 'indicator', 'battle'] : ['indicator']);
    }
});

test('GM 被动 Boss 出生同样只显示指示器', async () => {
    bossPresentationEvents.length = 0;
    /** GM 追加生成入口。 */
    const system = new SpawnSystem();
    Object.assign(system, {
        isReady: true,
        findNextBossWaveRuntime: () => ({ hatred: false, baseMultiplier: 1, enemySpawnList: [{ enemyId: 301, count: 1 }] }),
        findSpawnWorldPosition: () => ({}), spawnEnemyByInitData: async () => ({}),
    });
    await system.spawnBossByGm();
    assert.deepEqual(bossPresentationEvents, ['indicator']);
});

test('受击激活同步显示固定血条，后续受击刷新且死亡只隐藏对应目标', () => {
    /** 正式 HUD 表现方法。 */
    const Hud = extractClass('assets/script/game/battle/ui/battleCommon/battleCommon.ts', [
        'showEnemyWaveWarning', 'playNextBattleNotice', 'startBossBattleByHatred', 'showBossHp', 'refreshBossHp', 'removeBossHp',
    ], { app });
    /** 实际展示的血量记录。 */
    const displayedHp = [];
    /** 单位血量与生命周期。 */
    const stats = { node: {}, currentHp: 100, maxHealth: 100, isDead: false };
    /** HUD 组件和缓存。 */
    const hud = new Hud();
    Object.assign(hud, {
        _enemyWaveWarningLabel: { string: '' },
        _enemyWaveWarningAnimation: { stop() {}, play() {} },
        views: { waring: { active: false }, topCommonBar: {} },
        _enemyWaveWarningNode:{active:false},_eventNoticeNode:{active:false},_battleNoticeQueue:[],
        _bossHpTarget: null,
        _bossHpBar: {
            show: hp => displayedHp.push(hp), refreshHp: hp => displayedHp.push(hp),
            hide: () => displayedHp.push('隐藏'),
        },
        removeTargetIndicator() {},
    });
    app.audioMgr.playWaringClip = () => {};
    app.audioMgr.playBossBattleAudio = () => {};
    app.objectPoolManager = {};
    hud.startBossBattleByHatred(stats);
    assert.equal(hud._enemyWaveWarningLabel.string, '你惊动了高危目标');
    assert.equal(hud._enemyWaveWarningNode.active, true);
    assert.deepEqual(displayedHp, [100]);
    stats.currentHp = 70;
    hud.refreshBossHp(stats);
    assert.deepEqual(displayedHp, [100, 70]);
    /** 其他未激活目标不改变当前血条。 */
    const otherStats = { node: {}, currentHp: 50, maxHealth: 100, isDead: false };
    hud.refreshBossHp(otherStats);
    hud.removeBossHp(otherStats);
    assert.deepEqual(displayedHp, [100, 70]);
    hud.removeBossHp(stats);
    assert.equal(hud._bossHpTarget, null);
    assert.deepEqual(displayedHp, [100, 70, '隐藏']);
    stats.isDead = true;
    hud.showBossHp(stats);
    assert.deepEqual(displayedHp, [100, 70, '隐藏']);
});
