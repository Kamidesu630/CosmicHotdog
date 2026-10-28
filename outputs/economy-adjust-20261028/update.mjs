import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 本次操作目录、工程目录和执行阶段。 */
const output = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(output, '../..');
const mode = process.argv[2];
/** 仅修改本轮确认的源表字段。 */
const targets = [
    { file: '地图关卡表2.xlsx', sheet: 'mapData', field: 'physical', select: () => true, value: () => 15 },
    { file: '物品表.xlsx', sheet: 'consumableData', field: 'price', select: id => id === 20005 || id === 20012, value: id => id === 20005 ? 3000 : 4000 },
    { file: '游戏基础参数.xlsx', sheet: 'gameRules', field: 'defaultGold', select: id => id === 1, value: () => 0 },
];
/** 每个修改单元格的原值及新值，用于独立复核及保留源表原生部件。 */
const changes = [];
await fs.mkdir(path.join(output, 'backup'), { recursive: true });
for (const target of targets) {
    /** 源文件、备份和当前工作簿。 */
    const source = path.join(root, '配置表_程序', target.file);
    const backup = path.join(output, 'backup', target.file);
    if (mode === 'inspect') await fs.copyFile(source, backup, fs.constants.COPYFILE_EXCL);
    const book = await SpreadsheetFile.importXlsx(await FileBlob.load(backup));
    const sheet = book.worksheets.getItem(target.sheet);
    const values = sheet.getUsedRange().values;
    const column = values[0].indexOf(target.field);
    if (column < 0) throw new Error(`源表缺少字段：${target.field}`);
    for (let index = 3; index < values.length; index++) {
        /** 当前行编号和目标单元格地址。 */
        const id = values[index][0];
        if (!Number.isSafeInteger(id) || !target.select(id)) continue;
        const cell = sheet.getCell(index, column);
        const address = cell.address.split('!').pop();
        changes.push({ file: target.file, sheet: target.sheet, address, id, field: target.field, before: values[index][column], after: target.value(id) });
        if (mode === 'edit') cell.values = [[target.value(id)]];
    }
    if (mode === 'edit') book.recalculate();
    /** 聚焦字段表头及数据，不改动原有排版。 */
    const left = Math.max(0, column - 1);
    const range = sheet.getRangeByIndexes(0, left, Math.min(values.length, 16), 3);
    const preview = await book.render({ sheetName: target.sheet, range: range.address.split('!').pop(), scale: 1 });
    await fs.writeFile(path.join(output, `${mode}-${target.sheet}.png`), new Uint8Array(await preview.arrayBuffer()));
    if (mode === 'edit') {
        console.log((await book.inspect({ kind: 'match', searchTerm: '#REF!|#DIV/0!|#VALUE!|#NAME\\?|#NUM!', options: { useRegex: true, maxResults: 5 }, maxChars: 1000 })).ndjson);
        await (await SpreadsheetFile.exportXlsx(book)).save(path.join(output, target.file));
    }
    console.log(JSON.stringify({ sheet: target.sheet, changes: changes.filter(row => row.file === target.file).length, field: target.field }));
}
await fs.writeFile(path.join(output, `${mode}-changes.json`), JSON.stringify(changes, null, 2), 'utf8');
