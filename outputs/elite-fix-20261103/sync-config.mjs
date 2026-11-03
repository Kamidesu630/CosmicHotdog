import fs from 'node:fs/promises';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 当前修复输出目录与需要同步的配置源表。 */
const output = 'outputs/elite-fix-20261103';
const jobs = [
    ['怪物表.xlsx', 'unitData', 'T1:U12'],
    ['技能系统/怪物技能/!怪物技能索引表.xlsx', 'enemySkillData', 'A10:E15'],
    ['技能系统/怪物技能/108_环形低速弹幕.xlsx', 'radialBarrage', 'A10:F13'],
    ['技能系统/怪物技能/109_散弹弹幕.xlsx', 'scatterBarrage', 'N1:T5'],
    ['技能系统/怪物技能/105_波纹齐射.xlsx', 'waveBarrage', 'A8:G10'],
];
for (const [file, name, range] of jobs) {
    /** 保留原表结构及格式，只修改修复涉及的单元格。 */
    const book = await SpreadsheetFile.importXlsx(await FileBlob.load('配置表_程序/' + file));
    const sheet = book.worksheets.getItem(name);
    if (!process.argv.includes('--write')) {
        const preview = await book.render({ sheetName: name, range, scale: 1.5, format: 'png' });
        await fs.writeFile(`${output}/${name}-before.png`, new Uint8Array(await preview.arrayBuffer()));
        console.log(name, JSON.stringify(sheet.getUsedRange().values.slice(0, 3)));
        continue;
    }
    /** 实际配置及导表字段行。 */
    const config = JSON.parse(await fs.readFile(`assets/res/gameConfig/${name}.json`, 'utf8'));
    const rows = sheet.getUsedRange().values;
    const headers = rows[0];
    for (let index = 3; index < rows.length; index++) {
        const row = rows[index];
        if (name === 'unitData' && [104, 203, 221, 222, 223].includes(Number(row[0]))) {
            for (const field of ['bulletNum', 'angle']) sheet.getCell(index, headers.indexOf(field)).values = [[config[row[0]][field]]];
        }
        if (name === 'enemySkillData' && Number(row[0]) === 212) {
            for (const field of ['skillType', 'table']) sheet.getCell(index, headers.indexOf(field)).values = [[config[212][field]]];
        }
        if (name === 'waveBarrage' && Number(row[headers.indexOf('skillId')]) === 215) {
            sheet.getCell(index, headers.indexOf('cooldown')).values = [[0]];
        }
        if (name === 'radialBarrage' && Number(row[headers.indexOf('skillId')]) === 212) {
            sheet.getRangeByIndexes(index, 0, 1, headers.length).clear({ applyTo: 'contents' });
        }
    }
    if (name === 'scatterBarrage') {
        /** 新亚种保留原母弹扇形配置，新增字段沿用相邻列样式。 */
        const extra = ['projectileRange', 'projectileAngle'];
        for (let index = 0; index < extra.length; index++) {
            const column = headers.length + index;
            sheet.getRangeByIndexes(0, column, rows.length, 1).copyFrom(sheet.getRangeByIndexes(0, headers.length - 1, rows.length, 1), 'all');
            sheet.getRangeByIndexes(0, column, rows.length, 1).clear({ applyTo: 'contents' });
            sheet.getCell(0, column).values = [[extra[index]]];
            sheet.getCell(1, column).values = [[index === 0 ? '独立弹丸射程' : '弹幕扇形总角度']];
            sheet.getCell(2, column).values = [['number']];
        }
        const fields = headers.concat(extra);
        sheet.getRangeByIndexes(rows.length, 0, 1, fields.length).copyFrom(sheet.getRangeByIndexes(rows.length - 1, 0, 1, fields.length), 'all');
        sheet.getRangeByIndexes(rows.length, 0, 1, fields.length).values = [fields.map(field => field === 'id' ? 9 : config[9][field])];
    }
    book.recalculate();
    const preview = await book.render({ sheetName: name, range: name === 'scatterBarrage' ? 'N10:V12' : range, scale: 1.5, format: 'png' });
    await fs.writeFile(`${output}/${name}-after.png`, new Uint8Array(await preview.arrayBuffer()));
    const xlsx = await SpreadsheetFile.exportXlsx(book);
    await xlsx.save(`${output}/${name}.xlsx`);
    console.log('exported', name);
}
