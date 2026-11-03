import fs from 'node:fs/promises';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 签到源表路径 */
const sourcePath = '配置表_程序/每日签到表.xlsx';
/** 本次修改的检查目录 */
const outputDir = 'outputs/sign-day3-20261103';
/** 从源表导入的工作簿 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(sourcePath));
console.log((await workbook.inspect({ kind: 'workbook,sheet,table', maxChars: 3500, tableMaxRows: 15, tableMaxCols: 8 })).ndjson);
/** 签到奖励工作表 */
const sheet = workbook.worksheets.getItemAt(0);
console.log(JSON.stringify({ name: sheet.name, values: sheet.getRange('A1:H15').values }));
/** 源表原有布局预览 */
const before = await workbook.render({ sheetName: sheet.name, range: 'A1:F12', scale: 1.5, format: 'png' });
await fs.writeFile(`${outputDir}/before.png`, new Uint8Array(await before.arrayBuffer()));
if (process.argv.includes('--edit')) {
    sheet.getRange('C6:D6').values = [[501, 600]];
    workbook.recalculate();
    console.log((await workbook.inspect({ kind: 'region', sheetId: sheet.name, range: 'A4:D10', maxChars: 2000 })).ndjson);
    /** 修改后的签到奖励预览 */
    const after = await workbook.render({ sheetName: sheet.name, range: 'A1:F12', scale: 1.5, format: 'png' });
    await fs.writeFile(`${outputDir}/after.png`, new Uint8Array(await after.arrayBuffer()));
    /** 保存修改后的源表 */
    const output = await SpreadsheetFile.exportXlsx(workbook);
    await output.save(`${outputDir}/每日签到表.xlsx`);
}

/** 游戏基础参数工作簿 */
const rules = await SpreadsheetFile.importXlsx(await FileBlob.load('配置表_程序/游戏基础参数.xlsx'));
console.log((await rules.inspect({ kind: 'workbook,sheet,table', maxChars: 8000, tableMaxRows: 8, tableMaxCols: 24 })).ndjson);
/** 基础参数工作表 */
const rulesSheet = rules.worksheets.getItemAt(0);
console.log(JSON.stringify({ name: rulesSheet.name, values: rulesSheet.getUsedRange().values }));
/** 广告奖励基数所在区域的原始样式 */
const rulesBefore = await rules.render({ sheetName: rulesSheet.name, range: 'G1:J4', scale: 1.5, format: 'png' });
await fs.writeFile(`${outputDir}/rules-before.png`, new Uint8Array(await rulesBefore.arrayBuffer()));
if (process.argv.includes('--rules-edit')) {
    rulesSheet.getRange('H4').values = [[120]];
    rules.recalculate();
    /** 修改后的广告奖励基数预览 */
    const rulesAfter = await rules.render({ sheetName: rulesSheet.name, range: 'G1:J4', scale: 1.5, format: 'png' });
    await fs.writeFile(`${outputDir}/rules-after.png`, new Uint8Array(await rulesAfter.arrayBuffer()));
    console.log((await rules.inspect({ kind: 'region', sheetId: rulesSheet.name, range: 'H1:H4', maxChars: 1000 })).ndjson);
    /** 保存修改后的游戏基础参数 */
    const rulesOutput = await SpreadsheetFile.exportXlsx(rules);
    await rulesOutput.save(`${outputDir}/游戏基础参数.xlsx`);
}
