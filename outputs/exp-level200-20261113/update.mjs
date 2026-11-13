import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 项目根目录与本次工作目录 */
const root = new URL('../../', import.meta.url);
const output = new URL('./', import.meta.url);
/** 原始角色源表与运行配置 */
const source = new URL('配置表_程序/角色表.xlsx', root);
const original = JSON.parse(await fs.readFile(new URL('assets/res/gameConfig/expData.json', root), 'utf8'));
/** 当前源表工作簿及经验工作表 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(fileURLToPath(source)));
const sheet = workbook.worksheets.getItem('expData');
/** 修改前后预览输出 */
async function render(name, range) {
    /** 当前局部预览图片 */
    const preview = await workbook.render({ sheetName: 'expData', range, scale: 1.5, format: 'png' });
    await fs.writeFile(new URL(name, output), new Uint8Array(await preview.arrayBuffer()));
}
if (process.argv.includes('--verify')) {
    await render('final-100.png', 'A96:D108');
    await render('final-200.png', 'A194:D203');
} else if (process.argv.includes('--inspect')) {
    console.log(JSON.stringify(sheet.getRange('A99:D105').values));
    await render('before.png', 'A96:D108');
} else {
    await fs.copyFile(source, new URL('before.xlsx', output));
    await fs.writeFile(new URL('before.json', output), JSON.stringify(original, null, 2) + '\n', 'utf8');
    /** 原有经验数据行 */
    const existing = sheet.getRange('A4:D103').values;
    /** 当前已有等级 */
    for (let level = 1; level <= 100; level++) {
        assert.deepEqual(existing[level - 1], [level, original[level].expGroupId, level, original[level].needExp]);
    }
    /** 新增一百级经验数据 */
    const rows = Array.from({ length: 100 }, (_, index) => {
        /** 当前新增等级与基础经验单位 */
        const level = index + 101;
        const baseUnits = Math.floor(4 + 1.5 * level ** 1.25);
        return [level, 1, level, Math.round(baseUnits * (1 + (level - 30) * 0.005)) * 20];
    });
    sheet.getRange('A104:D203').copyFrom(sheet.getRange('A103:D103'), 'all');
    sheet.getRange('A104:D203').values = rows;
    workbook.recalculate();
    assert.deepEqual(sheet.getRange('A4:D103').values, existing);
    await render('after-100.png', 'A96:D108');
    await render('after-200.png', 'A194:D203');
    /** 工具编写的扩展工作簿 */
    const exported = await SpreadsheetFile.exportXlsx(workbook);
    await exported.save(fileURLToPath(new URL('角色表.xlsx', output)));
    await fs.writeFile(new URL('rows.json', output), JSON.stringify(rows, null, 2) + '\n', 'utf8');
    console.log(JSON.stringify(rows.filter(row => [101, 120, 150, 180, 200].includes(row[0]))));
}
