'use strict';
/** 读取当前配置，以正式装备成长和角色属性方法核对鞋子移速。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { readConfig, extractClass } = require('../../scripts/phase0TestHelpers.cjs');
const { loadSource } = require('../../scripts/combatPowerTestHelpers.cjs');
/** 装备、品质成长、角色及正式属性计算类。 */
const equipment = readConfig('equipmentData');
const growth = readConfig('equipmentGrowthData');
const heroes = readConfig('heroData');
const Equipment = extractClass('assets/script/model/equipmentData.ts', ['getInstanceAttributes'], {}, true);
const { CharacterAttributeState } = loadSource('assets/script/game/battle/attribute/characterAttributeState.ts');
const model = Object.assign(new Equipment(), { getRow: id => equipment[id], _getGrowth: grade => growth[grade] });
/** 最高品质与每双鞋的正式满级属性。 */
const maxGrade = Math.max(...Object.values(equipment).filter(row => row.itemType === 'legs').map(row => row.grade));
const shoes = Object.entries(equipment).filter(([, row]) => row.itemType === 'legs').map(([id, row]) => ({
    id, name: row.name, grade: row.grade, maxLevel: growth[row.grade].maxLevel,
    initial: model.getInstanceAttributes({ itemId: Number(id) }, row.initEnhanceLevel),
    maximum: model.getInstanceAttributes({ itemId: Number(id) }, growth[row.grade].maxLevel),
}));
const topShoes = shoes.filter(row => row.grade === maxGrade);
/** 以两名角色分别验证无其他装备、天赋或词条的最终移速。 */
const results = Object.values(heroes).map(hero => {
    /** 与角色基础值相同的完整属性入口。 */
    const state = new CharacterAttributeState({ attack: hero.baseAttack, critRate: hero.baseCritRate,
        critDamage: hero.baseCritDamage, armor: hero.armor, moveSpeed: hero.speed, maxHp: hero.health,
        pickupRange: hero.pickupRadius, hpRegen: hero.hpRegen, attackInterval: hero.baseAttackAnim,
        attackRange: 100, skillRange: 100 });
    const naked = state.get('moveSpeed');
    const contribution = topShoes[0].maximum.find(row => row.key === 'moveSpeed').value;
    state.setEquipment({ attack: 0, armor: 0, maxHp: 0, moveSpeed: contribution, critRate: 0, critDamage: 0 });
    const equipped = state.get('moveSpeed');
    assert.equal(naked, 150);
    assert.equal(equipped, 186);
    return { hero: hero.name, naked, contribution, equipped, increasePercent: (equipped / naked - 1) * 100 };
});
fs.writeFileSync(__dirname + '/result.json', JSON.stringify({ maxGrade, topShoes, shoes, results }, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({ topShoes, results }, null, 2));
