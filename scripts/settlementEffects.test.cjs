/** 测试断言、执行器及正式源码读取 */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

/** 只提取当前正式方法，隔离 Cocos 编辑器与表现依赖 */
function sourceMethods(file, names, dependencies = {}) {
    /** 当前源码语法树 */
    const ast = ts.createSourceFile(file, fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8'), ts.ScriptTarget.Latest, true);
    /** 待执行的真实方法 */
    const methods = [];
    /** 遍历并提取方法或属性访问器 */
    function visit(node) {
        if ((ts.isMethodDeclaration(node) || ts.isGetAccessorDeclaration(node)) && names.includes(node.name.getText(ast))) methods.push(node.getText(ast));
        ts.forEachChild(node, visit);
    }
    visit(ast);
    assert.equal(methods.length, names.length, '必须使用完整正式方法');
    /** 转译后的测试类 */
    const code = ts.transpileModule(`class Subject { ${methods.join('\n')} }`, {
        compilerOptions: { target: ts.ScriptTarget.ES2020 },
    }).outputText;
    return new Function(...Object.keys(dependencies), `${code}\nreturn Subject;`)(...Object.values(dependencies));
}

/** 倒计时及昼夜分支的受控战斗环境 */
function timerBattle(daytime) {
    /** 事件、音效及清档记录 */
    const events = [];
    /** 当前场上敌人及强化次数 */
    const enemy = { strengthened: 0, fled: 0, enterRampage() { this.strengthened++; }, fleeFromHero() { this.fled++; } };
    /** 测试战斗入口 */
    const app = {
        commonModel: { gameStatus: true },
        combatData: {
            battleMode: 'normal', battleRemainTime: 0.5,
            battleTimeSystem: { elapsedSeconds: 1, deltaSeconds: 0.5 },
            enemySpawnSystems: { spawnMoonriseWolfCluster: () => events.push('wolfCluster') },
            commonBattleHUD: { isMainQuestCompleted: false, completeMainSurvivalQuest() { this.isMainQuestCompleted = true; } },
            unitRegistrySystem: { getUnitsByType: () => [{ controller: enemy }] },
        },
        notification: { emit: event => events.push(event) },
        audioMgr: { stopBgAudio() {}, stopLowHealthClip() {}, playSunriseVictoryClip: () => events.push('sunrise'),
            playEnemyRampageClip: () => events.push('rampage') },
        battleSaveSystem: { clearSave: () => events.push('clearSave') },
    };
    /** 正式倒计时类的关键行为 */
    const Timer = sourceMethods('assets/script/game/battle/ui/battleCommon/timerPanel.ts',
        ['tick', 'startEnemyRampage', 'startSunriseVictory'], {
            app, BattleMode: { NORMAL: 'normal', ENDLESS: 'endless' },
            BattleUnitType: { ENEMY: 'enemy' }, AppEventType: { GAME_VICTORY_EVENT: 'victory' },
        });
    /** 测试面板，仅替换无关 UI */
    const panel = new Timer();
    Object.assign(panel, { _isDaytime: daytime, _recordedBattleElapsedSecond: 1, _sunriseElapsedSecond: 0,
        _hasTriggeredSunriseVictory: false, _moonriseWolfElapsedSecond: 0, _moonriseWolfSpawnIntervalSecond: 10, refreshWarningTimeText() {}, hideWarningCountDown() {}, updateWarningCountDown() {} });
    return { app, panel, enemy, events };
}

test('白天倒计时耗尽仅狂暴一次，继续战斗且不立即失败', () => {
    /** 白天战斗 */
    const battle = timerBattle(true);
    battle.panel.tick();
    battle.panel.tick();
    assert.equal(battle.app.combatData.battleRemainTime, 0);
    assert.equal(battle.app.combatData.isEnemyRampage, true);
    assert.equal(battle.enemy.strengthened, 1);
    assert.equal(battle.app.commonModel.gameStatus, true);
    assert.deepEqual(battle.events, ['rampage', 'wolfCluster']);
});

test('黑夜日出先退散并播放音效，满三秒才且仅结算一次', () => {
    /** 黑夜战斗 */
    const battle = timerBattle(false);
    battle.panel.tick();
    assert.equal(battle.enemy.fled, 1);
    assert.equal(battle.app.combatData.isEnemyRetreating, true);
    assert.deepEqual(battle.events, ['sunrise', 'clearSave']);
    for (let index = 0; index < 5; index++) battle.panel.tick();
    assert.equal(battle.events.includes('victory'), false);
    battle.panel.tick();
    battle.panel.tick();
    assert.equal(battle.events.filter(event => event === 'victory').length, 1);
});

test('日出延迟遵循战斗暂停，暂停期间不推进结算', () => {
    /** 黑夜战斗 */
    const battle = timerBattle(false);
    battle.panel.tick();
    battle.app.commonModel.gameStatus = false;
    for (let index = 0; index < 10; index++) battle.panel.tick();
    assert.equal(battle.panel._sunriseElapsedSecond, 0);
    assert.equal(battle.events.includes('victory'), false);
});

test('无尽模式不进入昼夜超时流程', () => {
    /** 无尽战斗 */
    const battle = timerBattle(true);
    battle.app.combatData.battleMode = 'endless';
    battle.panel.tick();
    assert.equal(battle.app.combatData.isEnemyRampage, undefined);
    assert.deepEqual(battle.events, []);
});

test('狂暴只放大生命攻击护甲，保留生命比例与移动速度', () => {
    /** 当前正式单位属性强化方法 */
    const Stats = sourceMethods('assets/script/game/entity/unit/unitStats.ts', ['applyRampageMultiplier']);
    /** 当前正式生命比例同步方法 */
    const Health = sourceMethods('assets/script/game/entity/common/battleAttributeStats.ts', ['_syncCurrentHealthByMaxHealthRatio']);
    /** 残血单位 */
    const stats = new Stats();
    Object.assign(stats, { _baseMaxHealth: 100, _baseAttack: 12, _baseArmor: 8, _baseSpeed: 50, _currentHealth: 25, _attributeChangeDepth: 0,
        _syncCurrentHealthByMaxHealthRatio: Health.prototype._syncCurrentHealthByMaxHealthRatio });
    Object.defineProperty(stats, 'maxHealth', { get() { return this._baseMaxHealth; } });
    Object.defineProperty(stats, 'currentHp', { set(value) { this._currentHealth = value; } });
    stats.applyRampageMultiplier();
    assert.equal(stats.maxHealth, 1000);
    assert.equal(stats._currentHealth, 250);
    assert.equal(stats._baseAttack, 120);
    assert.equal(stats._baseArmor, 80);
    assert.equal(stats._baseSpeed, 50);
});

test('重复进入狂暴不叠加，存档和召唤继承原系数', async () => {
    /** 当前正式控制器强化方法 */
    const Controller = sourceMethods('assets/script/game/entity/unit/unitController.ts', ['enterRampage', 'originalBaseMultiplier']);
    /** 强化与特效请求次数 */
    let applications = 0;
    let effects = 0;
    /** 初始系数为三的敌人 */
    const controller = new Controller();
    Object.assign(controller, { _isRampaging: false, baseMultiplier: 3, unitType: 'boss',
        unitStats: { isDead: false, applyRampageMultiplier() { applications++; } },
        async showRampageEffect() { effects++; } });
    controller.enterRampage();
    controller.enterRampage();
    assert.equal(controller.baseMultiplier, 30);
    assert.equal(controller.originalBaseMultiplier, 3);
    assert.equal(applications, 1);
    assert.equal(effects, 1);
});

test('狂暴死亡后复活币与广告入口均不能触发', async () => {
    /** 模拟仍持有复活币的狂暴失败状态 */
    const app = { combatData: { isEnemyRampage: true }, userModel: { reviveCoinCount: 10 } };
    /** 正式复活入口，后续依赖不提供以验证被业务条件截断 */
    const Window = sourceMethods('assets/script/game/window/overWindow.ts', ['reviveHero'], { app });
    await new Window().reviveHero();
});

test('普通怪不强化，精英和首领各自只强化一次且不改变移速', () => {
    /** 当前正式狂暴入口 */
    const Controller = sourceMethods('assets/script/game/entity/unit/unitController.ts', ['enterRampage']);
    for (const unitType of ['enemy', 'neutral', 'elites', 'boss']) {
        /** 当前类型的测试单位 */
        const controller = new Controller();
        /** 属性强化次数 */
        let applications = 0;
        /** 特效请求次数 */
        let effects = 0;
        Object.assign(controller, { unitType, baseMultiplier: 2, _isRampaging: false,
            unitStats: { isDead: false, speed: 150, applyRampageMultiplier() { applications++; } },
            async showRampageEffect() { effects++; } });
        controller.enterRampage();
        controller.enterRampage();
        /** 仅首领和精英使用十倍狂暴 */
        const powered = unitType === 'elites' || unitType === 'boss';
        assert.equal(controller.baseMultiplier, powered ? 20 : 2);
        assert.equal(applications, powered ? 1 : 0);
        assert.equal(effects, powered ? 1 : 0);
        assert.equal(controller.unitStats.speed, 150);
    }
});

test('月升狼出生移速为当前玩家的1.35倍，不叠加普通狼移速规则或十倍狂暴', () => {
    /** 本次出生时玩家移速 */
    const app = { gameRulesConfig: require('./phase0TestHelpers.cjs').readConfig('gameRules')[1],
        combatData: { heroData: { stats: { speed: 240, baseSpeed: 100 } } } };
    /** 当前正式生成数据构造及狂暴入口 */
    const Controller = sourceMethods('assets/script/game/entity/unit/unitController.ts', ['buildSpawnData', 'enterRampage'], {
        app, resolveWolfSpeed: () => 180,
    });
    /** 不参与首领精英狂暴的追加狼 */
    const controller = new Controller();
    Object.assign(controller, { unitType: 'enemy', baseMultiplier: 30 });
    /** 追加狼的明确生成标记 */
    const wolfData = { behaviorType: 'wolf', runtimeCampId: 2, unitType: 'enemy', speed: 165, isMoonriseWolf: true };
    assert.equal(controller.buildSpawnData(wolfData).speed, 324);
    app.combatData.heroData.stats.speed = 320;
    assert.equal(controller.buildSpawnData(wolfData).speed, 432);
    assert.equal(controller.buildSpawnData({ ...wolfData, isMoonriseWolf: false }).speed, 180);
    controller.enterRampage();
    assert.equal(controller.baseMultiplier, 30);
});

test('普通狼和飞龙在实际出生时共用追速，玩家后续加速不会改写已出生数据', () => {
    /** 当前正式追速函数与可变的玩家移速。 */
    const { resolveWolfSpeed } = require('./phase0TestHelpers.cjs').load('assets/script/game/battle/systems/spawn/monsterEcology.ts');
    const app = { gameRulesConfig: require('./phase0TestHelpers.cjs').readConfig('gameRules')[1],
        combatData: { heroData: { stats: { speed: 150, baseSpeed: 150 } } } };
    const Controller = sourceMethods('assets/script/game/entity/unit/unitController.ts', ['buildSpawnData'], { app, resolveWolfSpeed });
    for (const data of [{ behaviorType: 'wolf', speed: 165 }, { behaviorType: 'normal', flying: true, speed: 175 }]) {
        /** 同一单位重复请求仍按出生时玩家属性独立生成。 */
        const request = { ...data, runtimeCampId: 2, unitType: 'enemy' };
        const controller = new Controller();
        app.combatData.heroData.stats.speed = 150;
        const first = controller.buildSpawnData(request);
        assert.equal(first.speed, 187.5);
        app.combatData.heroData.stats.speed = 200;
        assert.equal(controller.buildSpawnData(request).speed, 250);
        app.combatData.heroData.stats.speed = 500;
        assert.equal(controller.buildSpawnData(request).speed, 300);
        assert.equal(first.speed, 187.5);
        assert.equal(request.speed, data.speed);
    }
});

test('月升集群可分批追加，每批分帧生成30只十倍狼并独立警告，遵守常规人口上限', async () => {
    /** 实际交给生成入口的数据 */
    const spawned = [];
    /** 集群警告次数 */
    let warnings = 0;
    /** 模拟场上人数是否已经达到上限 */
    let populationLimitReached = false;
    /** 使用系数三的地图验证最终系数为三十 */
    const app = { combatData: { mapId: 1, commonBattleHUD: { showEnemyWaveWarning(isBoss) {
        assert.equal(isBoss, false);
        warnings++;
    } } }, dataConfig: { getTable: () => ({ 1: { globalMultiplier: 3 } }) } };
    /** 从入队到逐只生成、警告及完成判定均执行正式方法 */
    const Spawner = sourceMethods('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', [
        'spawnMoonriseWolfCluster', 'buildActiveWaveState', 'processSingleWave', 'showClusterWaveArrival',
        'buildNextSpawnTime', 'isWaveFinished',
    ], { app });
    /** 受控出生坐标 */
    const position = { x: 700, y: 0, z: 0 };
    /** 集群生成器及无关场景依赖 */
    const spawner = new Spawner();
    Object.assign(spawner, { elapsedBattleTime: 600,
        activeWaveStateList: [], _bossSpawnCountMap: new Map(), _unitAllData: { 101: { unitType: 'enemy' } },
        isFinished: true, nextWaveIndex: 12, _isEnemyTargetRangeActive: false,
        buildClusterWaveSpawnAreas(count) { assert.equal(count, 1); return [{}]; },
        findClusterWaveSpawnWorldPosition() { return position; },
        hasReachedEnemyMaxCount() { return populationLimitReached; },
        async waitUntilGameResumed() {}, async tryBlockByBossWave() {},
        async spawnEnemy(enemyId, spawnPosition, multiplier, hatred, sourceData) {
            spawned.push({ enemyId, spawnPosition, multiplier, hatred, sourceData });
            return {};
        } });
    spawner.spawnMoonriseWolfCluster();
    assert.equal(spawner.activeWaveStateList.length, 1);
    assert.equal(spawner.isFinished, false);
    assert.equal(spawner.nextWaveIndex, 12);
    /** 实际入队的追加集群 */
    const wave = spawner.activeWaveStateList[0];
    populationLimitReached = true;
    assert.equal(await spawner.processSingleWave(wave), false);
    assert.equal(spawned.length, 0);
    populationLimitReached = false;
    for (let index = 0; index < 30; index++) {
        assert.equal(await spawner.processSingleWave(wave), true);
        assert.equal(spawned.length, index + 1);
    }
    assert.equal(await spawner.processSingleWave(wave), false);
    assert.equal(spawner.isWaveFinished(wave), true);
    assert.equal(warnings, 1);
    assert.equal(spawned.length, 30);
    spawner.elapsedBattleTime += 10;
    spawner.spawnMoonriseWolfCluster();
    assert.equal(spawner.activeWaveStateList.length, 2);
    for (let index = 0; index < 30; index++) {
        assert.equal(await spawner.processSingleWave(spawner.activeWaveStateList[1]), true);
    }
    assert.equal(spawned.length, 60);
    assert.equal(warnings, 2);
    assert.equal(spawner.nextWaveIndex, 12);
    assert.ok(spawned.every(row => row.enemyId === 101 && row.multiplier === 30 && row.sourceData.isMoonriseWolf));
});

test('狂暴阶段新生狼拥有强化特效但不重复乘十，普通怪不带强化特效', () => {
    /** 已进入月升阶段的战斗 */
    const app = { combatData: { isEnemyRampage: true } };
    /** 正式单位出生与狂暴入口 */
    const Controller = sourceMethods('assets/script/game/entity/unit/unitController.ts',
        ['addListener', 'enterRampage', 'originalBaseMultiplier'], { app, UnitStatus: { IDLE: 'idle' } });
    for (const variant of [{ unitType: 'enemy', isMoonriseWolf: false }, { unitType: 'enemy', isMoonriseWolf: true },
        { unitType: 'boss', isMoonriseWolf: false }, { unitType: 'elites', isMoonriseWolf: false }]) {
        /** 特效创建次数 */
        let effects = 0;
        /** 数值强化次数 */
        let applications = 0;
        /** 实际单位出生入口 */
        const controller = new Controller();
        Object.assign(controller, { unitType: variant.unitType, respawnCount: 0, node: {},
            buildSpawnData: data => data, readBaseMultiplier: data => data.baseMultiplier,
            readCampId: () => 2, resolveRegisteredUnitType: () => 'enemy', cacheBodyAnchorNode() {},
            setVisualCulled() {}, initializePassiveSkills() {}, resetEnemySkillBehaviorLock() {}, registerUnit() {}, setStatus() {},
            unitStats: { isDead: false, initUI() {}, applyRampageMultiplier() { applications++; } },
            unitAnimation: { initUI() {} }, unitMove: { initUI() {} },
            _resolveUnitBrainComponent: () => ({ initUI() {} }),
            _resolveUnitAttackComponent: () => ({ setupAttackContext() {}, initUI() {} }),
            async showRampageEffect() { effects++; } });
        controller.addListener({ ...variant, baseMultiplier: 30 });
        /** 是否为需要追加十倍属性的首领或精英 */
        const powered = variant.unitType === 'boss' || variant.unitType === 'elites';
        assert.equal(controller.baseMultiplier, powered ? 300 : 30);
        assert.equal(controller.originalBaseMultiplier, 30);
        assert.equal(applications, powered ? 1 : 0);
        assert.equal(effects, powered || variant.isMoonriseWolf ? 1 : 0);
    }
});

test('日落立即生成首批狼群，此后每10秒追加，暂停和退散期间不追加', () => {
    /** 沿用正式倒计时及日落入口 */
    const battle = timerBattle(true);
    battle.panel.tick();
    assert.equal(battle.events.filter(event => event === 'wolfCluster').length, 1);
    for (let index = 0; index < 19; index++) battle.panel.tick();
    assert.equal(battle.events.filter(event => event === 'wolfCluster').length, 1);
    battle.app.commonModel.gameStatus = false;
    for (let index = 0; index < 80; index++) battle.panel.tick();
    assert.equal(battle.events.filter(event => event === 'wolfCluster').length, 1);
    battle.app.commonModel.gameStatus = true;
    battle.panel.tick();
    assert.equal(battle.events.filter(event => event === 'wolfCluster').length, 2);
    for (let index = 0; index < 20; index++) battle.panel.tick();
    assert.equal(battle.events.filter(event => event === 'wolfCluster').length, 3);
    battle.app.combatData.isEnemyRetreating = true;
    for (let index = 0; index < 80; index++) battle.panel.tick();
    assert.equal(battle.events.filter(event => event === 'wolfCluster').length, 3);
});

test('昼夜预警在剩余60秒进入，逐秒刷新且不重复播放入场', () => {
    /** 以正式预警方法验证一分钟边界 */
    const app = { combatData: { battleRemainTime: 61 } };
    /** 独立执行正式预警判断，不依赖引擎动画 */
    const Timer = sourceMethods('assets/script/game/battle/ui/battleCommon/timerPanel.ts', ['updateWarningCountDown'], { app });
    /** 警告入场次数及倒计时文本记录 */
    const displayed = [];
    /** 当前一分钟预警面板 */
    const panel = Object.assign(new Timer(), { _warningThresholdSecond: 60, _isWarningArmed: true, _isWarningShowing: false,
        _displayWarningRemainSecond: -1, showWarningCountDown() { this._isWarningShowing = true; displayed.push('show'); },
        refreshWarningTimeText(second) { this._displayWarningRemainSecond = second; displayed.push(second); } });
    panel.updateWarningCountDown();
    assert.deepEqual(displayed, []);
    for (const second of [60, 60, 59.5, 59]) {
        app.combatData.battleRemainTime = second;
        panel.updateWarningCountDown();
    }
    assert.deepEqual(displayed, ['show', 60, 59]);
});

/** 验证昼夜共用预警的暂停、连续复活及一分钟边界 */
function verifyReviveWarning(daytime) {
    /** 当前昼夜战斗及预警已出现时的剩余时间 */
    const battle = timerBattle(daytime);
    battle.app.combatData.battleRemainTime = 45;
    /** 使用正式更新、重置及预警显示方法 */
    const Timer = sourceMethods('assets/script/game/battle/ui/battleCommon/timerPanel.ts',
        ['tick', 'resetWarningDisplayState', 'updateWarningCountDown', 'showWarningCountDown',
            'hideWarningCountDown', 'refreshWarningTimeText', 'formatTimeNumber'], {
            app: battle.app, BattleMode: { NORMAL: 'normal', ENDLESS: 'endless' },
        });
    /** 预警入场音效播放次数 */
    let warningCount = 0;
    battle.app.audioMgr.playWaringClip = () => { warningCount++; };
    /** 预警界面与动画组件 */
    const panel = Object.assign(new Timer(), {
        _isDaytime: daytime,
        _recordedBattleElapsedSecond: 1, _warningThresholdSecond: 60,
        _isWarningArmed: true, _isWarningShowing: true, _isWarningInPlaying: false,
        _displayWarningRemainSecond: 45, _warningRoot: { active: true },
        _warningTimeText: { string: '00:45' }, _warningAnimation: { stop() {}, play() {} },
    });
    for (let reviveIndex = 0; reviveIndex < 2; reviveIndex++) {
        battle.app.commonModel.gameStatus = false;
        panel.tick();
        assert.equal(battle.app.combatData.battleRemainTime, 45 - reviveIndex);

        battle.app.combatData.resetGameOverWarningRequested = true;
        battle.app.commonModel.gameStatus = true;
        panel.tick();
        assert.equal(battle.app.combatData.resetGameOverWarningRequested, false);
        assert.equal(panel._warningRoot.active, true);
        assert.equal(panel._warningTimeText.string, reviveIndex === 0 ? '00:45' : '00:44');
        assert.equal(warningCount, reviveIndex + 1);

        panel.tick();
        assert.equal(battle.app.combatData.battleRemainTime, 44 - reviveIndex);
        assert.equal(panel._warningTimeText.string, reviveIndex === 0 ? '00:44' : '00:43');
        assert.equal(warningCount, reviveIndex + 1);
    }

    // 一分钟前复活不提前显示，进入最后一分钟时正常显示。
    battle.app.combatData.battleRemainTime = 61;
    battle.app.combatData.resetGameOverWarningRequested = true;
    panel.tick();
    assert.equal(panel._warningRoot.active, false);
    assert.equal(warningCount, 2);
    panel.tick();
    assert.equal(panel._warningRoot.active, true);
    assert.equal(panel._warningTimeText.string, '01:00');
    assert.equal(warningCount, 3);
}

test('夜晚预警出现后死亡暂停，连续复活均恢复日出倒计时', () => {
    verifyReviveWarning(false);
});

test('白天预警出现后死亡暂停，连续复活均恢复日落倒计时', () => {
    verifyReviveWarning(true);
});
