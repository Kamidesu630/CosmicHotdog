import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 最终保留原生部件后的工作簿。 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(fileURLToPath(new URL('../../配置表_程序/商店表.xlsx', import.meta.url))));
/** 最终槽位、碎片行及新增装备池预览。 */
for (const [name, range, label] of [['dailyShopSlotData', 'A1:D15', 'slots'], ['shopGoodsPoolData', 'A24:G25', 'fragments'], ['shopGoodsPoolData', 'A182:G188', 'equipment']]) {
    const preview = await workbook.render({ sheetName: name, range, scale: 1.2 });
    await fs.writeFile(new URL(`final-${label}.png`, import.meta.url), new Uint8Array(await preview.arrayBuffer()));
}
console.log('最终Excel渲染完成。');
