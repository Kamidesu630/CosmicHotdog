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
    commonModel: { gameStatus: true },
    combatData: {
        heroData: { node: heroNode },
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
]);
/** 波次调度的正式方法。 */
const SpawnSystem = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', [
    'activateReadyWaveList', 'tryBlockByBossWave', 'spawnEnemy', 'spawnBossByGm',
], { app, BattleMode });
/** Boss 状态常量。 */
const UnitStatus = { DIE: 'die', IDLE: 'idle', CHASE: 'chase', ATTACK: 'attack' };
/** Boss 初始化和受击激活的正式方法。 */
const BossBrain = extractClass('assets/script/game/entity/unit/bossBrain.ts', [
    'addListener', 'activateHatredByPlayerAttack', 'processFrameTask',
], { app, UnitStatus, Vec3: { distance: () => 100 } });
/** 单位受击的正式方法；锁血模式只隔离父类扣血。 */
const UnitStats = extractClass('assets/script/game/entity/unit/unitStats.ts', ['takeDamage'], {
    app, ShowNumber: { showDamage() {} },
});
/** 正式控制器桥接，避免数值脚本新增 Boss 模块循环依赖。 */
const UnitController = extractClass('assets/script/game/entity/unit/unitController.ts', [
    'activateBossHatredByPlayerAttack',
], { BossBrain });

/** 创建使用正式初始化方法的 Boss，替换资源加载和引擎组件。 */
function createBoss(hatred) {
    /** 本次 Boss。 */
    const boss = new BossBrain();
    Object.assign(boss, {
        unitController: {
            unitData: { hatred }, getCurrentStatus: () => UnitStatus.IDLE,
            isBusy: () => false, setStatus(status) { boss.lastStatus = status; },
        },
        unitStats: { attackInterval: 1, attackRange: 10 },
        node: { activeInHierarchy: true, worldPosition: {} },
        _pendingSkillStepQueue: [], _bossSkillRuntimeMap: new Map(),
        _timelineSkillAnchorSecondsBySkillId: new Map(), _runtimeVersion: 0,
        registrations: 0,
        ensureArenaCenterTeleportOpacity() {}, resetArenaCenterTeleportState() {},
        readUseHeroFallback: () => true, cancelExistingEnemySkillComponents() {},
        initializeBossRuntime() {}, registerHeroDeadListener() {},
        registerToCurrentBattleFrameScheduler() { this.registrations++; },
        activateReadyTimelineStep() {}, hasBlockingCastingBossSkill: () => false,
        refreshAttackTarget() { this._attackTarget = heroNode; },
        shouldChaseCurrentTarget: () => true,
        getAttackTargetWorldPosition: () => ({}),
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
        const system = new SpawnSystem();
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
    assert.equal(boss._timelineElapsedTime, 0);
    boss.activateHatredByPlayerAttack({});
    boss.activateHatredByPlayerAttack(undefined);
    assert.equal(boss.registrations, 0);
    boss.activateHatredByPlayerAttack(heroNode);
    boss.activateHatredByPlayerAttack(heroNode);
    assert.equal(boss.registrations, 1);
    assert.deepEqual(bossPresentationEvents, ['awaken']);
    boss._isBossReady = true;
    boss.processFrameTask(0.5);
    assert.equal(boss._timelineElapsedTime, 0.5);
    assert.equal(boss.lastStatus, UnitStatus.CHASE);
});

test('主动 Boss 沿用原流程，复用初始化重新清除仇恨与时间线', () => {
    /** 初始主动 Boss。 */
    const boss = createBoss(true);
    assert.equal(boss.registrations, 1);
    boss._timelineElapsedTime = 50;
    boss.unitController.unitData.hatred = false;
    boss.addListener();
    assert.equal(boss._hasHatred, false);
    assert.equal(boss._timelineElapsedTime, 0);
    assert.equal(boss.registrations, 1);
    boss.activateHatredByPlayerAttack(heroNode);
    assert.equal(boss.registrations, 2);
});

test('正式受击入口仅用玩家正伤害激活 Boss', () => {
    /** 未激活 Boss。 */
    const boss = createBoss(false);
    /** 隔离扣血和表现后的受击入口。 */
    const stats = new UnitStats();
    /** 受击目标的正式控制器桥接。 */
    const controller = new UnitController();
    controller.unitBrain = boss;
    Object.assign(stats, {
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
        const system = new SpawnSystem();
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

test('受击激活警告文字准确，异步血条完成后更新首次受击血量', async () => {
    /** 正式 HUD 表现方法。 */
    const Hud = extractClass('assets/script/game/battle/ui/battleCommon/battleCommon.ts', [
        'showEnemyWaveWarning', 'startBossBattleByHatred', 'showBossHp',
    ], { app });
    /** 本次待创建血条的异步完成回调。 */
    let finishLoading;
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
        _bossHpBarMap: new Map(), _bossHpLoadingSet: new Set(),
    });
    app.audioMgr.playWaringClip = () => {};
    app.audioMgr.playBossBattleAudio = () => {};
    app.objectPoolManager = {
        spawnAndInit: () => new Promise(resolve => { finishLoading = resolve; }),
        getCachedScript: () => ({ refreshHp: hp => displayedHp.push(hp) }),
    };
    /** 首次攻击触发的异步表现。 */
    const showing = hud.startBossBattleByHatred(stats);
    assert.equal(hud._enemyWaveWarningLabel.string, '你惊动了高危目标');
    assert.equal(hud.views.waring.active, true);
    stats.currentHp = 70;
    finishLoading({});
    await showing;
    assert.deepEqual(displayedHp, [70]);
});
