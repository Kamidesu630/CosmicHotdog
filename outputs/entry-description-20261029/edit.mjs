import fs from 'node:fs/promises';
import path from 'node:path';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 工程根目录与本次校验输出目录 */
const root = process.cwd();
const output = path.join(root, 'outputs/entry-description-20261029');
/** 需要同步的词条源表与飞剑技能源表 */
const skillDirectory = path.join(root, '配置表_程序/技能系统/玩家技能');
const files = [path.join(root, '配置表_程序/词条系统.xlsx'),
    path.join(skillDirectory, (await fs.readdir(skillDirectory)).find(name => name.startsWith('1005_')))];
for (const file of files) {
    /** 导入现有源表并读取实际单元格 */
    const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(file));
    /** 保存源表备份，只在首次执行时创建 */
    if (process.argv.includes('--edit')) await fs.copyFile(file, path.join(output, path.basename(file) + '.backup'));
    for (let index = 0; index < workbook.worksheets.items.length; index++) {
        /** 当前工作表及现有数据 */
        const sheet = workbook.worksheets.items[index];
        if (sheet.name !== 'optionData' && sheet.name !== 'orbitSword') continue;
        if (process.argv.includes('--edit')) {
            /** 按配置编号定位，保持所有其他单元格不变 */
            const rows = sheet.getUsedRange().values;
            for (let row = 3; row < rows.length; row++) {
                if (sheet.name === 'optionData' && rows[row][0] === 79)
                    sheet.getCell(row, 7).values = [['发射{projectileCount*waveCountByLevel}发咒力飞弹进行轰炸']];
                if (sheet.name === 'optionData' && rows[row][0] === 103)
                    sheet.getCell(row, 7).values = [['增加{swordCountByLevel:delta}把剑，对命中敌人施加{slowPercent}%减速']];
                if (sheet.name === 'orbitSword' && rows[row][0] === 10055)
                    sheet.getCell(row, 15).values = [[rows.find(value => value[0] === 10054)[15]]];
            }
        }
        /** 保留源表布局进行修改前后视觉核对 */
        const preview = await workbook.render({ sheetName: sheet.name, autoCrop: 'all', scale: 1, format: 'png' });
        await fs.writeFile(path.join(output, sheet.name + (process.argv.includes('--edit') ? '-after.png' : '-before.png')),
            new Uint8Array(await preview.arrayBuffer()));
    }
    if (process.argv.includes('--edit')) {
        workbook.recalculate();
        const exported = await SpreadsheetFile.exportXlsx(workbook);
        await exported.save(file);
        console.log('已更新源表', file);
    }
}
