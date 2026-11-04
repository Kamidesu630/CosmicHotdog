import fs from 'node:fs/promises';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 死亡传送配置源表 */
const source = '配置表_程序/技能系统/怪物技能/110_死亡传送.xlsx';
/** 本次检查输出目录 */
const output = 'outputs/boss-transference-distance-20261104';
/** 保留原表，仅追加两个距离字段 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(source));
const sheet = workbook.worksheets.getItem('deathTransference');
sheet.getRange('I1:J4').values = [
    ['triggerDistance', 'guaranteedDistance'],
    ['开始判定距离', '必定触发距离'],
    ['number', 'number'],
    [1000, 2000],
];
sheet.getRange('I1:J4').format.autofitColumns();
/** 保存复核副本及工程源表 */
const file = await SpreadsheetFile.exportXlsx(workbook);
await file.save(output + '/110_死亡传送.xlsx');
await fs.copyFile(output + '/110_死亡传送.xlsx', source);
/** 渲染新增字段以核对中文表头和数值 */
const preview = await workbook.render({ sheetName: 'deathTransference', range: 'I1:J4', scale: 1, format: 'png' });
await fs.writeFile(output + '/distance-preview.png', new Uint8Array(await preview.arrayBuffer()));
console.log(JSON.stringify(sheet.getRange('I1:J4').values));
