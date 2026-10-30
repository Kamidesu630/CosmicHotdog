/** 用项目正式导表器验证本次修改，全部一致后同步源表。 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
/** 本次工作目录与技能源表文件。 */
const directory = path.resolve('outputs/attack-only-20261030');
const names = ['1009_血滴子.xlsx', '1010_跟你爆了！.xlsx', '1008_冰甲.xlsx'];
/** 正式导表器界面消息在命令行直接报告。 */
global.Editor = { Dialog: { info: (_title, message) => console.log(message),
    warn: (title, message) => { throw new Error(`${title}: ${message}`); },
    error: (title, message) => { throw new Error(`${title}: ${message}`); } } };
const plugin = require('../../extensions/excel-to-json-plugin/dist/main.cjs');
fs.mkdirSync(path.join(directory, 'exported'), { recursive: true });
plugin.methods['convert-files']({ files: names.map(name => path.join(directory, name)),
    outputPath: path.join(directory, 'exported'), generateTypes: false });
for (const table of ['boomerang', 'iceArmor', 'orbitalCannon']) {
    /** 源表实际导出结果必须与运行时配置完全一致。 */
    const expected = JSON.parse(fs.readFileSync(`assets/res/gameConfig/${table}.json`, 'utf8'));
    const actual = JSON.parse(fs.readFileSync(path.join(directory, 'exported', `${table}.json`), 'utf8'));
    assert.deepEqual(actual, expected, table);
}
for (const name of names) fs.copyFileSync(path.join(directory, name), `配置表_程序/技能系统/玩家技能/${name}`);
for (const table of ['boomerang', 'iceArmor', 'orbitalCannon']) {
    fs.copyFileSync(`assets/res/gameConfig/${table}.json`, `配置表_程序/gameConfig/${table}.json`);
}
console.log('三个技能源表、正式导出结果和运行配置完全一致，已同步');
