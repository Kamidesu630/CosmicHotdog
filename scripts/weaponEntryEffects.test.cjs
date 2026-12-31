'use strict';
/** 正式方法、配置与战斗环境的回归入口。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { createBattle, close } = require('./phase1CharacterAttribute.test.cjs');
const { readConfig, load } = require('./phase0TestHelpers.cjs');
/** 当前技能源码目录。 */
const directory = 'assets/script/game/battle/systems/battleSkillSystem/skill/';

/** 仅提供技能几何所需的引擎向量操作。 */
class Vec3 {
    constructor(x = 0, y = 0, z = 0) { Object.assign(this, { x, y, z }); }
    set(x, y, z) { Object.assign(this, typeof x === 'object' ? x : { x, y, z }); return this; }
    lengthSqr() { return this.x ** 2 + this.y ** 2 + this.z ** 2; }
    static subtract(out, left, right) { return out.set(left.x - right.x, left.y - right.y, left.z - right.z); }
}

/** 从当前正式源码提取指定方法，不复制业务实现。 */
function currentMethods(file, names, dependencies = {}) {
    /** 当前语法树及待执行方法。 */
    const ast = ts.createSourceFile(file, fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8'), ts.ScriptTarget.Latest, true);
    const methods = [];
    function visit(node) {
        if (ts.isMethodDeclaration(node) && names.includes(node.name.getText(ast))) methods.push(node.getText(ast));
        ts.forEachChild(node, visit);
    }
    visit(ast);
    assert.equal(methods.length, names.length, file);
    /** 正式方法的可执行转译。 */
    const compiled = ts.transpileModule(`class CurrentMethods { ${methods.join('\n')} }`, {
        compilerOptions: { target: ts.ScriptTarget.ES2020 },
    }).outputText;
    return new Function(...Object.keys(dependencies), compiled + '\nreturn CurrentMethods;')(...Object.values(dependencies));
}

/** 正式等级取值规则。 */
const Base = currentMethods(directory + 'baseSkillConfig.ts', ['readLevelNumberConfigValue']);

/** 由实际表建立技能继承与数值配置。 */
function skillConfig(id, level = 1) {
    /** 对应的技能表行。 */
    const row = Object.values(readConfig(readConfig('skillData')[id].table)).find(row => row.skillId === id && row.level === level);
    return { ...row, castMode: 'auto', affectedAttrIdList: row.attrId,
        affectedAttrKeyList: [], affectedEntryIdList: row.entryIdList,
        rangeCoefficient: 1, durationCoefficient: 1, minCooldownSeconds: 0.2 };
}

/** 依照正式字段映射初始化测试宿主，不替换效果公式。 */
function configure(host, config) {
    for (const [key, value] of Object.entries(config)) {
        /** 伤害和冷却在运行时使用的对应字段名。 */
        const field = key === 'damage' ? 'DamageByLevel' : key === 'cooldown' ? 'CooldownByLevel' : key[0].toUpperCase() + key.slice(1);
        host['config' + field] = value;
    }
    host.readLevelNumberConfigValue = Base.prototype.readLevelNumberConfigValue;
    host.buildAttributeSkillConfig = () => config;
    host.getAttributeStats = stats => stats;
    return host;
}

test('全部普通武器具有五行完整配置，数值数组只保存当前等级', () => {
    /** 逐个核对普通武器，属性与词条编号列表保留列表语义。 */
    for (let id = 1001; id <= 1011; id++) {
        /** 普通技能的五个实际等级。 */
        const rows = Object.values(readConfig(readConfig('skillData')[id].table)).filter(row => row.skillId === id);
        assert.deepEqual(rows.map(row => row.level), [1, 2, 3, 4, 5]);
        for (const row of rows) {
            for (const [field, value] of Object.entries(row)) {
                if (Array.isArray(value) && !['attrId', 'entryIdList'].includes(field)) {
                    assert.equal(value.length, 1, `当前等级应只有一个数值: ${id}/${row.level}/${field}`);
                }
            }
            assert.ok(row.damage[0] > 0);
            assert.ok(row.cooldown[0] >= 0);
        }
    }
});

test('所有普通与进化技能的完整组件接受当前配置，字段类型与实际运行时一致', () => {
    /** 组件声明加载只替换引擎对象，配置应用使用完整正式继承链。 */
    const cache = new Map();
    const root = path.resolve(__dirname, '..');
    const engine = { _decorator: { ccclass: () => constructor => constructor }, Vec3, Node: class {} };
    function loadSkill(relative) {
        if (cache.has(relative)) return cache.get(relative);
        /** 当前完整组件源码。 */
        const compiled = ts.transpileModule(fs.readFileSync(path.join(root, relative), 'utf8'), {
            compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, experimentalDecorators: true },
        }).outputText;
        const module = { exports: {} };
        new Function('require', 'module', 'exports', compiled)(name => {
            if (name === 'cc') return engine;
            if (name.endsWith('/baseWindow')) return { BaseWindow: class { constructor() { this.views = {}; } } };
            if (name.endsWith('/app')) return { default: {} };
            if (['./baseSkillConfig', './baseAutoSkillConfig', './baseWeaponSkillConfig'].includes(name)) {
                return loadSkill(directory + name.slice(2) + '.ts');
            }
            return {};
        }, module, module.exports);
        cache.set(relative, module.exports);
        return module.exports;
    }
    /** 同类进化脚本保留原标量字段，不受普通技能等级数组影响。 */
    for (const [name, className, ids] of [
        ['rocketStorm', 'RocketStorm', [1001]], ['chainLightning', 'ChainLightning', [1002]],
        ['trainCharge', 'TrainCharge', [1003]], ['orbitSword', 'OrbitSword', [1005, 10005]],
        ['runeStrike', 'RuneStrike', [1006]], ['fireBow', 'FireBow', [1007]],
        ['iceArmor', 'IceArmor', [1008, 10008]], ['boomerang', 'Boomerang', [1009, 10009]],
        ['orbitalCannon', 'OrbitalCannon', [1010, 10010]], ['shotgunPierce', 'ShotgunPierce', [1011]],
    ]) {
        for (const id of ids) {
          for (let level = 1; level <= (id >= 1001 && id <= 1011 ? 5 : 1); level++) {
            /** 真实组件及归一化运行配置。 */
            const instance = new (loadSkill(directory + name + '.ts')[className])();
            const config = skillConfig(id, level);
            instance.initializeSkillConfig(id);
            instance.applyRuntimeConfig({ ...config, damageByLevel: config.damage, cooldownByLevel: config.cooldown });
          }
        }
    }
});

test('红轿五级实际生成两辆，三级后使用加长的真实碰撞距离', async () => {
    /** 实际施放方法与表现边界记录。 */
    const battle = createBattle();
    battle.hero.initHeroAttribute();
    const Methods = currentMethods(directory + 'trainCharge.ts', ['castWeaponSkill', 'buildHitLength', 'buildHitWidth'], { app: battle.app, Vec3 });
    const config = skillConfig(1003, 5);
    const host = configure(new Methods(), config);
    const spawned = [];
    Object.assign(host, { ensureProjectilePoolRegistered: async () => {},
        buildProjectileResult: () => ({ spawnWorldPosition: new Vec3(), landingWorldPosition: new Vec3(), direction: new Vec3(1, 0) }),
        buildProjectileVisualScale: () => 1, buildEffectList: () => [], buildEffectContext: () => ({}),
        spawnFallEffect: async (_id, _position, _scale, callback) => callback(),
        spawnTrainProjectile: (...args) => spawned.push(args) });
    await host.castWeaponSkill({ skillId: 1003, skillLevel: 5, casterNode: battle.hero.node }, { targetNode: null });
    assert.equal(spawned.length, 2);
    assert.equal(spawned[0][3], config.hitLength[0]);
    assert.ok(spawned[0][3] > skillConfig(1003).hitLength[0]);
});

test('普通符箓四级末发、五级末两发扩散，默认不穿透，开启穿透后仍无爆炸范围', async () => {
    /** 真实发射与弹丸参数构建方法。 */
    const battle = createBattle();
    battle.hero.initHeroAttribute();
    const Methods = currentMethods(directory + 'runeStrike.ts', ['castSingleCycle', 'castScatter', 'spawnRuneStrikeBullet', 'buildProjectilePoolKey'], { app: battle.app, Vec3 });
    const config = skillConfig(1006);
    const host = configure(new Methods(), config);
    const bullets = [];
    battle.app.combatData.worldRoot = { bulletRoot: {} };
    battle.app.audioMgr = { playHero1AttackCastClip() {} };
    battle.app.objectPoolManager = { spawnAndInit: async () => ({ setWorldPosition() {}, active: true }) };
    Object.assign(host, { _lockedDirection: new Vec3(1, 0), _lockedImpactWorldPosition: new Vec3(), _casterWorldPosition: new Vec3(),
        buildProjectileCount: value => value, buildWaveCount: (_source, _stats, value) => value,
        buildProjectileInterval: value => value, buildWaveInterval: value => value, waitForSeconds: async () => true,
        buildEffectList: source => [battle.hero.buildSkillDamageEffect(source.skillRuntimeConfig, source.skillRuntimeConfig.damage[0])],
        buildLockedTargetData: () => null, buildHitEffectPoolKey: () => 'hit',
        readCasterWorldPosition: (_source, out) => out.set(0, 0, 0), buildProjectileHitRadius: value => value,
        readDamageRangeScale: effects => effects[0].skillDamageSnapshot.rangeScale,
        buildProjectileFlySpeed: () => config.projectileFlySpeed, buildProjectileFlyDistance: value => value,
        buildProjectileVisualScale: () => 1, getBulletScript: () => {
            /** 池中弹丸保留本次实际写入的数据供断言。 */
            const bullet = { setTargetData() {}, initBullet(direction) { this.direction = new Vec3().set(direction); } };
            bullets.push(bullet); return bullet;
        } });
    /** 按实际发射顺序校验主弹与两侧扩散弹的角度。 */
    const expectedAngles = [
        [0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0, 0],
        [0, 0, 0, 0, 0, -15, 15],
        [0, 0, 0, 0, -45, -15, 15, 45, 0, -45, -15, 15, 45],
    ];
    /** 前五轮使用正式配置，最后一轮显式开启穿透，保留独立分支覆盖。 */
    const cases = expectedAngles.map((_, index) => skillConfig(1006, index + 1));
    for (const current of cases) assert.equal(current.piercing, false);
    cases.push({ ...cases[4], piercing: true });
    for (const current of cases) {
        /** 本轮技能等级。 */
        const level = current.level;
        configure(host, current);
        bullets.length = 0;
        await host.castSingleCycle({ skillId: 1006, skillLevel: level, casterNode: battle.hero.node, skillRuntimeConfig: current });
        assert.deepEqual(bullets.map(bullet => Math.round(Math.atan2(bullet.direction.y, bullet.direction.x) * 180 / Math.PI)), expectedAngles[level - 1]);
        for (const bullet of bullets) {
            assert.equal(bullet.damageRange, 0);
            assert.equal(bullet.poolKey, current.piercing ? 'skill_1006_runeStrike_piercing_bullet' : 'skill_1006_runeStrike_bullet');
            if (current.piercing) {
                assert.equal(bullet.playHitEffectOnTarget, true);
                assert.equal(bullet.playEndHitEffect, false);
            }
        }
    }
});

test('普通辟邪剑各级无击退，进化一级保留击退', () => {
    /** 分别记录伤害与击退，几何查询固定为已命中目标。 */
    let damageCount = 0;
    let knockbackCount = 0;
    const app = { combatData: { battleEffectSystem: { applyEffectList() { damageCount++; } } } };
    const Methods = currentMethods(directory + 'orbitSword.ts', ['tryApplySwordHit'], {
        app, Vec3: { transformMat4(out, position) { out.set(position); } }, ORBIT_SWORD_HIT_CHECK_ANGLE_STEP: 12,
    });
    /** 只替换与等级判定无关的碰撞计算边界。 */
    const host = Object.assign(new Methods(), {
        _rotateSpeed: 360, _swordWorldPosition: new Vec3(), _swordHitEndLocalPosition: new Vec3(),
        _swordHitEndWorldPosition: new Vec3(), updateSwordHitCycle() {},
        findEnemyListInSwordSweepCapsule: () => [{ unitId: 1, node: {} }],
        applySwordKnockback() { knockbackCount++; },
    });
    for (const [advanced, level, expected] of [[false, 1, 0], [false, 2, 0], [false, 3, 0], [false, 4, 0], [false, 5, 0], [true, 1, 1]]) {
        damageCount = 0;
        knockbackCount = 0;
        host.configIsAdvancedWeapon = advanced;
        host.configKnockbackDistance = skillConfig(advanced ? 10005 : 1005, level).knockbackDistance;
        /** 每次施法使用新的命中记录，避免上一等级的去重状态干扰。 */
        const sword = { isSpawned: true, hasPreviousHitSegment: true, rotationDegreeSinceHitCheck: 12,
            swordNode: { getWorldPosition() {}, worldMatrix: {} }, hitUnitIdSet: new Set(),
            previousHitSegmentStartWorldPosition: new Vec3(), previousHitSegmentEndWorldPosition: new Vec3() };
        host.tryApplySwordHit({ skillLevel: level, campId: 1 }, [], {}, [sword], 130, 1 / 60);
        assert.equal(damageCount, 1);
        assert.equal(knockbackCount, expected);
    }
});

test('符箓普通与穿透对象池分别绑定对应组件，重复注册不增加对象池', async () => {
    /** 记录真实注册方法提交的对象池参数。 */
    const registrations = [];
    const app = { objectPoolManager: { async registerConfigByPath(...args) { registrations.push(args); } } };
    const Methods = currentMethods(directory + 'runeStrike.ts', ['ensureSkillBulletPoolRegistered', 'buildProjectilePoolKey', 'buildHitEffectPoolKey'], {
        app, RUNE_STRIKE_PROJECTILE_PATH: 'bullet', RUNE_STRIKE_PROJECTILE_WARM_COUNT: 10,
        RUNE_STRIKE_BUNDLE: 'skill', RUNE_STRIKE_HIT_EFFECT_PATH: 'hit', RUNE_STRIKE_HIT_EFFECT_WARM_COUNT: 10,
    });
    const host = Object.assign(new Methods(), { _registeredBulletKeySet: new Set(), _registeredHitEffectKeySet: new Set() });
    await host.ensureSkillBulletPoolRegistered(1006);
    await host.ensureSkillBulletPoolRegistered(1006);
    assert.equal(registrations.length, 3);
    assert.equal(registrations[0][0], 'skill_1006_runeStrike_bullet');
    assert.equal(registrations[0][5], 'PrimaryBullet');
    assert.equal(registrations[1][0], 'skill_1006_runeStrike_piercing_bullet');
    assert.equal(registrations[1][5], 'PiercingBullet');
});

test('点燃通过实际效果系统按秒结算、同来源刷新、暂停不推进', () => {
    /** 当前英雄与可受击目标。 */
    const { hero, system, app, units, BattleAttributeStats } = createBattle();
    hero.initHeroAttribute();
    app.combatData.commonBattleHUD = null;
    const target = new BattleAttributeStats();
    target.node = { name: '点燃目标', isValid: true };
    target._baseMaxHealth = 1000; target._currentHealth = 1000;
    target.onCurrentHealthChanged = () => {};
    units.set(target.node, { unitId: 2, node: target.node, stats: target });
    /** 锁定为不暴击的本次点燃快照。 */
    const config = skillConfig(1011, 5);
    const effect = hero.buildSkillDamageEffect({ ...config, affectedAttrIdList: [], affectedEntryIdList: [] }, config.burnDamageByLevel[0]);
    const context = { sourceType: 'skill', sourceId: 1011, casterNode: hero.node };
    system.applyDamageOverTime(effect, config.burnTickInterval, config.burnDuration, context, target.node);
    system.applyDamageOverTime(effect, config.burnTickInterval, config.burnDuration, context, target.node);
    assert.equal(system._damageOverTimeList.length, 1);
    app.combatData.battleTimeSystem.deltaSeconds = 1;
    app.commonModel.gameStatus = false; system.update(1); close(target.currentHp, 1000);
    app.commonModel.gameStatus = true;
    for (let second = 0; second < 3; second++) system.update(1);
    close(target.currentHp, 1000 - hero.attack * 0.1 * 3);
    assert.equal(system._damageOverTimeList.length, 0);
});

test('火圈五级的真实施放效果包含减速，并进入控制效果系统', async () => {
    /** 真实火圈构建和实际效果执行器。 */
    const battle = createBattle();
    battle.hero.initHeroAttribute();
    battle.app.combatData.commonBattleHUD = null;
    battle.app.combatData.heroData = { node: battle.hero.node };
    battle.app.combatData.battleStatusVfxSystem = { applyControlStatusVfx() {} };
    const Methods = currentMethods(directory + 'fireBow.ts', ['castSingleCycle', 'buildHitEffectList', 'buildDotEffectList'], { app: battle.app });
    const config = skillConfig(1007, 5);
    const host = configure(new Methods(), config);
    const captured = [];
    Object.assign(host, { buildProjectileCount: value => value, buildWaveCount: (_source, _stats, value) => value,
        buildProjectileInterval: value => value, buildWaveInterval: value => value,
        buildEffectContext: source => ({ sourceType: 'skill', sourceId: source.skillId, casterNode: source.casterNode }),
        buildFinalDotRadius: (_source, _stats, value) => value, buildFinalDotDuration: (_source, _stats, value) => value,
        buildDotTickInterval: value => value, buildDotVisualScale: () => 1,
        buildCurrentShotTargetData: () => null, waitForSeconds: async () => true,
        spawnFireBowBullet: async (...args) => captured.push(args[5]) });
    await host.castSingleCycle({ skillId: 1007, skillLevel: 5, casterNode: battle.hero.node, skillRuntimeConfig: config });
    assert.equal(captured.length, 2);
    /** 火圈伤害之后立即刷新实际敌方目标的减速实例。 */
    const target = new battle.BattleAttributeStats();
    target.node = { name: '火圈目标', isValid: true };
    target._baseMaxHealth = 1000; target._currentHealth = 1000; target._baseSpeed = 100;
    target.onCurrentHealthChanged = () => {};
    battle.units.set(target.node, { unitId: 2, node: target.node, stats: target });
    const originalSpeed = target.speed;
    battle.app.combatData.battleEffectSystem.applyEffectList(captured[0],
        { sourceType: 'skill', sourceId: 1007, casterNode: battle.hero.node }, target.node);
    close(target.speed, originalSpeed * 0.85);
    assert.equal(battle.system._controlEffectList[0].value, 15);
    close(battle.system._controlEffectList[0].remainingDuration, 0.5);
    /** 第二发刷新同一减速，半数抗性只应缩短持续时间。 */
    const controller = new battle.UnitController();
    controller.getDebuffResistance = key => { assert.equal(key, 'slow'); return 50; };
    battle.units.get(target.node).controller = controller;
    battle.system.applyEffectList(captured[1],
        { sourceType: 'skill', sourceId: 1007, casterNode: battle.hero.node }, target.node);
    assert.equal(battle.system._controlEffectList.length, 1);
    close(battle.system._controlEffectList[0].remainingDuration, 0.25);
    close(target.speed, originalSpeed * 0.85);
});

test('炎炎焰五级在实际弹丸上绑定点燃，低等级弹丸没有点燃回调', async () => {
    /** 实际弹丸创建方法与统一持续伤害系统。 */
    const battle = createBattle();
    battle.hero.initHeroAttribute();
    const Methods = currentMethods(directory + 'shotgunPierce.ts', ['spawnPiercingBullet'], { app: battle.app, RADIAN_TO_DEGREE: 180 / Math.PI });
    const config = skillConfig(1011, 5);
    const host = configure(new Methods(), config);
    const bullets = [];
    battle.app.combatData.worldRoot = { bulletRoot: {} };
    battle.app.objectPoolManager = { spawnAndInit: async () => ({ setWorldPosition() {}, active: true }),
        getCachedScript: () => {
            /** 每次出池后的明确初始状态。 */
            const bullet = { onSkillHit: null, setTargetData() {}, initBullet() {} };
            bullets.push(bullet); return bullet;
        } };
    Object.assign(host, { _projectileSpawnWorldPosition: new Vec3(), _casterWorldPosition: new Vec3(), _targetWorldPosition: new Vec3(),
        buildProjectilePoolKey: () => 'fire', buildHitEffectPoolKey: () => 'hit', buildProjectileHitRadius: value => value,
        readDamageRangeScale: () => 1, buildProjectileFlySpeed: () => config.projectileFlySpeed,
        buildProjectileFlyDistance: value => value, buildProjectileVisualScale: () => 1, buildExplosionEffectScale: () => 1 });
    const source = { skillId: 1011, skillLevel: 5, casterNode: battle.hero.node, skillRuntimeConfig: config };
    const context = { sourceType: 'skill', sourceId: 1011, casterNode: battle.hero.node };
    await host.spawnPiercingBullet(source, battle.hero, [], context, null, new Vec3(1, 0), 0);
    assert.equal(typeof bullets[0].onSkillHit, 'function');
    bullets[0].onSkillHit({ node: battle.hero.node });
    assert.equal(battle.system._damageOverTimeList.length, 1);
    assert.equal(battle.system._damageOverTimeList[0].effectList[0].value, 10);
    source.skillLevel = 4;
    configure(host, skillConfig(1011, 4));
    source.skillRuntimeConfig = skillConfig(1011, 4);
    await host.spawnPiercingBullet(source, battle.hero, [], context, null, new Vec3(1, 0), 0);
    assert.equal(bullets[1].onSkillHit, null);
});

test('普通替身符实际储存两层，逐次挡伤且三级起触发消耗爆发', async () => {
    /** 真实补层、激活与伤害拦截方法。 */
    const { hero, app } = createBattle();
    hero.initHeroAttribute();
    const Methods = currentMethods(directory + 'iceArmor.ts', ['castWeaponSkill', 'activateShield', 'tryBlockDamage'], { app });
    const config = skillConfig(1008, 5);
    const host = configure(new Methods(), config);
    let shown = 0;
    let bursts = 0;
    Object.assign(host, { configIsAdvancedWeapon: false, _shieldStacks: 0, _isShieldActive: false, _shieldVersion: 0,
        getCasterRuntime: () => ({ stats: hero }), readBurstRadius: source => source.skillRuntimeConfig.burstRadiusByLevel[0],
        buildBurstDamage: (_stats, current) => hero.buildSkillDamageEffect(current, current.damage[0]),
        showShieldEffect: async () => { shown++; }, releaseShieldEffectNode() {}, applyBurstDamage: () => { bursts++; } });
    const source = { skillId: 1008, skillLevel: 5, casterNode: hero.node, skillRuntimeConfig: config };
    await host.castWeaponSkill(source); await host.castWeaponSkill(source); await host.castWeaponSkill(source);
    assert.equal(host._shieldStacks, 2); assert.equal(shown, 1);
    assert.equal(host.tryBlockDamage(source, 10, null, false), true);
    assert.equal(host._shieldStacks, 1); assert.equal(host._isShieldActive, true);
    assert.equal(host.tryBlockDamage(source, 10, null, false), true);
    assert.equal(host.tryBlockDamage(source, 10, null, false), false);
    assert.equal(host._isShieldActive, false); assert.equal(bursts, 2);
    source.skillLevel = 1;
    source.skillRuntimeConfig = skillConfig(1008);
    configure(host, source.skillRuntimeConfig);
    await host.castWeaponSkill(source);
    host.tryBlockDamage(source, 10, null, false);
    assert.equal(bursts, 2);
});

test('血参按百分比提高自然回血、更漏直接减间隔、桃木剑增伤覆盖攻击伤害', () => {
    /** 实际词条升级入口使用正式效果表。 */
    const { hero, entries } = createBattle();
    hero.initHeroAttribute();
    const options = Object.values(readConfig('optionData'));
    const effects = readConfig('effectData');
    function applyEntry(id, level) {
        /** 当前词条所有等级的实际效果。 */
        const levels = options.filter(row => row.optionId === id).map(row => ({ ...row, entryId: id, effectValue: row.value,
            effectList: [{ effectId: row.effectId, ...effects[row.effectId], value: row.value }] }));
        entries.set(id, { levelMap: new Map(levels.map(row => [row.level, row])) });
        hero.applyEntryLevelByGm(levels[level - 1]);
    }
    close(hero.naturalHpRegen, 10);
    applyEntry(113, 1); close(hero.naturalHpRegen, 13);
    applyEntry(113, 6); close(hero.naturalHpRegen, 30);
    applyEntry(108, 1); close(hero.buildActiveSkillCooldown(10, skillConfig(1001)), 9.6);
    applyEntry(108, 6); close(hero.buildActiveSkillCooldown(10, skillConfig(1001)), 7.6);
    applyEntry(101, 1);
    /** 攻击伤害受到词条增伤。 */
    const effect = hero.buildSkillDamageEffect(skillConfig(1009), 100);
    const { calculateSkillSnapshotDamage } = load('assets/script/game/battle/damage/damageContracts.ts');
    close(calculateSkillSnapshotDamage(effect.skillDamageSnapshot, 100, 0), hero.attack * 1.04);
});
