import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 本轮工作目录、原始源表与正式候选。 */
const directory = 'outputs/talent-rebalance-20261103';
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(`${directory}/backup/天赋加点表.xlsx`));
const sheet = workbook.worksheets.getItem('talentData');
const rows = sheet.getUsedRange().values;
const headers = rows[0];
console.log((await workbook.inspect({ kind: 'sheet', include: 'id,name', maxChars: 1800 })).ndjson);
console.log('字段与前五行', JSON.stringify(rows.slice(0, 8)));
if (!process.argv.includes('--write')) {
    /** 编辑前查看原始表格的字段、样式与数值。 */
    const preview = await workbook.render({ sheetName: 'talentData', range: 'A1:E12', scale: 1.5, format: 'png' });
    await fs.writeFile(`${directory}/before.png`, new Uint8Array(await preview.arrayBuffer()));
} else {
    /** 只改已确认的30个value单元格，列名、价格、等级和其他属性不变。 */
    const candidate = JSON.parse(await fs.readFile(`${directory}/candidate.json`, 'utf8'));
    const changes = JSON.parse(await fs.readFile(`${directory}/changes.json`, 'utf8'));
    const changedLevels = new Set(changes.map(change => change.level));
    const levelColumn = headers.indexOf('level');
    const valueColumn = headers.indexOf('value');
    let count = 0;
    assert.ok(levelColumn >= 0 && valueColumn >= 0);
    for (let index = 3; index < rows.length; index++) {
        /** 当前Excel数据行对应的天赋等级。 */
        const level = Number(rows[index][levelColumn]);
        if (changedLevels.has(level)) {
            sheet.getCell(index, valueColumn).values = [[candidate[level].value]];
            count++;
        }
    }
    assert.equal(count, 30);
    workbook.recalculate();
    console.log((await workbook.inspect({ kind: 'table', range: 'talentData!A1:E12', include: 'values,formulas', tableMaxRows: 12, tableMaxCols: 5 })).ndjson);
    console.log((await workbook.inspect({ kind: 'match', searchTerm: '#REF!|#DIV/0!|#VALUE!|#NAME\\?|#N/A|#NUM!', options: { useRegex: true, maxResults: 20 }, maxChars: 1500 })).ndjson);
    /** 导出前查看调整后的首段与后段数据。 */
    for (const [label, range] of [['after', 'A1:E12'], ['after-late', 'A89:E103']]) {
        const preview = await workbook.render({ sheetName: 'talentData', range, scale: 1.5, format: 'png' });
        await fs.writeFile(`${directory}/${label}.png`, new Uint8Array(await preview.arrayBuffer()));
    }
    /** 保留可审阅成品，校验通过后再同步回项目源表。 */
    const output = await SpreadsheetFile.exportXlsx(workbook);
    await output.save(`${directory}/天赋加点表.xlsx`);
}
