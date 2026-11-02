'use strict';
/** 真实战斗入口断言。 */
const assert = require('node:assert/strict');
/** 自动化测试入口。 */
const { test } = require('node:test');
/** 正式源码读取。 */
const fs = require('node:fs');
/** 路径解析。 */
const path = require('node:path');
/** 项目锁定的编译器。 */
const ts = require('typescript');
/** 原始配置与无引擎正式模块。 */
const { root, readConfig, load } = require('./phase0TestHelpers.cjs');
/** 完整角色、效果执行器与效果生命周期测试环境。 */
const { createBattle, effect, close } = require('./phase1CharacterAttribute.test.cjs');
/** 正式进攻计算函数。 */
const { calculateSkillSnapshotDamage } = load('assets/script/game/battle/damage/damageContracts.ts');
/** 26技能配置索引，不使用旧伤害迁移系数。 */
const registrations = readConfig('skillData');
/** 当前技能脚本目录。 */
const skillRoot = 'assets/script/game/battle/systems/battleSkillSystem/skill/';

/** 按当前配置构建完整继承开关，明确提供新增中性系数。 */
function config(id, changes = {}, level = 1) {
    /** 当前技能表行。 */
    const row = Object.values(readConfig(registrations[id].table))
        .find(row => row.skillId === Number(id) && row.level === level);
    assert.ok(row, `技能一级配置缺失: skillId=${id}`);
    /** 基础属性编号到实际属性键的配置映射。 */
    const attributes = readConfig('attributeData');
    return { ...row, skillId: Number(id), affectedAttrIdList: row.attrId === undefined ? [] : row.attrId,
        affectedAttrKeyList: row.attrId === undefined ? [] : row.attrId.map(key => attributes[key].statsKey),
        affectedEntryIdList: row.entryIdList === undefined ? [] : row.entryIdList,
        rangeCoefficient: 1, durationCoefficient: 1, minCooldownSeconds: 0.2, ...changes };
}

/** 提取当前正式方法，测试不复制技能公式。 */
function currentMethods(file, names, dependencies = {}) {
    /** 当前正式语法树。 */
    const ast = ts.createSourceFile(file, fs.readFileSync(path.resolve(root, file), 'utf8'), ts.ScriptTarget.Latest, true);
    /** 实际方法文本。 */
    const methods = [];
    function visit(node) {
        if (ts.isMethodDeclaration(node) && names.includes(node.name.getText(ast))) methods.push(node.getText(ast));
        ts.forEachChild(node, visit);
    }
    visit(ast);
    assert.equal(methods.length, names.length, file);
    /** 去除引擎装饰器后保留方法实现。 */
    const compiled = ts.transpileModule(`class CurrentMethods { ${methods.join('\n')} }`, {
        compilerOptions: { target: ts.ScriptTarget.ES2020 },
    }).outputText;
    return new Function(...Object.keys(dependencies), compiled + '\nreturn CurrentMethods;')(...Object.values(dependencies));
}

test('功能百分比跨层加算；范围阈值只处理一次，系数作用于基础值', () => {
    /** 正式角色与效果系统。 */
    const { hero, apply } = createBattle();
    hero.initHeroAttribute();
    apply([effect('addSkillRangePct', 20), effect('addDurationPct', 20)], 'outGameUpgrade', 6);
    apply([effect('addSkillRangePct', 30)], 'entry', 106);
    apply([effect('addDurationPct', 30)], 'entry', 107);
    apply([effect('addSkillRangePct', 40), effect('addDurationPct', 40)], 'skill', 107);
    close(hero.buildSkillRangeValue(100, config(1001, { rangeCoefficient: 2 })), 350);
    close(hero.buildSkillDurationValue(config(1005, { durationCoefficient: 2 }), 10), 38);
    close(hero.buildSkillDurationValue(config(10005), -1), -1);
    close(hero.buildSkillDurationValue(config(1005), 0), 0);
    /** 禁止继承范围的主动技能只保留基础范围倍率。 */
    close(hero.buildSkillRangeValue(100, config(101)), 100);
    /** 仅绑定局内范围词条时，不额外继承局外和临时来源。 */
    close(hero.buildSkillRangeValue(100, config(101, { affectedEntryIdList: [106] })), 130);
});

test('八卦罗盘排除旋转及穿透武器，保留其他来源的范围加成', () => {
    /** 正式角色与词条效果入口 */
    const { hero, apply } = createBattle();
    hero.initHeroAttribute();
    apply([effect('addSkillRangePct', 48)], 'entry', 106);
    /** 被排除的普通及进化武器编号 */
    const excludedSkillIds = [1003, 1005, 10005, 1009, 10009, 1011, 1006, 10006, 1004, 10004];
    for (const skillId of excludedSkillIds) {
        /** 当前武器的全部等级配置 */
        const rows = Object.values(readConfig(registrations[skillId].table)).filter(row => row.skillId === skillId);
        for (const row of rows) {
            close(hero.buildSkillRangeValue(100, config(skillId, {}, row.level)), 100);
        }
    }
    close(hero.buildSkillRangeValue(100, config(1001)), 148);
    apply([effect('addSkillRangePct', 20)], 'outGameUpgrade', 6);
    for (const skillId of excludedSkillIds) {
        close(hero.buildSkillRangeValue(100, config(skillId)), 120);
    }
    close(hero.buildSkillRangeValue(100, config(1001)), 164);
});

test('范围60%边界、负加成、无上限持续及缓存失效', () => {
    /** 正式角色与效果系统。 */
    const { hero, apply } = createBattle();
    hero.initHeroAttribute();
    apply([effect('addSkillRangePct', 60)], 'entry', 106);
    close(hero.buildSkillRangeValue(100, config(1001)), 160);
    apply([effect('addSkillRangePct', 2)], 'skill', 1);
    close(hero.buildSkillRangeValue(100, config(1001)), 161);
    apply([effect('addSkillRangePct', -102)], 'skill', 2);
    close(hero.buildSkillRangeValue(100, config(1001)), 60);
    apply([effect('addDurationPct', 200)], 'entry', 107);
    close(hero.buildSkillDurationValue(config(1005), 10), 30);
    /** 同属性版本重复查询使用同一个聚合对象。 */
    const first = hero._characterAttributes.getSkillModifiers('duration', true, [107]);
    assert.equal(first, hero._characterAttributes.getSkillModifiers('duration', true, [107]));
    apply([effect('addDurationPct', 10)], 'skill', 3);
    assert.notEqual(first, hero._characterAttributes.getSkillModifiers('duration', true, [107]));
});

test('冷却百分比加算、固定减秒、最低值与零冷却豁免', () => {
    /** 正式角色与效果系统。 */
    const { hero, apply } = createBattle();
    hero.initHeroAttribute();
    apply([effect('addCooldownReducePct', 20), effect('addCooldownReduce', 1)], 'outGameUpgrade', 8);
    apply([effect('addCooldownReducePct', 30)], 'entry', 108);
    apply([effect('addCooldownReducePct', 50)], 'skill', 1);
    close(hero.buildActiveSkillCooldown(10, config(1001)), 4);
    close(hero.buildActiveSkillCooldown(0.5, config(1001)), 0.2);
    close(hero.buildActiveSkillCooldown(0, config(10001)), 0);
    /** 倒计时速度独立保留，各层加算。 */
    apply([effect('addSkillCooldownPct', 20)], 'outGameUpgrade', 42);
    apply([effect('addSkillCooldownPct', 30)], 'skill', 42);
    close(hero.skillCooldownPercent, 50);
    apply([effect('addCooldownReducePct', -200)], 'skill', 2);
    assert.throws(() => hero.buildActiveSkillCooldown(10, config(1001)), /-100/);
});

test('攻击仍分层，技能增伤加算，施法快照不受后续属性和等级变化影响', () => {
    /** 正式角色与效果系统。 */
    const { hero, apply, system } = createBattle();
    hero.initHeroAttribute();
    apply([effect('addAttackPct', 20), effect('addSkillDamagePct', 20)], 'outGameUpgrade', 1);
    apply([effect('addAttackPct', 30), effect('addSkillDamagePct', 30)], 'entry', 101);
    close(hero.attack, 187);
    /** 正式施法效果。 */
    const castEffect = hero.buildSkillDamageEffect(config(1001), 150);
    close(calculateSkillSnapshotDamage(castEffect.skillDamageSnapshot, castEffect.value, 0), 420.75);
    assert.ok(Object.isFrozen(castEffect.skillDamageSnapshot));
    apply([effect('addAttackPct', 100), effect('addSkillDamagePct', 100)], 'skill', 1);
    close(calculateSkillSnapshotDamage(castEffect.skillDamageSnapshot, castEffect.value, 0), 420.75);
    /** 实际命中入口，未暴击时只结算一次新公式。 */
    const originalRandom = Math.random;
    Math.random = () => 0.999;
    try {
        close(system.battleEffect.buildDamageResult(castEffect.value,
            { sourceType: 'skill', sourceId: 1001 }, castEffect.skillDamageSnapshot, 0).damage, 420.75);
        assert.throws(() => system.battleEffect.buildDamageResult(100,
            { sourceType: 'skill', sourceId: 1001 }, undefined, 0), /缺少施法快照/);
    } finally { Math.random = originalRandom; }
});

test('目标条件与普通增伤加算，攻击伤害同池放大，暴击独立', () => {
    /** 正式角色与效果系统。 */
    const { hero, system, apply } = createBattle();
    hero.initHeroAttribute();
    apply([effect('addSkillDamagePct', 20)], 'skill', 1);
    /** 仅角色攻击120参与基础伤害计算。 */
    const castEffect = hero.buildSkillDamageEffect(config(10004), 100);
    close(calculateSkillSnapshotDamage(castEffect.skillDamageSnapshot, 100, 50), 204);
    /** 每次命中可独立暴击，使用锁定暴伤。 */
    const originalRandom = Math.random;
    Math.random = () => 0;
    try {
        /** 实际命中阶段的暴击结果。 */
        const hit = system.battleEffect.buildDamageResult(100, { sourceType: 'skill', sourceId: 10004 }, castEffect.skillDamageSnapshot, 50);
        assert.equal(hit.isCritical, true);
        close(hit.damage, 428.4);
    } finally { Math.random = originalRandom; }
});

test('数量固定追加保留，现代词条109生效；旧固定范围和持续值明确报错', () => {
    /** 正式角色与效果系统。 */
    const { hero, apply } = createBattle();
    hero.initHeroAttribute();
    apply([effect('addProjectileCount', 2)], 'entry', 109);
    close(hero.buildSkillCountValue(config(1006), 3), 5);
    close(hero.buildSkillCountValue(config(1006), -1), -1);
    apply([effect('addSkillRange', 1)], 'entry', 106);
    assert.throws(() => hero.buildSkillRangeValue(100, config(1001)), /固定范围/);
    apply([effect('addDuration', 1)], 'entry', 107);
    assert.throws(() => hero.buildSkillDurationValue(config(1005), 10), /固定持续/);
});

test('已计算的Buff持续时间只应用一次，表现与到期使用同一秒数', () => {
    /** 完整临时效果生命周期。 */
    const { hero, apply, system, app } = createBattle();
    hero.initHeroAttribute();
    apply([effect('addDurationPct', 50)], 'outGameUpgrade', 7);
    /** 施法阶段已经确定的3秒Buff。 */
    const buff = { ...effect('addSkillDamagePct', 20, 3), durationIsFinal: true };
    apply([buff], 'skill', 103);
    assert.equal(system._timedEffectList[0].remainingDuration, 3);
    app.combatData.battleTimeSystem.deltaSeconds = 3;
    system.update(3);
    close(hero._characterAttributes.getSkillModifiers('skillDamageBonus', true, [], true).percent, 0);
});

/** 普通技能当前正式效果构建方法，进化共用脚本通过配置ID覆盖。 */
const builderMethods = {
    pierceProjectile: 'buildEffectList', explodeProjectile: 'buildEffectList', shotgunBurst: 'buildEffectList',
    goldenShield: 'buildDamageEffect', rocketStorm: 'buildEffectList', trackingRocketStorm: 'buildEffectList',
    trainCharge: 'buildEffectList', runeStrike: 'buildEffectList', runeStrikePierce: 'buildEffectList',
    fireBow: 'buildHitEffectList', boomerang: 'buildEffectList', orbitalCannon: 'buildDamageEffectList',
    shotgunPierce: 'buildEffectList', iceArmor: 'buildBurstDamage',
};
/** 当前等级读取规则使用正式基类方法。 */
const BaseMethods = currentMethods(skillRoot + 'baseSkillConfig.ts', ['readLevelNumberConfigValue']);
for (const [id, registration] of Object.entries(registrations)) {
    test(`当前正式技能 ${id}：各等级系数与施法快照覆盖`, async () => {
        /** 独立完整角色，测试不修改配置或技能数值。 */
        const { hero, app, apply } = createBattle();
        app.audioMgr = { playChainLightningClip() {}, playOrbitSwordHitClip() {} };
        app.combatData.heroData = { bodyBack: {} };
        hero.initHeroAttribute();
        apply([effect('addSkillDamagePct', 20)], 'skill', 1);
        /** 当前技能配置。 */
        let skillConfig = config(id);
        if (skillConfig.damage === undefined) {
            assert.ok(Number(id) === 103 || Number(id) === 106);
            return;
        }
        /** 狐爷继承贯穿脚本实现。 */
        const script = require('./fixtures/phase0SkillMigration.json').find(row => row.skillId === Number(id)).script === 'foxRush'
            ? 'pierceProjectile' : require('./fixtures/phase0SkillMigration.json').find(row => row.skillId === Number(id)).script;
        /** 本技能实际效果构建方法。 */
        const methodName = builderMethods[script];
        /** 具有实际等级读取规则的技能方法实例。 */
        let host;
        if (methodName !== undefined) {
            /** 当前正式技能方法，仅替换空间、资源与独立特殊输入。 */
            const Methods = currentMethods(skillRoot + script + '.ts', [methodName], { app,
                ICE_ARMOR_ARMOR_ENTRY_ID: 102, ICE_ARMOR_MAX_HP_ENTRY_ID: 104 });
            host = new Methods();
            host.readLevelNumberConfigValue = BaseMethods.prototype.readLevelNumberConfigValue;
            host.configDamageByLevel = skillConfig.damage;
            host.configDotDamageByLevel = skillConfig.dotDamageByLevel;
            host.buildMoveSpeedBonusDamage = () => 0;
            host.buildExperienceBonusDamage = () => 0;
            host.buildScaledFinalAttributeDamageBonus = () => 0;
            host.readEntryDamageScale = value => value;
            host.configArmorEntryDamageScale = 0.3;
            host.configMaxHpEntryDamageScale = 0.15;
        } else {
            /** 在实际施法方法构建效果后终止，不执行引擎表现及异步攻击循环。 */
            const Methods = currentMethods(skillRoot + script + '.ts', ['castWeaponSkill'], { app, PERMANENT_ORBIT_SWORD_DURATION: -1, ORBIT_SWORD_ROTATE_SPEED: 360 });
            host = new Methods();
            host.getCasterRuntime = () => ({ stats: hero });
            host.getAttributeStats = () => hero;
            host.readLevelNumberConfigValue = BaseMethods.prototype.readLevelNumberConfigValue;
            host.configDamageByLevel = skillConfig.damage;
            host.configSwordCountByLevel = skillConfig.swordCountByLevel;
            host.configDurationByLevel = skillConfig.durationByLevel;
            host.configRotateSpeedByLevel = skillConfig.rotateSpeedByLevel;
            host.configIsAdvancedWeapon = Number(id) >= 10000;
            host.buildSwordCount = (_source, _stats, base) => base;
            host.buildDuration = (_source, _stats, base) => base;
            host.buildSearchRange = () => 100;
            host.buildStrikeCount = () => 1;
            host.buildAoeRadius = () => 100;
        }
        for (let level = 1; level <= (Number(id) >= 1001 && Number(id) <= 1011 ? 5 : skillConfig.damage.length); level++) {
            if (Number(id) >= 1001 && Number(id) <= 1011) {
                skillConfig = config(id, {}, level);
                host.configDamageByLevel = skillConfig.damage;
                host.configDotDamageByLevel = skillConfig.dotDamageByLevel;
                host.configSwordCountByLevel = skillConfig.swordCountByLevel;
                host.configDurationByLevel = skillConfig.durationByLevel;
                host.configRotateSpeedByLevel = skillConfig.rotateSpeedByLevel;
            }
            /** 当前等级施法来源。 */
            const source = { skillId: Number(id), skillLevel: level, skillRuntimeConfig: skillConfig, casterNode: hero.node };
            /** 已由实际施法方法调用的效果构建入口。 */
            let damageEffect;
            if (script === 'iceArmor') damageEffect = host[methodName](hero, skillConfig, level);
            else if (methodName !== undefined) {
                /** 数值技能和单个伤害效果的实际返回值。 */
                const built = host[methodName](source, hero, hero);
                damageEffect = Array.isArray(built) ? built[0] : built;
            } else {
                /** 真正进入当前施法方法，通过资源表现边界终止执行。 */
                const buildEffect = hero.buildSkillDamageEffect;
                const captured = new Error('施法效果已构建');
                hero.buildSkillDamageEffect = function(...args) {
                    damageEffect = buildEffect.apply(this, args);
                    throw captured;
                };
                try { await assert.rejects(host.castWeaponSkill(source, {}), error => error === captured); }
                finally { hero.buildSkillDamageEffect = buildEffect; }
            }
            /** 单行数组只保存当前级数值，进化及主动技能保留原有数组。 */
            const expectedDamage = skillConfig.damage[Math.min(level - 1, skillConfig.damage.length - 1)];
            assert.equal(damageEffect.value, expectedDamage);
            assert.equal(damageEffect.skillDamageSnapshot.attack, hero.attack);
            close(calculateSkillSnapshotDamage(damageEffect.skillDamageSnapshot, damageEffect.value, 0),
                hero.attack * expectedDamage / 100 * 1.2);
        }
    });
}

test('持续攻击和冰甲在施法采样，连锁复制保留快照，命中入口不读取施法者或技能等级', () => {
    /** 持续攻击源码。 */
    const rabbit = fs.readFileSync(path.resolve(root, skillRoot + 'rabbitGun.ts'), 'utf8');
    assert.ok(rabbit.indexOf('buildSkillDamageEffect') < rabbit.indexOf('while (elapsedDuration <= duration)'));
    assert.doesNotMatch(rabbit.slice(rabbit.indexOf('private applyFlameDamage'), rabbit.indexOf('private tryApplyAdvancedStun')), /buildSkillDamageEffect/);
    /** 冰甲源码。 */
    const ice = fs.readFileSync(path.resolve(root, skillRoot + 'iceArmor.ts'), 'utf8');
    assert.ok(ice.indexOf('this._burstEffectList = [') < ice.indexOf('const shieldVersion = this.activateShield()'));
    /** 连锁当前实际效果复制方法。 */
    const Chain = currentMethods(skillRoot + 'chainLightning.ts', ['buildJumpEffectList']);
    const chain = new Chain();
    chain._jumpEffectList = [];
    /** 明确锁定的施法效果。 */
    const original = { ...effect('damage', 100), skillDamageSnapshot: Object.freeze({ attack: 100,
        bonusPercent: 20, critRate: 0, critDamage: 100 }) };
    const jumped = chain.buildJumpEffectList([original], 0.2, 2)[0];
    assert.equal(jumped.skillDamageSnapshot, original.skillDamageSnapshot);
    close(calculateSkillSnapshotDamage(jumped.skillDamageSnapshot, jumped.value, 0), 76.8);
    /** 当前真实命中方法。 */
    const Hit = currentMethods('assets/script/game/battle/systems/battleEffectSystem/battleEffect.ts', ['buildDamageResult'], { calculateSkillSnapshotDamage });
    close(new Hit().buildDamageResult(jumped.value, { sourceType: 'skill', sourceId: 1002 }, jumped.skillDamageSnapshot, 0).damage, 76.8);
});

test('实际命中读取目标当前护甲，伤害和目标生命各结算一次', () => {
    /** 完整角色、命中执行器和目标单位。 */
    const { hero, system, app, units, BattleAttributeStats } = createBattle();
    hero.initHeroAttribute();
    app.combatData.commonBattleHUD = null;
    /** 不继承暴击的贯穿攻击施法。 */
    const castEffect = hero.buildSkillDamageEffect(config(101), 100);
    /** 实际通用受击单位，表现回调不参与数值。 */
    const target = new BattleAttributeStats();
    target.node = { name: '测试受击目标', isValid: true };
    target._baseMaxHealth = 1000;
    target._currentHealth = 1000;
    target.onCurrentHealthChanged = () => {};
    units.set(target.node, { unitId: 2, node: target.node, stats: target });
    /** 同次施法的两个合法独立命中。 */
    const context = { sourceType: 'skill', sourceId: 101, casterNode: hero.node };
    close(system.battleEffect.applyDamage(castEffect, target.node, context), 120);
    close(target.currentHp, 880);
    target.addArmor(100);
    close(system.battleEffect.applyDamage(castEffect, target.node, context), 60);
    close(target.currentHp, 820);
});

test('替身符、飞镜和引雷符只按攻击计算，火弓各等级DOT保持百分比系数', () => {
    /** 当前角色最终攻击、护甲、生命及移速。 */
    const { hero, apply } = createBattle();
    hero.initHeroAttribute();
    apply([effect('addSkillDamagePct', 20)], 'skill', 1);
    /** 冰甲当前完整数值构建方法。 */
    const Ice = currentMethods(skillRoot + 'iceArmor.ts', ['buildBurstDamage']);
    const ice = new Ice();
    ice.readLevelNumberConfigValue = BaseMethods.prototype.readLevelNumberConfigValue;
    ice.configDamageByLevel = [50];
    /** 飞镜使用正式施法入口。 */
    const Boomerang = currentMethods(skillRoot + 'boomerang.ts', ['buildEffectList']);
    const boomerang = new Boomerang();
    boomerang.readLevelNumberConfigValue = BaseMethods.prototype.readLevelNumberConfigValue;
    boomerang.configDamageByLevel = [120];
    /** 引雷符使用正式施法入口。 */
    const Cannon = currentMethods(skillRoot + 'orbitalCannon.ts', ['buildDamageEffectList']);
    const cannon = new Cannon();
    cannon.readLevelNumberConfigValue = BaseMethods.prototype.readLevelNumberConfigValue;
    cannon.configDamageByLevel = [1000];
    /** 三种技能实际施法的基础伤害。 */
    function castDamages() {
        /** 当前技能实际构建的伤害效果。 */
        const effects = [ice.buildBurstDamage(hero, config(1008), 1),
            boomerang.buildEffectList({ skillLevel: 1, skillRuntimeConfig: config(1009) }, hero)[0],
            cannon.buildDamageEffectList({ skillLevel: 1, skillRuntimeConfig: config(1010) }, hero)[0]];
        for (const current of effects) assert.equal('specialDamage' in current.skillDamageSnapshot, false);
        return effects.map(current => calculateSkillSnapshotDamage(current.skillDamageSnapshot, current.value, 0));
    }
    /** 三种技能在相同攻击下的预期伤害。 */
    const expectedDamages = [72, 172.8, 1440];
    castDamages().forEach((damage, index) => close(damage, expectedDamages[index]));
    apply([effect('addArmorPct', 300), effect('addMaxHpPct', 300), effect('addMoveSpeedPct', 300)], 'skill', 2);
    hero.totalBattleExperience = 1000000;
    castDamages().forEach((damage, index) => close(damage, expectedDamages[index]));
    apply([effect('addAttackPct', 100)], 'skill', 3);
    /** 攻击翻倍后，三种技能伤害同步翻倍。 */
    const doubled = castDamages();
    [144, 345.6, 2880].forEach((expected, index) => close(doubled[index], expected));
    /** 火弓当前DOT构建入口。 */
    const Fire = currentMethods(skillRoot + 'fireBow.ts', ['buildDotEffectList']);
    const fire = new Fire();
    fire.readLevelNumberConfigValue = BaseMethods.prototype.readLevelNumberConfigValue;
    for (let level = 1; level <= 5; level++) {
        /** 每一级分别读取该级火圈伤害。 */
        const current = config(1007, {}, level);
        fire.configDotDamageByLevel = current.dotDamageByLevel;
        /** 本级DOT效果。 */
        const dot = fire.buildDotEffectList({ skillLevel: level, skillRuntimeConfig: current }, hero)[0];
        close(calculateSkillSnapshotDamage(dot.skillDamageSnapshot, dot.value, 0), hero.attack * fire.configDotDamageByLevel[0] / 100 * 1.2);
    }
});

test('真实配置构建为26技能提供功能系数，自建配置保持属性键及现代词条编号', () => {
    /** 当前正式配置构建及校验方法。 */
    const Runtime = currentMethods('assets/script/cfg/skillRuntimeData.ts', ['buildSkillRuntimeConfig',
        'buildAffectedAttrKeyList', 'readRequiredStringField', 'readRequiredBooleanField', 'readOptionalNumberArrayField'],
        { SKILL_ICON_DIRECTORY: 'icon/', SKILL_ICON_BUNDLE_NAME: 'common' });
    const runtime = new Runtime();
    runtime._dataConfig = { getTable: readConfig };
    /** 自建配置使用当前正式基类方法。 */
    const Base = currentMethods(skillRoot + 'baseSkillConfig.ts', ['buildBaseAttributeSkillConfig']);
    for (const [id, registration] of Object.entries(registrations)) {
        /** 当前配置完整运行结果。 */
        const row = Object.values(readConfig(registration.table))
            .find(row => row.skillId === Number(id) && row.level === 1);
        assert.ok(row, `技能一级配置缺失: skillId=${id}`);
        const preview = runtime.buildSkillRuntimeConfig(Number(id), row, registration.table, { castMode: 'auto', isUpgrade: true });
        assert.equal(preview.rangeCoefficient, 1);
        assert.equal(preview.durationCoefficient, 1);
        assert.equal(preview.minCooldownSeconds, 0.2);
        /** 已由配置应用入口复制的基类公共字段。 */
        const base = new Base();
        Object.assign(base, { configDesc: row.desc, configAffectedAttrIdList: preview.affectedAttrIdList === undefined ? [] : preview.affectedAttrIdList,
            configAffectedAttrKeyList: preview.affectedAttrKeyList,
            configAffectedEntryIdList: preview.affectedEntryIdList === undefined ? [] : preview.affectedEntryIdList,
            configDamageByLevel: preview.damageByLevel === undefined ? [] : preview.damageByLevel,
            configCooldownByLevel: preview.cooldownByLevel === undefined ? [] : preview.cooldownByLevel,
            configRangeCoefficient: preview.rangeCoefficient, configDurationCoefficient: preview.durationCoefficient,
            configMinCooldownSeconds: preview.minCooldownSeconds,
            getSkillIsUpgrade: () => true, getSkillCastMode: () => 'auto' });
        /** 自建技能属性入口的实际结果。 */
        const custom = base.buildBaseAttributeSkillConfig();
        assert.deepEqual(custom.affectedAttrKeyList, preview.affectedAttrKeyList);
        assert.deepEqual(custom.affectedEntryIdList, base.configAffectedEntryIdList);
        assert.equal(custom.rangeCoefficient, 1);
        assert.equal(custom.minCooldownSeconds, 0.2);
    }
});
