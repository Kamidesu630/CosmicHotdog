import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 本轮目录、模式及精确变更计划。 */
const out = path.dirname(fileURLToPath(import.meta.url)), mode = process.argv[2];
assert(['inspect', 'edit'].includes(mode));
const plan = JSON.parse(await fs.readFile(path.join(out, 'plan.json'), 'utf8'));
/** 零开始列号转换为Excel列名。 */
const columnName = index => {
    /** 当前列名与待换算列号。 */
    let result = '';
    for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) result = String.fromCharCode(65 + (value - 1) % 26) + result;
    return result;
};
/** 数组保持项目源表约定的逗号分隔文本。 */
const cellValue = value => Array.isArray(value) ? value.join(',') : value;
/** 记录工具真正导出的单元格，原生保留步骤仅合入这些值。 */
const cells = [];
await fs.mkdir(path.join(out, 'previews'), { recursive: true });
for (const [table, bookPath] of Object.entries(plan.tables)) {
    /** 源表副本、目标工作表及现有数据。 */
    const book = await SpreadsheetFile.importXlsx(await FileBlob.load(path.join(out, 'backup/books', bookPath)));
    const sheet = book.worksheets.getItem(table), values = sheet.getUsedRange().values;
    const changes = plan.changes.filter(change => change.table === table);
    for (const change of changes) {
        /** 使用现有编号和字段名定位，禁止改动其他单元格。 */
        const row = values.findIndex((value, index) => index >= 3 && String(value[0]) === change.id);
        const column = values[0].indexOf(change.field);
        assert(row >= 3 && column >= 0, `${table}/${change.id}/${change.field}`);
        const address = `${columnName(column)}${row + 1}`;
        assert.equal(String(values[row][column]).replaceAll(' ', ''), String(cellValue(change.before)), address);
        if (mode === 'edit') {
            sheet.getRange(address).values = [[cellValue(change.after)]];
            cells.push({ book: bookPath, sheet: table, address, value: cellValue(change.after) });
        }
    }
    /** 编辑前后对同一区域检查布局和关键数值。 */
    const range = table === 'mapData' ? 'Z20:AB27' : table === 'summonUnits' ? 'A3:H8' : 'A3:J10';
    if (mode === 'edit') book.recalculate();
    const preview = await book.render({ sheetName: table, range, scale: 0.8, format: 'png' });
    await fs.writeFile(path.join(out, 'previews', `${table}-${mode}.png`), new Uint8Array(await preview.arrayBuffer()));
    if (mode === 'edit') {
        console.log((await book.inspect({ kind: 'region', sheetId: table, range: table === 'mapData' ? 'AA22:AA25' : 'A3:H6', maxChars: 1000 })).ndjson);
        const target = path.join(out, 'authored', bookPath);
        await fs.mkdir(path.dirname(target), { recursive: true });
        await (await SpreadsheetFile.exportXlsx(book)).save(target);
    }
    console.log(`${mode}: ${table}，${changes.length}项`);
}
if (mode === 'edit') await fs.writeFile(path.join(out, 'cells.json'), JSON.stringify(cells, null, 2) + '\n', 'utf8');
