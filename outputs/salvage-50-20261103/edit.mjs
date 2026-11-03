import fs from 'node:fs/promises';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 本次回收比例修改的检查目录 */
const outputDir = 'outputs/salvage-50-20261103';
/** 当前游戏基础参数源表 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load('配置表_程序/游戏基础参数.xlsx'));
/** 游戏规则工作表 */
const sheet = workbook.worksheets.getItem('gameRules');
console.log(JSON.stringify(sheet.getRange('P1:R4').values));
/** 修改前的回收倍率区域 */
const before = await workbook.render({ sheetName: sheet.name, range: 'P1:R4', scale: 1.5, format: 'png' });
await fs.writeFile(`${outputDir}/before.png`, new Uint8Array(await before.arrayBuffer()));
if (process.argv.includes('--edit')) {
    sheet.getRange('P4').values = [[50]];
    workbook.recalculate();
    if (sheet.getRange('P4').values[0][0] !== 50) throw new Error('回收百分比更新失败');
    /** 修改后的回收倍率区域 */
    const after = await workbook.render({ sheetName: sheet.name, range: 'P1:R4', scale: 1.5, format: 'png' });
    await fs.writeFile(`${outputDir}/after.png`, new Uint8Array(await after.arrayBuffer()));
    /** 供源表保留原生部件时读取的工具输出 */
    const output = await SpreadsheetFile.exportXlsx(workbook);
    await output.save(`${outputDir}/游戏基础参数.xlsx`);
}
