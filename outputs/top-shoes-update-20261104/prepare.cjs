'use strict';
/** 只调整钟馗踏煞靴，备份源表及两份JSON并定位单元格。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
const XLSX = require('../../extensions/excel-to-json-plugin/node_modules/xlsx');
/** 本轮目录和装备源表。 */
const directory = __dirname;
const file = '物品表.xlsx';
const workbook = XLSX.readFile('配置表_程序/' + file, { cellStyles: true });
assert.ok(workbook.SheetNames.includes('equipmentData'));
fs.mkdirSync(directory + '/backup', { recursive: true });
fs.copyFileSync('配置表_程序/' + file, directory + '/backup/' + file);
for (const [label, source] of [['runtime', 'assets/res/gameConfig/'], ['export', '配置表_程序/gameConfig/']]) {
    fs.copyFileSync(source + 'equipmentData.json', directory + '/backup/' + label + '-equipmentData.json');
}
/** 原始配置及只允许变化的一个字段。 */
const candidate = JSON.parse(fs.readFileSync(directory + '/backup/runtime-equipmentData.json', 'utf8'));
assert.equal(candidate['648'].name, '钟馗踏煞靴');
assert.equal(candidate['648'].grade, 5);
assert.deepEqual(candidate['648'].effectValue, [5]);
candidate['648'].effectValue = [6.2];
fs.writeFileSync(directory + '/candidate-equipmentData.json', JSON.stringify(candidate, null, 2) + '\n', 'utf8');
fs.writeFileSync(directory + '/changes.json', JSON.stringify([{ table: 'equipmentData', id: '648', field: 'effectValue', before: [5], after: [6.2] }], null, 2) + '\n', 'utf8');
/** 从真实源表查找编号与数值字段，不使用固定行号。 */
const rows = XLSX.utils.sheet_to_json(workbook.Sheets.equipmentData, { header: 1, defval: null });
const row = rows.findIndex(values => String(values[0]) === '648');
const column = rows[0].indexOf('effectValue');
assert.ok(row >= 3 && column >= 0);
console.log(JSON.stringify({ sheets: workbook.SheetNames, sheetIndex: workbook.SheetNames.indexOf('equipmentData') + 1, row: row + 1, column: column + 1, address: XLSX.utils.encode_cell({ r: row, c: column }) }));
