import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 仅编辑两张主动技能表，不修改角色与其他技能。 */
const directory = 'outputs/active-skill-update-20261104';
const jobs = [['102_惊涛骇浪.xlsx', 'explodeProjectile'], ['104_灵符爆发.xlsx', 'shotgunBurst']];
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
                sheet.getCell(row, column).values = [[Array.isArray(change.after) ? change.after[0] : change.after]];
            }
            workbook.recalculate();
        }
        for (const [label, range] of [['description', 'G4:K9'], ['count', 'P1:Q9']]) {
            if (label === 'count' && name !== 'shotgunBurst') continue;
            const preview = await workbook.render({ sheetName: name, range, scale: 1.5, format: 'png' });
            await fs.writeFile(`${directory}/${name}-${phase}-${label}.png`, new Uint8Array(await preview.arrayBuffer()));
        }
    }
    const output = await SpreadsheetFile.exportXlsx(workbook);
    await output.save(`${directory}/${file}`);
}
