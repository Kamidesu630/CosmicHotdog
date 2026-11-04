import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 原始源表、工作表名与输出文件名，只处理本轮两份表。 */
const directory = 'outputs/rocket-update-20261104';
const jobs = [['1001_咒灵力.xlsx', 'rocketStorm'], ['词条系统.xlsx', 'optionData']];
const changes = JSON.parse(await fs.readFile(`${directory}/changes.json`, 'utf8'));
for (const [file, name] of jobs) {
    /** 保留原表所有页签与样式，只更新清单列出的单元格。 */
    const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(`${directory}/backup/${file}`));
    const sheet = workbook.worksheets.getItem(name);
    const rows = sheet.getUsedRange().values;
    const headers = rows[0];
    const selected = changes.filter(change => change.table === name);
    console.log(name, JSON.stringify(headers), (await workbook.inspect({ kind: 'sheet', include: 'id,name', maxChars: 1500 })).ndjson);
    console.log('目标行', JSON.stringify(rows.filter((row, index) => index >= 3 && selected.some(change => String(row[0]) === change.id))));
    if (process.argv.includes('--write')) {
        for (const change of selected) {
            /** 本次字段的行列由源表明确编号与字段名定位。 */
            const index = rows.findIndex((row, rowIndex) => rowIndex >= 3 && String(row[0]) === change.id);
            const column = headers.indexOf(change.field);
            assert.ok(index >= 3 && column >= 0);
            // 本次改动的数值数组均为单值，沿用源表的数值单元格形式。
            sheet.getCell(index, column).values = [[Array.isArray(change.after) ? change.after[0] : change.after]];
        }
        workbook.recalculate();
        console.log((await workbook.inspect({ kind: 'match', searchTerm: '#REF!|#DIV/0!|#VALUE!|#NAME\\?|#N/A|#NUM!', options: { useRegex: true, maxResults: 20 }, maxChars: 1000 })).ndjson);
    }
    /** 查看变更区；无改动的进化页签只做内容核对。 */
    const rowIndices = rows.map((row, index) => selected.some(change => String(row[0]) === change.id) ? index : -1).filter(index => index >= 3);
    const ranges = name === 'rocketStorm' ? [['damage', 'F1:K9'], ['growth', 'L1:S9']]
        : [['description', `F${Math.min(...rowIndices) + 1}:I${Math.max(...rowIndices) + 1}`]];
    for (const [label, range] of ranges) {
        const preview = await workbook.render({ sheetName: name, range, scale: 1.5, format: 'png' });
        await fs.writeFile(`${directory}/${name}-${process.argv.includes('--write') ? 'after' : 'before'}-${label}.png`, new Uint8Array(await preview.arrayBuffer()));
    }
    if (process.argv.includes('--write')) {
        const output = await SpreadsheetFile.exportXlsx(workbook);
        await output.save(`${directory}/${file}`);
    }
}
