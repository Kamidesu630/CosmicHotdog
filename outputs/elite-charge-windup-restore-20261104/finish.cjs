'use strict';
/** 本轮文件、正式导表与断言依赖。 */
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict'), ts = require('typescript');
const XLSX = require('../../extensions/excel-to-json-plugin/node_modules/xlsx');
/** 当前计划、工作簿和正式导表函数。 */
const out = __dirname, plan = JSON.parse(fs.readFileSync(path.join(out, 'plan.json'), 'utf8'));
const relative = plan.tables.deathCharge;
const compiled = ts.transpileModule(fs.readFileSync('extensions/excel-to-json-plugin/src/main.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const convert = new Function('require', 'exports', 'console', compiled + '\nreturn processExcelData;')(name => name === 'xlsx' ? XLSX : require(name), {}, { log() {}, error: console.error });
/** 只应用两个精英技能行的前摇变化。 */
function apply(original) {
    /** 当前数据副本。 */
    const result = structuredClone(original);
    for (const change of plan.changes) result[change.id].reaction = change.after;
    return result;
}
/** 使用正式导表器读取目标工作簿。 */
function read(filename) {
    /** 现有死亡冲锋参数表。 */
    const sheet = XLSX.readFile(filename).Sheets.deathCharge;
    return convert(XLSX.utils.sheet_to_json(sheet, { raw: false }), sheet.A1.v);
}
assert.deepEqual(read(path.join(out, 'workbooks', relative)), apply(read(path.join(out, 'backup/books', relative))));
/** 只核对即将覆盖的源表和配置；测试脚本已按新前摇更新，不在同步范围。 */
for (const [file, hash] of Object.entries(plan.hashes)) if (!file.startsWith('scripts/')) assert.equal(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'), hash, `正式文件出现其他编辑：${file}`);
fs.copyFileSync(path.join(out, 'workbooks', relative), `配置表_程序/${relative}`);
for (const [folder, file] of [['source', '配置表_程序/gameConfig/deathCharge.json'], ['runtime', 'assets/res/gameConfig/deathCharge.json']]) {
    /** 保留各目录原数据，只写入两个前摇字段。 */
    const before = JSON.parse(fs.readFileSync(path.join(out, 'backup', folder, 'deathCharge.json'), 'utf8'));
    fs.writeFileSync(file, JSON.stringify(apply(before), null, 2) + '\n', 'utf8');
}
console.log('精英死亡冲锋前摇已恢复0.5秒，源表和两份JSON已同步。');
