import fs from 'node:fs/promises';
import path from 'node:path';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 当前工程与验证输出目录 */
const root = process.cwd();
const output = path.join(root, 'outputs/early-equipment-drops-20261105');
/** 宝箱奖励源工作簿 */
const source = path.join(root, '配置表_程序/地图关卡表2.xlsx');
/** 保留原有地图、任务和说明工作表 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(source));
console.log((await workbook.inspect({ kind: 'sheet', include: 'id,name', maxChars: 2000 })).ndjson);
console.log((await workbook.inspect({ kind: 'region', sheetId: 'globalDropData', range: 'A1:J7', maxChars: 3500, tableMaxRows: 7, tableMaxCols: 10 })).ndjson);
/** 修改前的前期宝箱配置与既有样式 */
const before = await workbook.render({ sheetName: 'globalDropData', range: 'A1:G6', scale: 1, format: 'png' });
await fs.writeFile(path.join(output, 'before.png'), new Uint8Array(await before.arrayBuffer()));
console.log((await workbook.inspect({ kind: 'region', sheetId: '配置说明', range: 'A1:B18', maxChars: 3500, tableMaxRows: 18, tableMaxCols: 2 })).ndjson);

if (process.argv.includes('--edit')) {
    /** 修改前各工作表内容，保证地图和任务配置不受影响 */
    const originalSheets = Array.from({ length: 4 }, (_, index) => workbook.worksheets.getItemAt(index).getUsedRange().values);
    /** 运行目录与正式导出目录的掉落配置 */
    const runtimePath = path.join(root, 'assets/res/gameConfig/globalDropData.json');
    const exportedPath = path.join(root, '配置表_程序/gameConfig/globalDropData.json');
    const table = JSON.parse(await fs.readFile(runtimePath, 'utf8'));
    const exported = JSON.parse(await fs.readFile(exportedPath, 'utf8'));
    if (JSON.stringify(table) !== JSON.stringify(exported)) throw new Error('掉落源JSON与运行JSON不一致');
    /** 普通宝箱勾玉与装备各35%，词条降至19% */
    const weights = [105, 57, 22, 105, 11];
    const sheet = workbook.worksheets.getItem('globalDropData');
    const fields = sheet.getRange('A1:H1').values[0];
    const originalValues = sheet.getRange('A4:H24').values;
    for (let index = 0; index < originalValues.length; index++) {
        const id = String(originalValues[index][0]);
        const row = table[id];
        for (let column = 1; column < fields.length; column++) {
            const value = row[fields[column]];
            const expected = Array.isArray(value) ? value.join(',') : String(value);
            if (String(originalValues[index][column]) !== expected) throw new Error(`掉落源表与JSON不一致：${id}/${fields[column]}`);
        }
        if (id === '1') {
            row.rewardIds = table['2'].rewardIds.slice();
            row.rewardNum = [row.rewardNum[0], 1, 1, 1, 1];
            row.equipmentQualityWeights = table['2'].equipmentQualityWeights.slice();
        }
        row.rewardWeights = weights.slice();
        row.description = id === '1' ? '第1～4关，普通宝箱勾玉与装备各35%；品质同第1章'
            : `第${Number(id) - 1}章，普通宝箱勾玉与装备各35%；品质为装备条件分布`;
    }
    // 保留原有表头、格式、数组字符串和所有非目标工作表。
    sheet.getRange('A4:H24').values = Object.entries(table).map(([id, row]) => fields.map(field => {
        const value = field === 'id' ? Number(id) : row[field];
        return Array.isArray(value) ? value.join(',') : value;
    }));
    /** 同步源表说明，避免旧的前四关禁装备文字误导后续调参 */
    workbook.worksheets.getItem('配置说明').getRange('B6').values = [['普通宝箱种类权重105/57/22/105/11（勾玉与装备各35%），第1关起统一适用。']];
    workbook.recalculate();
    for (const index of [0, 2, 3]) {
        const expected = originalSheets[index];
        if (index === 3) expected[5][1] = '普通宝箱种类权重105/57/22/105/11（勾玉与装备各35%），第1关起统一适用。';
        if (JSON.stringify(workbook.worksheets.getItemAt(index).getUsedRange().values) !== JSON.stringify(expected)) {
            throw new Error('非目标工作表发生变化');
        }
    }
    /** 全部奖励组的关键比例与前期品质检查 */
    for (const [id, row] of Object.entries(table)) {
        const sum = row.rewardWeights.reduce((total, weight) => total + weight, 0);
        if (row.rewardWeights[row.rewardIds.indexOf(2)] / sum !== 0.35) throw new Error(`装备比例错误：${id}`);
    }
    const after = await workbook.render({ sheetName: 'globalDropData', range: 'A1:H7', scale: 1, format: 'png' });
    await fs.writeFile(path.join(output, 'after.png'), new Uint8Array(await after.arrayBuffer()));
    const notes = await workbook.render({ sheetName: '配置说明', range: 'A4:B8', scale: 1, format: 'png' });
    await fs.writeFile(path.join(output, 'notes.png'), new Uint8Array(await notes.arrayBuffer()));
    /** 保存并重新导入核对，确认全部工作表值和公式均保留 */
    const destination = path.join(output, '地图关卡表2.xlsx');
    const result = await SpreadsheetFile.exportXlsx(workbook);
    await result.save(destination);
    const reopened = await SpreadsheetFile.importXlsx(await FileBlob.load(destination));
    for (let index = 0; index < 4; index++) {
        if (JSON.stringify(workbook.worksheets.getItemAt(index).getUsedRange().values)
            !== JSON.stringify(reopened.worksheets.getItemAt(index).getUsedRange().values)) throw new Error('导出后的工作表内容不一致');
    }
    await fs.copyFile(destination, source);
    const content = JSON.stringify(table, null, 2) + '\n';
    await fs.writeFile(runtimePath, content, 'utf8');
    await fs.writeFile(exportedPath, content, 'utf8');
    console.log('已同步21组宝箱掉落配置，普通宝箱勾玉与装备各35%，词条19%');
}
