import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 项目根目录 */
const root = new URL('../../', import.meta.url);
/** 本次输出目录 */
const output = new URL('./', import.meta.url);
/** 四级寻龙诀数据 */
const rows = JSON.parse((await fs.readFile(new URL('assets/res/gameConfig/treasureHunt.json', root), 'utf8')).replace(/^\uFEFF/, ''));
for (const folder of ['assets/res/gameConfig/', '配置表_程序/gameConfig/']) {
    for (const name of ['treasureHunt', 'heroData']) {
        /** 配置文件路径 */
        const file = new URL(folder + name + '.json', root);
        /** 统一缩进并去除不被 JSON.parse 接受的字节序标记 */
        const content = JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
        await fs.writeFile(file, JSON.stringify(content, null, 2) + '\n', 'utf8');
    }
}
/** 待同步的工作簿与目标工作表 */
const targets = [
    ['配置表_程序/技能系统/玩家技能/108_寻龙诀.xlsx', 'treasureHunt', 'skill'],
    ['配置表_程序/角色表.xlsx', 'heroData', 'hero'],
];
for (const [relative, sheetName, label] of targets) {
    /** 导入的原始工作簿 */
    const book = await SpreadsheetFile.importXlsx(await FileBlob.load(fileURLToPath(new URL(relative, root))));
    /** 需要修改的表格 */
    const sheet = book.worksheets.getItem(sheetName);
    console.log((await book.inspect({kind: 'table', range: `${sheetName}!A1:S7`, tableMaxRows: 7, tableMaxCols: 19, maxChars: 2200})).ndjson);
    /** 原始局部预览 */
    const before = await book.render({sheetName, range: label === 'skill' ? 'A1:F7' : 'J1:N5', scale: 1});
    await fs.writeFile(new URL(`${label}-before.png`, output), new Uint8Array(await before.arrayBuffer()));
    if (process.argv.includes('--inspect')) continue;
    if (label === 'skill') {
        /** 配置表字段顺序 */
        const headers = sheet.getRange('A1:S1').values[0];
        for (let level = 1; level <= 4; level++) {
            sheet.getRange(`A${level + 3}:S${level + 3}`).copyFrom(sheet.getRange('A4:S4'), 'all');
            sheet.getRange(`A${level + 3}:S${level + 3}`).values = [headers.map(key => {
                if (key === 'id') return level;
                /** 对应等级配置值 */
                const value = rows[level][key];
                return Array.isArray(value) ? value.join(',') + ',' : value;
            })];
        }
        sheet.getRange('G2').values = [['固定探测间隔秒数，无目标也计时']];
        sheet.getRange('K2').values = [['首次探测延迟（战斗秒）']];
        sheet.getRange('O2').values = [['近距弧线横向缩放']];
        sheet.getRange('P2').values = [['最远弧线横向缩放，越小越精确']];
        sheet.getRange('Q2').values = [['最远方向偏差上限（度）']];
        sheet.getRange('A5:S7').format.rowHeight = sheet.getRange('A4:S4').format.rowHeight;
    } else {
        sheet.getRange('L5').values = [['105,108,107,']];
    }
    book.recalculate();
    console.log((await book.inspect({kind: 'table', range: `${sheetName}!K4:S7`, tableMaxRows: 4, tableMaxCols: 9, maxChars: 2000})).ndjson);
    /** 修改后的局部预览 */
    const after = await book.render({sheetName, range: label === 'skill' ? 'K1:S7' : 'J1:N5', scale: 1});
    await fs.writeFile(new URL(`${label}-after.png`, output), new Uint8Array(await after.arrayBuffer()));
    /** 导出的工作簿同时保留在输出目录，便于校验后同步 */
    const result = await SpreadsheetFile.exportXlsx(book);
    await result.save(fileURLToPath(new URL(relative.split('/').at(-1), output)));
}
