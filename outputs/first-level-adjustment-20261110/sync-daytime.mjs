/** 文件处理与配置断言。 */
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
/** 保留源工作簿结构的导入导出接口。 */
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 当前只读检查标记和验证输出目录。 */
const inspectOnly = process.argv.includes('--inspect'), output = 'outputs/first-level-adjustment-20261110';
/** 工作簿源文件。 */
const source = '配置表_程序/地图关卡表2.xlsx';
/** 当前工作簿与地图配置工作表。 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(source));
const sheet = workbook.worksheets.getItem('mapData'), rows = sheet.getUsedRange().values;
/** 昼夜配置列号。 */
const column = rows[0].indexOf('daytime');
assert(column >= 0);
/** 改动前逐表保留完整值与公式，导出后核对未改动内容。 */
const original = workbook.worksheets.items.map(item => ({ name: item.name, values: item.getUsedRange().values, formulas: item.getUsedRange().formulas }));
for (let id = 1; id <= 10; id++) {
    /** 仅定位前十关数据行。 */
    const row = rows.findIndex((values, index) => index >= 3 && Number(values[0]) === id);
    assert(row >= 0);
    console.log(JSON.stringify({ id, before: rows[row][column], after: id % 2 === 0 }));
    if (!inspectOnly) sheet.getRangeByIndexes(row, column, 1, 1).values = [[id % 2 === 0]];
}
/** 局部预览保留现有源表格式。 */
const preview = await workbook.render({ sheetName: 'mapData', range: sheet.getRangeByIndexes(0, column, 13, 1).address, scale: 1.3, format: 'png' });
await fs.writeFile(`${output}/daytime-${inspectOnly ? 'before' : 'after'}.png`, new Uint8Array(await preview.arrayBuffer()));
if (!inspectOnly) {
    await fs.copyFile(source, `${output}/daytime-workbook-before.xlsx`);
    workbook.recalculate();
    /** 保存源表并重新读取，检查只有目标字段发生变化。 */
    const result = await SpreadsheetFile.exportXlsx(workbook);
    await result.save(source);
    const saved = await SpreadsheetFile.importXlsx(await FileBlob.load(source));
    for (const before of original) {
        /** 当前保存后的工作表值。 */
        const after = saved.worksheets.getItem(before.name), expected = before.values;
        if (before.name === 'mapData') {
            for (let row = 3; row < expected.length; row++) {
                /** 当前源表数据编号。 */
                const id = Number(expected[row][0]);
                if (id >= 1 && id <= 10) expected[row][column] = id % 2 === 0;
            }
        }
        assert.deepEqual(after.getUsedRange().values, expected);
        assert.deepEqual(after.getUsedRange().formulas, before.formulas);
    }
    for (const [prefix, file] of [['runtime', 'assets/res/gameConfig/mapData.json'], ['export', '配置表_程序/gameConfig/mapData.json']]) {
        /** 原始配置文本与数据副本。 */
        let text = await fs.readFile(file, 'utf8');
        const expected = JSON.parse(text.replace(/^\uFEFF/, ''));
        await fs.copyFile(file, `${output}/daytime-${prefix}-before.json`);
        for (let id = 1; id <= 10; id++) {
            /** 保留其他字段与原有换行，只替换指定关卡的昼夜字段。 */
            const pattern = new RegExp(`(  "${id}": \\{[\\s\\S]*?"daytime": )(true|false)`);
            assert(pattern.test(text));
            text = text.replace(pattern, `$1${id % 2 === 0}`);
            expected[id].daytime = id % 2 === 0;
        }
        assert.deepEqual(JSON.parse(text.replace(/^\uFEFF/, '')), expected);
        await fs.writeFile(file, text, 'utf8');
    }
    console.log('PASS: first ten levels updated; other cells, formulas and configuration fields preserved.');
}
