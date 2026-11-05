import fs from 'node:fs/promises';
import path from 'node:path';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 项目工作目录与本次验证目录 */
const root = process.cwd();
const output = path.join(root, 'outputs/novice-wave-update-20261105');
/** 十个初始关卡的波次源工作簿 */
const source = path.join(root, '配置表_程序/地图波次/1.xlsx');
/** 本轮仅补充第二关的两次固定精英波次 */
const secondElites = process.argv.includes('--second-elites');
/** 本轮只调整第二、三关已有特殊波次的时间 */
const retimeEarly = process.argv.includes('--retime-early');
/** 原有工作簿，保留全部工作表与格式 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(source));
console.log((await workbook.inspect({ kind: 'sheet', include: 'id,name', maxChars: 2000 })).ndjson);
console.log((await workbook.inspect({ kind: 'region', sheetId: 'spawnWaveData1', range: 'A1:P8', maxChars: 3000, tableMaxCols: 16 })).ndjson);
/** 修改前的原表外观 */
const preview = await workbook.render({ sheetName: secondElites || retimeEarly ? 'spawnWaveData2' : 'spawnWaveData1', range: 'A1:L10', scale: 1, format: 'png' });
await fs.writeFile(path.join(output, 'before.png'), new Uint8Array(await preview.arrayBuffer()));

if (process.argv.includes('--edit')) {
    /** 修改前全部工作表的单元格内容，检查未涉及关卡不变 */
    const originalSheets = Array.from({ length: 10 }, (_, index) => workbook.worksheets.getItemAt(index).getUsedRange().values);
    /** 本次实际调整的三个波次表 */
    const changedTables = new Map();
    /** 单独的精英或首领波次，沿用相邻关卡的字段规则 */
    const makeWave = (startTime, enemyId, bossWave) => ({ startTime, enemyId: [enemyId], count: [1],
        duration: 0, isClusterWave: false, clusterWave: 0, bossWave, hatred: true,
        clearPrevEnemy: false, baseMultiplier: 1 });
    for (const id of retimeEarly ? [2, 3] : secondElites ? [2] : [1, 2, 3]) {
        /** 运行目录中的原始波次 */
        const name = `spawnWaveData${id}`;
        const file = path.join(root, 'assets/res/gameConfig', `${name}.json`);
        const table = JSON.parse(await fs.readFile(file, 'utf8'));
        const rows = Object.values(table);
        const sheet = workbook.worksheets.getItem(name);
        const fields = sheet.getRange('A1:K1').values[0];
        // 源表、导出表和运行表必须一致，再进行修改。
        const exported = JSON.parse(await fs.readFile(path.join(root, '配置表_程序/gameConfig', `${name}.json`), 'utf8'));
        if (JSON.stringify(table) !== JSON.stringify(exported)) throw new Error(`${name} 源JSON和运行JSON不一致`);
        const originalValues = sheet.getRange(`A4:K${rows.length + 3}`).values;
        console.log(name, JSON.stringify(originalValues[0]));
        for (let index = 0; index < rows.length; index++) {
            for (let column = 0; column < fields.length; column++) {
                const value = fields[column] === 'id' ? index + 1 : rows[index][fields[column]];
                const expected = Array.isArray(value) ? value.join(',') : typeof value === 'boolean' ? String(Number(value)) : String(value);
                const actual = typeof originalValues[index][column] === 'boolean' ? String(Number(originalValues[index][column])) : String(originalValues[index][column]);
                if (actual !== expected) throw new Error(`${name} 源Excel字段不一致：${index + 1}/${fields[column]}=${actual}，期望${expected}`);
            }
        }
        if (retimeEarly) {
            /** 对应关卡的原首波精英，防止误改末次精英 */
            const elite = rows.filter(row => row.enemyId.includes(201) && row.startTime === (id === 2 ? 150 : 180));
            if (elite.length !== 1) throw new Error(`第${id}关首波精英时间与预期不符`);
            elite[0].startTime = id === 2 ? 120 : 150;
            if (id === 2) {
                const bosses = rows.filter(row => row.bossWave && row.startTime === 120);
                if (bosses.length !== 1) throw new Error('第二关Boss时间与预期不符');
                bosses[0].startTime = 150;
            }
        } else if (secondElites) {
            if (rows.some(row => row.enemyId.includes(201))) throw new Error('第二关已经配置精英，请先核对避免重复添加');
            rows.push(makeWave(150, 201, false), makeWave(240, 201, false));
        } else if (id === 1) rows.push(makeWave(120, 201, false), makeWave(180, 201, false));
        else rows.push(makeWave(id === 2 ? 120 : 180, 301, true));
        // 依时间插入独立波次，波次编号同步顺序，避免关卡进度埋点跳变。
        rows.sort((left, right) => left.startTime - right.startTime);
        const updated = Object.fromEntries(rows.map((row, index) => [String(index + 1), row]));
        changedTables.set(name, updated);
        for (let row = originalValues.length + 4; row <= rows.length + 3; row++) {
            sheet.getRange(`A${row}:K${row}`).copyFrom(sheet.getRange(`A${originalValues.length + 3}:K${originalValues.length + 3}`), 'all');
        }
        // 原配置工作簿以文本承载导表数据，保持既有字段与复选框表示方式。
        sheet.getRange(`A4:K${rows.length + 3}`).values = rows.map((row, index) => fields.map((field, column) => {
            const value = field === 'id' ? index + 1 : row[field];
            if (typeof originalValues[0][column] === 'boolean' || typeof originalValues[0][column] === 'number') return value;
            return Array.isArray(value) ? value.join(',') : typeof value === 'boolean' ? String(Number(value)) : String(value);
        }));
    }
    workbook.recalculate();
    for (let index = 0; index < 10; index++) {
        if (changedTables.has(workbook.worksheets.getItemAt(index).name)) continue;
        if (JSON.stringify(originalSheets[index]) !== JSON.stringify(workbook.worksheets.getItemAt(index).getUsedRange().values)) {
            throw new Error(`非本次范围的第${index + 1}关发生变化`);
        }
    }
    for (const id of retimeEarly ? [2, 3] : secondElites ? [2] : [1, 2, 3]) {
        const image = await workbook.render({ sheetName: `spawnWaveData${id}`, range: `A1:K${Object.keys(changedTables.get(`spawnWaveData${id}`)).length + 3}`, scale: 1, format: 'png' });
        await fs.writeFile(path.join(output, `after-${id}.png`), new Uint8Array(await image.arrayBuffer()));
    }
    console.log((await workbook.inspect({ kind: 'match', searchTerm: '#REF!|#DIV/0!|#VALUE!|#NAME\\?|#NUM!', options: { useRegex: true, maxResults: 20 }, maxChars: 1500 })).ndjson);
    const destination = path.join(output, '1.xlsx');
    const result = await SpreadsheetFile.exportXlsx(workbook);
    await result.save(destination);
    /** 重新打开导出的工作簿，核对所有工作表数据 */
    const reopened = await SpreadsheetFile.importXlsx(await FileBlob.load(destination));
    for (let index = 0; index < 10; index++) {
        if (JSON.stringify(workbook.worksheets.getItemAt(index).getUsedRange().values)
            !== JSON.stringify(reopened.worksheets.getItemAt(index).getUsedRange().values)) throw new Error('Excel导出内容不一致');
    }
    await fs.copyFile(destination, source);
    for (const [name, table] of changedTables) {
        const content = JSON.stringify(table, null, 2) + '\n';
        await fs.writeFile(path.join(root, '配置表_程序/gameConfig', `${name}.json`), content, 'utf8');
        await fs.writeFile(path.join(root, 'assets/res/gameConfig', `${name}.json`), content, 'utf8');
        console.log(name, Object.keys(table).length);
    }
}
