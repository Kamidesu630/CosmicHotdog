/** 同步装备、天赋价格与未强化/已强化分解比例，保持既有源表结构和格式。 */
import fs from 'node:fs/promises';
/** 文件路径定位。 */
import path from 'node:path';
/** 工作簿导入、检查和导出。 */
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 本次输出目录。 */
const output = path.resolve('outputs/economy-price-rebalance-20261109');
/** 与运行配置共用的字段补丁。 */
const patch = JSON.parse(await fs.readFile(path.join(output, 'patch.json'), 'utf8'));
for (const [label, filename, table, range] of [
    ['items', '物品表.xlsx', 'equipmentData', 'K1:M9'],
    ['talents', '天赋加点表.xlsx', 'talentData', 'A1:E9'],
    ['rules', '游戏基础参数.xlsx', 'gameRules', 'P1:X4'],
]) {
    /** 每个工作簿均从修改前快照导入，避免重跑叠加价格。 */
    const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(path.join(output, `${label}-before.xlsx`)));
    if (!process.argv.includes('--inspect')) {
        /** 当前配置表及原有字段。 */
        const sheet = workbook.worksheets.getItem(table);
        /** 仅按配置编号和字段名定位目标单元格。 */
        const values = sheet.getUsedRange().values;
        /** 表头字段列表。 */
        const headers = [...values[0]];
        while (headers[headers.length - 1] === null || headers[headers.length - 1] === '') headers.pop();
        if (table === 'gameRules') {
            /** 新增未强化比例列，复用原分解比例列样式。 */
            const column = headers.length;
            sheet.getRangeByIndexes(0, column, values.length, 1).copyFrom(sheet.getRangeByIndexes(0, headers.indexOf('salvageMultiplier'), values.length, 1), 'all');
            headers.push('salvageUnenhancedMultiplier');
            sheet.getRangeByIndexes(0, column, 3, 1).values = [['salvageUnenhancedMultiplier'], ['未强化装备分解返还百分比'], ['number']];
            sheet.getRangeByIndexes(0, column, values.length, 1).format.columnWidth = 34;
            sheet.getRangeByIndexes(1, headers.indexOf('salvageMultiplier'), 1, 1).values = [['已强化装备分解返还百分比']];
            sheet.getRangeByIndexes(0, headers.indexOf('salvageMultiplier'), values.length, 1).format.columnWidth = 34;
        }
        /** 用于确认全部目标配置都有对应源表数据行。 */
        const applied = new Set();
        for (let row = 3; row < values.length; row++) {
            /** 当前数据行对应的配置编号。 */
            const id = String(values[row][0]);
            if (!Object.hasOwn(patch[table], id)) continue;
            for (const [key, value] of Object.entries(patch[table][id])) {
                sheet.getRangeByIndexes(row, headers.indexOf(key), 1, 1).values = [[value]];
            }
            applied.add(id);
        }
        if (applied.size !== Object.keys(patch[table]).length) throw new Error(`源表配置行不完整: ${table}`);
        workbook.recalculate();
        console.log((await workbook.inspect({ kind: 'match', searchTerm: '#REF!|#DIV/0!|#VALUE!|#NAME\\?|#N/A|#NUM!|#NULL!', options: { useRegex: true, maxResults: 10 }, summary: `${table}公式错误检查` })).ndjson);
    }
    console.log((await workbook.inspect({ kind: 'table', range: `${table}!${range}`, include: 'values,formulas', tableMaxRows: 9, tableMaxCols: 9, maxChars: 1700 })).ndjson);
    /** 同一范围修改前后的视觉核对。 */
    const image = await workbook.render({ sheetName: table, range, scale: 1.3, format: 'png' });
    await fs.writeFile(path.join(output, `${label}-${process.argv.includes('--inspect') ? 'before' : 'after'}.png`), new Uint8Array(await image.arrayBuffer()));
    if (!process.argv.includes('--inspect')) {
        /** 先在输出目录导出，经数据校验后再同步回项目源表。 */
        const result = await SpreadsheetFile.exportXlsx(workbook);
        await result.save(path.join(output, filename));
    }
}
