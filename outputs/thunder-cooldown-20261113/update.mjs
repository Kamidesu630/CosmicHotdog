import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 本次输出目录与项目根目录 */
const output = new URL('./', import.meta.url);
const root = new URL('../../', import.meta.url);
/** 两份需要修改的源表及目标预览区域 */
const books = [
    { key: 'options', relative: '配置表_程序/词条系统.xlsx', sheetName: 'optionData', range: 'F105:H109' },
    { key: 'thunder', relative: '配置表_程序/技能系统/玩家技能/1010_跟你爆了！.xlsx', sheetName: 'orbitalCannon', range: 'A1:H8' },
];
/** 精确单元格修改清单 */
const manifest = [];
/** 当前需要处理的源表 */
for (const book of books) {
    /** 当前工作簿、工作表与源表数据 */
    const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(fileURLToPath(new URL(book.relative, root))));
    const sheet = workbook.worksheets.getItem(book.sheetName);
    const rows = sheet.getUsedRange().values;
    const headers = rows[0];
    /** 当前业务编号、等级及目标字段所在列 */
    const idColumn = headers.indexOf(book.key === 'options' ? 'optionId' : 'skillId');
    const levelColumn = headers.indexOf('level');
    const field = book.key === 'options' ? 'desc' : 'cooldown';
    const column = headers.indexOf(field);
    /** 当前工作簿的修改清单 */
    const cells = [];
    /** 当前源表物理行下标 */
    for (let index = 3; index < rows.length; index++) {
        /** 当前技能等级 */
        const level = rows[index][levelColumn];
        if (rows[index][idColumn] !== 1010 || level === 1) continue;
        if (book.key === 'options' && level !== 2 && level !== 4) continue;
        cells.push({ row: index + 1, column: column + 1, id: rows[index][0], field,
            before: rows[index][column], value: book.key === 'options'
                ? '召唤间隔缩短{cooldownByLevel:reducePercent}%' : level < 4 ? 24 : 19.2 });
    }
    assert.equal(cells.length, book.key === 'options' ? 2 : 4);
    /** 当前修改区域预览输出 */
    async function render(suffix) {
        /** 当前区域图片 */
        const preview = await workbook.render({ sheetName: book.sheetName, range: book.range, scale: 1.5, format: 'png' });
        await fs.writeFile(new URL(`${book.key}-${suffix}.png`, output), new Uint8Array(await preview.arrayBuffer()));
    }
    if (process.argv.includes('--inspect') || process.argv.includes('--verify')) {
        console.log(JSON.stringify(cells));
        await render(process.argv.includes('--inspect') ? 'before' : 'final');
        continue;
    }
    await fs.copyFile(new URL(book.relative, root), new URL(`${book.key}-before.xlsx`, output));
    /** 当前待写入的目标单元格 */
    for (const cell of cells) sheet.getRangeByIndexes(cell.row - 1, cell.column - 1, 1, 1).values = [[cell.value]];
    workbook.recalculate();
    await render('after');
    /** 工具编写的工作簿 */
    const exported = await SpreadsheetFile.exportXlsx(workbook);
    await exported.save(fileURLToPath(new URL(`${book.key}.xlsx`, output)));
    manifest.push({ ...book, cells });
}
if (!process.argv.includes('--inspect') && !process.argv.includes('--verify')) {
    await fs.writeFile(new URL('manifest.json', output), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
}
