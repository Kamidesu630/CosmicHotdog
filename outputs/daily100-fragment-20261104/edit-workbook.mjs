import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 多页任务源表只改每日100档奖励编号。 */
const directory = 'outputs/daily100-fragment-20261104';
const location = JSON.parse(await fs.readFile(`${directory}/location.json`, 'utf8'));
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(`${directory}/backup/任务表.xlsx`));
const sheet = workbook.worksheets.getItem(location.sheet);
assert.equal(sheet.getRange(location.cell).values[0][0], '501,20005');
/** 修改前后以相同范围核对，保留原有样式与页签。 */
for (const phase of ['before', 'after']) {
    if (phase === 'after') {
        sheet.getRange(location.cell).values = [['501,20007']];
        workbook.recalculate();
    }
    const preview = await workbook.render({ sheetName: location.sheet, range: location.range, scale: 1.5, format: 'png' });
    await fs.writeFile(`${directory}/${phase}.png`, new Uint8Array(await preview.arrayBuffer()));
}
const output = await SpreadsheetFile.exportXlsx(workbook);
await output.save(`${directory}/任务表.xlsx`);
