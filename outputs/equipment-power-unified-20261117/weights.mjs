import fs from 'node:fs/promises';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 修改前源表备份 */
await fs.copyFile('配置表_程序/物品表.xlsx','outputs/equipment-power-unified-20261117/before-物品表.xlsx');
/** 保留原工作簿结构与格式 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load('配置表_程序/物品表.xlsx'));
/** 只修改六项属性的评分权重 */
const sheet = workbook.worksheets.getItem('combatPowerWeightData');
/** 第一行字段定位，避免依赖列顺序 */
const values = sheet.getUsedRange().values;
/** 正式目标权重 */
const table = JSON.parse(await fs.readFile('assets/res/gameConfig/combatPowerWeightData.json','utf8'));
for (let index = 3; index < values.length; index++) {
    /** 当前属性对应的正式配置 */
    const row = table[String(values[index][0])];
    if (row === undefined) throw new Error('战力权重源表属性缺失：' + values[index][0]);
    sheet.getRangeByIndexes(index,3,1,1).values = [[row.weight]];
}
workbook.recalculate();
/** 修改后预览，沿用原有格式 */
const preview = await workbook.render({sheetName:'combatPowerWeightData',range:'A1:E16',format:'png',scale:1});
await fs.writeFile('outputs/equipment-power-unified-20261117/weights-after.png',new Uint8Array(await preview.arrayBuffer()));
/** 保存修改后的唯一源工作簿 */
const result = await SpreadsheetFile.exportXlsx(workbook);
await result.save('配置表_程序/物品表.xlsx');
