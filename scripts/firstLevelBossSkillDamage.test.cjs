/** 正式测试入口与断言。 */
const test = require('node:test'), assert = require('node:assert/strict');
/** 直接执行正式技能伤害方法，只隔离引擎初始化。 */
const { extractClass, readConfig } = require('./phase0TestHelpers.cjs');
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

test('第二、第三关首领环形弹幕分别保留30%和50%伤害，其他来源保持原伤害', async () => {
    /** 使用运行配置的独立战斗环境 */
    const context = { dataConfig: { getTable: readConfig }, combatData: { battleMode: BattleMode.NORMAL, mapId: 2 } };
    /** 弹丸发射边界记录最终伤害，实际倍率执行正式方法 */
    const damages = [];
    const Barrage = extractClass('assets/script/game/battle/systems/battleSkillSystem/bossSkill/baseEnemySkill.ts',
        ['emitBarrage'], { app: context, BattleMode, emitEnemyBarrage: async (node, center, camp, damage) => damages.push(damage) });
    /** 模拟已完成既有出生及波次倍率计算的伤害 */
    const barrage = Object.assign(new Barrage(), { barrageVersion: 0, node: {},
        caster: { campId: 2, unitData: { unitType: 'boss' } }, buildScaledSkillDamage: damage => damage * 2 });
    for (const [mapId, skillId, unitType, mode, expected] of [
        [2,108,'boss',BattleMode.NORMAL,0.3], [3,108,'boss',BattleMode.NORMAL,0.5],
        [1,108,'boss',BattleMode.NORMAL,1], [4,108,'boss',BattleMode.NORMAL,1],
        [2,109,'boss',BattleMode.NORMAL,1], [3,216,'boss',BattleMode.NORMAL,1],
        [2,108,'elites',BattleMode.NORMAL,1], [3,108,'boss',BattleMode.ENDLESS,1],
    ]) {
        context.combatData.mapId = mapId;
        context.combatData.battleMode = mode;
        barrage.caster.unitData.unitType = unitType;
        await barrage.emitBarrage({ skillId, damage: 780 }, {});
        assert.equal(damages.at(-1), 780 * 2 * expected);
    }
});
