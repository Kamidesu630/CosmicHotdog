import fs from 'node:fs/promises';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 工作簿原始副本与当前编辑模式。 */
const book = await SpreadsheetFile.importXlsx(await FileBlob.load('源表备份.xlsx'));
const mode = process.argv[2];
/** 保留既有字段名，仅修正共用倍率的中文说明。 */
if (mode === 'edit') {
    book.worksheets.getItem('mapData').getRange('AD2').values = [['下半场集群狼与飞龙生命攻击护甲移速经验倍率']];
    book.recalculate();
    await (await SpreadsheetFile.exportXlsx(book)).save('authored.xlsx');
}
/** 对实际改动的参数列检查编辑前后视图。 */
const preview = await book.render({ sheetName: 'mapData', range: 'AD1:AD5', scale: 1, format: 'png' });
await fs.writeFile(`${mode}.png`, new Uint8Array(await preview.arrayBuffer()));
