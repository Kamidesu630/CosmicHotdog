import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 项目及源配置表路径 */
const root = path.resolve(import.meta.dirname, '../..');
/** 重新读取已保存的Excel，验证真正写入磁盘的结果 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(path.join(root, '配置表_程序/技能系统/玩家技能/1005_辟邪剑.xlsx')));
/** 辟邪剑数据页和保存后的矩阵 */
const sheet = workbook.worksheets.getItemAt(0);
/** 前三行为字段、中文名称和类型定义 */
const values = sheet.getRange('A1:U9').values;
/** 对应运行配置 */
const runtime = JSON.parse(await fs.readFile(path.join(root, 'assets/res/gameConfig/orbitSword.json'), 'utf8'));
for (const row of values.slice(3)) {
    /** 保存后的字段映射 */
    const data = Object.fromEntries(values[0].map((key, index) => [key, row[index]]));
    assert.equal(data.knockbackDistance, runtime[data.id].knockbackDistance);
    assert.equal(data.slowPercent, runtime[data.id].slowPercent);
    assert.equal(data.slowDuration, runtime[data.id].slowDuration);
    assert.equal(data.desc, runtime[data.id].desc);
}
/** 保存后描述区域预览，检查内容实际呈现 */
const preview = await workbook.render({ sheetName: sheet.name, range: 'K7:L8', scale: 1 });
await fs.writeFile(path.join(import.meta.dirname, 'description.png'), new Uint8Array(await preview.arrayBuffer()));
console.log('Saved Excel and exported JSON match for all six rows.');
