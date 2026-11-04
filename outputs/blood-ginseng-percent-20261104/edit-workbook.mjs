import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 原有词条表保留页签和样式，只修改血参数值列。 */
const directory = 'outputs/blood-ginseng-percent-20261104';
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(`${directory}/backup/词条系统.xlsx`));
const sheet = workbook.worksheets.getItem('optionData');
const rows = sheet.getUsedRange().values;
const changes = JSON.parse(await fs.readFile(`${directory}/changes.json`, 'utf8'));
for (const phase of ['before', 'after']) {
    if (phase === 'after') {
        for (const change of changes) {
            const row = rows.findIndex(values => String(values[0]) === change.id);
            const column = rows[0].indexOf(change.field);
            assert.ok(row >= 3 && column >= 0);
            sheet.getCell(row, column).values = [[change.after]];
        }
        workbook.recalculate();
    }
    const preview = await workbook.render({ sheetName: 'optionData', range: 'G58:K63', scale: 1.5, format: 'png' });
    await fs.writeFile(`${directory}/${phase}.png`, new Uint8Array(await preview.arrayBuffer()));
}
const output = await SpreadsheetFile.exportXlsx(workbook);
await output.save(`${directory}/词条系统.xlsx`);

