'use strict';
/** 战斗结果与配置一致性断言 */
const assert = require('node:assert/strict');
/** 自动化测试入口 */
const { test } = require('node:test');
/** 文件与路径读取 */
const fs = require('node:fs');
const path = require('node:path');
/** 真实角色、怪物与效果系统测试环境 */
const { createBattle, effect, close } = require('./phase1CharacterAttribute.test.cjs');
/** 正式配置及项目根目录 */
const { readConfig, root, load } = require('./phase0TestHelpers.cjs');
/** 读取武器词条与武器持有的完整正式实现 */
const { loadSource } = require('./combatPowerTestHelpers.cjs');

/** 仅跳过表现服务，保留完整属性、技能命中与受击结算 */
function damageBattle() {
    /** 当前测试世界 */
    const battle = createBattle();
    battle.hero.initHeroAttribute();
    battle.app.directPlayMgr = { isActive: false };
    battle.app.combatData.heroData = { node: battle.hero.node, stats: battle.hero };
    battle.app.combatData.commonBattleHUD = null;
    battle.app.audioMgr = { playEnemyCriticalHitClip() {}, playEnemyHurtClip() {} };
    battle.app.taskSystem.recordTaskProgressByAdd = () => {};
    battle.hero.refreshDamageShieldUi = () => {};
    battle.hero.playHeroHurtAudio = () => {};
    return battle;
}

/** 注册使用正式受击方法的敌人 */
function enemy(battle, armor = 1000, type = 'enemy') {
    /** 敌人实际属性组件 */
    const target = new battle.UnitStats();
    target.node = { name: '伤害测试敌人', isValid: true };
    target.unitController = { campId: 2, unitType: type, unitData: { gmLockHp: false }, activateBossHatredByPlayerAttack() {} };
    target._baseArmor = armor;
    target._baseMaxHealth = 10000;
    target._currentHealth = 10000;
    target.hitFlashRed = () => {};
    target.onCurrentHealthChanged = () => {};
    target.onCurrentHealthZero = () => { target._isDead = true; };
    battle.units.set(target.node, { unitId: battle.units.size + 1, node: target.node, stats: target, campId: 2, controller: target.unitController });
    return target;
}

/** 不继承暴击的普通主动技能，避免随机样本干扰结算顺序 */
const skill = { affectedAttrIdList: [], affectedAttrKeyList: [], affectedEntryIdList: [], rangeCoefficient: 1, castMode: 'manual' };

test('绿色武器定向增伤进入真实施法与命中链路，同池加算且不影响其他技能', async context => {
    /** 固定不触发随机暴击，专门核对技能增伤 */
    context.mock.method(Math, 'random', () => 0.99);
    /** 实际英雄、敌人及效果系统 */
    const battle = damageBattle();
    /** 正式词条整理器 */
    const { WeaponEntryRuntimeData } = loadSource('assets/script/cfg/weaponEntryRuntimeData.ts');
    const runtime = new WeaponEntryRuntimeData({ async ensureLoaded() {}, getTable: readConfig });
    await runtime.ensureInitialized();
    /** 从武器绑定生成真实的基础及进化技能索引 */
    const { HeroWeapon } = loadSource('assets/script/game/entity/hero/heroWeapon.ts', { weaponEntryRuntimeData: runtime });
    /** 初始化及局内重读使用同一份装备绑定。 */
    const loadout = { entryId: 1006, skillDamageBonusPercent: 20 };
    battle.app.combatData.battleEquipment.getWeaponLoadout = () => loadout;
    const weapon = new HeroWeapon(loadout);
    /** 通过正式初始化方法将武器及增伤接入实际英雄 */
    battle.hero.getHeroWeapon = () => weapon;
    battle.hero.constructor.prototype.initializeHeroWeapon.call(battle.hero);
    /** 同一无护甲目标，避免目标状态影响前后比较 */
    const target = enemy(battle, 0);
    /** 未绑定技能与绑定基础技能的施法数据 */
    const otherSkill = { ...skill, skillId: 1002 };
    const boundSkill = { ...skill, skillId: 1006 };
    const base = battle.hero.buildSkillDamageEffect(otherSkill, 100);
    const boosted = battle.hero.buildSkillDamageEffect(boundSkill, 100);
    assert.equal(boosted.skillDamageSnapshot.bonusPercent - base.skillDamageSnapshot.bonusPercent, 20);
    /** 正式技能命中上下文 */
    const contextData = { sourceType: 'skill', sourceId: 1006, casterNode: battle.hero.node };
    const baseDamage = battle.system.battleEffect.applyDamage(base, target.node, contextData);
    close(battle.system.battleEffect.applyDamage(boosted, target.node, contextData), baseDamage * 1.2);
    battle.apply([effect('addSkillDamagePct', 30)], 'outGameUpgrade', 1);
    const stacked = battle.hero.buildSkillDamageEffect(boundSkill, 100);
    close(battle.system.battleEffect.applyDamage(stacked, target.node, contextData), baseDamage * 1.5);
    assert.equal(battle.hero.buildSkillDamageEffect(otherSkill, 100).skillDamageSnapshot.bonusPercent, 30);
    assert.equal(battle.hero.buildSkillDamageEffect({ ...boundSkill, skillId: 10006 }, 100).skillDamageSnapshot.bonusPercent, 50);
    // 已发射的技能仍保持施法快照，不因后续属性变化被再次放大。
    close(battle.system.battleEffect.applyDamage(boosted, target.node, contextData), baseDamage * 1.2);
});

test('护心镜六档为独立免伤，升级替换、降级、移除与重新入局不残留', async () => {
    /** 当前账号与实际词条配置 */
    const battle = damageBattle();
    /** 正式护心镜六级数据 */
    const rows = Object.values(readConfig('optionData')).filter(row => row.optionId === 102).sort((a, b) => a.level - b.level);
    assert.deepEqual(rows.map(row => row.value), [3, 6, 9, 12, 15, 18]);
    assert.ok(rows.every(row => row.entryKey === 'damageReduction' && row.effectId === 48 && row.desc.includes('{value}%')));
    assert.equal(readConfig('effectData')[48].effectKey, 'addDamageReduction');
    /** 正式配置加载链路，核对六档免伤效果 */
    const dataConfig = { getTable: readConfig, async ensureLoaded() {} };
    /** 正式效果及词条索引构造器 */
    const { EffectRuntimeData } = load('assets/script/cfg/effectRuntimeData.ts');
    const { EntryRuntimeData } = load('assets/script/cfg/entryRuntimeData.ts');
    /** 实际运行时索引 */
    const runtime = new EntryRuntimeData(dataConfig, new EffectRuntimeData(dataConfig));
    await runtime.ensureInitialized();
    battle.entries.set(102, runtime.getEntryRuntime(102));
    /** 护心镜不应改变的原始护甲 */
    const armor = battle.hero.armor;
    for (let level = 1; level <= rows.length; level++) {
        battle.hero.applyEntryLevelReward(battle.entries.get(102).levelMap.get(level));
        close(battle.hero.damageReductionPercent, rows[level - 1].value);
        close(battle.hero.armor, armor);
    }
    battle.hero.updateEntryLevelDirect(102, 1);
    close(battle.hero.damageReductionPercent, 3);
    battle.hero.removeEntryDirect(102);
    close(battle.hero.damageReductionPercent, 0);
    battle.apply([effect('addDamageReduction', 50)]);
    battle.hero.initHeroAttribute();
    close(battle.hero.damageReductionPercent, 0);
});

test('护心镜保留小数百分点，多来源相加后按角色免伤规则向下取整', async () => {
    /** 仅在本次测试使用的独立配置副本中模拟小数档位。 */
    const options = readConfig('optionData');
    Object.values(options).find(row => row.optionId === 102 && row.level === 1).value = 4.8;
    /** 其余表仍从项目配置加载。 */
    const config = { getTable: name => name === 'optionData' ? options : readConfig(name), async ensureLoaded() {} };
    /** 正式效果与词条加载器。 */
    const { EffectRuntimeData } = load('assets/script/cfg/effectRuntimeData.ts');
    const { EntryRuntimeData } = load('assets/script/cfg/entryRuntimeData.ts');
    /** 通过实际发奖链路核对小数精度。 */
    const runtime = new EntryRuntimeData(config, new EffectRuntimeData(config));
    await runtime.ensureInitialized();
    /** 本轮独立战斗。 */
    const battle = damageBattle();
    battle.entries.set(102, runtime.getEntryRuntime(102));
    /** 词条层不应提前截断，最终属性按 CharacterAttributeState 的规则取整。 */
    const level = battle.entries.get(102).levelMap.get(1);
    close(level.effectList[0].value, 4.8);
    battle.hero.applyEntryLevelReward(level);
    close(battle.hero.damageReductionPercent, 4);
    battle.apply([effect('addDamageReduction', 0.5)], 'outGameUpgrade', 1);
    close(battle.hero.damageReductionPercent, 5);
});

test('免伤跨来源加算后限制八成，超限临时效果到期恢复真实剩余值', () => {
    /** 完整效果生命周期 */
    const battle = damageBattle();
    battle.apply([effect('addDamageReduction', 20)], 'outGameUpgrade', 1);
    battle.apply([effect('addDamageReduction', 30)], 'entry', 102);
    close(battle.hero.damageReductionPercent, 50);
    battle.apply([effect('addDamageReduction', 60, 1)], 'skill', 9);
    close(battle.hero.damageReductionPercent, 80);
    battle.app.combatData.battleTimeSystem.deltaSeconds = 1;
    battle.app.combatData.battleTimeSystem.elapsedSeconds = 1;
    battle.system.update(1);
    close(battle.hero.damageReductionPercent, 50);
    battle.apply([effect('addDamageReduction', -100)], 'skill', 10);
    close(battle.hero.damageReductionPercent, 0);
});

test('怪物近战、弹丸共用受击入口，护甲与免伤相乘，锁血模式使用相同结果', () => {
    /** 当前目标与英雄攻击来源 */
    const battle = damageBattle();
    /** 千点护甲将入伤减半 */
    const target = enemy(battle);
    target.addDamageReduction(20);
    close(target.takeDamage(100, battle.hero.node), 40);
    close(target.currentHp, 9960);
    target.addDamageReduction(100);
    close(target.takeDamage(100, battle.hero.node), 10);
    target.unitController.unitData.gmLockHp = true;
    close(target.takeDamage(100, battle.hero.node), 10);
    close(target.currentHp, 9950);
    target.unitController.unitData.gmLockHp = false;
    close(target.takeDamage(-10, battle.hero.node), 0);
    close(target.currentHp, 9950);
});

test('技能、彩词条、套装与眩晕增伤同池加算，不重复放大或重复暴击', () => {
    /** 正式技能命中与敌人受击链路 */
    const battle = damageBattle();
    /** 精英满足套装条件，护甲一千 */
    const target = enemy(battle, 1000, 'elites');
    /** 套装配置四件生效的普通增伤 */
    const set = readConfig('equipmentSetData')[4];
    battle.hero.equipmentSetEffects = new battle.hero.equipmentSetEffects.constructor(battle.hero, [{ row: set, count: 4 }]);
    battle.app.combatData.colorAffixId = 214;
    battle.system.isUnitStunned = () => true;
    battle.apply([effect('addSkillDamagePct', 20)], 'outGameUpgrade', 1);
    battle.apply([effect('addSkillDamagePct', 30)], 'entry', 101);
    /** 锁定仅按攻击计算的进攻快照 */
    const cast = battle.hero.buildSkillDamageEffect(skill, 100);
    target.addDamageReduction(20);
    /** 普通五成、彩五成、套装两成、眩晕三成，共一百五十个百分点 */
    close(battle.system.battleEffect.applyDamage(cast, target.node,
        { sourceType: 'skill', sourceId: 101, casterNode: battle.hero.node, damageBonusWhenTargetStunnedPct: 30 }), 120);
    close(target.currentHp, 9880);
    /** 非技能伤害仅接收彩词条与套装目标条件一次 */
    close(target.takeDamage(100, battle.hero.node), 68);
    /** 套装触发伤害不递归应用彩词条和法衣增伤 */
    close(target.takeDamage(100, battle.hero.node, false, 0, true), 40);
});

test('进攻快照保持施法值，目标免伤在每次命中实时读取，暴击只应用一次', () => {
    /** 相同施法跨多个命中的实际战斗 */
    const battle = damageBattle();
    /** 目标一千护甲 */
    const target = enemy(battle);
    battle.apply([effect('addCritRate', 100), effect('addSkillDamagePct', 20)]);
    /** 满继承技能的必定暴击快照 */
    const cast = battle.hero.buildSkillDamageEffect({ ...skill, affectedAttrIdList: [1] }, 100);
    /** 本次快照的基础攻击一百二十、增伤两成、额外暴伤一百一十个百分点 */
    const expected = 120 * 1.2 * 2.1 / 2;
    close(battle.system.battleEffect.applyDamage(cast, target.node,
        { sourceType: 'skill', sourceId: 101, casterNode: battle.hero.node }), expected);
    battle.apply([effect('addAttack', 500), effect('addSkillDamagePct', 80)]);
    target.addDamageReduction(20);
    close(battle.system.battleEffect.applyDamage(cast, target.node,
        { sourceType: 'skill', sourceId: 101, casterNode: battle.hero.node }), expected * 0.8);
    target.addDamageReduction(-20);
    close(battle.system.battleEffect.applyDamage(cast, target.node,
        { sourceType: 'skill', sourceId: 101, casterNode: battle.hero.node }), expected);
});

test('天赋固定减伤先于防御，护盾消耗实际伤害，阻挡后不再次减免', () => {
    /** 高血量英雄与不同类型的攻击来源 */
    const battle = damageBattle();
    battle.apply([effect('addMaxHp', 1000)]);
    /** 将英雄护甲明确设置为一千 */
    const armorDelta = 1000 - battle.hero.armor;
    battle.apply([effect('addArmor', armorDelta), effect('addDamageReduction', 20)]);
    battle.hero._talentMonsterDamageReduction = 10;
    battle.hero._talentBossDamageReduction = 30;
    /** 普通敌人和首领分别触发天赋固定减伤 */
    const monster = enemy(battle, 0);
    const boss = enemy(battle, 0, 'boss');
    battle.hero.addEquipmentSetShield(10, 100);
    battle.hero.applyDamageShield(15, 5);
    /** 实际入伤三十六，先用套装盾十点，再用技能盾十五点，扣血十一 */
    close(battle.hero.takeDamage(100, monster.node), 11);
    close(battle.hero.totalDamageShield, 0);
    close(battle.hero.takeDamage(100, boss.node), 28);
    close(battle.hero.takeDamage(100), 40);
    // 十倍数值换算后，英雄有效受击最低为十点，护盾仍可吸收。
    close(battle.hero.takeDamage(5, monster.node), 10);
    battle.hero.addEquipmentSetShield(5, 100);
    /** 阻挡器看到的是防御和护盾之后剩余的实际伤害 */
    let blockedDamage = 0;
    battle.hero._damageBlockerMap.set('测试阻挡', damage => { blockedDamage = damage; return true; });
    close(battle.hero.takeDamage(100, monster.node), 0);
    close(blockedDamage, 31);
    close(battle.hero.totalDamageShield, 0);
});

test('无敌和死亡不消耗护盾；普通小额伤害保留小数，不强制最低一点', () => {
    /** 实际角色防御入口 */
    const battle = damageBattle();
    battle.hero.addEquipmentSetShield(10, 100);
    battle.hero.isInvincibleActive = () => true;
    close(battle.hero.takeDamage(100), 0);
    close(battle.hero.totalDamageShield, 10);
    battle.hero.isInvincibleActive = () => false;
    battle.hero._isDead = true;
    close(battle.hero.takeDamage(100), 0);
    close(battle.hero.totalDamageShield, 10);
    /** 零护甲零免伤的敌人保留零点五伤害 */
    const target = enemy(battle, 0);
    close(target.takeDamage(0.5), 0.5);
});

test('程序配置源与游戏资源中的效果及词条数据一致', () => {
    for (const name of ['optionData', 'effectData']) {
        /** 可重新导出的程序配置源 */
        const source = JSON.parse(fs.readFileSync(path.join(root, '配置表_程序/gameConfig', name + '.json'), 'utf8'));
        assert.deepEqual(source, readConfig(name));
    }
});
