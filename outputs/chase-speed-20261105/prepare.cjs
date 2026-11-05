'use strict';
/** 调低狼、飞龙和月升狼追速倍率，保留速度下限及上限倍率。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
const XLSX = require('../../extensions/excel-to-json-plugin/node_modules/xlsx');
/** 本轮备份和唯一允许修改的三个字段。 */
const directory = __dirname;
fs.mkdirSync(directory + '/backup', { recursive: true });
fs.copyFileSync('配置表_程序/游戏基础参数.xlsx', directory + '/backup/游戏基础参数.xlsx');
for (const [label, source] of [['runtime', 'assets/res/gameConfig/'], ['export', '配置表_程序/gameConfig/']]) {
    fs.copyFileSync(source + 'gameRules.json', directory + '/backup/' + label + '-gameRules.json');
}
const candidate = JSON.parse(fs.readFileSync(directory + '/backup/runtime-gameRules.json', 'utf8').replace(/^\uFEFF/, ''));
const changes = [];
for (const [field, before, value] of [['wolfPlayerSpeedMultiplier', 1.25, 1.1],
    ['dragonPlayerSpeedMultiplier', 1.25, 1.1], ['moonriseWolfPlayerSpeedMultiplier', 1.35, 1.2]]) {
    assert.equal(candidate[1][field], before);
    changes.push({ table: 'gameRules', id: '1', field, before, after: value });
    candidate[1][field] = value;
}
fs.writeFileSync(directory + '/candidate-gameRules.json', JSON.stringify(candidate, null, 2) + '\n', 'utf8');
fs.writeFileSync(directory + '/changes.json', JSON.stringify(changes, null, 2) + '\n', 'utf8');
/** 显式核对源表页签位置，原生包恢复只替换该页签。 */
const workbook = XLSX.readFile(directory + '/backup/游戏基础参数.xlsx');
assert.equal(workbook.SheetNames[0], 'gameRules');
console.log('源表页签：', workbook.SheetNames, '三项追速候选：1.10、1.10、1.20。');
