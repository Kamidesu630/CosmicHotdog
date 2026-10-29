import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 本次输出目录与怪物配置源。 */
const output = 'outputs/boss-skill-nodes-20261029';
const source = '配置表_程序/怪物表.xlsx';
/** 每个数组依次表示技能一级解锁及后续等级所需的Boss等级。 */
const nodes = {
    101: [1, 8, 17, 28],
    103: [2, 20],
    104: [3, 23],
    105: [4, 12, 25, 36],
    106: [5, 16, 27, 38],
    108: [1, 6, 10, 14, 19, 24, 29, 34],
    109: [9, 13, 18, 22, 26, 31, 35, 40],
};
/** 原工作簿与单位配置工作表。 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(source));
const sheet = workbook.worksheets.getItem('unitData');
if (process.argv[2] === 'inspect') {
    console.log((await workbook.inspect({ kind: 'sheet,table', maxChars: 2500, tableMaxRows: 2, tableMaxCols: 3 })).ndjson);
    const preview = await workbook.render({ sheetName: 'unitData', range: 'Y1:AB5', scale: 1, format: 'png' });
    await fs.writeFile(`${output}/before.png`, new Uint8Array(await preview.arrayBuffer()));
} else {
    /** 新字段仅添加到已有表尾，其他单位保持留空。 */
    const fields = Object.keys(nodes).map(id => `bossSkill${id}Levels`);
    for (let i = 0; i < fields.length; i++) {
        sheet.getRangeByIndexes(0, 28 + i, 40, 1).copyFrom(sheet.getRange('AB1:AB40'), 'all');
    }
    sheet.getRange('AC1:AI40').clear({ applyTo: 'contents' });
    sheet.getRange('AC1:AI1').values = [fields];
    sheet.getRange('AC2:AI2').values = [Object.keys(nodes).map(id => `${id}技能升级Boss等级节点`)];
    sheet.getRange('AC3:AI3').values = [fields.map(() => 'number[]')];
    sheet.getRange('AC16:AI16').values = [Object.values(nodes).map(values => values.join(','))];
    sheet.getRange('AC1:AI40').format.columnWidth = 34;
    workbook.recalculate();
    const preview = await workbook.render({ sheetName: 'unitData', range: 'AC1:AI3', scale: 1, format: 'png' });
    await fs.writeFile(`${output}/after.png`, new Uint8Array(await preview.arrayBuffer()));
    const exported = await SpreadsheetFile.exportXlsx(workbook);
    await exported.save(`${output}/怪物表.xlsx`);
    /** 只向鬼新娘追加升级节点，保留两份配置的其他字段。 */
    for (const file of ['配置表_程序/gameConfig/unitData.json', 'assets/res/gameConfig/unitData.json']) {
        const original = await fs.readFile(file, 'utf8');
        const table = JSON.parse(original);
        for (const [id, values] of Object.entries(nodes)) table['301'][`bossSkill${id}Levels`] = values;
        const newline = original.includes('\r\n') ? '\r\n' : '\n';
        await fs.writeFile(file, JSON.stringify(table, null, 2).replace(/\n/g, newline) + (original.endsWith('\n') ? newline : ''), 'utf8');
    }
    await fs.writeFile(`${output}/nodes.json`, JSON.stringify(nodes, null, 2), 'utf8');
    assert.equal(fields.length, 7);
    console.log('已配置7个Boss技能的独立升级节点。');
}
