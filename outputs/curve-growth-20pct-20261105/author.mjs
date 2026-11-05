import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 本轮目录、模式与已备份的配置计划。 */
const out = path.dirname(fileURLToPath(import.meta.url));
const mode = process.argv[2];
assert(['inspect', 'edit'].includes(mode));
const plan = JSON.parse(await fs.readFile(path.join(out, 'plan.json'), 'utf8'));
/** 从不可变备份导入，保留既有表结构。 */
const book = await SpreadsheetFile.importXlsx(await FileBlob.load(path.join(out, 'backup/地图关卡表2.xlsx')));
const sheet = book.worksheets.getItem('mapData');
const values = sheet.getUsedRange().values;
/** 从列名与关卡编号定位实际单元格。 */
const headers = values[0];
const idColumn = headers.indexOf('id');
assert(idColumn >= 0);
/** 零开始列号转换为Excel列名。 */
const column = index => {
    /** 本次转换结果。 */
    let text = '';
    for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) text = String.fromCharCode(65 + (value - 1) % 26) + text;
    return text;
};
if (mode === 'inspect') {
    console.log((await book.inspect({ kind: 'sheet', include: 'id,name', maxChars: 2000 })).ndjson);
    console.log(JSON.stringify({ headers, firstRows: values.slice(0, 5).map(row => row.slice(0, 3)) }));
    /** 编辑前保留边界关卡与末关的原布局预览。 */
    for (const [label, range] of [['start', 'Z4:AB10'], ['boundary', 'Z22:AB28'], ['end', 'Z199:AB204']]) {
        const preview = await book.render({ sheetName: 'mapData', range, scale: 1, format: 'png' });
        await fs.writeFile(path.join(out, `${label}-before.png`), new Uint8Array(await preview.arrayBuffer()));
    }
} else {
    /** 本轮精确单元格变更清单，用于保留原生Excel部件。 */
    const changes = [];
    for (let row = 3; row < values.length; row++) {
        /** 当前数据行的真实关卡编号。 */
        const id = Number(values[row][idColumn]);
        if (id >= 2 && id <= 200) for (const field of plan.fields) {
            /** 目标列、单元格地址与项目约定的逗号分隔数组。 */
            const index = headers.indexOf(field);
            assert(index >= 0);
            const address = `${column(index)}${row + 1}`;
            const value = plan.target[id][field].join(',');
            sheet.getRange(address).values = [[value]];
            changes.push({ id, field, address, value });
        }
    }
    assert.equal(changes.length, 597);
    book.recalculate();
    console.log((await book.inspect({ kind: 'region', sheetId: 'mapData', range: 'Z24:AB27', maxChars: 2200 })).ndjson);
    /** 仅扫描本轮编辑字段，保持其他表的既有错误状态。 */
    console.log((await book.inspect({ kind: 'match', range: 'mapData!Z6:AB204', searchTerm: '#REF!|#DIV/0!|#VALUE!|#NUM!', options: { useRegex: true, maxResults: 10 }, maxChars: 1000 })).ndjson);
    for (const [label, range] of [['start', 'Z4:AB10'], ['boundary', 'Z22:AB28'], ['end', 'Z199:AB204']]) {
        const preview = await book.render({ sheetName: 'mapData', range, scale: 1, format: 'png' });
        await fs.writeFile(path.join(out, `${label}-after.png`), new Uint8Array(await preview.arrayBuffer()));
    }
    await (await SpreadsheetFile.exportXlsx(book)).save(path.join(out, 'authored.xlsx'));
    await fs.writeFile(path.join(out, 'cells.json'), JSON.stringify(changes, null, 2) + '\n', 'utf8');
    console.log('表格工具已修改597个属性数组单元格。');
}
