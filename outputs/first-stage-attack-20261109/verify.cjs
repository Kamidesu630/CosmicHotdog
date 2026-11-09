'use strict';
/** 本轮配置范围核对工具 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const XLSX = require('../../extensions/excel-to-json-plugin/node_modules/xlsx');
/** 只允许两项攻击倍率变化，其他关卡和字段逐项保持一致 */
for (const root of ['assets/res/gameConfig', '配置表_程序/gameConfig']) {
    const before = JSON.parse(fs.readFileSync(`outputs/first-stage-attack-20261109/backup/${root}/mapData.json`, 'utf8'));
    const after = JSON.parse(fs.readFileSync(`${root}/mapData.json`, 'utf8'));
    before[1].eliteAttributeMultiplier[1] = Number((before[1].eliteAttributeMultiplier[1] * 0.4).toFixed(6));
    before[1].bossAttributeMultiplier[1] = Number((before[1].bossAttributeMultiplier[1] * 0.4).toFixed(6));
    assert.deepEqual(after, before, root);
}
/** 检查源表全部页签、数值与公式，排除无关修改 */
const original = XLSX.readFile('outputs/first-stage-attack-20261109/backup.xlsx');
const current = XLSX.readFile('配置表_程序/地图关卡表2.xlsx');
assert.deepEqual(current.SheetNames, original.SheetNames);
for (const name of original.SheetNames) {
    const expected = XLSX.utils.sheet_to_json(original.Sheets[name], { header: 1, defval: null, raw: true });
    const actual = XLSX.utils.sheet_to_json(current.Sheets[name], { header: 1, defval: null, raw: true });
    if (name === 'mapData') {
        const row = expected.find(value => value[0] === 1);
        for (const field of ['eliteAttributeMultiplier', 'bossAttributeMultiplier']) {
            const column = expected[0].indexOf(field);
            const scaling = row[column].split(',').map(Number);
            scaling[1] = Number((scaling[1] * 0.4).toFixed(6));
            row[column] = scaling.join(',');
        }
    }
    assert.deepEqual(actual, expected, name);
    for (const [address, cell] of Object.entries(original.Sheets[name])) {
        if (cell.f !== undefined) assert.equal(current.Sheets[name][address].f, cell.f, `${name}/${address}`);
    }
}
console.log('核对通过：仅第一关精英、首领攻击倍率乘以0.4，其他JSON字段、源表页签内容和公式均不变。');
