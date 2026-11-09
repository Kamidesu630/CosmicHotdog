import fs from 'node:fs/promises';
import path from 'node:path';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 本轮修改及备份目录 */
const output = path.resolve('outputs/first-stage-attack-20261109');
/** 地图配置源表 */
const source = path.resolve('配置表_程序/地图关卡表2.xlsx');
/** 源表备份路径 */
const backup = path.join(output, 'backup.xlsx');
if (process.argv[2] === 'inspect') await fs.copyFile(source, backup, fs.constants.COPYFILE_EXCL);
/** 保留完整格式的原始工作簿 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(backup));
console.log((await workbook.inspect({ kind: 'sheet', include: 'id,name', maxChars: 1200 })).ndjson);
/** 地图参数工作表 */
const sheet = workbook.worksheets.getItem('mapData');
/** 所有参数行及列名 */
const values = sheet.getUsedRange().values;
const headers = values[0];
console.log(JSON.stringify({ headers, rows: values.slice(0, 6) }));
/** 第一关所在行 */
const row = values.findIndex((value, index) => index >= 3 && value[0] === 1);
if (row < 3) throw new Error('地图源表缺少第一关');
/** 两类怪物的属性倍率列 */
const columns = ['eliteAttributeMultiplier', 'bossAttributeMultiplier'].map(field => headers.indexOf(field));
if (columns.some(column => column < 0)) throw new Error('地图源表缺少精英或首领属性倍率');
/** 两列倍率和相邻字段的局部预览区域 */
const range = sheet.getRangeByIndexes(0, Math.min(...columns), row + 2, Math.max(...columns) - Math.min(...columns) + 1);
if (process.argv[2] === 'edit') {
    for (const column of columns) {
        /** 保持五项属性顺序，仅将攻击倍率降低六成 */
        const scaling = values[row][column].split(',').map(Number);
        scaling[1] = Number((scaling[1] * 0.4).toFixed(6));
        sheet.getCell(row, column).values = [[scaling.join(',')]];
        console.log(headers[column], scaling);
    }
    workbook.recalculate();
}
/** 修改前后采用同一区域核对格式及中文 */
const preview = await workbook.render({ sheetName: sheet.name, range: range.address, scale: 1, format: 'png' });
await fs.writeFile(path.join(output, `${process.argv[2]}.png`), new Uint8Array(await preview.arrayBuffer()));
if (process.argv[2] === 'edit') {
    /** 导出并同步项目源表 */
    const exported = await SpreadsheetFile.exportXlsx(workbook);
    await exported.save(path.join(output, '地图关卡表2.xlsx'));
    await fs.copyFile(path.join(output, '地图关卡表2.xlsx'), source);
}
