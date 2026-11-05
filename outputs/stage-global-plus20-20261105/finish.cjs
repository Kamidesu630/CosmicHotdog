/** 文件、路径、断言与正式导表依赖。 */
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'), ts = require('typescript');
const XLSX = require('../../extensions/excel-to-json-plugin/node_modules/xlsx');
/** 本轮计划、基线与正式导表方法。 */
const out = __dirname, plan = JSON.parse(fs.readFileSync(path.join(out, 'plan.json'), 'utf8'));
const baseline = JSON.parse(fs.readFileSync('outputs/curve-growth-20pct-20261105/backup/runtime-mapData.json', 'utf8'));
const compiled = ts.transpileModule(fs.readFileSync('extensions/excel-to-json-plugin/src/main.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const convert = new Function('require', 'exports', 'console', compiled + '\nreturn processExcelData;')(name => name === 'xlsx' ? XLSX : require(name), {}, { log() {}, error: console.error });
/** 正式读取源工作簿。 */
function readMap(file) {
    /** 地图工作表。 */
    const sheet = XLSX.readFile(file).Sheets.mapData;
    return convert(XLSX.utils.sheet_to_json(sheet, { raw: false }), sheet.A1.v);
}
/** 根据精确字段清单更新各自完整对象。 */
function apply(before) {
    /** 本轮输出对象。 */
    const after = structuredClone(before);
    for (const change of plan.changes) { assert.deepEqual(before[change.id][change.field], change.before); after[change.id][change.field] = change.after; }
    return after;
}
/** Excel正式导出仅允许目标单元格变化。 */
const book = '地图关卡表2.xlsx', exported = readMap(path.join(out, 'workbooks', book));
assert.deepEqual(exported, apply(readMap(path.join(out, 'backup/books', book))));
for (const [root, backup] of [['配置表_程序/gameConfig', 'source-mapData.json'], ['assets/res/gameConfig', 'runtime-mapData.json']]) {
    /** 分别保留源目录和运行目录的无关字段。 */
    const file = path.join(root, 'mapData.json'), before = JSON.parse(fs.readFileSync(path.join(out, 'backup', backup), 'utf8'));
    const after = apply(before);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), before);
    for (let id = 1; id <= 200; id++) {
        assert.equal(after[id].globalMultiplier, baseline[id].globalMultiplier * 1.2);
        assert.equal(after[id].bossLevel, before[id].bossLevel);
        for (const field of ['normalAttributeMultiplier', 'eliteAttributeMultiplier', 'bossAttributeMultiplier']) assert.deepEqual(after[id][field], baseline[id][field]);
        for (const change of plan.changes.filter(value => Number(value.id) === id)) assert.deepEqual(after[id][change.field], exported[id][change.field]);
    }
    fs.writeFileSync(file, JSON.stringify(after, null, 2) + '\n', 'utf8');
}
assert(fs.readFileSync(path.join('配置表_程序', book)).equals(fs.readFileSync(path.join(out, 'backup/books', book))));
fs.copyFileSync(path.join(out, 'workbooks', book), path.join('配置表_程序', book));
console.log('源Excel与两份JSON已同步；200关总倍率精确乘1.2，属性曲线恢复原基线，Boss等级保留。');
