import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 三张技能源表，保持原有格式、说明和进化配置。 */
const directory = 'outputs/weapon-cooldowns-rollback-20261104';
const jobs = [['1005_辟邪剑.xlsx', 'orbitSword'], ['1007_火弓.xlsx', 'fireBow'], ['1001_咒灵力.xlsx', 'rocketStorm']];
const changes = JSON.parse(await fs.readFile(`${directory}/changes.json`, 'utf8'));
for (const [file, name] of jobs) {
    const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(`${directory}/backup/${file}`));
    const sheet = workbook.worksheets.getItem(name);
    const rows = sheet.getUsedRange().values;
    for (const phase of ['before', 'after']) {
        if (phase === 'after') {
            for (const change of changes.filter(row => row.table === name)) {
                const row = rows.findIndex(values => String(values[0]) === change.id);
                const column = rows[0].indexOf(change.field);
                assert.ok(row >= 3 && column >= 0);
                sheet.getCell(row, column).values = [[change.after[0]]];
            }
            workbook.recalculate();
        }
        const preview = await workbook.render({ sheetName: name, range: 'G1:H9', scale: 1.5, format: 'png' });
        await fs.writeFile(`${directory}/${name}-${phase}.png`, new Uint8Array(await preview.arrayBuffer()));
    }
    const output = await SpreadsheetFile.exportXlsx(workbook);
    await output.save(`${directory}/${file}`);
}

