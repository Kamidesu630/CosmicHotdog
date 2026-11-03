import fs from 'node:fs/promises';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 配置源表路径 */
const source = '配置表_程序/物品表.xlsx';
/** 本次修改的独立输出目录 */
const output = 'outputs/lucky-cat-price-20261103';
/** 导入原始配置工作簿 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(source));
/** 招财猫所在消耗品工作表 */
const sheet = workbook.worksheets.getItem('consumableData');
console.log(JSON.stringify(sheet.getRange('A11:L11').values));
if (sheet.getRange('A11').values[0][0] !== 20008 || sheet.getRange('L11').values[0][0] !== 27000) throw new Error('招财猫原始行或售价不符合预期');
if (process.argv[2] === 'edit') {
    sheet.getRange('L11').values = [[1000]];
    workbook.recalculate();
    /** 仅作单元格变更来源，保留原文件其他原生内容 */
    const result = await SpreadsheetFile.exportXlsx(workbook);
    await result.save(output + '/edited.xlsx');
}
/** 修改区域的视觉核验图 */
const preview = await workbook.render({ sheetName: 'consumableData', range: 'J9:L13', scale: 2, format: 'png' });
await fs.writeFile(output + '/' + process.argv[2] + '.png', new Uint8Array(await preview.arrayBuffer()));
