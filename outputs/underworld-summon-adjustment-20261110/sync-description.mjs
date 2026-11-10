/** 文件处理与数据校验。 */
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
/** 沿用技能提供的工作簿导入导出接口。 */
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 当前只读检查标记、源表与验证目录。 */
const inspectOnly = process.argv.includes('--inspect'), source = '配置表_程序/物品表.xlsx';
const output = 'outputs/underworld-summon-adjustment-20261110';
/** 统一的二件套属性继承说明。 */
const description = '2件：开局立即召唤1名骷髅兵，继承角色25%的攻击力、最大生命和护甲，死亡后冷却30秒再召唤';
/** 当前完整源工作簿与套装工作表。 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(source));
const sheet = workbook.worksheets.getItem('equipmentSetData'), rows = sheet.getUsedRange().values;
/** 按字段和编号定位说明单元格。 */
const column = rows[0].indexOf('effectDesc'), row = rows.findIndex((values, index) => index >= 3 && Number(values[0]) === 17);
assert(column >= 0 && row >= 0);
console.log(JSON.stringify({ row: row + 1, column: column + 1, value: rows[row][column] }));
/** 源单元格以英文逗号分隔三档说明，替换首档后保留后续内容。 */
const oldDescription = String(rows[row][column]);
const suffixIndex = oldDescription.indexOf(',4件：');
assert(suffixIndex > 0);
const newDescription = description + oldDescription.slice(suffixIndex);
/** 保留全部源表值与公式用于保存后核对。 */
const original = workbook.worksheets.items.map(item => ({ name: item.name, values: item.getUsedRange().values, formulas: item.getUsedRange().formulas }));
/** 正式同步只修改目标说明。 */
if (!inspectOnly) {
    assert.notEqual(newDescription, oldDescription);
    await fs.copyFile(source, `${output}/source-before.xlsx`);
    sheet.getRangeByIndexes(row, column, 1, 1).values = [[newDescription]];
    workbook.recalculate();
}
/** 只预览受影响单元格，保持原有源表样式。 */
const preview = await workbook.render({ sheetName: 'equipmentSetData', range: sheet.getRangeByIndexes(row, column, 1, 1).address, scale: 1, format: 'png' });
await fs.writeFile(`${output}/description-${inspectOnly ? 'before' : 'after'}.png`, new Uint8Array(await preview.arrayBuffer()));
if (!inspectOnly) {
    /** 源表原位保存。 */
    const result = await SpreadsheetFile.exportXlsx(workbook);
    await result.save(source);
    /** 重新导入并验证其他工作表与公式保持原值。 */
    const saved = await SpreadsheetFile.importXlsx(await FileBlob.load(source));
    for (const before of original) {
        if (before.name === 'equipmentSetData') before.values[row][column] = newDescription;
        assert.deepEqual(saved.worksheets.getItem(before.name).getUsedRange().values, before.values);
        assert.deepEqual(saved.worksheets.getItem(before.name).getUsedRange().formulas, before.formulas);
    }
    for (const file of ['assets/res/gameConfig/equipmentSetData.json', '配置表_程序/gameConfig/equipmentSetData.json']) {
        /** 只替换当前二件套说明，保留其余配置文本。 */
        const text = await fs.readFile(file, 'utf8'), data = JSON.parse(text.replace(/^\uFEFF/, ''));
        const oldValue = data['17'].effectDesc[0];
        assert.equal(text.split(oldValue).length, 2);
        await fs.writeFile(file, text.replace(oldValue, description), 'utf8');
    }
}
