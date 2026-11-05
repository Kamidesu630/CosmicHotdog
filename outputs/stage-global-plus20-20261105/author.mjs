import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 当前目录、操作模式与变更计划。 */
const out = path.dirname(fileURLToPath(import.meta.url)), mode = process.argv[2];
assert(['inspect', 'edit'].includes(mode));
const plan = JSON.parse(await fs.readFile(path.join(out, 'plan.json'), 'utf8'));
const bookPath = plan.tables.mapData;
/** 当前源表、工作表、表头与所有数据。 */
const book = await SpreadsheetFile.importXlsx(await FileBlob.load(path.join(out, 'backup/books', bookPath)));
const sheet = book.worksheets.getItem('mapData'), values = sheet.getUsedRange().values;
const cells = [];
/** 将零开始列号转换为Excel列名。 */
function columnName(index) {
    /** 当前列名。 */
    let name = '';
    for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) name = String.fromCharCode(65 + (value - 1) % 26) + name;
    return name;
}
/** 数组遵循项目逗号分隔文本协议。 */
const cellValue = value => Array.isArray(value) ? value.join(',') : value;
for (const change of plan.changes) {
    /** 使用真实ID与字段名定位，不依赖固定行序。 */
    const row = values.findIndex((value, index) => index >= 3 && String(value[0]) === change.id);
    const column = values[0].indexOf(change.field);
    assert(row >= 3 && column >= 0);
    assert.equal(String(values[row][column]).replaceAll(' ', ''), String(cellValue(change.before)));
    if (mode === 'edit') {
        /** 单元格地址及计划写入的值。 */
        const address = `${columnName(column)}${row + 1}`, value = cellValue(change.after);
        sheet.getRange(address).values = [[value]];
        cells.push({ book: bookPath, sheet: 'mapData', address, value });
    }
}
await fs.mkdir(path.join(out, 'previews'), { recursive: true });
if (mode === 'edit') book.recalculate();
for (const [label, range] of [['global', 'L3:L12'], ['curve', 'Z4:AB10'], ['end', 'Z199:AB203']]) {
    /** 本轮总倍率及恢复后的曲线预览。 */
    const preview = await book.render({ sheetName: 'mapData', range, scale: 1, format: 'png' });
    await fs.writeFile(path.join(out, 'previews', `${label}-${mode}.png`), new Uint8Array(await preview.arrayBuffer()));
}
if (mode === 'edit') {
    await fs.mkdir(path.join(out, 'authored'), { recursive: true });
    await (await SpreadsheetFile.exportXlsx(book)).save(path.join(out, 'authored', bookPath));
    await fs.writeFile(path.join(out, 'cells.json'), JSON.stringify(cells, null, 2), 'utf8');
    console.log((await book.inspect({ kind: 'region', sheetId: 'mapData', range: 'L4:L9', maxChars: 700 })).ndjson);
}
console.log(`${mode}：${plan.changes.length}个目标单元格核对完成。`);
