'use strict';
/** 将已确认的火弓升级方案转换为候选及逐格变更清单。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
/** 从写回前备份读取，避免重复执行累积修改。 */
const bow = require('./backup/runtime-fireBow.json');
const options = require('./backup/runtime-optionData.json');
const changes = [];
for (const [id, row] of Object.entries(bow)) if (row.skillId === 1007) {
    /** 五级保留原箭伤58%，其他等级箭伤40%，每次升级只叠加确认的效果。 */
    const values = { damage: [row.level === 5 ? 58 : 40], cooldown: [2.5],
        waveCountByLevel: [row.level === 1 ? 1 : 2], dotRadius: 48,
        dotDamageByLevel: [row.level <= 2 ? 25 : row.level === 5 ? 42 : 35],
        slowPercentByLevel: [row.level === 5 ? 15 : 0] };
    for (const [field, value] of Object.entries(values)) if (JSON.stringify(row[field]) !== JSON.stringify(value)) {
        changes.push({ table: 'fireBow', id, field, before: row[field], after: value });
        row[field] = value;
    }
}
for (const [id, row] of Object.entries(options)) if (row.optionId === 1007 && (row.level === 3 || row.level === 5)) {
    /** 描述覆盖真实变更，避免三级承诺冷却减少或五级漏掉箭伤提升。 */
    const desc = row.level === 3 ? '火圈伤害提升至{dotDamageByLevel}%攻击力/次'
        : '火符咒伤害提升至{damageByLevel}%攻击力，火圈伤害提升至{dotDamageByLevel}%攻击力/次，并减速{slowPercentByLevel}%';
    changes.push({ table: 'optionData', id, field: 'desc', before: row.desc, after: desc });
    row.desc = desc;
}
assert.equal(changes.length, 22);
for (const [name, value] of [['fireBow', bow], ['optionData', options]]) {
    fs.writeFileSync(__dirname + '/candidate-' + name + '.json', JSON.stringify(value, null, 2) + '\n', 'utf8');
}
fs.writeFileSync(__dirname + '/changes.json', JSON.stringify(changes, null, 2) + '\n', 'utf8');
console.log('候选已生成：20格技能参数、2格升级说明。');
