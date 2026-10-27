import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 本次输出目录 */
const output = import.meta.dirname;
/** 项目根目录 */
const root = path.resolve(output, '../..');
/** 玩家技能源表目录 */
const source = path.join(root, '配置表_程序/技能系统/玩家技能');
/** 仅修改火弓与狐爷源表 */
const files = (await fs.readdir(source)).filter(name => /^(1007|107)_.*\.xlsx$/.test(name));
for (const name of files) {
    /** 本次修改前的二进制快照 */
    const sourceFile = path.join(source, name);
    await fs.copyFile(sourceFile, path.join(output, name + '.before.xlsx'));
    /** 保留既有表格结构和样式 */
    const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(sourceFile));
    /** 技能数据页 */
    const sheet = workbook.worksheets.getItemAt(0);
    /** 当前字段与数据矩阵 */
    const original = sheet.getRange('A1:AZ9').values;
    await fs.writeFile(path.join(output, name + '.before.json'), JSON.stringify(original));
    /** 修改前的实际数值预览 */
    const before = await workbook.render({ sheetName: sheet.name, range: name.startsWith('107_') ? 'L1:P5' : 'V1:AB8', scale: 1 });
    await fs.writeFile(path.join(output, name + '.before.png'), new Uint8Array(await before.arrayBuffer()));
    console.log(name, JSON.stringify(original));
    if (process.argv.includes('--inspect')) continue;
    /** 按源表字段名修改单元格，避免依赖列号 */
    const headers = original[0];
    /** 同步一个字段并保持原始字段类型 */
    const set = (key, row, value) => {
        /** 字段实际位置 */
        const column = headers.indexOf(key);
        if (column < 0) throw new Error(`源表缺少字段：${key}`);
        sheet.getCell(row, column).values = [[value]];
    };
    if (name.startsWith('107_')) {
        set('projectileFlySpeed', 3, 750);
        /** 将旧总距离字段原位替换为反弹次数 */
        const column = headers.indexOf('flyDistance');
        sheet.getCell(0, column).values = [['bounceCount']];
        sheet.getCell(1, column).values = [['允许反弹次数']];
        sheet.getCell(2, column).values = [['number']];
        sheet.getCell(3, column).values = [[3]];
        set('desc', 3, '朝瞄准方向高速释放狐爷，贯穿路径上的敌人；可视区域边缘最多反弹3次，次数用尽后在下一次碰边时消失。');
    } else {
        for (let level = 1; level <= 5; level++) {
            /** 当前等级所在行 */
            const row = original.findIndex((values, index) => index >= 3 && values[headers.indexOf('level')] === level);
            set('dotRadius', row, 80);
            set('dotDamageByLevel', row, [35, 35, 42, 42, 50][level - 1] + ',');
            set('dotDuration', row, (level <= 3 ? 1.6 : 2) + ',');
        }
    }
    workbook.recalculate();
    /** 修改后相同范围的数值预览 */
    const after = await workbook.render({ sheetName: sheet.name, range: name.startsWith('107_') ? 'L1:P5' : 'V1:AB8', scale: 1 });
    await fs.writeFile(path.join(output, name + '.after.png'), new Uint8Array(await after.arrayBuffer()));
    /** 回写原路径，保证后续导表不会恢复旧配置 */
    const result = await SpreadsheetFile.exportXlsx(workbook);
    await result.save(sourceFile);
}
if (!process.argv.includes('--inspect')) {
    /** 复用正式导表器，仅导出本次两个技能 */
    const require = createRequire(import.meta.url);
    globalThis.Editor = { Dialog: { info() {}, warn: message => { throw new Error(message); }, error: (title, message) => { throw new Error(`${title}: ${message}`); } } };
    require(path.join(root, 'extensions/excel-to-json-plugin/dist/main.cjs')).methods['convert-files']({
        files: files.map(name => path.join(source, name)), outputPath: path.join(root, '配置表_程序/gameConfig'), generateTypes: false,
    });
    for (const table of ['foxRush', 'fireBow']) {
        await fs.copyFile(path.join(root, '配置表_程序/gameConfig', table + '.json'), path.join(root, 'assets/res/gameConfig', table + '.json'));
    }
}
