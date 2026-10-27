import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 本次输出目录 */
const output = import.meta.dirname;
/** 项目根目录 */
const root = path.resolve(output, '../..');
/** 普通辟邪剑源表 */
const source = path.join(root, '配置表_程序/技能系统/玩家技能/1005_辟邪剑.xlsx');
/** 原样加载源表 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(source));
/** 技能数据页 */
const sheet = workbook.worksheets.getItemAt(0);
/** 当前字段与等级数据 */
const original = sheet.getRange('A1:AZ12').values;
/** 字段名称 */
const headers = original[0];
/** 当前转速列 */
const column = headers.indexOf('rotateSpeedByLevel');
assert.ok(column >= 0);
/** 原运行配置快照 */
const configPath = path.join(root, 'assets/res/gameConfig/orbitSword.json');
/** 修改前的配置 */
const originalConfig = JSON.parse((await fs.readFile(configPath, 'utf8')).replace(/^\uFEFF/, ''));
/** 改前预览保持现有布局 */
const before = await workbook.render({ sheetName: sheet.name, range: 'L1:T9', scale: 1 });
await fs.writeFile(path.join(output, 'speed-before.png'), new Uint8Array(await before.arrayBuffer()));
console.log(JSON.stringify(original.slice(0, 9).map(row => [row[headers.indexOf('level')], row[headers.indexOf('skillId')], row[column]])));
if (!process.argv.includes('--write')) process.exit(0);
for (let row = 3; row < original.length; row++) {
    if (original[row][headers.indexOf('skillId')] !== 1005) continue;
    /** 当前普通辟邪剑等级 */
    const level = original[row][headers.indexOf('level')];
    sheet.getCell(row, column).values = [[level === 1 ? 180 : 270]];
}
workbook.recalculate();
/** 改后相同范围预览 */
const after = await workbook.render({ sheetName: sheet.name, range: 'L1:T9', scale: 1 });
await fs.writeFile(path.join(output, 'speed-after.png'), new Uint8Array(await after.arrayBuffer()));
/** 回写原源表 */
const result = await SpreadsheetFile.exportXlsx(workbook);
await result.save(source);
/** 复用正式导表器，仅导出普通辟邪剑 */
const require = createRequire(import.meta.url);
globalThis.Editor = { Dialog: { info() {}, warn: message => { throw new Error(message); }, error: (title, message) => { throw new Error(`${title}: ${message}`); } } };
require(path.join(root, 'extensions/excel-to-json-plugin/dist/main.cjs')).methods['convert-files']({
    files: [source], outputPath: path.join(output, 'export'), generateTypes: false,
});
/** 导表器生成的普通技能配置 */
const exported = JSON.parse(await fs.readFile(path.join(output, 'export/orbitSword.json'), 'utf8'));
/** 保留同一运行配置中的进化行，只更新普通技能行 */
const merged = { ...originalConfig, ...exported };
for (const [key, row] of Object.entries(originalConfig)) {
    /** 按需求计算本行唯一允许变化的字段 */
    const expected = { ...row };
    if (row.skillId === 1005) expected.rotateSpeedByLevel = [row.level === 1 ? 180 : 270];
    assert.deepEqual(merged[key], expected, `超出需求的配置变化：${key}`);
}
/** 同步导出配置与游戏运行配置 */
const json = JSON.stringify(merged, null, 2);
await fs.writeFile(configPath, json, 'utf8');
await fs.writeFile(path.join(root, '配置表_程序/gameConfig/orbitSword.json'), json, 'utf8');
console.log('rotateSpeedByLevel: 180 / 270 / 270 / 270 / 270');
