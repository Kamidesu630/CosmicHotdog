'use strict';
/** 血参由固定回血改为自然回血百分比，满级增加200%。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
/** 以本轮源表及JSON为基准，未落地的减半候选不参与本轮修改。 */
const directory = __dirname;
const values = [30, 60, 90, 120, 160, 200];
fs.mkdirSync(directory + '/backup', { recursive: true });
fs.copyFileSync('配置表_程序/词条系统.xlsx', directory + '/backup/词条系统.xlsx');
for (const [label, source] of [['runtime', 'assets/res/gameConfig/'], ['export', '配置表_程序/gameConfig/']]) {
    fs.copyFileSync(source + 'optionData.json', directory + '/backup/' + label + '-optionData.json');
}
const candidate = JSON.parse(fs.readFileSync(directory + '/backup/runtime-optionData.json', 'utf8').replace(/^\uFEFF/, ''));
const changes = [];
for (const [id, row] of Object.entries(candidate)) if (row.optionId === 113) {
    assert.equal(row.name, '血参');
    assert.equal(row.effectId, 46);
    for (const [field, value] of Object.entries({ effectId: 44, value: values[row.level - 1], desc: '自然回血量提升{value}%' })) {
        changes.push({ table: 'optionData', id, field, before: row[field], after: value });
        row[field] = value;
    }
}
assert.equal(changes.length, 18);
fs.writeFileSync(directory + '/candidate-optionData.json', JSON.stringify(candidate, null, 2) + '\n', 'utf8');
fs.writeFileSync(directory + '/changes.json', JSON.stringify(changes, null, 2) + '\n', 'utf8');
console.log('血参百分比候选：30/60/90/120/160/200，共18格。');
