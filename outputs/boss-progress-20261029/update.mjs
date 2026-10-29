import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 本次配置源、输出目录与运行配置。 */
const source = '配置表_程序/地图关卡表2.xlsx';
const output = 'outputs/boss-progress-20261029';
const maps = JSON.parse(await fs.readFile('assets/res/gameConfig/mapData.json', 'utf8'));
/** 保留原工作簿布局与其他配置，只处理首领等级列。 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(source));
const sheet = workbook.worksheets.getItem('mapData');
const rows = sheet.getRange('A1:X203').values;
const levelColumn = rows[0].indexOf('bossLevel');
assert.ok(levelColumn >= 0);
if (process.argv[2] === 'inspect') {
    console.log(JSON.stringify(rows.slice(0, 5)));
    const preview = await workbook.render({ sheetName: 'mapData', range: 'T1:V18', scale: 1.5, format: 'png' });
    await fs.writeFile(`${output}/before.png`, new Uint8Array(await preview.arrayBuffer()));
} else {
    /** 已经经过的白天首领战数量，只影响后续关卡。 */
    let completedDayBosses = 0;
    for (let i = 3; i < rows.length; i++) {
        /** 当前关卡编号与等级。 */
        const id = rows[i][0];
        const level = completedDayBosses + 1;
        assert.ok(Object.hasOwn(maps, id));
        sheet.getCell(i, levelColumn).values = [[level]];
        maps[id].bossLevel = level;
        if (maps[id].daytime) completedDayBosses++;
    }
    workbook.recalculate();
    const preview = await workbook.render({ sheetName: 'mapData', range: 'T1:V18', scale: 1.5, format: 'png' });
    await fs.writeFile(`${output}/after.png`, new Uint8Array(await preview.arrayBuffer()));
    const exported = await SpreadsheetFile.exportXlsx(workbook);
    await exported.save(`${output}/地图关卡表2.xlsx`);
    /** 同步源配置与游戏加载配置，保持既有缩进和换行。 */
    for (const file of ['配置表_程序/gameConfig/mapData.json', 'assets/res/gameConfig/mapData.json']) {
        const original = await fs.readFile(file, 'utf8');
        const originalMaps = JSON.parse(original);
        for (const [id, map] of Object.entries(maps)) originalMaps[id].bossLevel = map.bossLevel;
        await fs.writeFile(file, JSON.stringify(originalMaps, null, 2).replace(/\n/g, original.includes('\r\n') ? '\r\n' : '\n') + (original.endsWith('\n') ? (original.includes('\r\n') ? '\r\n' : '\n') : ''), 'utf8');
    }
    console.log('白天首领战数量：' + completedDayBosses);
}
