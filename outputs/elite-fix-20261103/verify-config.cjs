'use strict';
/** 正式导表工具及文件比较入口。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
const ts = require('typescript');
const XLSX = require('../../extensions/excel-to-json-plugin/node_modules/xlsx');
/** 直接使用项目正式转换函数验证源表。 */
const compiled = ts.transpileModule(fs.readFileSync('extensions/excel-to-json-plugin/src/main.ts', 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const convert = new Function('require', 'exports', 'console', compiled + '\nreturn processExcelData;')(
    name => name === 'xlsx' ? XLSX : require(name), {}, { log() {}, error: console.error });
/** 本次修复涉及的源表及发布配置。 */
const jobs = [
    ['怪物表.xlsx', 'unitData'],
    ['技能系统/怪物技能/!怪物技能索引表.xlsx', 'enemySkillData'],
    ['技能系统/怪物技能/108_环形低速弹幕.xlsx', 'radialBarrage'],
    ['技能系统/怪物技能/109_散弹弹幕.xlsx', 'scatterBarrage'],
    ['技能系统/怪物技能/105_波纹齐射.xlsx', 'waveBarrage'],
];
for (const [file, name] of jobs) {
    /** 修改前后的表格，空单元格按同一种形式比较。 */
    const original = XLSX.readFile('配置表_程序/' + file);
    const updated = XLSX.readFile(`outputs/elite-fix-20261103/${name}.xlsx`);
    assert.deepEqual(updated.SheetNames, original.SheetNames);
    for (const sheetName of original.SheetNames) {
        const sheet = original.Sheets[sheetName];
        const cells = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null });
        const headers = cells[0];
        for (let r = 0; r < cells.length; r++) for (let c = 0; c < cells[r].length; c++) {
            /** 只允许需求涉及的原有单元格发生数值变化。 */
            const row = cells[r];
            const allowed = sheetName === name && r >= 3 && (
                name === 'unitData' && [104, 203, 221, 222, 223].includes(Number(row[0])) && ['bulletNum', 'angle'].includes(headers[c])
                || name === 'enemySkillData' && Number(row[0]) === 212 && ['skillType', 'table'].includes(headers[c])
                || name === 'radialBarrage' && Number(row[headers.indexOf('skillId')]) === 212
                || name === 'waveBarrage' && Number(row[headers.indexOf('skillId')]) === 215 && headers[c] === 'cooldown');
            if (allowed) continue;
            const cell = updated.Sheets[sheetName][XLSX.utils.encode_cell({ r, c })];
            assert.equal(cell === undefined || cell.t === 'z' ? null : cell.v, row[c], `${name}/${sheetName}/${r}/${c}`);
        }
    }
    const sheet = updated.Sheets[name];
    const actual = convert(XLSX.utils.sheet_to_json(sheet, { raw: false }), sheet.A1.v);
    const expected = JSON.parse(fs.readFileSync(`assets/res/gameConfig/${name}.json`, 'utf8'));
    assert.deepEqual(actual, expected, name);
    console.log('源表内容及正式导表一致:', name);
}
if (process.argv.includes('--install')) for (const [file, name] of jobs) {
    fs.copyFileSync(`outputs/elite-fix-20261103/${name}.xlsx`, '配置表_程序/' + file);
    fs.copyFileSync(`assets/res/gameConfig/${name}.json`, `配置表_程序/gameConfig/${name}.json`);
}
