/** 文件与路径处理。 */
import fs from 'node:fs/promises';
import path from 'node:path';
/** 使用技能提供的工作簿接口保留源表结构。 */
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 项目目录与本次验证目录。 */
const root = process.cwd(), output = path.join(root, 'outputs/first-level-adjustment-20261110');
/** 当前为只读检查还是实际同步。 */
const inspectOnly = process.argv.includes('--inspect');
/** 两张源表及本次需要修改的配置。 */
const jobs = [
    { file: '配置表_程序/地图波次/1.xlsx', sheet: 'spawnWaveData1', updates: { 10: { clusterWave: 2 }, 11: { clusterWave: 2 }, 12: { bossSupportClusterWave: 1 } } },
    { file: '配置表_程序/地图关卡表2.xlsx', sheet: 'mapData', updates: { 1: { bossAttributeMultiplier: '0.2285632,0.53846,0.833333,1,1' } } },
];
for (const job of jobs) {
    /** 导入现有工作簿。 */
    const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(path.join(root, job.file)));
    console.log((await workbook.inspect({ kind: 'sheet', include: 'id,name', maxChars: 1200 })).ndjson);
    /** 当前表数据与字段位置。 */
    const sheet = workbook.worksheets.getItem(job.sheet), rows = sheet.getUsedRange().values, headers = rows[0];
    for (const [id, fields] of Object.entries(job.updates)) {
        /** 按编号定位，避免依赖固定数据行位置。 */
        const row = rows.findIndex((values, index) => index >= 3 && String(values[0]) === id);
        if (row < 0) throw new Error(`源表缺少编号：${job.sheet}.${id}`);
        for (const [key, value] of Object.entries(fields)) {
            /** 当前待调整字段的列号。 */
            const column = headers.indexOf(key);
            if (column < 0) throw new Error(`源表缺少字段：${job.sheet}.${key}`);
            console.log(JSON.stringify({ sheet: job.sheet, row: row + 1, column: column + 1, key, before: rows[row][column], after: value }));
            if (!inspectOnly) sheet.getRangeByIndexes(row, column, 1, 1).values = [[value]];
            /** 只预览涉及字段周围的局部区域。 */
            const range = sheet.getRangeByIndexes(Math.max(0, row - 1), column, 3, 1).address;
            const image = await workbook.render({ sheetName: job.sheet, range, scale: 1.3, format: 'png' });
            await fs.writeFile(path.join(output, `${job.sheet}-${id}-${key}-${inspectOnly ? 'before' : 'after'}.png`), new Uint8Array(await image.arrayBuffer()));
        }
    }
    if (!inspectOnly) {
        workbook.recalculate();
        await fs.copyFile(path.join(root, job.file), path.join(output, `${job.sheet}-before.xlsx`));
        /** 源表原位保存，下一次导表沿用此次调整。 */
        const file = await SpreadsheetFile.exportXlsx(workbook);
        await file.save(path.join(root, job.file));
    }
}
if (!inspectOnly) {
    for (const directory of ['assets/res/gameConfig', '配置表_程序/gameConfig']) {
        for (const [name, changes] of [
            ['spawnWaveData1', { 10: { clusterWave: [4, 2] }, 11: { clusterWave: [4, 2] }, 12: { bossSupportClusterWave: [2, 1] } }],
            ['mapData', { 1: { bossAttributeMultiplier: [0.285704, 0.2285632] } }],
        ]) {
            /** 原配置文本，按行块替换以保留其余内容及换行格式。 */
            const file = path.join(root, directory, `${name}.json`);
            let text = await fs.readFile(file, 'utf8');
            /** 修改前的完整配置，用于检查旧值。 */
            const before = JSON.parse(text.replace(/^\uFEFF/, ''));
            await fs.copyFile(file, path.join(output, `${directory.startsWith('assets') ? 'runtime' : 'export'}-${name}-before.json`));
            for (const [id, fields] of Object.entries(changes)) {
                /** 只替换指定编号行块。 */
                const pattern = new RegExp(`(  "${id}": \\{[\\s\\S]*?)(?=\\r?\\n  \\}|\\r?\\n\\})`);
                if (!pattern.test(text)) throw new Error(`配置缺少行块：${file}.${id}`);
                text = text.replace(pattern, block => {
                    for (const [key, [oldValue, newValue]] of Object.entries(fields)) {
                        /** 生命倍率为数组首项，其余配置为普通数值。 */
                        const value = key === 'bossAttributeMultiplier' ? before[id][key][0] : before[id][key];
                        if (value !== oldValue) throw new Error(`配置旧值变化：${file}.${id}.${key}`);
                        /** 数组与数值共用字段前缀，精确替换首个数值。 */
                        const fieldPattern = new RegExp(`("${key}":\\s*(?:\\[\\s*)?)${String(oldValue).replace('.', '\\.')}\\b`);
                        if (!fieldPattern.test(block)) throw new Error(`配置字段未匹配：${key}`);
                        block = block.replace(fieldPattern, `$1${newValue}`);
                    }
                    return block;
                });
            }
            JSON.parse(text.replace(/^\uFEFF/, ''));
            await fs.writeFile(file, text, 'utf8');
        }
    }
}
