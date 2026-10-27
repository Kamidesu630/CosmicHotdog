import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 用户最新保存的地图源表。 */
const source = fileURLToPath(new URL('../../配置表_程序/地图关卡表2.xlsx', import.meta.url));
/** 保留用户现有内容和格式的工作簿。 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(source));
console.log((await workbook.inspect({ kind: 'workbook,sheet,table', maxChars: 2200, tableMaxRows: 3, tableMaxCols: 6 })).ndjson);
if (process.argv.includes('--format')) {
    /** 仅调整本次新增字段的可读性。 */
    const sheet = workbook.worksheets.getItem('mapData');
    sheet.getRange('B2').values = [['大关编号']];
    sheet.getRange('X2').values = [['小关编号']];
    sheet.getRange('X1:X203').format.columnWidth = 18;
    workbook.recalculate();
    await (await SpreadsheetFile.exportXlsx(workbook)).save(source);
    process.exit(0);
}
if (!process.argv.includes('--edit')) {
    /** 修改前列头与关卡数据预览。 */
    const preview = await workbook.render({ sheetName: 'mapData', range: 'A1:F8', scale: 1.3 });
    await fs.writeFile(new URL('before.png', import.meta.url), new Uint8Array(await preview.arrayBuffer()));
    process.exit(0);
}
await fs.copyFile(source, fileURLToPath(new URL('地图关卡表2-before.xlsx', import.meta.url)));
/** 地图表数据及现有字段顺序。 */
const sheet = workbook.worksheets.getItem('mapData');
const matrix = sheet.getRange('A1:AZ250').values;
const headers = matrix[0].filter(value => value !== null && value !== '');
/** 将零开始列号转为Excel列名。 */
const column = index => {
    /** 当前列名。 */
    let result = '';
    for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) result = String.fromCharCode(65 + (value - 1) % 26) + result;
    return result;
};
if (headers.includes('smallLevel')) throw new Error('源表已存在smallLevel，请重新核对最新结构');
/** 新小关字段追加到表尾，不移动原有字段。 */
const smallColumn = column(headers.length);
const bigColumn = column(headers.indexOf('bigLevel'));
const nameColumn = column(headers.indexOf('levelName'));
sheet.getRange(`${smallColumn}1:${smallColumn}3`).copyFrom(sheet.getRange(`${bigColumn}1:${bigColumn}3`), 'all');
sheet.getRange(`${smallColumn}1:${smallColumn}3`).values = [['smallLevel'], ['小关编号'], ['number']];
sheet.getRange(`${smallColumn}1:${smallColumn}203`).format.columnWidth = 18;
sheet.getRange(`${bigColumn}2`).values = [['大关编号']];
sheet.getRange(`${nameColumn}2`).values = [['大关-小关显示编号，公式自动生成']];
/** 对现有森林关卡设置编号，唯一id及其他配置保持原值。 */
for (let index = 3; index < matrix.length; index++) {
    /** 当前数据行及Excel行号。 */
    const row = matrix[index];
    const rowNumber = index + 1;
    if (typeof row[0] !== 'number') continue;
    if (row[headers.indexOf('mapKey')] !== 'forest') throw new Error(`出现非森林关卡，请明确所属大关: ${row[0]}`);
    sheet.getRange(`${bigColumn}${rowNumber}`).values = [[1]];
    sheet.getRange(`${smallColumn}${rowNumber}`).copyFrom(sheet.getRange(`${bigColumn}${rowNumber}`), 'all');
    sheet.getRange(`${smallColumn}${rowNumber}`).values = [[row[0]]];
    sheet.getRange(`${nameColumn}${rowNumber}`).formulas = [[`=${bigColumn}${rowNumber}&"-"&${smallColumn}${rowNumber}`]];
}
/** 配置说明补充编号用途，避免把小关用于存档关联。 */
const notes = workbook.worksheets.getItem('配置说明');
notes.getRange('A14:B15').copyFrom(notes.getRange('A11:B12'), 'all');
notes.getRange('A14:B15').values = [
    ['关卡编号', 'id为唯一关卡编号，用于存档和配置关联；bigLevel为大关，smallLevel为大关内小关；森林统一第1大关。'],
    ['关卡显示', '准备列表只显示smallLevel；解锁提示显示bigLevel-smallLevel；levelName由公式自动生成；地图标题读取name。'],
];
workbook.recalculate();
console.log((await workbook.inspect({ kind: 'table', range: 'mapData!P4:X7', include: 'values,formulas', tableMaxRows: 4, tableMaxCols: 9, maxChars: 1800 })).ndjson);
console.log((await workbook.inspect({ kind: 'match', searchTerm: '#REF!|#DIV/0!|#VALUE!|#NAME\\?|#NUM!|#NULL!', options: { useRegex: true, maxResults: 20 } })).ndjson);
/** 仅预览本次修改的列。 */
for (const [range, label] of [['A1:F8', 'chapter'], [`${smallColumn}1:${smallColumn}8`, 'stage'], ['P1:P8', 'display']]) {
    const preview = await workbook.render({ sheetName: 'mapData', range, scale: 1.3 });
    await fs.writeFile(new URL(`after-${label}.png`, import.meta.url), new Uint8Array(await preview.arrayBuffer()));
}
await (await SpreadsheetFile.exportXlsx(workbook)).save(source);
console.log('地图源表编号及自动显示公式已保存。');
