'use strict';
/** 血参每级固定回血减半，仅修改六个数值。 */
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
for (const [id, row] of Object.entries(candidate)) if (row.optionId === 113) {
    assert.equal(row.name, '血参');
    assert.equal(row.value, row.level * 10);
    changes.push({ table: 'optionData', id, field: 'value', before: row.value, after: row.level * 5 });
    row.value = row.level * 5;
}
assert.equal(changes.length, 6);
fs.writeFileSync(directory + '/candidate-optionData.json', JSON.stringify(candidate, null, 2) + '\n', 'utf8');
fs.writeFileSync(directory + '/changes.json', JSON.stringify(changes, null, 2) + '\n', 'utf8');
console.log('六级血参候选：5、10、15、20、25、30。');

