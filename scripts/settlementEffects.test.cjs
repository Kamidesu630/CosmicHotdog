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

test('月升狼出生移速为当前玩家的0.85倍，不叠加普通狼移速规则或十倍狂暴', () => {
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
    assert.equal(controller.buildSpawnData(wolfData).speed, 204);
    app.combatData.heroData.stats.speed = 320;
    assert.equal(controller.buildSpawnData(wolfData).speed, 272);
    assert.equal(controller.buildSpawnData({ ...wolfData, isMoonriseWolf: false }).speed, 200);
    controller.enterRampage();
    assert.equal(controller.baseMultiplier, 30);
});

test('普通狼按0.75倍出生、飞龙保留下限，玩家后续加速不会改写已出生数据', () => {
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
        assert.equal(first.speed, data.behaviorType === 'wolf' ? 112.5 : 175);
        app.combatData.heroData.stats.speed = 200;
        assert.ok(Math.abs(controller.buildSpawnData(request).speed - (data.behaviorType === 'wolf' ? 150 : 220)) < 1e-9);
        app.combatData.heroData.stats.speed = 500;
        assert.equal(controller.buildSpawnData(request).speed, 300);
        assert.equal(first.speed, data.behaviorType === 'wolf' ? 112.5 : 175);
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
            setVisualCulled() {}, initializePassiveSkills() {}, initializeDebuffResistance() {}, resetEnemySkillBehaviorLock() {}, registerUnit() {}, setStatus() {},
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
