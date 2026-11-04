'use strict';
/** 按已确认方案生成候选配置及源表单元格变更清单。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
/** 当前备份与只包含本轮授权差异的变更清单。 */
const rocket = require('./backup/runtime-rocketStorm.json');
const options = require('./backup/runtime-optionData.json');
const changes = [];
for (const [id, row] of Object.entries(rocket)) if (row.skillId === 1001) {
    /** 数量和伤害沿用原值，只消除三级以上的额外范围、散布及射速成长。 */
    const values = { spawnRadius: 150, waveInterval: 0.05, explosionRadiusByLevel: [row.level >= 3 ? 50 : 37.5] };
    for (const [field, value] of Object.entries(values)) if (JSON.stringify(row[field]) !== JSON.stringify(value)) {
        changes.push({ table: 'rocketStorm', id, field, before: row[field], after: value });
        row[field] = value;
    }
}
for (const [id, row] of Object.entries(options)) if (row.optionId === 1001 && row.level === 4) {
    changes.push({ table: 'optionData', id, field: 'desc', before: row.desc, after: '飞弹伤害提升{damageByLevel:changePercent}%' });
    row.desc = '飞弹伤害提升{damageByLevel:changePercent}%';
}
assert.equal(changes.length, 9);
for (const [name, value] of [['rocketStorm', rocket], ['optionData', options]]) {
    fs.writeFileSync(__dirname + '/candidate-' + name + '.json', JSON.stringify(value, null, 2) + '\n', 'utf8');
}
fs.writeFileSync(__dirname + '/changes.json', JSON.stringify(changes, null, 2) + '\n', 'utf8');
console.log('候选已生成：8格技能参数、1格升级说明。');
