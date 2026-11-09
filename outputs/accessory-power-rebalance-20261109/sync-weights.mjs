/** 仅编辑物品源表中的两项暴击评分权重，保留其他工作表与样式。 */
import fs from 'node:fs/promises';
/** 项目文件路径。 */
import path from 'node:path';
/** 工作簿导入、检查与导出。 */
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 本轮独立输出目录。 */
const output = path.resolve('outputs/accessory-power-rebalance-20261109');
/** 已备份的完整物品源表。 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(path.join(output, 'items-before.xlsx')));
if (process.argv.includes('--inspect')) {
    console.log((await workbook.inspect({ kind: 'table', range: 'combatPowerWeightData!A1:E9', include: 'values,formulas', tableMaxRows: 9, tableMaxCols: 5, maxChars: 1600 })).ndjson);
    /** 修改前的权重表预览。 */
    const preview = await workbook.render({ sheetName: 'combatPowerWeightData', range: 'A1:E9', scale: 1.5, format: 'png' });
    await fs.writeFile(path.join(output, 'weights-before.png'), new Uint8Array(await preview.arrayBuffer()));
} else {
    /** 现有权重工作表及数据。 */
    const sheet = workbook.worksheets.getItem('combatPowerWeightData');
    /** 数据按配置编号定位，避免依赖固定行号。 */
    const values = sheet.getUsedRange().values;
    /** 权重列沿用既有字段。 */
    const column = values[0].indexOf('weight');
    for (let row = 3; row < values.length; row++) {
        if (values[row][0] === 1003) sheet.getRangeByIndexes(row, column, 1, 1).values = [[5]];
        if (values[row][0] === 1004) sheet.getRangeByIndexes(row, column, 1, 1).values = [[3]];
    }
    workbook.recalculate();
    console.log((await workbook.inspect({ kind: 'table', range: 'combatPowerWeightData!A1:E9', include: 'values,formulas', tableMaxRows: 9, tableMaxCols: 5, maxChars: 1600 })).ndjson);
    console.log((await workbook.inspect({ kind: 'match', searchTerm: '#REF!|#DIV/0!|#VALUE!|#NAME\\?|#N/A|#NUM!|#NULL!', options: { useRegex: true, maxResults: 20 }, summary: '权重修改后公式错误检查' })).ndjson);
    /** 修改后保持原样式的权重表。 */
    const preview = await workbook.render({ sheetName: 'combatPowerWeightData', range: 'A1:E9', scale: 1.5, format: 'png' });
    await fs.writeFile(path.join(output, 'weights-after.png'), new Uint8Array(await preview.arrayBuffer()));
    /** 在独立输出目录保存，经导出校验后同步回项目。 */
    const result = await SpreadsheetFile.exportXlsx(workbook);
    await result.save(path.join(output, '物品表.xlsx'));
}
