import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 本次输出目录 */
const output = import.meta.dirname;
/** 项目目录 */
const root = path.resolve(output, '../..');
/** 待核对源表所在目录 */
const directory = '配置表_程序/技能系统/玩家技能';
for (const name of (await fs.readdir(path.join(root, directory))).filter(name => /^(103|107)_.*\.xlsx$/.test(name))) {
    /** 原始文件内容直接从版本库读取，保留二进制编码 */
    const original = execFileSync('git', ['show', `HEAD:${directory}/${name}`], { cwd: root });
    /** 验证用的源表副本 */
    const originalPath = path.join(output, name + '.original.xlsx');
    await fs.writeFile(originalPath, original);
    /** 原表与现表的完整数据矩阵 */
    const values = [];
    for (const file of [originalPath, path.join(root, directory, name)]) {
        /** 当前待核对工作簿 */
        const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(file));
        /** 工作簿结构摘要 */
        const sheets = await workbook.inspect({ kind: 'sheet', include: 'id,name', maxChars: 1000 });
        assert.ok(sheets.ndjson.includes(name.startsWith('103_') ? 'killingSpree' : 'foxRush'));
        values.push(workbook.worksheets.getItemAt(0).getRange('A1:AZ8').values);
    }
    /** 仅允许变更本次需求涉及的字段 */
    const changed = new Set(name.startsWith('103_') ? ['desc', 'moveSpeedPercent'] : ['desc', 'flyDistance', 'zoneExpandSpeed', 'zoneDurationSeconds', 'zoneSkillCooldownPercent', 'zoneSkillDamagePercent']);
    /** 以字段名对齐，忽略移除列造成的横向位移 */
    const expected = values[0];
    /** 最新字段名 */
    const headers = values[1][0];
    for (let column = 0; column < expected[0].length; column++) {
        /** 原始字段名 */
        const key = expected[0][column];
        if (key === null || changed.has(key)) continue;
        /** 新表中对应字段的位置 */
        const destination = headers.indexOf(key);
        assert.ok(destination >= 0, `未授权移除字段：${key}`);
        for (let row = 0; row < expected.length; row++) assert.deepEqual(values[1][row][destination], expected[row][column], `${name}/${key}/${row}`);
    }
    console.log(`${name}: 未涉及的字段、类型、说明与数值均保持一致`);
}
