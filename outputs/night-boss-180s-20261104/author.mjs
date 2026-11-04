import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 本轮目录、执行模式与既定变更计划。 */
const out = path.dirname(fileURLToPath(import.meta.url));
const mode = process.argv[2];
assert(['inspect', 'edit'].includes(mode));
const plan = JSON.parse(await fs.readFile(path.join(out, 'plan.json'), 'utf8'));
/** 全部精准单元格变更记录。 */
const cells = [];
await fs.mkdir(path.join(out, 'authored'), { recursive: true });
await fs.mkdir(path.join(out, 'previews'), { recursive: true });
for (const [filename, changes] of Object.entries(plan.books)) {
    /** 每本仅从本轮备份导入，保留其他关卡。 */
    const book = await SpreadsheetFile.importXlsx(await FileBlob.load(path.join(out, 'backup/books', filename)));
    for (const change of changes) {
        /** 当前表、字段列与Boss所在真实行。 */
        const sheet = book.worksheets.getItem(change.table), values = sheet.getUsedRange().values;
        const column = values[0].indexOf('startTime');
        const row = values.findIndex((value, index) => index >= 3 && Number(value[0]) === Number(change.wave));
        assert(column >= 0 && row >= 3, change.table);
        assert.equal(Number(values[row][column]), change.before);
        /** 单个目标单元格及本表预览区域。 */
        const address = sheet.getRangeByIndexes(row, column, 1, 1);
        const range = `A${Math.max(1, row)}:D${row + 2}`;
        if (mode === 'edit') {
            address.values = [[change.after]];
            cells.push({ book: filename, sheet: change.table, row, column, value: change.after });
        }
        /** 每本展示一张实际变更表，其余表由单元格和原生部件逐项核对。 */
        if (change === changes[0]) {
            if (mode === 'inspect') console.log(JSON.stringify({ book: filename, sheet: change.table, headers: values[0], row: row + 1, before: change.before, after: change.after }));
            else book.recalculate();
            const preview = await book.render({ sheetName: change.table, range, scale: 1, format: 'png' });
            await fs.writeFile(path.join(out, 'previews', `${change.table}-${mode}.png`), new Uint8Array(await preview.arrayBuffer()));
        }
    }
    if (mode === 'edit') {
        book.recalculate();
        /** 目标值读取确认，不修改现有格式和其他内容。 */
        for (const change of changes) {
            const cell = cells.find(value => value.sheet === change.table);
            assert.equal(book.worksheets.getItem(change.table).getRangeByIndexes(cell.row, cell.column, 1, 1).values[0][0], change.after);
        }
        await (await SpreadsheetFile.exportXlsx(book)).save(path.join(out, 'authored', filename));
        console.log(`已修改 ${filename}：${changes.length}个Boss时间单元格`);
    }
}
if (mode === 'edit') {
    assert.equal(cells.length, 117);
    await fs.writeFile(path.join(out, 'cells.json'), JSON.stringify(cells, null, 2) + '\n', 'utf8');
}
