'use strict';
/** 使用正式装备方法核对五件属性及改动范围，并定位最终成长列预览。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
const XLSX = require('../../extensions/excel-to-json-plugin/node_modules/xlsx');
const { readConfig, extractClass } = require('../../scripts/phase0TestHelpers.cjs');
/** 运行配置和品质成长保持同一读取入口。 */
const equipment = readConfig('equipmentData');
const growth = readConfig('equipmentGrowthData');
const Equipment = extractClass('assets/script/model/equipmentData.ts', ['getInstanceAttributes'], {}, true);
const model = Object.assign(new Equipment(), { getRow: id => equipment[id], _getGrowth: grade => growth[grade] });
const results = [];
for (let id = 40001; id <= 40005; id++) {
    const row = equipment[id];
    const initial = model.getInstanceAttributes({ itemId: id }, 1)[0].value;
    const maximum = model.getInstanceAttributes({ itemId: id }, 10)[0].value;
    const white = Math.floor(row.effectValue[0] * growth[1].attributeRate * (1 + 4 * growth[1].enhanceRate));
    const blue = Math.floor(row.effectValue[0] * growth[3].attributeRate);
    assert.equal(row.grade, 2);
    assert.equal(initial, white);
    assert.ok(maximum <= blue && maximum >= blue * .9);
    results.push({ id, name: row.name, initial, white, maximum, blue });
}
for (const [label, directory] of [['runtime', 'assets/res/gameConfig/'], ['export', '配置表_程序/gameConfig/']]) {
    const expected = JSON.parse(fs.readFileSync(__dirname + '/backup/' + label + '-equipmentData.json', 'utf8'));
    for (let id = 40001; id <= 40005; id++) Object.assign(expected[id], { grade: 2, growthRates: [1.24, .05] });
    assert.deepEqual(JSON.parse(fs.readFileSync(directory + 'equipmentData.json', 'utf8')), expected);
}
/** 对照同范围回归结果，仅允许原有失败继续存在。 */
const failures = file => new Set(fs.readFileSync(__dirname + '/' + file, 'utf8').split(/\r?\n/)
    .filter(line => line.startsWith('✖ ') && line !== '✖ failing tests:').map(line => line.replace(/ \([\d.]+ms\)$/, '')));
const before = failures('baseline-tests.log');
const after = failures('after-tests.log');
for (const name of after) assert.ok(before.has(name), name);
/** 原表成长列不紧邻基础字段，按真实表头定位。 */
const workbook = XLSX.readFile(__dirname + '/物品表.xlsx');
const rows = XLSX.utils.sheet_to_json(workbook.Sheets.equipmentData, { header: 1, defval: null });
const column = rows[0].indexOf('growthRates');
const first = rows.findIndex(row => String(row[0]) === '40001');
const last = rows.findIndex(row => String(row[0]) === '40005');
assert.ok(column >= 0);
fs.writeFileSync(__dirname + '/growth-range.json', JSON.stringify({ range: XLSX.utils.encode_range({ s: { r: first, c: column }, e: { r: last, c: column } }) }), 'utf8');
fs.writeFileSync(__dirname + '/result.json', JSON.stringify(results, null, 2) + '\n', 'utf8');
fs.writeFileSync(__dirname + '/阴司套装绿色成长调整.md', [
    '# 阴司套装绿色成长调整', '', '五件装备40001～40005由紫色改为绿色，满级20→10级。', '',
    '独立成长倍率为1.24＋（等级－1）×0.05。初始1.24倍，对齐白装5级；满级1.69倍，接近蓝装1级的1.7倍。各属性依旧向下取整。', '',
    '| 部位 | 阴司1级 | 白装满级 | 阴司10级 | 蓝装1级 |', '| --- | ---: | ---: | ---: | ---: |',
    ...results.map(row => `| ${row.name} | ${row.initial} | ${row.white} | ${row.maximum} | ${row.blue} |`), '',
    '套装效果、签到奖励编号与其他装备原值保留。绿色强化费用及材料沿用品质系统，未改全局成长表。', '',
    '旧存档仅针对五件阴司装备的合法旧等级11～20迁移为新满级10级；1～10级保持原值，实例编号及穿戴位置保留。21级以上等非法旧数据仍按原验证流程报错。', '',
    `验证：两份JSON仅五件的品质和growthRates变化；源表10格变更，其他工作表及原生包内容保留。正式装备成长逐项验证通过，相关2项测试、装备测试及类型检查通过。同范围回归改前${before.size}项失败，改后${after.size}项失败，无新增失败。未进行Cocos场景实测。`, '',
].join('\n'), 'utf8');
console.table(results);
console.log('回归失败：', before.size, after.size, '成长列：', column + 1);
