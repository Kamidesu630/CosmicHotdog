import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 当前任务目录及原始配置工作簿。 */
const taskDir = new URL('./', import.meta.url);
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(new URL('before.xlsx', taskDir).pathname.replace(/^\/(\w:)/, '$1')));
const sheet = workbook.worksheets.getItem('optionData');
/** 先核对原表布局，再沿用末行格式追加配置。 */
const before = await workbook.render({ sheetName: 'optionData', range: 'A108:M114', scale: 1.5, format: 'png' });
await fs.writeFile(new URL('before.png', taskDir), new Uint8Array(await before.arrayBuffer()));
console.log(await workbook.inspect({ kind: 'table', range: 'optionData!A109:N114', tableMaxRows: 6, tableMaxCols: 14, maxChars: 3000 }));
if (process.argv.includes('--preview')) process.exit(0);
/** 新编号避开既有词条及配置行编号。 */
const rows = sheet.getRange('A4:M114').values;
const rowId = Math.max(...rows.map(row => Number(row[0]))) + 1;
const entryId = Math.max(...rows.filter(row => row[3] === 'attribute').map(row => Number(row[1]))) + 1;
sheet.getRange('A115:M115').copyFrom(sheet.getRange('A114:M114'), 'all');
sheet.getRange('N1:N3').copyFrom(sheet.getRange('M1:M3'), 'all');
sheet.getRange('D2').values = [['词条类型(attribute/weapon/instant)']];
sheet.getRange('N1:N3').values = [['healthBelowPercent'], ['入池生命阈值(%)'], ['number']];
sheet.getRange('N1:N115').format.columnWidth = 23;
sheet.getRange('A115:N115').values = [[rowId, entryId, '应急疗伤', 'instant', 'instantHeal', 'icon_attr_hp', null,
    '立即恢复最大生命值的{value}%生命', 100, 5, 50, null, true, 80]];
workbook.recalculate();
console.log((await workbook.inspect({ kind: 'table', range: 'optionData!A115:N115', tableMaxCols: 14, maxChars: 2500 })).ndjson);
/** 核对原有所有单元格，除类型说明和新增阈值列外不允许改动。 */
const original = await SpreadsheetFile.importXlsx(await FileBlob.load(new URL('before.xlsx', taskDir).pathname.replace(/^\/(\w:)/, '$1')));
for (const name of ['optionData', 'weaponAdvanceData']) {
    const range = name === 'optionData' ? 'A1:M114' : 'A1:J11';
    const expected = original.worksheets.getItem(name).getRange(range).values;
    const actual = workbook.worksheets.getItem(name).getRange(range).values;
    if (name === 'optionData') expected[1][3] = actual[1][3];
    if (JSON.stringify(expected) !== JSON.stringify(actual)) throw new Error('原始配置内容发生非预期变更: ' + name);
}
/** 导出可交付工作簿及用于同步的单条配置。 */
const output = await SpreadsheetFile.exportXlsx(workbook);
await output.save(fileURLToPath(new URL('词条系统.xlsx', taskDir)));
await fs.writeFile(new URL('instant-row.json', taskDir), JSON.stringify({ rowId, row: {
    optionId: entryId, name: '应急疗伤', optionType: 'instant', entryKey: 'instantHeal', icon: 'icon_attr_hp',
    desc: '立即恢复最大生命值的{value}%生命', weight: 100, effectId: 5, value: 50, defaultUnlocked: true, healthBelowPercent: 80,
} }, null, 2), 'utf8');
const preview = await workbook.render({ sheetName: 'optionData', range: 'B113:N115', scale: 1.5, format: 'png' });
await fs.writeFile(new URL('after.png', taskDir), new Uint8Array(await preview.arrayBuffer()));

