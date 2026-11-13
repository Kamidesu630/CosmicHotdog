import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 项目根目录、本次工作目录及四份源表定位 */
const root = new URL('../../', import.meta.url);
const output = new URL('./', import.meta.url);
const books = [
    ['options', '配置表_程序/词条系统.xlsx', 'optionData'],
    ['lightning', '配置表_程序/技能系统/玩家技能/1002_五雷法.xlsx', 'chainLightning'],
    ['train', '配置表_程序/技能系统/玩家技能/1003_灵车漂移.xlsx', 'trainCharge'],
    ['shield', '配置表_程序/技能系统/玩家技能/1008_冰甲.xlsx', 'iceArmor'],
];
/** 每个目标等级需要修改的配置字段 */
const edits = {
    options: {
        '1008:2': { desc: '替身符补充间隔缩短{cooldownByLevel:reducePercent}%' },
        '1008:4': { desc: '替身符补充间隔缩短{cooldownByLevel:reducePercent}%' },
        '1003:2': { desc: '红煞基础攻击间隔缩短{cooldownByLevel:reducePercent}%' },
    },
    lightning: {
        '1002:1': { cooldown: 2 }, '1002:2': { cooldown: 2 },
        '1002:3': { damage: 207, cooldown: 2 }, '1002:4': { damage: 207, cooldown: 1 },
        '1002:5': { damage: 248.69, cooldown: 1 },
    },
    train: {
        '1003:2': { cooldown: 4.8 }, '1003:3': { cooldown: 4.8 },
        '1003:4': { cooldown: 4 }, '1003:5': { cooldown: 4 },
    },
    shield: {
        '1008:2': { cooldown: 12 }, '1008:3': { cooldown: 12 },
        '1008:4': { cooldown: 9.6 }, '1008:5': { cooldown: 9.6 },
    },
};
/** 本次精确单元格修改清单 */
const manifest = [];
/** 当前目标工作簿及其配置工作表 */
for (const [key, relative, sheetName] of books) {
    /** 原始工作簿和配置数据区域 */
    const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(fileURLToPath(new URL(relative, root))));
    const sheet = workbook.worksheets.getItem(sheetName);
    const values = sheet.getUsedRange().values;
    /** 字段标题与业务编号所在列 */
    const headers = values[0];
    const idColumn = headers.indexOf(key === 'options' ? 'optionId' : 'skillId');
    const levelColumn = headers.indexOf('level');
    /** 本工作簿需要写入的目标单元格 */
    const cells = [];
    /** 当前配置数据行 */
    for (let index = 3; index < values.length; index++) {
        /** 当前等级对应的字段修改 */
        const fields = edits[key][`${values[index][idColumn]}:${values[index][levelColumn]}`];
        if (fields === undefined) continue;
        /** 当前需要修改的字段及数值 */
        for (const [field, value] of Object.entries(fields)) {
            /** 当前字段列下标及单元格范围 */
            const column = headers.indexOf(field);
            if (column < 0) throw new Error(`源表字段不存在: ${relative}:${field}`);
            cells.push({ row: index + 1, column: column + 1, id: values[index][0], field, before: values[index][column], value });
        }
    }
    console.log(key, JSON.stringify(cells));
    /** 当前修改区域预览范围 */
    const previewRange = key === 'options' ? 'A73:H83' : 'A1:L10';
    /** 当前修改前后的局部预览输出 */
    async function render(suffix) {
        /** 当前局部预览图片 */
        const blob = await workbook.render({ sheetName, range: previewRange, scale: 1.2, format: 'png' });
        await fs.writeFile(new URL(`${key}-${suffix}.png`, output), new Uint8Array(await blob.arrayBuffer()));
    }
    if (process.argv.includes('--verify')) {
        await render('final');
        if (key === 'options') {
            /** 替身符两处修改所在区域的最终预览 */
            const blob = await workbook.render({ sheetName, range: 'A94:H99', scale: 1.2, format: 'png' });
            await fs.writeFile(new URL('shield-options-final.png', output), new Uint8Array(await blob.arrayBuffer()));
        }
        continue;
    }
    if (process.argv.includes('--inspect')) {
        console.log(JSON.stringify(headers));
        await render('before');
        continue;
    }
    await fs.copyFile(new URL(relative, root), new URL(`${key}-before.xlsx`, output));
    /** 当前待写入目标单元格 */
    for (const cell of cells) sheet.getRangeByIndexes(cell.row - 1, cell.column - 1, 1, 1).values = [[cell.value]];
    workbook.recalculate();
    await render('after');
    /** 工具编写的工作簿 */
    const exported = await SpreadsheetFile.exportXlsx(workbook);
    await exported.save(fileURLToPath(new URL(`${key}.xlsx`, output)));
    manifest.push({ key, relative, sheetName, cells });
}
if (!process.argv.includes('--inspect') && !process.argv.includes('--verify')) {
    await fs.writeFile(new URL('manifest.json', output), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
}
