import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 本次输出目录与项目根目录 */
const output = new URL('./', import.meta.url);
const root = new URL('../../', import.meta.url);
/** 源表相对路径及目标工作表 */
const relative = '配置表_程序/技能系统/玩家技能/1002_五雷法.xlsx';
const sheetName = 'chainLightning';
/** 当前工作簿及经验无关的技能配置数据 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(fileURLToPath(new URL(relative, root))));
const sheet = workbook.worksheets.getItem(sheetName);
const rows = sheet.getUsedRange().values;
/** 五雷法普通等级的冷却字段修改清单 */
const cells = [];
/** 当前技能数据行 */
for (let index = 3; index < rows.length; index++) {
    if (rows[index][2] !== 1002) continue;
    cells.push({ row: index + 1, column: 8, id: rows[index][0], field: 'cooldown',
        before: rows[index][7], value: rows[index][1] < 4 ? 2.5 : 1.25 });
}
assert.equal(cells.length, 5);
/** 渲染当前修改区域 */
async function render(name) {
    /** 当前预览图片 */
    const preview = await workbook.render({ sheetName, range: 'A1:H8', scale: 1.5, format: 'png' });
    await fs.writeFile(new URL(name, output), new Uint8Array(await preview.arrayBuffer()));
}
if (process.argv.includes('--inspect')) {
    await render('before.png');
} else if (process.argv.includes('--verify')) {
    await render('final.png');
    assert.deepEqual(cells.map(cell => cell.before), [2.5, 2.5, 2.5, 1.25, 1.25]);
} else {
    await fs.copyFile(new URL(relative, root), new URL('lightning-before.xlsx', output));
    /** 当前需要修改的技能冷却单元格 */
    for (const cell of cells) sheet.getRangeByIndexes(cell.row - 1, cell.column - 1, 1, 1).values = [[cell.value]];
    workbook.recalculate();
    await render('after.png');
    /** 工具编写的工作簿及精确修改清单 */
    const exported = await SpreadsheetFile.exportXlsx(workbook);
    await exported.save(fileURLToPath(new URL('lightning.xlsx', output)));
    await fs.writeFile(new URL('manifest.json', output), JSON.stringify([
        { key: 'lightning', relative, sheetName, cells },
    ], null, 2) + '\n', 'utf8');
}
