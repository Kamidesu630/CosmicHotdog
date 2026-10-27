import fs from 'node:fs/promises';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 原始源表，仅用于检查与渲染，不保存修改。 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load('../../配置表_程序/商店表.xlsx'));
console.log((await workbook.inspect({ kind: 'table', range: 'dailyShopSlotData!A1:D11', include: 'values', tableMaxRows: 11, tableMaxCols: 4 })).ndjson);
/** 原表视觉基线。 */
const preview = await workbook.render({ sheetName: 'dailyShopSlotData', range: 'A1:D11', scale: 1.5 });
await fs.writeFile('shop-before.png', new Uint8Array(await preview.arrayBuffer()));
