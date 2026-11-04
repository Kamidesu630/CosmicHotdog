import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 原始多页物品表，仅修改装备页I51。 */
const directory = 'outputs/top-shoes-update-20261104';
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(`${directory}/backup/物品表.xlsx`));
const sheet = workbook.worksheets.getItem('equipmentData');
assert.equal(String(sheet.getRange('A51').values[0][0]), '648');
assert.equal(String(sheet.getRange('I51').values[0][0]), '5');
/** 修改前后保留原有布局，以图片核对指定装备数值。 */
for (const phase of ['before', 'after']) {
    if (phase === 'after') {
        sheet.getRange('I51').values = [[6.2]];
        workbook.recalculate();
    }
    const preview = await workbook.render({ sheetName: 'equipmentData', range: 'A49:K53', scale: 1.5, format: 'png' });
    await fs.writeFile(`${directory}/${phase}.png`, new Uint8Array(await preview.arrayBuffer()));
}
const output = await SpreadsheetFile.exportXlsx(workbook);
await output.save(`${directory}/物品表.xlsx`);
