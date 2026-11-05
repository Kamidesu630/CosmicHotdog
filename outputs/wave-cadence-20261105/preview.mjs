import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 当前目录和最终生态源表。 */
const out = path.dirname(fileURLToPath(import.meta.url));
const book = await SpreadsheetFile.importXlsx(await FileBlob.load(path.join(out, 'workbooks/怪物生态表.xlsx')));
if (process.argv[2] === 'widths') {
    /** 新扩展的群怪数组需要更宽的列，避免物种编号被相邻权重挡住。 */
    const sheet = book.worksheets.getItem('monsterEcologyData');
    sheet.getRange('F1:F203').format.columnWidth = 40;
    sheet.getRange('G1:G203').format.columnWidth = 32;
    book.recalculate();
    await (await SpreadsheetFile.exportXlsx(book)).save(path.join(out, 'ecology-widths-authored.xlsx'));
}
const preview = await book.render({ sheetName: 'monsterEcologyData', range: 'F36:H42', scale: 1, format: 'png' });
await fs.writeFile(path.join(out, 'previews/ecology-expanded.png'), new Uint8Array(await preview.arrayBuffer()));
