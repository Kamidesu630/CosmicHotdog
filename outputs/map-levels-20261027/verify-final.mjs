import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 最终保留原生部件后的地图表，只在内存中核验，不覆盖源表。 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(fileURLToPath(new URL('../../配置表_程序/地图关卡表2.xlsx', import.meta.url))));
/** 最终编号列预览。 */
for (const [range, label] of [['A1:F8', 'chapter'], ['X1:X8', 'stage'], ['P1:P8', 'display']]) {
    const preview = await workbook.render({ sheetName: 'mapData', range, scale: 1.3 });
    await fs.writeFile(new URL(`final-${label}.png`, import.meta.url), new Uint8Array(await preview.arrayBuffer()));
}
/** 在内存副本改变大关与小关，验证组合编号确实自动更新。 */
const sheet = workbook.worksheets.getItem('mapData');
sheet.getRange('B4').values = [[2]];
sheet.getRange('X4').values = [[3]];
workbook.recalculate();
assert.equal(sheet.getRange('P4').values[0][0], '2-3');
assert.equal(sheet.getRange('A4').values[0][0], 1);
console.log('内存副本验证通过：大关2、小关3自动显示2-3，唯一id仍为1；未保存临时修改。');
