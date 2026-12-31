'use strict';
/** 实际属性入口断言。 */
const assert = require('node:assert/strict');
/** 测试运行器。 */
const { test } = require('node:test');
/** 正式源码读取。 */
const fs = require('node:fs');
/** 项目路径。 */
const path = require('node:path');
/** 项目锁定编译器。 */
const ts = require('typescript');
/** 无引擎计算模块加载器与项目根目录。 */
const { load, root, readConfig } = require('./phase0TestHelpers.cjs');

/** 仅替换引擎、表现和应用依赖；角色、效果系统、效果执行器使用当前完整源码。 */
function createBattle() {
    /** 测试中的单位注册表。 */
    const units = new Map();
    /** 测试中的已购买养成等级。 */
    const purchases = new Map();
    /** 测试中的词条配置。 */
    const entries = new Map();
    /** 表现回调触发时的生命记录。 */
    const healthEvents = [];
    /** 隔离当前测试的模块实例，避免应用状态串扰。 */
    const modules = new Map();
    /** 仅预注册视图，不加载引擎组件树。 */
    class BaseWindow { constructor() { this.views = {}; } }
    /** 英雄声明需要的位置对象，不参与数值公式。 */
    class Vec3 {}
    /** 真实配置表缓存。 */
    const tables = new Map();
    /** 可观察的局内时间与应用服务。 */
    const app = {
        commonModel: { gameStatus: true },
        userModel: { talent: new (load('assets/script/model/talentData.ts').TalentData)(() => readConfig('talentData'), () => {}, () => 0), useHeroId: 1, unlockedAttributeSlot: 6, unlockedWeaponSlot: 5,
            equipment: { getSlotInstances: () => [], getHeroAttributes: () => ({ attack: 20, armor: 5, maxHp: 20, moveSpeed: 10, critRate: 2, critDamage: 10 }) } },
        dataConfig: { getTable(name) {
            if (!tables.has(name)) tables.set(name, readConfig(name));
            return tables.get(name);
        } },
        heroDataSystem: { hasAvailableShopUpgradeEntryKey: () => true,
            getHeroStarEffects: () => load('assets/script/cfg/heroStarGrowthData.ts').getHeroStarEffects(readConfig('heroStarGrowthData'), 1001, app.userModel.starLevel),
            getCurrentHeroAttributeUpgradeLevel: key => purchases.has(key) ? purchases.get(key) : 0 },
        effectRuntimeData: { getEffectRuntime(id) { return { effectId: id, ...readConfig('effectData')[id] }; } },
        heroRuntimeData: { getHeroLevelRuntimeList: () => [{ level: 1, needExp: 9999 }, { level: 2, needExp: 99999 }] },
        entryRuntimeData: { getEntryRuntime(id) {
            if (!entries.has(id)) throw new Error(`测试词条配置不存在: ${id}`);
            return entries.get(id);
        } },
        taskSystem: { recordTaskProgressByMax() {}, recordTaskProgressByAdd() {} },
        notification: { emit() {} },
        combatData: { get battleEquipment() { return app.userModel.equipment; }, battleBuffs: [], getConsumableDamageBonus: () => 0, battleTimeSystem: { elapsedSeconds: 0, deltaSeconds: 0 }, unitRegistrySystem: {
            getUnitByNode: node => units.has(node) ? units.get(node) : null,
            getUnit: id => Array.from(units.values()).find(unit => unit.unitId === id) || null,
        } },
    };
    /** 允许执行的正式模块白名单，其余依赖必须明确替换。 */
    const actualFiles = new Set([
        'assets/script/game/entity/common/battleAttributeStats.ts',
        'assets/script/game/entity/hero/heroStats.ts',
        'assets/script/game/entity/hero/equipmentSetController.ts',
        'assets/script/game/entity/unit/unitStats.ts',
        'assets/script/game/battle/systems/battleEffectSystem/battleEffectSystem.ts',
        'assets/script/game/battle/systems/battleEffectSystem/battleEffect.ts',
    ]);
    /** 保留正式控制效果的实例判断，抗性由具体测试目标提供。 */
    class UnitController {}
    /** 明确的引擎及表现替身，不替代任何属性公式。 */
    const stubs = {
        'assets/script/app.ts': { default: app },
        'assets/script/framework/base/baseWindow.ts': { BaseWindow },
        'assets/script/game/battle/ui/showNumber.ts': { ShowNumber: { showDamage() {} } },
        /** 召唤入场只隔离表现等待，实际召唤回调仍执行 */
        'assets/script/game/battle/ui/summonEffect.ts': { SummonEffect: { play: async (_position, callback) => callback() } },
        'assets/script/game/entity/hero/heroController.ts': {},
        'assets/script/game/entity/hero/heroWeapon.ts': {},
        'assets/script/game/entity/hero/colorAffixController.ts': {},
        'assets/script/game/entity/unit/unitController.ts': { UnitController },
        'assets/script/game/battle/systems/unitRegistrySystem.ts': { BattleUnitType: { ENEMY: 'enemy' } },
        'assets/script/game/battle/common/dropItem.ts': {},
        'assets/script/game/battle/systems/battleSkillSystem/bossSkill/baseEnemySkill.ts': { BaseEnemySkill: class {} },
        'assets/script/game/battle/ui/enemyHpBar.ts': {},
        'assets/script/model/combatData.ts': {},
        'assets/script/game/battle/systems/battlePauseSystem.ts': {},
        'assets/script/cfg/skillRuntimeData.ts': {
            hasSkillRuntimeAffectedAttrKey: (config, key) => config.affectedAttrIdList[0] === 1 || config.affectedAttrKeyList.includes(key),
            hasSkillRuntimeAffectedEntryId: (config, id) => config.affectedEntryIdList.includes(id),
        },
    };
    /** 加载完整正式类，保留所有字段、getter、继承与方法。 */
    function loadActual(relative) {
        if (modules.has(relative)) return modules.get(relative);
        if (Object.hasOwn(stubs, relative)) return stubs[relative];
        if (relative.includes('/attribute/') || relative.includes('/damage/') || ['assets/script/model/equipmentSetRuntime.ts', 'assets/script/appEventType.ts',
            'assets/script/cfg/shopUpgradeConfig.ts', 'assets/script/model/balanceProgression.ts', 'assets/script/game/battle/config/gameRulesConfig.ts'].includes(relative)) return load(relative);
        if (!actualFiles.has(relative)) throw new Error(`未声明的测试依赖: ${relative}`);
        /** 提前注册容器，允许效果执行器引用英雄类。 */
        const container = { exports: {} };
        modules.set(relative, container.exports);
        /** 完整当前源码的转译结果。 */
        const compiled = ts.transpileModule(fs.readFileSync(path.resolve(root, relative), 'utf8'), {
            compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, experimentalDecorators: true },
        }).outputText;
        new Function('require', 'exports', 'module', compiled)(name => {
            if (name === 'cc') return { _decorator: { ccclass: () => constructor => constructor }, Vec3 };
            /** 规范化项目相对路径。 */
            const dependency = path.relative(root, path.resolve(root, path.dirname(relative), name + '.ts')).replaceAll('\\', '/');
            return loadActual(dependency);
        }, container.exports, container);
        return container.exports;
    }
    /** 完整正式角色类。 */
    const { HeroStats } = loadActual('assets/script/game/entity/hero/heroStats.ts');
    /** 完整正式通用单位类。 */
    const { BattleAttributeStats } = loadActual('assets/script/game/entity/common/battleAttributeStats.ts');
    /** 敌人的真实属性及受击入口，供伤害链路回归验证 */
    const { UnitStats } = loadActual('assets/script/game/entity/unit/unitStats.ts');
    /** 完整正式效果系统类。 */
    const { BattleEffectSystem } = loadActual('assets/script/game/battle/systems/battleEffectSystem/battleEffectSystem.ts');
    /** 完整正式效果执行类。 */
    const { BattleEffect } = loadActual('assets/script/game/battle/systems/battleEffectSystem/battleEffect.ts');
    /** 当前测试英雄。 */
    const hero = new HeroStats();
    // 每个测试从零星开始，可在用例中显式设置目标星级。
    app.userModel.starLevel = 0;
    hero.node = { name: '测试英雄', isValid: true };
    hero.heroData = { baseAttack: 100, baseCritRate: 10, baseCritDamage: 100, armor: 20,
        speed: 100, health: 100, pickupRadius: 10, hpRegen: 10, size: 1, expGroupId: 1 };
    // 仅跳过表现初始化与武器装配，属性初始化保持正式实现。
    hero.cacheHpPosNode = () => {};
    hero.initializeHeroWeapon = () => {};
    hero.onCurrentHealthChanged = () => healthEvents.push(hero.currentHp);
    hero.onCurrentHealthZero = () => { hero._isDead = true; healthEvents.push(0); };
    units.set(hero.node, { unitId: 1, node: hero.node, stats: hero });
    /** 当前测试效果系统。 */
    const system = new BattleEffectSystem();
    system.battleEffect = new BattleEffect();
    app.combatData.battleEffectSystem = system;
    /** 使用真实效果列表入口。 */
    function apply(effects, sourceType = 'entry', sourceId = 101) {
        system.applyEffectList(effects, { sourceType, sourceId, casterNode: hero.node }, hero.node);
    }
    /** 使用真实词条配置查询与升级接口。 */
    function setEntry(id, levels) {
        entries.set(id, { levelMap: new Map(levels.map((effects, index) => [index + 1,
            { entryId: id, level: index + 1, effectList: effects, value: index + 1 }])) });
    }
    return { hero, system, app, units, purchases, entries, healthEvents, apply, setEntry, BattleAttributeStats, UnitStats, UnitController };
}

/** 与配置结构一致的测试效果。 */
function effect(effectKey, value, duration = 0) { return { effectId: 0, name: '测试属性', effectKey, value, duration }; }
/** 浮点误差容差断言。 */
function close(actual, expected) { assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`); }

test('首关空降兵移速只乘一次，陆战队和旧档不变', () => {
    /** 正式英雄属性及局内状态。 */
    const { hero, app } = createBattle();
    hero.initHeroAttribute();
    /** 未选择首关职业的原始移速。 */
    const speed = hero.speed;
    app.combatData.cityHeroId = 1;
    close(hero.speed, speed * 1.15);
    close(hero.speed, speed * 1.15);
    app.combatData.cityHeroId = 2;
    close(hero.speed, speed);
    app.combatData.cityHeroId = 0;
    close(hero.speed, speed);
});

test('四类套装常驻属性进入真实英雄与技能快照，重入及卸装不残留', () => {
    for (const setId of [1, 2, 3, 4]) {
        /** 独立角色战斗状态 */
        const { hero, app } = createBattle();
        /** 当前套装配置 */
        const row = readConfig('equipmentSetData')[setId];
        app.userModel.equipment.getSlotInstances = () => Array.from({ length: 6 }, (_, itemId) => ({ itemId }));
        app.userModel.equipment.getRow = () => ({ setKey: row.setKey });
        hero.initHeroAttribute();
        /** 满继承技能快照参数 */
        const config = { affectedAttrIdList: [1], affectedAttrKeyList: [], affectedEntryIdList: [], rangeCoefficient: 1, castMode: 'auto' };
        if (setId === 1) {
            close(hero.armor, 27);
            close(hero.naturalHpRegen, 12);
        }
        if (setId === 2) {
            close(hero.attack, 129);
            close(hero.currentCritDamage, 150);
            close(hero.buildSkillDamageEffect(config, 100).skillDamageSnapshot.critDamage, 150);
        }
        if (setId === 3) close(hero.maxHealth, 132);
        if (setId === 4) {
            close(hero.currentCritRate, 20);
            close(hero.buildSkillDamageEffect(config, 100).skillDamageSnapshot.critRate, 20);
        }
        /** 重入前属性快照 */
        const before = [hero.attack, hero.armor, hero.maxHealth, hero.currentCritRate, hero.currentCritDamage, hero.naturalHpRegen];
        hero.initHeroAttribute();
        assert.deepEqual([hero.attack, hero.armor, hero.maxHealth, hero.currentCritRate, hero.currentCritDamage, hero.naturalHpRegen], before);
        app.userModel.equipment.getSlotInstances = () => [];
        hero.initHeroAttribute();
        close(hero.currentCritRate, 12);
        close(hero.currentCritDamage, 110);
        close(hero.maxHealth, 120);
    }
});

test('套装护盾独立累计与吸收，技能护盾到期不清空套装护盾', () => {
    /** 实际英雄护盾接口 */
    const { hero } = createBattle();
    hero.initHeroAttribute();
    hero.refreshDamageShieldUi = () => {};
    hero.addEquipmentSetShield(15, 20);
    hero.addEquipmentSetShield(15, 20);
    hero.applyDamageShield(50, 1);
    assert.equal(hero.totalDamageShield, 70);
    assert.equal(hero.damageShieldRemainValue, 50);
    assert.equal(hero.consumeDamageShield(10), 0);
    assert.equal(hero.damageShieldRemainValue, 50);
    hero.updateDamageShield(1);
    assert.ok(hero.totalDamageShield > 0);
    assert.equal(hero.damageShieldRemainValue, 0);
    assert.ok(hero.consumeDamageShield(100) > 0);
    assert.equal(hero.totalDamageShield, 0);
});

test('完整英雄入局使用真实商店配置，装备与养成只应用一次，重新初始化不累计', () => {
    /** 包含真实养成表的测试战斗。 */
    const battle = createBattle();
    battle.purchases.set('attack', 1);
    battle.hero.initHeroAttribute();
    /** 当前配置第一等级攻击百分比。 */
    const pct = readConfig('attackUpgrade')['1'].value;
    close(battle.hero.attack, Math.floor(120 * (1 + pct / 100)));
    battle.apply([effect('addAttack', 10), effect('addAttackPct', 30)]);
    close(battle.hero.attack, Math.floor((120 * (1 + pct / 100) + 10) * 1.3));
    battle.hero.initHeroAttribute();
    close(battle.hero.attack, Math.floor(120 * (1 + pct / 100)));
    assert.equal(battle.hero.currentHp, battle.hero.maxHealth);
});

test('换装、卸装及局外养成重新加载后，重新入局只读取当前来源', () => {
    /** 装备与养成重载验证战斗。 */
    const { hero, app, purchases, apply } = createBattle();
    purchases.set('attack', 1);
    hero.initHeroAttribute();
    apply([effect('addAttackPct', 100)]);
    purchases.clear();
    app.userModel.equipment.getHeroAttributes = () => ({ attack: 0, armor: 0, maxHp: 0, moveSpeed: 0, critRate: 0, critDamage: 0 });
    hero.initHeroAttribute();
    close(hero.attack, 100);
    close(hero.maxHealth, 100);
    app.userModel.equipment.getHeroAttributes = () => ({ attack: 50, armor: 10, maxHp: 80, moveSpeed: 30, critRate: 5, critDamage: 20 });
    hero.initHeroAttribute();
    close(hero.attack, 150);
    close(hero.maxHealth, 180);
    assert.equal(hero.currentHp, 180);
});

test('实际复活入口恢复满血并保留本局词条，Buff到期后不会累计或复活旧贡献', () => {
    /** 死亡复活验证战斗。 */
    const { hero, app, apply, system } = createBattle();
    hero.node.getComponent = () => ({ resetAfterRevive() {} });
    hero.initHeroAttribute();
    apply([effect('addAttackPct', 30)], 'entry', 101);
    apply([effect('addMaxHpPct', 50, 1)], 'skill', 1);
    hero.currentHp = 0;
    assert.equal(hero.isDead, true);
    hero.resetStats();
    assert.equal(hero.isDead, false);
    close(hero.currentHp, 180);
    close(hero.attack, 156);
    app.combatData.battleTimeSystem.deltaSeconds = 1;
    system.update(1);
    close(hero.maxHealth, 120);
    close(hero.currentHp, 120);
    close(hero.attack, 156);
});

test('两层属性经实际效果入口聚合，最终向下取整为304', () => {
    /** 完整角色与效果系统。 */
    const { hero, apply } = createBattle();
    hero.initHeroAttribute();
    apply([effect('addAttack', 50), effect('addAttackPct', 20)], 'outGameUpgrade', 501);
    close(hero.attack, 204);
    apply([effect('addAttack', 30), effect('addAttackPct', 30)], 'entry', 101);
    close(hero.attack, 304);
    assert.notEqual(hero.attack, 300);
});

test('普通词条升级只发布最终来源，撤销旧等级时最大生命不中断，GM降级及移除保持比例', () => {
    /** 包含两级生命词条的战斗。 */
    const { hero, entries, setEntry, healthEvents } = createBattle();
    setEntry(104, [[effect('addMaxHpPct', 100)], [effect('addMaxHpPct', 200)]]);
    hero.initHeroAttribute();
    hero.currentHp = 60;
    hero.applyEntryLevelReward(entries.get(104).levelMap.get(1));
    close(hero.maxHealth, 240);
    close(hero.currentHp, 120);
    healthEvents.length = 0;
    hero.applyEntryLevelReward(entries.get(104).levelMap.get(2));
    close(hero.maxHealth, 360);
    close(hero.currentHp, 180);
    assert.deepEqual(healthEvents, [180]);
    assert.throws(() => hero.updateEntryLevelDirect(104, 999), /目标词条等级配置不存在/);
    close(hero.currentHp, 180);
    close(hero.maxHealth, 360);
    assert.equal(hero.getEntryLevel(104), 2);
    hero.updateEntryLevelDirect(104, 1);
    close(hero.maxHealth, 240);
    close(hero.currentHp, 120);
    hero.removeEntryDirect(104);
    close(hero.maxHealth, 120);
    close(hero.currentHp, 60);
    assert.equal(hero.isDead, false);
});


test('独立Buff实例分别到期、来源撤销可恢复属性，未到期推进不重算', () => {
    /** 含真实持续效果生命周期的战斗。 */
    const { hero, system, app, apply } = createBattle();
    hero.initHeroAttribute();
    apply([effect('addAttackPct', 20, 1)], 'skill', 1);
    apply([effect('addAttackPct', 30, 2)], 'skill', 2);
    close(hero.attack, 180);
    /** 已完成缓存读取时的计算次数。 */
    const before = hero._characterAttributes.runtime.recomputationCount;
    app.combatData.battleTimeSystem.deltaSeconds = 0.5;
    system.update(0.5);
    close(hero.attack, 180);
    assert.equal(hero._characterAttributes.runtime.recomputationCount, before);
    system.update(0.5);
    close(hero.attack, 156);
    system.update(0.5);
    close(hero.attack, 156);
    system.update(0.5);
    close(hero.attack, 120);
    system.applyEffectList([effect('addAttackPct', 50, 5)],
        { sourceType: 'skill', sourceId: 3, casterNode: hero.node, timedEffectSourceKey: '技能来源3' }, hero.node);
    close(hero.attack, 180);
    system.removeTimedEffectsBySource(hero.node, '技能来源3');
    close(hero.attack, 120);
});

test('生命Buff到期按比例回落，永久养成和临时百分比属于独立层', () => {
    /** 生命比例验证战斗。 */
    const { hero, system, app, apply } = createBattle();
    hero.initHeroAttribute();
    apply([effect('addMaxHpPct', 20)], 'outGameUpgrade', 104);
    hero.currentHp = 72;
    apply([effect('addMaxHpPct', 50, 1)], 'skill', 1);
    close(hero.maxHealth, 216);
    close(hero.currentHp, 108);
    app.combatData.battleTimeSystem.deltaSeconds = 1;
    system.update(1);
    close(hero.maxHealth, 144);
    close(hero.currentHp, 72);
});

test('同一技能效果列表先加生命Buff再治疗，按既有顺序结算且治疗量不随生命比例放大', () => {
    /** 混合效果顺序验证战斗。 */
    const { hero, apply } = createBattle();
    hero.initHeroAttribute();
    hero.currentHp = 60;
    apply([effect('addMaxHpPct', 100, 5), effect('addHealPect', 10)], 'skill', 1);
    close(hero.maxHealth, 240);
    close(hero.currentHp, 144);
});

test('自然回血按战斗整秒结算，局外局内回血百分比乘算并钳制至满血', () => {
    /** 自然回血验证战斗。 */
    const { hero, app, apply } = createBattle();
    hero.initHeroAttribute();
    apply([effect('addHealthRegenPct', 20)], 'outGameUpgrade', 108);
    apply([effect('addHealthRegenPct', 50)]);
    close(hero.naturalHpRegen, 18);
    hero.currentHp = 60;
    app.combatData.battleTimeSystem.elapsedSeconds = 0.9;
    hero.updateNaturalHpRegen();
    close(hero.currentHp, 60);
    app.combatData.battleTimeSystem.elapsedSeconds = 2.1;
    hero.updateNaturalHpRegen();
    close(hero.currentHp, 96);
    hero.updateNaturalHpRegen();
    close(hero.currentHp, 96);
    app.combatData.battleTimeSystem.elapsedSeconds = 5;
    hero.updateNaturalHpRegen();
    close(hero.currentHp, 120);
});

test('经验与金币以拾取量为基础，双层分别修正，最后只取整一次', () => {
    /** 资源获取验证战斗。 */
    const { hero, apply } = createBattle();
    hero.initHeroAttribute();
    apply([effect('addExpGain', 2), effect('addExpGainPct', 20), effect('addGoldGainPct', 20)], 'outGameUpgrade', 7);
    apply([effect('addExpGain', 3), effect('addExpGainPct', 30), effect('addGoldGainPct', 30)]);
    assert.equal(hero.calculateExperienceGain(10), 22);
    assert.equal(hero.calculateGoldGain(10), 15);
    hero.updateExperience(10);
    assert.equal(hero.currentExperience, 22);
    assert.equal(hero.currentTotalBattleExperience, 22);
});

test('主要getter统一读取结果，负减益受最终边界保护，不启用暴击或移速软阈值', () => {
    /** 主要属性验证战斗。 */
    const { hero, apply } = createBattle();
    hero.initHeroAttribute();
    apply([effect('addArmor', 10), effect('addArmorPct', 20), effect('addMoveSpeedPct', 20),
        effect('addCritRatePct', 20), effect('addCritDamagePct', 20), effect('addPickupRangePct', 20)], 'outGameUpgrade', 1);
    apply([effect('addArmorPct', 30), effect('addMoveSpeedPct', 30), effect('addCritRatePct', 30),
        effect('addCritDamagePct', 30), effect('addPickupRangePct', 30), effect('addSkillCooldownPct', 30)]);
    close(hero.armor, 54);
    close(hero.speed, 171);
    close(hero.currentCritRate, 18);
    close(hero.currentCritDamage, 171);
    close(hero.pickupRadius, 15);
    close(hero.skillCooldownPercent, 30);
    apply([effect('addArmor', -1000), effect('addMoveSpeedPct', -500), effect('addMaxHpPct', -500)]);
    assert.equal(hero.armor, 0);
    assert.equal(hero.speed, 0);
    // 生命值单位换算后，角色属性下限为 10。
    assert.equal(hero.maxHealth, 10);
});

test('临时效果持续百分比跨层加算；无变更重复getter只读缓存', () => {
    /** 效果持续时间与读取性能验证战斗。 */
    const { hero, apply } = createBattle();
    hero.initHeroAttribute();
    apply([effect('addDurationPct', 20)], 'outGameUpgrade', 1);
    apply([effect('addDurationPct', 30)]);
    close(hero.buildTimedEffectDuration(10), 15);
    hero.attack;
    /** 当前缓存计数。 */
    const before = hero._characterAttributes.runtime.recomputationCount;
    for (let index = 0; index < 10000; index++) { hero.attack; hero.maxHealth; hero.speed; }
    assert.equal(hero._characterAttributes.runtime.recomputationCount, before);
});

test('未初始化英雄属性显式报错；怪物原公式及非属性目标效果入口保留', () => {
    /** 未初始化及多类型目标验证战斗。 */
    const { hero, system, units, BattleAttributeStats } = createBattle();
    assert.throws(() => hero.attack, /尚未初始化/);
    /** 使用原属性实现的普通单位。 */
    const unit = new BattleAttributeStats();
    unit._baseAttack = 100;
    unit.addAttack(20);
    unit.addAttackPercent(50);
    assert.equal(unit.attack, 180);
    /** 非属性目标，仍可进入其原有伤害处理。 */
    const node = { name: '非属性目标', isValid: true };
    units.set(node, { unitId: 2, node, stats: {} });
    /** 被派发的效果次数。 */
    let calls = 0;
    system.applySingleEffect = () => calls++;
    system.applyEffectList([effect('damage', 1)], { sourceType: 'skill', sourceId: 1, casterNode: hero.node }, node);
    assert.equal(calls, 1);
});

module.exports = { createBattle, effect, close };

test('进阶属性进入局外层，与装备及商店加算，重新入局不重复累计', () => {
    /** 当前测试战斗 */
    const battle = createBattle();
    battle.app.userModel.starLevel = 2;
    battle.purchases.set('attack', 1);
    battle.hero.initHeroAttribute();
    close(battle.hero.attack, 132);
    close(battle.hero.maxHealth, 127);
    close(battle.hero.armor, 25);
    close(battle.hero.currentCritRate, 13);
    close(battle.hero.naturalHpRegen, 10);
    battle.hero.initHeroAttribute();
    close(battle.hero.attack, 132);
    close(battle.hero.maxHealth, 127);
    battle.app.userModel.starLevel = 5;
    battle.hero.initHeroAttribute();
    close(battle.hero.attack, 148);
    close(battle.hero.maxHealth, 120 * 1.20);
});

test('账号天赋进入局外层，重复入局不累计，回血与暴击使用一致单位', () => {
    /** 包含正式天赋配置的战斗 */
    const battle = createBattle();
    battle.app.userModel.talent.restore(33);
    battle.hero.initHeroAttribute();
    /** 本次账号累计天赋 */
    const values = battle.app.userModel.talent.totals;
    close(battle.hero.attack, 120 + values.attack);
    close(battle.hero.maxHealth, 120 + values.maxHp);
    close(battle.hero.armor, 25 + values.armor);
    close(battle.hero.speed, 110 + values.moveSpeed);
    close(battle.hero.currentCritRate, 12);
    close(battle.hero.currentCritDamage, 120);
    close(battle.hero.naturalHpRegen, Math.floor(10 + values.healthRegen));
    battle.hero.initHeroAttribute();
    close(battle.hero.attack, 120 + values.attack);
    close(battle.hero.naturalHpRegen, Math.floor(10 + values.healthRegen));
    assert.equal(battle.hero.getTalentDamageBonus(false), 6);
    assert.equal(battle.hero.getTalentDamageBonus(true), 12);
});

test('怪物与首领天赋减伤分别生效，环境伤害正常结算且不会被减为负数', () => {
    /** 本局天赋账号 */
    const battle = createBattle();
    battle.app.userModel.talent.restore(33);
    battle.hero.initHeroAttribute();
    battle.app.directPlayMgr = { isActive: false };
    battle.hero.consumeDamageShield = damage => damage;
    battle.hero.playHeroHurtAudio = () => {};
    /** 普通敌方单位节点 */
    const monster = { name: '普通怪物' };
    /** 首领敌方单位节点 */
    const boss = { name: '首领' };
    battle.units.set(monster, { campId: 2, controller: { unitType: 'normal' } });
    battle.units.set(boss, { campId: 2, controller: { unitType: 'boss' } });
    /** 本次护甲的实际承伤倍率 */
    const multiplier = 1 - battle.hero.armor / (battle.hero.armor + battle.hero.armorConstant);
    // 天赋 33 级对普通怪和首领分别固定减伤 10、20，护甲在减伤后计算。
    close(battle.hero.takeDamage(50, monster), 40 * multiplier);
    close(battle.hero.takeDamage(50, boss), 30 * multiplier);
    close(battle.hero.takeDamage(50), 50 * multiplier);
    close(battle.hero.takeDamage(100, monster), 90 * multiplier);
    close(battle.hero.takeDamage(10, monster), 10);
    close(battle.hero.takeDamage(0.5, monster), 10);
});

test('局内穿脱同步技能暴击快照，保留生命、经验和已有词条，不累加旧套装', () => {
    /** 完整正式英雄与效果系统。 */
    const state = createBattle();
    const { hero, app, apply } = state;
    /** 使用正式装备模型组合完整游方套装。 */
    const { EquipmentData } = load('assets/script/model/equipmentData.ts');
    const gear = readConfig('equipmentData');
    const growth = readConfig('equipmentGrowthData');
    /** 使用正式战力计算器，提供一键穿戴需要的属性贡献明细。 */
    const { buildCombatPowerWeights, calculateCombatPower } = load('assets/script/model/combatPowerCalculator.ts');
    /** 当前装备属性战力权重。 */
    const weights = buildCombatPowerWeights(readConfig('combatPowerWeightData'));
    const equipment = new EquipmentData(() => gear, () => {}, grade => growth[grade],
        (attributes, extra = 0) => calculateCombatPower(attributes, weights, extra));
    for (const [id, row] of Object.entries(gear)) if (row.setKey === 'taoistWhite') {
        const item = equipment.addItem(Number(id))[0];
        equipment.equip(1, item.uid);
    }
    app.userModel.equipment = equipment;
    hero.initHeroAttribute();
    hero.restoreBattleExperience(2, 0, 9999);
    apply([effect('addAttack', 25)]);
    hero.currentHp = 50;
    /** 实际武器增伤在换装时更新，不重建已有技能列表。 */
    hero.getHeroWeapon = () => ({ setEquipmentLoadout() {} });
    const config = { affectedAttrIdList: [1], affectedAttrKeyList: [], affectedEntryIdList: [], rangeCoefficient: 1, castMode: 'auto' };
    /** 已应用套装和局内词条的初始结果。 */
    const before = { attack: hero.attack, critDamage: hero.currentCritDamage, level: hero.currentLevel,
        experience: hero.currentTotalBattleExperience, health: hero.currentHp };
    equipment.unequipAll(1);
    hero.refreshEquipmentAttributes();
    assert.ok(hero.attack < before.attack);
    assert.equal(hero.currentHp, Math.min(before.health, hero.maxHealth));
    assert.equal(hero.buildSkillDamageEffect(config, 100).skillDamageSnapshot.critDamage, hero.currentCritDamage);
    equipment.equipAll(1);
    hero.refreshEquipmentAttributes();
    assert.equal(hero.attack, before.attack);
    assert.equal(hero.currentCritDamage, before.critDamage);
    assert.equal(hero.currentLevel, before.level);
    assert.equal(hero.currentTotalBattleExperience, before.experience);
    assert.equal(hero.currentHp, before.health);
    assert.equal(hero.buildSkillDamageEffect(config, 100).skillDamageSnapshot.critDamage, before.critDamage);
});
