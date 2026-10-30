import fs from 'node:fs/promises';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 三个技能的配置源及废弃转伤字段。 */
const tasks = [
    ['1009_血滴子.xlsx', ['moveSpeedToDamageRatio'], [105]],
    ['1010_跟你爆了！.xlsx', ['experienceBonusDamageRatio'], [110]],
    ['1008_冰甲.xlsx', ['armorEntryDamageScale', 'maxHpEntryDamageScale'], [102, 104]],
];
/** 读取时只检查现有表格，编辑时清除废弃列并同步词条。 */
const editing = process.argv.includes('--edit');
/** 导出后的复检模式。 */
const verifying = process.argv.includes('--verify');
for (const [name, fields, entries] of tasks) {
    /** 技能配置源路径与导入工作簿。 */
    const source = `配置表_程序/技能系统/玩家技能/${name}`;
    const book = await SpreadsheetFile.importXlsx(await FileBlob.load(verifying ? `outputs/attack-only-20261030/${name}` : source));
    console.log(name, (await book.inspect({ kind: 'sheet', include: 'id,name', maxChars: 800 })).ndjson);
    /** 当前数据页、值与公式快照。 */
    const sheet = book.worksheets.getItemAt(0);
    const range = sheet.getUsedRange();
    const values = range.values;
    console.log(JSON.stringify(values.slice(0, 5)));
    if (!editing) {
        /** 原表布局局部预览。 */
        const preview = await book.render({ sheetName: sheet.name, range: verifying ? 'I1:U9' : 'A1:H8', scale: 1, format: 'png' });
        await fs.writeFile(`outputs/attack-only-20261030/${name}.${verifying ? 'after' : 'before'}.png`, new Uint8Array(await preview.arrayBuffer()));
        continue;
    }
    /** 转伤字段所在列；保持现有列宽和样式。 */
    const fieldRow = values.findIndex(row => row.includes('entryIdList'));
    if (fieldRow < 0) throw new Error(`缺少技能字段行：${name}`);
    const entryColumn = values[fieldRow].indexOf('entryIdList');
    for (const field of fields) {
        /** 当前废弃字段列。 */
        const column = values[fieldRow].indexOf(field);
        if (column < 0) throw new Error(`缺少转伤字段：${name} ${field}`);
        sheet.getRangeByIndexes(0, column, values.length, 1).clear({ applyTo: 'contents' });
    }
    for (let row = fieldRow + 1; row < values.length; row++) {
        /** 配置词条列表保留原有分隔格式。 */
        const value = values[row][entryColumn];
        if (typeof value === 'string' && /^\d+(?:[,|;]\d+)*[,|;]?$/.test(value)) {
            const separator = value.match(/[,|;]/);
            const updated = value.split(/[,|;]/).filter(id => !entries.includes(Number(id))).join(separator === null ? ',' : separator[0]);
            sheet.getCell(row, entryColumn).values = [[updated]];
        }
    }
    book.recalculate();
    console.log((await book.inspect({ kind: 'table', range: `${sheet.name}!A1:H8`, tableMaxRows: 8, tableMaxCols: 8, maxChars: 1000 })).ndjson);
    /** 先导出到本次工作目录，验证后替换源表。 */
    await (await SpreadsheetFile.exportXlsx(book)).save(`outputs/attack-only-20261030/${name}`);
}
