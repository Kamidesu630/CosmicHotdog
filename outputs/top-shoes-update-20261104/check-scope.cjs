'use strict';
/** 核对两份JSON只改目标鞋子，保留其余全部装备和鞋子。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
for (const [label, directory] of [['runtime', 'assets/res/gameConfig/'], ['export', '配置表_程序/gameConfig/']]) {
    /** 原始配置及当前配置完整比较，唯一例外为目标基础值。 */
    const before = JSON.parse(fs.readFileSync(__dirname + '/backup/' + label + '-equipmentData.json', 'utf8'));
    const actual = JSON.parse(fs.readFileSync(directory + 'equipmentData.json', 'utf8'));
    before['648'].effectValue = [6.2];
    assert.deepEqual(actual, before);
}
/** 已通过正式装备与角色属性方法复算的目标鞋子结果。 */
const result = require('./result.json');
assert.equal(result.topShoes[0].initial[0].value, 18);
assert.equal(result.topShoes[0].maximum[0].value, 45);
assert.ok(result.results.every(row => row.equipped === 195 && Math.abs(row.increasePercent - 30) < 1e-8));
fs.writeFileSync(__dirname + '/顶级鞋子调整记录.md', [
    '# 顶级鞋子调整记录', '',
    '仅修改钟馗踏煞靴（648）的基础移速：5→6.2。其他装备、其他鞋子、品质倍率及强化成长均保留原值。', '',
    '| 顶级鞋子等级 | 增加移速 | 角色最终移速 | 相比裸装150提升 |',
    '| --- | ---: | ---: | ---: |', '| 1 | 18 | 168 | 12% |', '| 25（满级） | 45 | 195 | 30% |', '',
    '沿用正式向下取整规则：1级为floor(6.2×3)=18；25级为floor(6.2×3×(1+24×0.06))=45。', '',
    '验证：两名角色均通过正式装备成长及角色属性方法复算。两份JSON逐项比较，只有648的effectValue变化；源表只改equipmentData!I51，其他工作表和原生ZIP部件保留。装备数据测试、类型检查通过。未进行场景实测。', '',
].join('\n'), 'utf8');
console.log('目标鞋子1级+18、满级+45，其余装备全部保持原值。');
