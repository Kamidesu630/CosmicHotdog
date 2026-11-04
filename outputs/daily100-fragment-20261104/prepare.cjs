'use strict';
/** 只替换每日活跃100档的复活币，保持数量与其余奖励原值。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
const XLSX = require('../../extensions/excel-to-json-plugin/node_modules/xlsx');
/** 本轮配置、源表和候选变更清单。 */
const directory = __dirname;
const name = 'taskActivityRewardData';
const workbook = XLSX.readFile('配置表_程序/任务表.xlsx', { cellStyles: true });
fs.mkdirSync(directory + '/backup', { recursive: true });
fs.copyFileSync('配置表_程序/任务表.xlsx', directory + '/backup/任务表.xlsx');
for (const [label, source] of [['runtime', 'assets/res/gameConfig/'], ['export', '配置表_程序/gameConfig/']]) {
    fs.copyFileSync(source + name + '.json', directory + '/backup/' + label + '-' + name + '.json');
}
/** 按每日类型和100活跃定位，禁止误改每周100档。 */
const candidate = JSON.parse(fs.readFileSync(directory + '/backup/runtime-' + name + '.json', 'utf8'));
const targets = Object.entries(candidate).filter(([, row]) => row.activityType === 'daily' && row.requiredPoint === 100);
assert.equal(targets.length, 1);
const [id, target] = targets[0];
assert.deepEqual(target.rewardIds, [501, 20005]);
assert.deepEqual(target.rewardCounts, [140, 1]);
target.rewardIds = [501, 20007];
fs.writeFileSync(directory + '/candidate-' + name + '.json', JSON.stringify(candidate, null, 2) + '\n', 'utf8');
fs.writeFileSync(directory + '/changes.json', JSON.stringify([{ table: name, id, field: 'rewardIds', before: [501, 20005], after: [501, 20007] }], null, 2) + '\n', 'utf8');
/** 从源表定位奖励编号单元格及实际页签顺序。 */
const rows = XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, defval: null });
const row = rows.findIndex(values => String(values[0]) === id);
const column = rows[0].indexOf('rewardIds');
assert.ok(row >= 3 && column >= 0);
const location = { sheet: name, index: workbook.SheetNames.indexOf(name) + 1,
    cell: XLSX.utils.encode_cell({ r: row, c: column }), range: `A${row}:G${row + 2}` };
fs.writeFileSync(directory + '/location.json', JSON.stringify(location), 'utf8');
console.log(location);
