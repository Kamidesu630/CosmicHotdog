import fs from 'node:fs/promises';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 游戏基础参数源表 */
const source = '配置表_程序/游戏基础参数.xlsx';
/** 本次源表复核目录 */
const output = 'outputs/item-pickup-radius-20261104';
await fs.copyFile(source, output + '/before.xlsx');
/** 保留原表内容，在末列追加物品拾取范围 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(source));
const sheet = workbook.worksheets.getItem('gameRules');
sheet.getRange('S1:S4').values = [['itemPickupRadius'], ['物品拾取范围'], ['number'], [75]];
sheet.getRange('S1:S4').format.autofitColumns();
/** 保存复核副本和项目源表 */
const file = await SpreadsheetFile.exportXlsx(workbook);
await file.save(output + '/游戏基础参数.xlsx');
await fs.copyFile(output + '/游戏基础参数.xlsx', source);
/** 复核新增列中文表头与数值 */
const preview = await workbook.render({ sheetName: 'gameRules', range: 'S1:S4', scale: 1, format: 'png' });
await fs.writeFile(output + '/pickup-radius-preview.png', new Uint8Array(await preview.arrayBuffer()));
console.log(JSON.stringify(sheet.getRange('S1:S4').values));
