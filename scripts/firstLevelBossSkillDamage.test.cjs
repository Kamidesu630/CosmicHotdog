/** 测试入口与行为断言。 */
const test = require('node:test'), assert = require('node:assert/strict');
/** 正式源码方法与配置读取。 */
const { extractClass, readConfig } = require('./phase0TestHelpers.cjs');
/** 当前战斗模式、地图和弹丸伤害记录。 */
const app = { dataConfig: { getTable: readConfig }, combatData: { battleMode: 'normal', mapId: 1 } };
/** 模式枚举与发射结果。 */
const BattleMode = { NORMAL: 'normal', ENDLESS: 'endless' }, damages = [];
/** 正式直接伤害与弹幕入口。 */
const Skill = extractClass('assets/script/game/battle/systems/battleSkillSystem/bossSkill/baseEnemySkill.ts',
    ['buildScaledSkillDamage', 'buildDamageEffect', 'emitBarrage'], {
        app, BattleMode, emitEnemyBarrage: async (node, center, camp, damage) => damages.push(damage),
    });
/** 构建包含出生攻击倍率的施法者。 */
function createSkill(unitType) {
    /** 当前单位的技能运行时。 */
    const skill = Object.assign(new Skill(), { _earlyStageSkillDamageMultipliers: [0.75, 0.35, 0.55, 0.65, 0.85],
        configDamage: 100, barrageVersion: 0, node: {},
        _unitController: { baseMultiplier: 2, stageAttributeMultiplier: 1.08,
            unitData: { unitType, spawnScaling: { attack: 1.5 } } } });
    skill.caster = { campId: 2, unitData: skill._unitController.unitData };
    return skill;
}
test('前五关首领与精英直接技能及各类弹幕统一削弱且仅结算一次', async () => {
    /** 五关最终伤害保留系数。 */
    const expected = [0.15, 0.07, 0.11, 0.13, 0.17];
    for (const unitType of ['boss', 'elites']) {
        /** 当前技能和未削弱伤害。 */
        const skill = createSkill(unitType), baseline = 100 * 2 * 1.08 * 1.5;
        for (let mapId = 1; mapId <= 5; mapId++) {
            app.combatData.mapId = mapId;
            app.combatData.battleMode = BattleMode.NORMAL;
            assert.ok(Math.abs(skill.buildDamageEffect('技能伤害').value - baseline * expected[mapId - 1]) < 1e-8);
            for (const skillId of [108, 109, 211, 212, 216]) {
                await skill.emitBarrage({ skillId, damage: 100 }, {});
                assert.ok(Math.abs(damages.at(-1) - baseline * expected[mapId - 1]) < 1e-8);
            }
        }
    }
});
test('普通怪、无尽及第六关以后保持原伤害，后续首领环形弹幕保留原倍率', async () => {
    /** 未削弱的伤害基线。 */
    const baseline = 100 * 2 * 1.08 * 1.5;
    for (const unitType of ['enemy', 'elites', 'boss']) {
        /** 当前施法单位。 */
        const skill = createSkill(unitType);
        for (const mapId of [0, 6, 10, 200]) {
            app.combatData.mapId = mapId;
            app.combatData.battleMode = BattleMode.NORMAL;
            assert.equal(skill.buildScaledSkillDamage(100), baseline);
            await skill.emitBarrage({ skillId: 108, damage: 100 }, {});
            assert.equal(damages.at(-1), baseline * (unitType === 'boss'
                ? readConfig('mapData')[mapId].bossRadialBarrageDamageMultiplier : 1));
        }
        app.combatData.mapId = 1;
        app.combatData.battleMode = BattleMode.ENDLESS;
        assert.equal(skill.buildScaledSkillDamage(100), baseline);
        app.combatData.battleMode = BattleMode.NORMAL;
        if (unitType === 'enemy') assert.equal(skill.buildScaledSkillDamage(100), baseline);
    }
});
