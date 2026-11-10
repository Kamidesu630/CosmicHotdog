'use strict';
/** 配置一致性与改动范围核对工具 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const XLSX = require('../../extensions/excel-to-json-plugin/node_modules/xlsx');
/** 原始源表与修改后的源表 */
const before = XLSX.readFile('outputs/boss-wave-teleport-20261110/backup.xlsx');
const after = XLSX.readFile('配置表_程序/地图波次/1.xlsx');
assert.deepEqual(after.SheetNames, before.SheetNames);
for (const name of before.SheetNames) {
    /** 保留空白行，逐单元格确认仅清空第一关第九波 */
    const expected = XLSX.utils.sheet_to_json(before.Sheets[name], { header: 1, defval: null, raw: true });
    const actual = XLSX.utils.sheet_to_json(after.Sheets[name], { header: 1, defval: null, raw: true });
    if (name === 'spawnWaveData1') {
        const row = expected.findIndex(value => value[0] === 9);
        expected[row] = expected[row].map(() => null);
    }
    assert.deepEqual(actual, expected, name);
}
/** 使用正式导表实现核对运行配置 */
const compiled = ts.transpileModule(fs.readFileSync('extensions/excel-to-json-plugin/src/main.ts', 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const convert = new Function('require', 'exports', 'console', compiled + '\nreturn processExcelData;')(
    name => name === 'xlsx' ? XLSX : require(name), {}, { log() {}, error: console.error });
const sheet = after.Sheets.spawnWaveData1;
const exported = convert(XLSX.utils.sheet_to_json(sheet, { raw: false }), sheet.A1.v);
for (const root of ['assets/res/gameConfig', '配置表_程序/gameConfig']) {
    const original = JSON.parse(fs.readFileSync(`outputs/boss-wave-teleport-20261110/backup/${root}/spawnWaveData1.json`, 'utf8'));
    const current = JSON.parse(fs.readFileSync(`${root}/spawnWaveData1.json`, 'utf8'));
    delete original[9];
    assert.deepEqual(current, original, root);
    assert.deepEqual(current, exported, `${root}源表导出`);
    assert.deepEqual(Object.entries(current).filter(([, wave]) => wave.enemyId.includes(201)).map(([id]) => id), ['6']);
    assert.deepEqual(current[12].enemyId, [301]);
}
console.log('核对通过：仅移除第一关第九波，保留第六波精英与第十二波首领；十页源表其余内容及两份JSON均一致。');
