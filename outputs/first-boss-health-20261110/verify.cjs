'use strict';
/** 原配置与源表核对工具 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const XLSX = require('../../extensions/excel-to-json-plugin/node_modules/xlsx');
/** 逐字段确认只调整第一关首领生命 */
for (const root of ['assets/res/gameConfig', '配置表_程序/gameConfig']) {
    const before = JSON.parse(fs.readFileSync(`outputs/first-boss-health-20261110/backup/${root}/mapData.json`, 'utf8'));
    const after = JSON.parse(fs.readFileSync(`${root}/mapData.json`, 'utf8'));
    before[1].bossAttributeMultiplier[0] = Number((before[1].bossAttributeMultiplier[0] * 0.7).toFixed(10));
    assert.deepEqual(after, before, root);
}
/** 全部页签内容与公式保持原样，仅改变目标单元格 */
const original = XLSX.readFile('outputs/first-boss-health-20261110/backup.xlsx');
const current = XLSX.readFile('配置表_程序/地图关卡表2.xlsx');
assert.deepEqual(current.SheetNames, original.SheetNames);
for (const name of original.SheetNames) {
    const expected = XLSX.utils.sheet_to_json(original.Sheets[name], { header: 1, defval: null, raw: true });
    const actual = XLSX.utils.sheet_to_json(current.Sheets[name], { header: 1, defval: null, raw: true });
    if (name === 'mapData') {
        const row = expected.find(value => value[0] === 1);
        const column = expected[0].indexOf('bossAttributeMultiplier');
        const scaling = row[column].split(',').map(Number);
        scaling[0] = Number((scaling[0] * 0.7).toFixed(10));
        row[column] = scaling.join(',');
    }
    assert.deepEqual(actual, expected, name);
    for (const [address, cell] of Object.entries(original.Sheets[name])) {
        if (cell.f !== undefined) assert.equal(current.Sheets[name][address].f, cell.f, `${name}/${address}`);
    }
}
console.log('核对通过：第一关首领生命降至当前70%，源表与两份JSON一致，其他属性、关卡、页签内容及公式均不变。');
