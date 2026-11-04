import fs from 'node:fs/promises';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 死亡传送配置源表 */
const source = '配置表_程序/技能系统/怪物技能/110_死亡传送.xlsx';
/** 本次源表与渲染复核目录 */
const output = 'outputs/boss-transference-probability-20261104';
await fs.copyFile(source, output + '/before.xlsx');
/** 保留原有施法参数，扩展概率曲线配置 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(source));
const sheet = workbook.worksheets.getItem('deathTransference');
sheet.getRange('I1:L4').values = [
    ['triggerDistance', 'guaranteedDistance', 'triggerProbability', 'maxTriggerProbability'],
    ['开始判定距离', '概率上限距离', '起始触发概率（%）', '上限触发概率（%）'],
    ['number', 'number', 'number', 'number'],
    [200, 1000, 0, 100],
];
sheet.getRange('I1:L4').format.autofitColumns();
/** 保存源表及复核副本 */
const file = await SpreadsheetFile.exportXlsx(workbook);
await file.save(output + '/110_死亡传送.xlsx');
await fs.copyFile(output + '/110_死亡传送.xlsx', source);
/** 渲染检查四个参数的中文说明和数值 */
const preview = await workbook.render({ sheetName: 'deathTransference', range: 'I1:L4', scale: 1, format: 'png' });
await fs.writeFile(output + '/probability-preview.png', new Uint8Array(await preview.arrayBuffer()));
console.log(JSON.stringify(sheet.getRange('I1:L4').values));
