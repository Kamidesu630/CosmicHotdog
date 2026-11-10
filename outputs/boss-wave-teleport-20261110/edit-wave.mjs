import fs from 'node:fs/promises';
import path from 'node:path';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 本轮输出与备份目录 */
const output = path.resolve('outputs/boss-wave-teleport-20261110');
/** 第一关波次源表 */
const source = path.resolve('配置表_程序/地图波次/1.xlsx');
/** 修改前源表备份 */
const backup = path.join(output, 'backup.xlsx');
if (process.argv[2] === 'inspect') await fs.copyFile(source, backup, fs.constants.COPYFILE_EXCL);
/** 从原表加载，保留其他页签和现有格式 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(backup));
console.log((await workbook.inspect({ kind: 'sheet', include: 'id,name', maxChars: 2000 })).ndjson);
/** 第一关波次参数页 */
const sheet = workbook.worksheets.getItem('spawnWaveData1');
/** 波次所有参数与原字段顺序 */
const values = sheet.getUsedRange().values;
console.log(JSON.stringify(values));
/** 第九波的源表行号 */
const row = values.findIndex((value, index) => index >= 3 && value[0] === 9);
if (row < 3) throw new Error('第一关波次源表缺少第九波');
if (process.argv[2] === 'edit') {
    sheet.getRangeByIndexes(row, 0, 1, values[0].length).clear({ applyTo: 'contents' });
    workbook.recalculate();
}
/** 仅预览被取消的波次和前后相邻行 */
const preview = await workbook.render({ sheetName: sheet.name, range: sheet.getRangeByIndexes(row - 1, 0, 3, values[0].length).address, scale: 1, format: 'png' });
await fs.writeFile(path.join(output, `${process.argv[2]}.png`), new Uint8Array(await preview.arrayBuffer()));
if (process.argv[2] === 'edit') {
    /** 将导出表保存并同步回项目 */
    const exported = await SpreadsheetFile.exportXlsx(workbook);
    await exported.save(path.join(output, '1.xlsx'));
    await fs.copyFile(path.join(output, '1.xlsx'), source);
}
