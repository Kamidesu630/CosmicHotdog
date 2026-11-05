import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 游戏基础参数仅改两个狼追速字段，其他规则和样式保留。 */
const directory = 'outputs/wolf-speed-20261105';
const changes = JSON.parse(await fs.readFile(`${directory}/changes.json`, 'utf8'));
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(`${directory}/backup/游戏基础参数.xlsx`));
const sheet = workbook.worksheets.getItem('gameRules');
const rows = sheet.getUsedRange().values;
const row = rows.findIndex(values => String(values[0]) === '1');
const columns = changes.map(change => rows[0].indexOf(change.field));
assert.ok(row >= 3 && columns.every(column => column >= 0));
/** 源表列号按真实表头转换，避免复用历史坐标。 */
const columnName = index => {
    let value = index + 1;
    let result = '';
    while (value > 0) { value--; result = String.fromCharCode(65 + value % 26) + result; value = Math.floor(value / 26); }
    return result;
};
for (const phase of ['before', 'after']) {
    if (phase === 'after') {
        for (const change of changes) sheet.getCell(row, rows[0].indexOf(change.field)).values = [[change.after]];
        workbook.recalculate();
    }
    const preview = await workbook.render({ sheetName: 'gameRules',
        range: `${columnName(Math.min(...columns))}1:${columnName(Math.max(...columns) + 1)}${row + 1}`, scale: 1.5, format: 'png' });
    await fs.writeFile(`${directory}/${phase}.png`, new Uint8Array(await preview.arrayBuffer()));
}
const output = await SpreadsheetFile.exportXlsx(workbook);
await output.save(`${directory}/游戏基础参数.xlsx`);

