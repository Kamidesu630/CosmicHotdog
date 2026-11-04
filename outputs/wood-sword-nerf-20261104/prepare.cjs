'use strict';
/** 桃木剑每级增伤由6个百分点降为4个百分点，仅修改六个数值。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
/** 源表、两份原始配置与候选。 */
const directory = __dirname;
fs.mkdirSync(directory + '/backup', { recursive: true });
fs.copyFileSync('配置表_程序/词条系统.xlsx', directory + '/backup/词条系统.xlsx');
for (const [label, source] of [['runtime', 'assets/res/gameConfig/'], ['export', '配置表_程序/gameConfig/']]) {
    fs.copyFileSync(source + 'optionData.json', directory + '/backup/' + label + '-optionData.json');
}
const candidate = JSON.parse(fs.readFileSync(directory + '/backup/runtime-optionData.json', 'utf8').replace(/^\uFEFF/, ''));
const changes = [];
for (const [id, row] of Object.entries(candidate)) if (row.optionId === 101) {
    assert.equal(row.name, '桃木剑');
    assert.equal(row.value, row.level * 6);
    changes.push({ table: 'optionData', id, field: 'value', before: row.value, after: row.level * 4 });
    row.value = row.level * 4;
}
assert.equal(changes.length, 6);
fs.writeFileSync(directory + '/candidate-optionData.json', JSON.stringify(candidate, null, 2) + '\n', 'utf8');
fs.writeFileSync(directory + '/changes.json', JSON.stringify(changes, null, 2) + '\n', 'utf8');
console.log('六级桃木剑候选：4、8、12、16、20、24。');
