import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 本次校验及预览输出目录 */
const output = import.meta.dirname;
/** 项目及玩家技能配置目录 */
const root = path.resolve(output, '../..');
/** 辟邪剑原始配置表 */
const sourceFile = path.join(root, '配置表_程序/技能系统/玩家技能/1005_辟邪剑.xlsx');
/** 保留已有样式和字段布局的工作簿 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(sourceFile));
/** 普通及进化技能所在的数据页 */
const sheet = workbook.worksheets.getItemAt(0);
/** 现有表头和数据 */
const original = sheet.getRange('A1:AZ12').values;
console.log(JSON.stringify(original));
if (process.argv.includes('--inspect')) process.exit(0);
/** 字段位置与实际数据行 */
const headers = original[0];
/** 按字段更新值，缺失字段明确报错 */
const set = (key, row, value) => {
    /** 原表字段列 */
    const column = headers.indexOf(key);
    if (column < 0) throw new Error(`源表缺少字段：${key}`);
    sheet.getCell(row, column).values = [[value]];
};
/** 实际字段数量，新增减速参数沿用原表字段格式 */
const fieldCount = headers.includes('slowPercent') ? headers.indexOf('slowPercent')
    : headers.findLastIndex(value => value !== null && value !== '') + 1;
/** 两个减速字段 */
const fields = [['slowPercent', '命中减速百分比', 'number'], ['slowDuration', '命中减速持续秒数', 'number']];
for (let index = 0; index < fields.length; index++) {
    sheet.getCell(0, fieldCount + index).copyFrom(sheet.getCell(0, fieldCount - 1), 'all');
    sheet.getCell(1, fieldCount + index).copyFrom(sheet.getCell(1, fieldCount - 1), 'all');
    sheet.getCell(2, fieldCount + index).copyFrom(sheet.getCell(2, fieldCount - 1), 'all');
    for (let row = 0; row < 3; row++) sheet.getCell(row, fieldCount + index).values = [[fields[index][row]]];
}
for (let row = 3; row < original.length; row++) {
    if (typeof original[row][headers.indexOf('skillId')] !== 'number') continue;
    /** 仅普通辟邪剑五级替换击退 */
    const isLevelFive = original[row][headers.indexOf('skillId')] === 1005 && original[row][headers.indexOf('level')] === 5;
    sheet.getCell(row, fieldCount).copyFrom(sheet.getCell(row, fieldCount - 1), 'all');
    sheet.getCell(row, fieldCount + 1).copyFrom(sheet.getCell(row, fieldCount - 1), 'all');
    sheet.getCell(row, fieldCount).values = [[isLevelFive ? 10 : 0]];
    sheet.getCell(row, fieldCount + 1).values = [[2]];
    if (isLevelFive) {
        set('knockbackDistance', row, 0);
        set('desc', row, '在自身周围召唤环绕飞剑，对靠近的目标造成伤害，并施加10%减速，持续2秒；再次命中刷新持续时间，同来源不叠加。');
        sheet.getCell(row, headers.indexOf('desc')).format.wrapText = true;
        sheet.getCell(row, headers.indexOf('desc')).format.rowHeight = 78;
    }
}
workbook.recalculate();
/** 验证修改后的真实单元格矩阵 */
console.log(JSON.stringify(sheet.getRange('A1:AZ12').values));
/** 减速参数所在区域预览 */
const preview = await workbook.render({ sheetName: sheet.name, range: 'N1:W9', scale: 1 });
await fs.writeFile(path.join(output, 'slow-config.png'), new Uint8Array(await preview.arrayBuffer()));
/** 保存回原配置表，后续导表沿用新效果 */
const result = await SpreadsheetFile.exportXlsx(workbook);
await result.save(sourceFile);
/** 使用项目正式导表器生成源侧配置 */
const require = createRequire(import.meta.url);
globalThis.Editor = { Dialog: { info() {}, warn: message => { throw Error(message); }, error: (title, message) => { throw Error(`${title}: ${message}`); } } };
require(path.join(root, 'extensions/excel-to-json-plugin/dist/main.cjs')).methods['convert-files']({
    files: [sourceFile], outputPath: path.join(root, '配置表_程序/gameConfig'), generateTypes: false,
});
await fs.copyFile(path.join(root, '配置表_程序/gameConfig/orbitSword.json'), path.join(root, 'assets/res/gameConfig/orbitSword.json'));
