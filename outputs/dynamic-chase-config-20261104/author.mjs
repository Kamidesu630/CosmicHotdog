import fs from 'node:fs/promises';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 原始游戏规则工作簿及编辑模式。 */
const book = await SpreadsheetFile.importXlsx(await FileBlob.load('backup/配置表_程序/游戏基础参数.xlsx'));
const mode = process.argv[2], sheet = book.worksheets.getItem('gameRules');
/** 四个独立移动倍率，沿用当前生效数值。 */
const fields = [
    ['wolfPlayerSpeedMultiplier', '常规狼追速倍率', 1.25],
    ['dragonPlayerSpeedMultiplier', '飞龙追速倍率', 1.25],
    ['moonriseWolfPlayerSpeedMultiplier', '月升狼追速倍率', 1.35],
    ['chasePlayerBaseSpeedLimitMultiplier', '追速上限相对玩家基础移速倍率', 2],
];
/** 原布局数据与导出的精确单元格清单。 */
const values = sheet.getUsedRange().values, cells = [];
await fs.mkdir('previews', { recursive: true });
if (mode === 'edit') {
    for (const [index, [field, label, value]] of fields.entries()) {
        /** 新字段列沿用原S列的表头、类型行和数据行格式。 */
        const column = 19 + index, letter = String.fromCharCode(65 + column);
        sheet.getRangeByIndexes(0, column, 4, 1).copyFrom(sheet.getRange('S1:S4'), 'all');
        sheet.getRangeByIndexes(0, column, 4, 1).format.columnWidth = 42;
        for (const [row, content] of [field, label, 'number', value].entries()) {
            const address = `${letter}${row + 1}`;
            sheet.getRange(address).values = [[content]];
            cells.push({ address, value: content });
        }
    }
    book.recalculate();
    console.log((await book.inspect({ kind: 'region', sheetId: 'gameRules', range: 'T1:W4', maxChars: 1500 })).ndjson);
    await (await SpreadsheetFile.exportXlsx(book)).save('authored.xlsx');
    await fs.writeFile('cells.json', JSON.stringify(cells, null, 2) + '\n', 'utf8');
    await fs.writeFile('fields.json', JSON.stringify(Object.fromEntries(fields.map(([field, , value]) => [field, value])), null, 2) + '\n', 'utf8');
}
/** 先检查原有参数布局，再检查实际新增的配置区域。 */
const preview = await book.render({ sheetName: 'gameRules', range: mode === 'edit' ? 'T1:W4' : 'P1:S4', scale: 0.8, format: 'png' });
await fs.writeFile(`previews/${mode}.png`, new Uint8Array(await preview.arrayBuffer()));
console.log(JSON.stringify({ mode, originalColumns: values[0].length }));
