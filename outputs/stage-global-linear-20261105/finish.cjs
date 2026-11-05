/** 文件、路径、断言及正式导表依赖。 */
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'), ts = require('typescript');
const XLSX = require('../../extensions/excel-to-json-plugin/node_modules/xlsx');
/** 本轮目录与目标单元格计划。 */
const out = __dirname, plan = JSON.parse(fs.readFileSync(path.join(out, 'plan.json'), 'utf8'));
/** 正式导表方法。 */
const compiled = ts.transpileModule(fs.readFileSync('extensions/excel-to-json-plugin/src/main.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const convert = new Function('require', 'exports', 'console', compiled + '\nreturn processExcelData;')(name => name === 'xlsx' ? XLSX : require(name), {}, { log() {}, error: console.error });
/** 按正式协议读取工作簿。 */
function readMap(file) {
    /** 地图工作表。 */
    const sheet = XLSX.readFile(file).Sheets.mapData;
    return convert(XLSX.utils.sheet_to_json(sheet, { raw: false }), sheet.A1.v);
}
/** 仅合入已授权的关卡总倍率。 */
function apply(before) {
    /** 各目录分别保留的完整对象。 */
    const after = structuredClone(before);
    for (const change of plan.changes) { assert.equal(before[change.id].globalMultiplier, change.before); after[change.id].globalMultiplier = change.after; }
    return after;
}
/** 工作簿输出必须与修改前仅差计划字段。 */
const book = '地图关卡表2.xlsx';
const exported = readMap(path.join(out, 'workbooks', book));
assert.deepEqual(exported, apply(readMap(path.join(out, 'backup/books', book))));
for (const [root, backup] of [['配置表_程序/gameConfig', 'source-mapData.json'], ['assets/res/gameConfig', 'runtime-mapData.json']]) {
    /** 原始快照及待写回的新对象。 */
    const before = JSON.parse(fs.readFileSync(path.join(out, 'backup', backup), 'utf8'));
    const after = apply(before), file = path.join(root, 'mapData.json');
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), before);
    for (let id = 1; id <= 200; id++) assert.equal(after[id].globalMultiplier, exported[id].globalMultiplier);
    fs.writeFileSync(file, JSON.stringify(after, null, 2) + '\n', 'utf8');
}
assert(fs.readFileSync(path.join('配置表_程序', book)).equals(fs.readFileSync(path.join(out, 'backup/books', book))));
fs.copyFileSync(path.join(out, 'workbooks', book), path.join('配置表_程序', book));
console.log('源Excel和两份JSON已同步；仅修改关卡总倍率字段。');
