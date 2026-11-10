/** 文件处理和数值校验。 */
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
/** 使用技能提供的接口编辑已有源工作簿。 */
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 当前只读检查标记、源表和验证目录。 */
const inspectOnly = process.argv.includes('--inspect');
const source = '配置表_程序/技能系统/玩家技能/1002_五雷法.xlsx';
const output = 'outputs/chain-lightning-adjustment-20261110';
/** 从运行配置读取当前普通连锁闪电的各等级伤害。 */
const runtime = JSON.parse(await fs.readFile('assets/res/gameConfig/chainLightning.json', 'utf8'));
const updates = new Map(Object.entries(runtime).filter(([, row]) => row.skillId === 1002)
    .map(([id, row]) => [id, row.damage.map(value => Math.round(value * 115) / 100)]));
/** 导入当前工作簿并保存全部值与公式用于导出校验。 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(source));
const before = workbook.worksheets.items.map(sheet => ({ name: sheet.name, values: sheet.getUsedRange().values, formulas: sheet.getUsedRange().formulas }));
console.log((await workbook.inspect({ kind: 'sheet', include: 'id,name', maxChars: 1000 })).ndjson);
/** 当前技能表、字段及伤害列。 */
const sheet = workbook.worksheets.getItem('chainLightning'), rows = sheet.getUsedRange().values;
const column = rows[0].indexOf('damage');
assert(column >= 0);
for (const [id, values] of updates) {
    /** 按配置编号定位对应等级行。 */
    const row = rows.findIndex((values, index) => index >= 3 && String(values[0]) === id);
    assert(row >= 0);
    console.log(JSON.stringify({ id, before: rows[row][column], after: values.join(',') }));
    if (!inspectOnly) sheet.getRangeByIndexes(row, column, 1, 1).values = [[values[0]]];
}
/** 只预览伤害列，保持源表现有布局与样式。 */
const preview = await workbook.render({ sheetName: 'chainLightning', range: sheet.getRangeByIndexes(0, column, rows.length, 1).address, scale: 1.5, format: 'png' });
await fs.writeFile(`${output}/damage-${inspectOnly ? 'before' : 'after'}.png`, new Uint8Array(await preview.arrayBuffer()));
if (!inspectOnly) {
    await fs.copyFile(source, `${output}/source-before.xlsx`);
    workbook.recalculate();
    /** 原位保存并重新导入，确认只有五个目标等级的伤害发生变化。 */
    const result = await SpreadsheetFile.exportXlsx(workbook);
    await result.save(source);
    const saved = await SpreadsheetFile.importXlsx(await FileBlob.load(source));
    for (const original of before) {
        if (original.name === 'chainLightning') {
            for (let row = 3; row < original.values.length; row++) {
                /** 当前配置编号。 */
                const values = updates.get(String(original.values[row][0]));
                if (values !== undefined) original.values[row][column] = values[0];
            }
        }
        assert.deepEqual(saved.worksheets.getItem(original.name).getUsedRange().values, original.values);
        assert.deepEqual(saved.worksheets.getItem(original.name).getUsedRange().formulas, original.formulas);
    }
    for (const [label, file] of [['runtime', 'assets/res/gameConfig/chainLightning.json'], ['export', '配置表_程序/gameConfig/chainLightning.json']]) {
        /** 保留原始文本格式与非目标技能配置。 */
        let text = await fs.readFile(file, 'utf8');
        const expected = JSON.parse(text.replace(/^\uFEFF/, ''));
        await fs.copyFile(file, `${output}/${label}-before.json`);
        for (const [id, values] of updates) {
            assert.deepEqual(expected[id].damage, runtime[id].damage);
            /** 精确定位指定等级的伤害数组。 */
            const pattern = new RegExp(`(  "${id}": \\{[\\s\\S]*?"damage": \\[\\s*)[\\d.,\\s]+?(?=\\s*\\])`);
            assert(pattern.test(text));
            text = text.replace(pattern, `$1${values.join(', ')}`);
            expected[id].damage = values;
        }
        assert.deepEqual(JSON.parse(text.replace(/^\uFEFF/, '')), expected);
        await fs.writeFile(file, text, 'utf8');
    }
    console.log('PASS: damage increased 15% for all five chain-lightning levels; other values and formulas preserved.');
}
