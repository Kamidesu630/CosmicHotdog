'use strict';
/** 项目原生导表工具所需依赖 */
const fs = require('node:fs');
const ts = require('typescript');
const XLSX = require('../../extensions/excel-to-json-plugin/node_modules/xlsx');
/** 正式导表实现，保持源表与运行配置一致 */
const compiled = ts.transpileModule(fs.readFileSync('extensions/excel-to-json-plugin/src/main.ts', 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const convert = new Function('require', 'exports', 'console', compiled + '\nreturn processExcelData;')(
    name => name === 'xlsx' ? XLSX : require(name), {}, { log() {}, error: console.error });
for (const [file, table] of [['101_死亡冲撞', 'deathCharge'], ['108_环形低速弹幕', 'radialBarrage'], ['103_钢铁冲击', 'shockwave'], ['106_地火', 'groundFire']]) {
    /** 编辑后的源表及对应参数页 */
    const workbook = XLSX.readFile(`配置表_程序/技能系统/怪物技能/${file}.xlsx`);
    const sheet = workbook.Sheets[table];
    const data = convert(XLSX.utils.sheet_to_json(sheet, { raw: false }), sheet.A1.v);
    for (const root of ['配置表_程序/gameConfig', 'assets/res/gameConfig']) {
        fs.writeFileSync(`${root}/${table}.json`, JSON.stringify(data, null, 2) + '\n', 'utf8');
    }
    console.log(table, Object.keys(data).length);
}
