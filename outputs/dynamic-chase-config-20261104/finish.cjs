'use strict';
/** 文件、正式导表和断言依赖。 */
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'), ts = require('typescript');
const XLSX = require('../../extensions/excel-to-json-plugin/node_modules/xlsx');
/** 当前新增字段以及正式导表函数。 */
const out = __dirname, fields = JSON.parse(fs.readFileSync(path.join(out, 'fields.json'), 'utf8'));
const compiled = ts.transpileModule(fs.readFileSync('extensions/excel-to-json-plugin/src/main.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const convert = new Function('require', 'exports', 'console', compiled + '\nreturn processExcelData;')(name => name === 'xlsx' ? XLSX : require(name), {}, { log() {}, error: console.error });
/** 以项目正式规则导出游戏基础参数表。 */
function read(filename) {
    /** 原生工作表。 */
    const sheet = XLSX.readFile(filename).Sheets.gameRules;
    return convert(XLSX.utils.sheet_to_json(sheet, { raw: false }), sheet.A1.v);
}
/** 源表仅允许增加四个配置值。 */
const expected = read(path.join(out, 'backup/配置表_程序/游戏基础参数.xlsx'));
Object.assign(expected[1], fields);
assert.deepEqual(read(path.join(out, '游戏基础参数.xlsx')), expected);
for (const file of ['配置表_程序/游戏基础参数.xlsx', '配置表_程序/gameConfig/gameRules.json', 'assets/res/gameConfig/gameRules.json']) assert(fs.readFileSync(file).equals(fs.readFileSync(path.join(out, 'backup', file))), `正式文件出现外部编辑：${file}`);
fs.copyFileSync(path.join(out, '游戏基础参数.xlsx'), '配置表_程序/游戏基础参数.xlsx');
for (const file of ['配置表_程序/gameConfig/gameRules.json', 'assets/res/gameConfig/gameRules.json']) {
    /** 两份配置各自保留全部原值，仅追加四个移动倍率。 */
    const value = JSON.parse(fs.readFileSync(path.join(out, 'backup', file), 'utf8'));
    Object.assign(value[1], fields);
    fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', 'utf8');
}
console.log('游戏规则源表与两份JSON已同步，四个移动倍率均由动态配置提供。');
