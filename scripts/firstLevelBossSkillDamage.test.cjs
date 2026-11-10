/** 正式测试入口与断言。 */
const test = require('node:test'), assert = require('node:assert/strict');
/** 直接执行正式技能伤害方法，只隔离引擎初始化。 */
const { extractClass } = require('./phase0TestHelpers.cjs');
/** 当前测试使用的战斗环境。 */
const app = { combatData: { battleMode: 'normal', mapId: 1 } };
/** 模式枚举替代引擎依赖。 */
const BattleMode = { NORMAL: 'normal', ENDLESS: 'endless' };
/** 正式伤害计算与标准伤害效果构建方法。 */
const Skill = extractClass('assets/script/game/battle/systems/battleSkillSystem/bossSkill/baseEnemySkill.ts',
    ['buildScaledSkillDamage', 'buildDamageEffect'], { app, BattleMode });

test('第一关Boss技能及弹幕共用伤害入口，原倍率结算后仅降低25%', () => {
    /** 含波次、全局与出生攻击倍率的真实计算输入。 */
    const skill = Object.assign(new Skill(), { _firstLevelBossSkillDamageMultiplier: 0.75, configDamage: 100,
        _unitController: { baseMultiplier: 2, stageAttributeMultiplier: 1.08,
            unitData: { unitType: 'boss', spawnScaling: { attack: 1.5 } } } });
    /** 减伤前的技能伤害基线。 */
    const originalDamage = 100 * 2 * 1.08 * 1.5;
    app.combatData.battleMode = BattleMode.NORMAL;
    app.combatData.mapId = 1;
    assert.equal(skill.buildScaledSkillDamage(100), originalDamage * 0.75);
    assert.equal(skill.buildDamageEffect('首领技能').value, originalDamage * 0.75);
    assert.equal(skill.buildScaledSkillDamage(200), originalDamage * 2 * 0.75);
    for (const id of [0, 2, 5, 200]) {
        app.combatData.mapId = id;
        assert.equal(skill.buildScaledSkillDamage(100), originalDamage);
    }
    app.combatData.mapId = 1;
    app.combatData.battleMode = BattleMode.ENDLESS;
    assert.equal(skill.buildScaledSkillDamage(100), originalDamage);
    app.combatData.battleMode = BattleMode.NORMAL;
    for (const unitType of ['enemy', 'elites']) {
        skill._unitController.unitData.unitType = unitType;
        assert.equal(skill.buildScaledSkillDamage(100), originalDamage);
    }
});
