import fs from 'node:fs/promises';
import path from 'node:path';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 游戏技能源表所在目录 */
const sourceRoot = path.resolve('配置表_程序/技能系统/怪物技能');
/** 核对与预览输出目录 */
const outputRoot = path.resolve('outputs/boss-skill-upgrade');
/** 本次升级涉及的源表 */
const files = [
    ['101_死亡冲撞.xlsx', 'deathCharge'], ['103_钢铁冲击.xlsx', 'shockwave'],
    ['104_月环冲击.xlsx', 'donutBlast'], ['105_波纹齐射.xlsx', 'waveBarrage'],
    ['106_地火.xlsx', 'groundFire'], ['!怪物技能索引表.xlsx', 'enemySkillData'],
    ['109_散弹弹幕.xlsx', 'scatterBarrage'],
];
/** 新增字段的策划说明 */
const labels = {
    chargeCount: '连续冲锋段数', followupReactionScale: '后续蓄力倍率',
    extraBarrageId: '附加弹幕编号', extraBarrageLevel: '附加弹幕固定等级', extraBarrageCountScale: '附加弹幕数量倍率',
    rounds: '发射轮数', splitCount: '每颗母弹分裂数', splitMode: '分裂模式',
    splitDistance: '分裂距离（待确认）', splitTime: '分裂时间（待确认）', splitAngle: '扇形总夹角（待确认）',
    childSpeed: '子弹速度（待确认）', childRange: '子弹射程（待确认）',
};
for (const [file, name] of files) {
    /** 新散弹以现有环形弹幕格式为模板，其余只追加必要行列 */
    const input = path.join(sourceRoot, name === 'scatterBarrage' ? '108_环形低速弹幕.xlsx' : file);
    const book = await SpreadsheetFile.importXlsx(await FileBlob.load(input));
    const sheet = book.worksheets.getItemAt(0);
    if (process.argv[2] === 'inspect') {
        console.log((await book.inspect({kind: 'table', range: `${sheet.name}!A1:P6`, tableMaxRows: 6, tableMaxCols: 16, maxChars: 2200})).ndjson);
        const preview = await book.render({sheetName: sheet.name, range: 'A1:H6', scale: 1});
        await fs.writeFile(path.join(outputRoot, `${name}-before.png`), new Uint8Array(await preview.arrayBuffer()));
        continue;
    }
    /** 运行配置中的正式数据行 */
    const data = JSON.parse(await fs.readFile(`assets/res/gameConfig/${name}.json`, 'utf8'));
    /** 保留原字段顺序并追加新字段 */
    const existing = sheet.getUsedRange().values;
    const headers = existing[0].filter(value => value !== null && value !== '');
    for (const row of Object.values(data)) for (const key of Object.keys(row)) if (!headers.includes(key)) headers.push(key);
    /** 说明和字段类型沿用原表，新增列采用相邻格式 */
    const matrix = [headers, headers.map((key, index) => index < existing[1].length && existing[1][index] !== null ? existing[1][index] : labels[key]),
        headers.map((key, index) => index < existing[2].length && existing[2][index] !== null ? existing[2][index] : key === 'splitMode' ? 'string' : 'number')];
    for (const [id, row] of Object.entries(data)) matrix.push(headers.map(key => key === 'id' ? Number(id) : Object.hasOwn(row, key) ? row[key] : null));
    for (let column = existing[0].length; column < headers.length; column++) {
        sheet.getRangeByIndexes(0, column, 3, 1).copyFrom(sheet.getRangeByIndexes(0, existing[0].length - 1, 3, 1), 'all');
        sheet.getRangeByIndexes(0, column, matrix.length, 1).format.columnWidth = 24;
    }
    for (let row = existing.length; row < matrix.length; row++) sheet.getRangeByIndexes(row, 0, 1, headers.length).copyFrom(sheet.getRangeByIndexes(3, 0, 1, headers.length), 'all');
    sheet.getUsedRange().clear({applyTo: 'contents'});
    sheet.getRangeByIndexes(0, 0, matrix.length, headers.length).values = matrix;
    if (name === 'scatterBarrage') sheet.name = name;
    book.recalculate();
    console.log((await book.inspect({kind: 'table', range: `${sheet.name}!A1:P8`, tableMaxRows: 8, tableMaxCols: 16, maxChars: 1500})).ndjson);
    const preview = await book.render({sheetName: sheet.name, range: `A1:${String.fromCharCode(64 + headers.length)}${Math.min(matrix.length, 8)}`, scale: 1});
    await fs.writeFile(path.join(outputRoot, `${name}-after.png`), new Uint8Array(await preview.arrayBuffer()));
    const output = await SpreadsheetFile.exportXlsx(book);
    await output.save(path.join(outputRoot, file));
    await fs.copyFile(path.join(outputRoot, file), path.join(sourceRoot, file));
}
