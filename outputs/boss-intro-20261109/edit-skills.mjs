import fs from 'node:fs/promises';
import path from 'node:path';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 本轮配置输出目录 */
const output = path.resolve('outputs/boss-intro-20261109');
/** 需要同步的技能源表 */
const files = ['101_死亡冲撞.xlsx', '108_环形低速弹幕.xlsx', '103_钢铁冲击.xlsx', '106_地火.xlsx'];
for (const file of files) {
    /** 技能源表绝对路径 */
    const source = path.resolve('配置表_程序/技能系统/怪物技能', file);
    /** 保留原始表格的备份路径 */
    const backup = path.join(output, 'backup', file);
    await fs.mkdir(path.dirname(backup), { recursive: true });
    if (process.argv[2] === 'inspect') {
        /** 已备份的文件不重复覆盖，新增依赖表补齐备份 */
        const exists = await fs.stat(backup).then(() => true, error => { if (error.code === 'ENOENT') return false; throw error; });
        if (!exists) await fs.copyFile(source, backup, fs.constants.COPYFILE_EXCL);
    }
    /** 当前技能工作簿 */
    const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(backup));
    console.log(file, (await workbook.inspect({ kind: 'workbook,sheet,table', maxChars: 5000, tableMaxRows: 15, tableMaxCols: 20 })).ndjson);
    /** 技能参数所在工作表 */
    const sheet = workbook.worksheets.getItemAt(0);
    if (process.argv[2] === 'inspect') {
        console.log(JSON.stringify(sheet.getUsedRange().values));
        /** 修改前的局部表格预览 */
        const preview = await workbook.render({ sheetName: sheet.name, range: 'A1:J12', scale: 1, format: 'png' });
        await fs.writeFile(path.join(output, file + '-before.png'), new Uint8Array(await preview.arrayBuffer()));
    } else if (process.argv[2] === 'edit') {
        /** 表格字段及原始数据，保留列顺序和原有行编号 */
        const values = sheet.getUsedRange().values;
        const headers = values[0];
        const skillColumn = headers.indexOf('skillId');
        const levelColumn = headers.indexOf('level');
        const barrageColumn = headers.indexOf('extraBarrageId');
        const barrageLevelColumn = headers.indexOf('extraBarrageLevel');
        for (let rowIndex = 3; rowIndex < values.length; rowIndex++) {
            /** 当前参数行的技能编号 */
            const skillId = values[rowIndex][skillColumn];
            if (skillId === 101 || skillId === 108) {
                sheet.getCell(rowIndex, levelColumn).values = [[values[rowIndex][levelColumn] + 1]];
            }
            if (barrageColumn >= 0 && values[rowIndex][barrageColumn] === 108) {
                sheet.getCell(rowIndex, barrageLevelColumn).values = [[values[rowIndex][barrageLevelColumn] + 1]];
            }
        }
        if (file.startsWith('101_') || file.startsWith('108_')) {
            /** 复制原一级作为新的入门一级，仅调整本次指定参数 */
            const intro = values[3].slice();
            intro[0] = file.startsWith('101_') ? 7 : 9;
            if (file.startsWith('101_')) {
                intro[headers.indexOf('damage')] = 800;
                intro[headers.indexOf('reaction')] = 1.45;
                sheet.getRange('A10:P10').copyFrom(sheet.getRange('A4:P4'), 'all');
                sheet.getRange('A10:P10').values = [intro];
            } else {
                intro[headers.indexOf('projectileCount')] = 8;
                sheet.getRange('A12:P12').copyFrom(sheet.getRange('A4:P4'), 'all');
                sheet.getRange('A12:P12').values = [intro];
            }
        }
        workbook.recalculate();
        console.log((await workbook.inspect({ kind: 'region', sheetId: sheet.name, range: 'A1:P14', maxChars: 3500 })).ndjson);
        /** 修改后的完整参数预览 */
        const preview = await workbook.render({ sheetName: sheet.name, range: 'A1:P14', scale: 1, format: 'png' });
        await fs.writeFile(path.join(output, file + '-after.png'), new Uint8Array(await preview.arrayBuffer()));
        /** 完整工作簿导出并同步回项目源表 */
        const exported = await SpreadsheetFile.exportXlsx(workbook);
        await exported.save(path.join(output, file));
        await fs.copyFile(path.join(output, file), source);
    }
}
