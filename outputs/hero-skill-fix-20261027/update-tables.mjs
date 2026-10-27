import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 本次配置变更的输出目录 */
const output = import.meta.dirname;
/** 项目根目录 */
const root = path.resolve(output, '../..');
/** 玩家技能源表目录 */
const source = path.join(root, '配置表_程序/技能系统/玩家技能');
/** 仅同步本次修改的两个技能源表 */
const files = (await fs.readdir(source)).filter(name => /^(103|107)_.*\.xlsx$/.test(name));
for (const name of files) {
    /** 保留原表结构与格式的工作簿 */
    const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(path.join(source, name)));
    /** 当前技能数据页 */
    const sheet = workbook.worksheets.getItemAt(0);
    if (name.startsWith('103_')) {
        sheet.getRange('H4').values = [['每击杀20个敌人，自身获得持续2秒的增益效果，主动冷却倒计时速度提升300%。']];
        if (sheet.getRange('J1').values[0][0] === 'moveSpeedPercent') {
            sheet.getRange('J1:K4').copyFrom(sheet.getRange('K1:L4'), 'all');
        }
        sheet.getRange('J1').format.columnWidth = 42;
        sheet.getRange('K1').format.columnWidth = 18;
        sheet.getRange('L1:L4').clear({ applyTo: 'contents' });
    } else {
        sheet.getRange('K4').values = [['朝瞄准方向释放狐爷，贯穿路径上的敌人，触碰可视区域边缘后反射，累计飞行2000距离后消失。']];
        sheet.getRange('O4').values = [[2000]];
        sheet.getRange('Q1:T4').clear({ applyTo: 'contents' });
    }
    workbook.recalculate();
    console.log(name, JSON.stringify(sheet.getRange('I1:T4').values));
    /** 修改后的局部预览，不改变原表布局 */
    const preview = await workbook.render({ sheetName: sheet.name, range: name.startsWith('103_') ? 'I1:L5' : 'L1:T5', scale: 1 });
    await fs.writeFile(path.join(output, name + '.after.png'), new Uint8Array(await preview.arrayBuffer()));
    /** 按原路径保存，确保下次导出仍使用新配置 */
    const result = await SpreadsheetFile.exportXlsx(workbook);
    await result.save(path.join(source, name));
}
/** 调用正式导表器，仅重新导出本次修改的两个源表 */
const require = createRequire(import.meta.url);
globalThis.Editor = { Dialog: { info() {}, warn: message => { throw new Error(message); }, error: (title, message) => { throw new Error(`${title}: ${message}`); } } };
require(path.join(root, 'extensions/excel-to-json-plugin/dist/main.cjs')).methods['convert-files']({
    files: files.map(name => path.join(source, name)), outputPath: path.join(root, '配置表_程序/gameConfig'), generateTypes: false,
});
for (const table of ['foxRush', 'killingSpree']) {
    await fs.copyFile(path.join(root, '配置表_程序/gameConfig', table + '.json'), path.join(root, 'assets/res/gameConfig', table + '.json'));
}
