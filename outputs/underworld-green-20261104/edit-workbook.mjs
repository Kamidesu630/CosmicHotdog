import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 保留原物品表，仅更新阴司五件套的品质及成长列。 */
const directory = 'outputs/underworld-green-20261104';
const changes = JSON.parse(await fs.readFile(`${directory}/changes.json`, 'utf8'));
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(`${directory}/backup/物品表.xlsx`));
const sheet = workbook.worksheets.getItem('equipmentData');
const rows = sheet.getUsedRange().values;
const targets = rows.map((row, index) => Number(row[0]) >= 40001 && Number(row[0]) <= 40005 ? index : -1).filter(index => index >= 3);
assert.equal(targets.length, 5);
/** 两个局部预览分别覆盖品质及独立成长字段。 */
for (const phase of ['before', 'after']) {
    if (phase === 'after') {
        for (const change of changes) {
            const row = rows.findIndex(values => String(values[0]) === change.id);
            const column = rows[0].indexOf(change.field);
            assert.ok(row >= 3 && column >= 0);
            sheet.getCell(row, column).values = [[Array.isArray(change.after) ? change.after.join(',') : change.after]];
        }
        workbook.recalculate();
    }
    for (const [label, columns] of [['grade', ['A', 'K']], ['growth', ['L', 'P']]]) {
        const preview = await workbook.render({ sheetName: 'equipmentData',
            range: `${columns[0]}${Math.min(...targets) + 1}:${columns[1]}${Math.max(...targets) + 1}`, scale: 1.5, format: 'png' });
        await fs.writeFile(`${directory}/${phase}-${label}.png`, new Uint8Array(await preview.arrayBuffer()));
    }
}
const output = await SpreadsheetFile.exportXlsx(workbook);
await output.save(`${directory}/物品表.xlsx`);
