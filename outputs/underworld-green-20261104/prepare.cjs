'use strict';
/** 阴司五件套改为绿色，独立成长由白装满级提升至接近蓝装初始。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
/** 本轮文件备份与候选变更清单。 */
const directory = __dirname;
fs.mkdirSync(directory + '/backup', { recursive: true });
fs.copyFileSync('配置表_程序/物品表.xlsx', directory + '/backup/物品表.xlsx');
for (const [label, source] of [['runtime', 'assets/res/gameConfig/'], ['export', '配置表_程序/gameConfig/']]) {
    fs.copyFileSync(source + 'equipmentData.json', directory + '/backup/' + label + '-equipmentData.json');
}
const candidate = JSON.parse(fs.readFileSync(directory + '/backup/runtime-equipmentData.json', 'utf8'));
const changes = [];
for (let id = 40001; id <= 40005; id++) {
    /** 五件保持同一品质与成长曲线，其余字段原样保留。 */
    const row = candidate[id];
    assert.equal(row.setKey, 'underworldGrowth');
    assert.equal(row.grade, 4);
    for (const [field, value] of Object.entries({ grade: 2, growthRates: [1.24, 0.05] })) {
        changes.push({ table: 'equipmentData', id: String(id), field, before: row[field], after: value });
        row[field] = value;
    }
}
fs.writeFileSync(directory + '/candidate-equipmentData.json', JSON.stringify(candidate, null, 2) + '\n', 'utf8');
fs.writeFileSync(directory + '/changes.json', JSON.stringify(changes, null, 2) + '\n', 'utf8');
console.log('候选：五件品质4→2、成长[1.24,0.05]，共10格。');
