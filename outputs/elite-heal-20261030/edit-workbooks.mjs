import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
import assert from 'node:assert/strict';

/** 工作目录及待更新的两张源表。 */
const taskDir = new URL('./', import.meta.url);
for (const [file, sheetName] of [['items-before.xlsx', 'dropItemData'], ['monsters-before.xlsx', 'dropPoolItemData']]) {
    /** 原始工作簿及掉落配置区域。 */
    const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(fileURLToPath(new URL(file, taskDir))));
    const sheetInfo = await workbook.inspect({ kind: 'sheet', include: 'id,name', maxChars: 6000 });
    console.log(sheetInfo.ndjson);
    console.log((await workbook.inspect({ kind: 'table', range: `${sheetName}!A1:O11`, tableMaxRows: 11, tableMaxCols: 15, maxChars: 6000 })).ndjson);
    const preview = await workbook.render({ sheetName, range: file === 'items-before.xlsx' ? 'A1:M9' : 'A1:D8', scale: 1.5, format: 'png' });
    await fs.writeFile(new URL(file + '.png', taskDir), new Uint8Array(await preview.arrayBuffer()));
    if (process.argv.includes('--preview')) continue;
    /** 仅修改掉落物新增行及精英公共掉落池，其余工作表全部保留。 */
    const sheet = workbook.worksheets.getItem(sheetName);
    const sheetRecords = sheetInfo.ndjson.trim().split('\n').map(line => JSON.parse(line));
    const beforeValues = sheetRecords.map(record => ({ name: record.name,
        values: workbook.worksheets.getItem(record.name).getRange(record.range).values }));
    if (sheetName === 'dropItemData') {
        sheet.getRange('A10:L10').copyFrom(sheet.getRange('A6:L6'), 'all');
        sheet.getRange('A10:D10').values = [[507, 'heal', '精英灵脉', '拾取恢复最大生命值的25%。']];
        sheet.getRange('H10').values = [['25,']];
    } else {
        sheet.getRange('B5:D5').values = [['501,502,506,507', '100,100,100,100', '5,20,1,1']];
    }
    workbook.recalculate();
    for (const original of beforeValues) {
        /** 检查原始内容，精英池只允许修改既定的三格。 */
        const currentSheet = workbook.worksheets.getItem(original.name);
        const expected = original.values;
        const actual = currentSheet.getRangeByIndexes(0, 0, expected.length, expected[0].length).values;
        if (original.name === 'dropPoolItemData') expected[4].splice(1, 3, '501,502,506,507', '100,100,100,100', '5,20,1,1');
        assert.deepEqual(actual, expected, original.name + '原始配置须保持不变');
    }
    console.log((await workbook.inspect({ kind: 'table', range: sheetName === 'dropItemData' ? 'dropItemData!A10:L10' : 'dropPoolItemData!A5:D5', tableMaxCols: 12, maxChars: 2000 })).ndjson);
    /** 导出并保存修改后的预览。 */
    const outputName = sheetName === 'dropItemData' ? '物品表.xlsx' : '怪物表.xlsx';
    await (await SpreadsheetFile.exportXlsx(workbook)).save(fileURLToPath(new URL(outputName, taskDir)));
    const after = await workbook.render({ sheetName, range: sheetName === 'dropItemData' ? 'A6:L10' : 'A4:D8', scale: 1.5, format: 'png' });
    await fs.writeFile(new URL(file + '-after.png', taskDir), new Uint8Array(await after.arrayBuffer()));
}
if (!process.argv.includes('--preview')) {
    /** 通过同一数据结构同步两处正式JSON。 */
    for (const directory of ['配置表_程序/gameConfig', 'assets/res/gameConfig']) {
        const itemPath = `${directory}/dropItemData.json`;
        const poolPath = `${directory}/dropPoolItemData.json`;
        const items = JSON.parse(await fs.readFile(itemPath, 'utf8'));
        const pools = JSON.parse(await fs.readFile(poolPath, 'utf8'));
        assert.equal(items['507'], undefined, '新掉落物编号必须未占用');
        items['507'] = { ...items['503'], name: '精英灵脉', desc: '拾取恢复最大生命值的25%。', effectValue: [25] };
        assert.deepEqual(pools['104'].itemId, [501, 502, 506]);
        pools['104'].itemId.push(507);
        pools['104'].weight.push(100);
        pools['104'].count.push(1);
        await fs.writeFile(itemPath, JSON.stringify(items, null, 2) + '\n', 'utf8');
        await fs.writeFile(poolPath, JSON.stringify(pools, null, 2) + '\n', 'utf8');
    }
}
