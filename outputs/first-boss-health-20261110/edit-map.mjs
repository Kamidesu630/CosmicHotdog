import fs from 'node:fs/promises';
import path from 'node:path';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 本轮输出目录 */
const output = path.resolve('outputs/first-boss-health-20261110');
/** 地图配置源表 */
const source = path.resolve('配置表_程序/地图关卡表2.xlsx');
/** 保留本轮开始时的源表 */
const backup = path.join(output, 'backup.xlsx');
if (process.argv[2] === 'inspect') await fs.copyFile(source, backup, fs.constants.COPYFILE_EXCL);
/** 原始工作簿及地图参数页 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(backup));
const sheet = workbook.worksheets.getItem('mapData');
/** 定位第一关首领属性倍率 */
const values = sheet.getUsedRange().values;
const row = values.findIndex((value, index) => index >= 3 && value[0] === 1);
const column = values[0].indexOf('bossAttributeMultiplier');
if (row < 3 || column < 0) throw new Error('源表缺少第一关首领属性倍率');
/** 保持攻击等其他倍率，仅降低当前生命倍率三成 */
const scaling = values[row][column].split(',').map(Number);
console.log('当前倍率', scaling);
if (process.argv[2] === 'edit') {
    scaling[0] = Number((scaling[0] * 0.7).toFixed(10));
    sheet.getCell(row, column).values = [[scaling.join(',')]];
    workbook.recalculate();
    console.log('修改后倍率', scaling);
}
/** 检查目标单元格与相邻关卡的可读性 */
const preview = await workbook.render({ sheetName: sheet.name, range: sheet.getRangeByIndexes(0, column, row + 2, 1).address, scale: 1, format: 'png' });
await fs.writeFile(path.join(output, `${process.argv[2]}.png`), new Uint8Array(await preview.arrayBuffer()));
if (process.argv[2] === 'edit') {
    /** 导出并同步项目源表 */
    const exported = await SpreadsheetFile.exportXlsx(workbook);
    await exported.save(path.join(output, '地图关卡表2.xlsx'));
    await fs.copyFile(path.join(output, '地图关卡表2.xlsx'), source);
}
