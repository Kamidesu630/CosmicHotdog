import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 本次输出目录 */
const output = import.meta.dirname;
/** 玩家技能源表目录 */
const directory = path.resolve(output, '../../配置表_程序/技能系统/玩家技能');
for (const name of (await fs.readdir(directory)).filter(name => /^(1007|107)_.*\.xlsx$/.test(name))) {
    /** 编辑前的完整数据矩阵 */
    const original = JSON.parse(await fs.readFile(path.join(output, name + '.before.json'), 'utf8'));
    /** 导出后重新加载，核对保存结果 */
    const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(path.join(directory, name)));
    /** 当前源表完整数据 */
    const current = workbook.worksheets.getItemAt(0).getRange('A1:AZ9').values;
    /** 本次允许变更的字段 */
    const changed = new Set(name.startsWith('107_') ? ['projectileFlySpeed', 'flyDistance', 'desc'] : ['dotRadius', 'dotDuration', 'dotDamageByLevel']);
    for (let column = 0; column < original[0].length; column++) {
        if (changed.has(original[0][column])) continue;
        for (let row = 0; row < original.length; row++) assert.deepEqual(current[row][column], original[row][column], `${name}/${row}/${column}`);
    }
    console.log(`${name}: 未涉及字段、说明、类型及数值保持一致`);
}
