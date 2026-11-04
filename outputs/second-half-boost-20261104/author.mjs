import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 本轮路径、编辑模式与固定计划。 */
const out = path.dirname(fileURLToPath(import.meta.url)), mode = process.argv[2];
assert(['inspect', 'edit'].includes(mode));
const plan = JSON.parse(await fs.readFile(path.join(out, 'plan.json'), 'utf8'));
const book = await SpreadsheetFile.importXlsx(await FileBlob.load(path.join(out, 'backup/配置表_程序/地图关卡表2.xlsx')));
const sheet = book.worksheets.getItem('mapData'), values = sheet.getUsedRange().values, headers = values[0].slice();
/** 零开始列号转换为Excel列名。 */
const column = index => {
    /** 本次列名。 */
    let name = '';
    for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) name = String.fromCharCode(65 + (value - 1) % 26) + name;
    return name;
};
/** 单元格精确修改记录，用于保留原生部件。 */
const cells = [];
await fs.mkdir(path.join(out, 'previews'), { recursive: true });
if (mode === 'inspect') {
    console.log(JSON.stringify({ headers, rows: values.length }));
    const preview = await book.render({ sheetName: 'mapData', range: 'R1:S8', scale: 0.8, format: 'png' });
    await fs.writeFile(path.join(out, 'previews/before.png'), new Uint8Array(await preview.arrayBuffer()));
} else {
    /** 两个新字段沿用相邻数组列的格式和表头约定。 */
    const labels = { secondHalfEliteMultiplier: '下半场精英生命攻击护甲移速经验倍率', secondHalfClusterWolfMultiplier: '下半场集群狼生命攻击护甲移速经验倍率' };
    for (const [field, label] of Object.entries(labels)) {
        assert(!headers.includes(field), `字段已存在：${field}`);
        const index = headers.length;
        sheet.getRangeByIndexes(0, index, values.length, 1).copyFrom(sheet.getRangeByIndexes(0, index - 1, values.length, 1), 'all');
        sheet.getRangeByIndexes(0, index, values.length, 1).format.columnWidth = 42;
        headers.push(field);
        for (const [row, value] of [[0, field], [1, label], [2, 'number[]']]) {
            const address = `${column(index)}${row + 1}`;
            sheet.getRange(address).values = [[value]];
            cells.push({ address, value });
        }
    }
    for (const change of plan.changes) {
        /** 按真实关卡编号和字段名定位既有行。 */
        const row = values.findIndex((value, index) => index >= 3 && String(value[0]) === change.id);
        const index = headers.indexOf(change.field), address = `${column(index)}${row + 1}`;
        assert(row >= 3 && index >= 0);
        if (change.before !== undefined) assert.equal(String(values[row][index]).replaceAll(' ', ''), change.before.join(','));
        sheet.getRange(address).values = [[change.after.join(',')]];
        cells.push({ address, value: change.after.join(',') });
    }
    book.recalculate();
    console.log((await book.inspect({ kind: 'region', sheetId: 'mapData', range: 'AC1:AD6', maxChars: 1700 })).ndjson);
    for (const [name, range] of [['base', 'R1:S8'], ['independent', 'AC1:AD8']]) {
        const preview = await book.render({ sheetName: 'mapData', range, scale: 0.8, format: 'png' });
        await fs.writeFile(path.join(out, `previews/${name}-after.png`), new Uint8Array(await preview.arrayBuffer()));
    }
    await (await SpreadsheetFile.exportXlsx(book)).save(path.join(out, 'authored.xlsx'));
    await fs.writeFile(path.join(out, 'cells.json'), JSON.stringify(cells, null, 2) + '\n', 'utf8');
    assert.equal(cells.length, 806);
    console.log('已修改400个既有数组，新增400个独立数组及6个表头单元格。');
}
