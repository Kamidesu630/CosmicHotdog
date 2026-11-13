import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 项目根目录 */
const root = new URL('../../', import.meta.url);
/** 原始角色配置文件 */
const source = new URL('配置表_程序/角色表.xlsx', root);
/** 本次工作目录 */
const output = new URL('./', import.meta.url);
/** 原始运行经验配置 */
const original = JSON.parse(await fs.readFile(new URL('assets/res/gameConfig/expData.json', root), 'utf8'));
/** 待调整的工作簿 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(fileURLToPath(source)));
/** 当前经验工作表 */
const sheet = workbook.worksheets.getItem('expData');
console.log((await workbook.inspect({ kind: 'table', range: 'expData!A1:D8', maxChars: 1800, tableMaxRows: 8, tableMaxCols: 4 })).ndjson);
console.log(JSON.stringify(sheet.getRange('A31:D38').values));
/** 修改前后的局部预览 */
async function render(name) {
    /** 当前预览图片 */
    const preview = await workbook.render({ sheetName: 'expData', range: 'A28:D45', scale: 1.5, format: 'png' });
    await fs.writeFile(new URL(name, output), new Uint8Array(await preview.arrayBuffer()));
}
if (process.argv.includes('--inspect')) {
    await render('before.png');
} else {
    await fs.copyFile(source, new URL('before.xlsx', output));
    /** 源表全部经验行 */
    const values = sheet.getRange('A1:D103').values;
    /** 本次修改记录 */
    const changes = [];
    /** 当前源表物理行下标 */
    for (let index = 3; index < values.length; index++) {
        /** 当前源表数据行 */
        const row = values[index];
        /** 当前配置行编号 */
        const id = row[0];
        assert.deepEqual(row.slice(1, 3), [original[id].expGroupId, original[id].level]);
        if (row[2] <= 30) assert.equal(row[3], original[id].needExp);
        if (row[2] > 30) {
            /** 延续前段曲线的基础经验单位数 */
            const baseUnits = Math.floor(4 + 1.5 * row[2] ** 1.25);
            /** 后段按等级线性增加的小幅需求，保持二十经验单位 */
            const needExp = Math.round(baseUnits * (1 + (row[2] - 30) * 0.005)) * 20;
            sheet.getRange(`D${index + 1}`).values = [[needExp]];
            changes.push({ id, level: row[2], before: row[3], after: needExp });
        }
    }
    assert.equal(changes.length, 70);
    workbook.recalculate();
    await render('after.png');
    /** 导出的修改后工作簿 */
    const exported = await SpreadsheetFile.exportXlsx(workbook);
    await exported.save(fileURLToPath(new URL('角色表.xlsx', output)));
    await fs.writeFile(new URL('changes.json', output), JSON.stringify(changes, null, 2) + '\n', 'utf8');
    console.log(JSON.stringify(changes.filter(row => [31, 40, 50, 60, 80, 100].includes(row.level))));
}
