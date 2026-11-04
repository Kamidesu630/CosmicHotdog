import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 按变更编号定位血参真实行，核对六级回血列。 */
const directory = 'outputs/blood-ginseng-nerf-20261104';
const changes = JSON.parse(await fs.readFile(`${directory}/changes.json`, 'utf8'));
for (const phase of ['before', 'after']) {
    const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(`${directory}/${phase === 'before' ? 'backup/' : ''}词条系统.xlsx`));
    const rows = workbook.worksheets.getItem('optionData').getUsedRange().values;
    const indices = rows.map((row, index) => changes.some(change => change.id === String(row[0])) ? index : -1).filter(index => index >= 3);
    assert.equal(indices.length, 6);
    const preview = await workbook.render({ sheetName: 'optionData', range: `G${Math.min(...indices) + 1}:K${Math.max(...indices) + 1}`, scale: 1.5, format: 'png' });
    await fs.writeFile(`${directory}/${phase}.png`, new Uint8Array(await preview.arrayBuffer()));
}
