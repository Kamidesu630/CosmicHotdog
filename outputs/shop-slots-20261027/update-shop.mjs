import fs from 'node:fs/promises';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 商店配置源表路径。 */
const source = new URL('../../配置表_程序/商店表.xlsx', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
/** 保留现有样式和说明的商店工作簿。 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(source));
console.log((await workbook.inspect({ kind: 'workbook,sheet,table', maxChars: 4500, tableMaxRows: 4, tableMaxCols: 8 })).ndjson);
/** 当前槽位及池字段，用于核对导表结构。 */
for (const name of ['dailyShopSlotData', 'shopGoodsPoolData', '配置说明']) {
    console.log((await workbook.inspect({ kind: 'table', range: `${name}!A1:H16`, include: 'values,formulas', maxChars: 4500, tableMaxRows: 16, tableMaxCols: 8 })).ndjson);
}
/** 修改前保留可视基线。 */
for (const name of ['dailyShopSlotData', 'shopGoodsPoolData']) {
    /** 当前工作表预览。 */
    const preview = await workbook.render({ sheetName: name, range: name === 'dailyShopSlotData' ? 'A1:D15' : 'A1:H10', scale: 1.5 });
    await fs.writeFile(new URL(`before-${name}.png`, import.meta.url), new Uint8Array(await preview.arrayBuffer()));
}
