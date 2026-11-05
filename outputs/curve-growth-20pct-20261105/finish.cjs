'use strict';
/** 文件、路径、断言和正式导表依赖。 */
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'), ts = require('typescript');
const XLSX = require('../../extensions/excel-to-json-plugin/node_modules/xlsx');
/** 本轮计划、源表及运行表的修改前快照。 */
const out = __dirname, plan = JSON.parse(fs.readFileSync(path.join(out, 'plan.json'), 'utf8'));
const sourceBefore = JSON.parse(fs.readFileSync(path.join(out, 'backup/source-mapData.json'), 'utf8'));
const runtimeBefore = JSON.parse(fs.readFileSync(path.join(out, 'backup/runtime-mapData.json'), 'utf8'));
/** 使用项目正式导表函数，保证数组文本与运行值一致。 */
const compiled = ts.transpileModule(fs.readFileSync('extensions/excel-to-json-plugin/src/main.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const convert = new Function('require', 'exports', 'console', compiled + '\nreturn processExcelData;')(name => name === 'xlsx' ? XLSX : require(name), {}, { log() {}, error: console.error });
/** 正式读取地图工作表。 */
function readMap(filename) {
    /** 工作表原始内容。 */
    const sheet = XLSX.readFile(filename).Sheets.mapData;
    return convert(XLSX.utils.sheet_to_json(sheet, { raw: false }), sheet.A1.v);
}
/** 各目录只同步目标字段，保留教程和其他差异。 */
function apply(before) {
    /** 本轮输出对象。 */
    const after = structuredClone(before);
    for (let id = 2; id <= 200; id++) for (const field of plan.fields) after[id][field] = plan.target[id][field];
    return after;
}
/** Excel导出对象只允许发生计划中的变更。 */
const exportedBefore = readMap(path.join(out, 'backup/地图关卡表2.xlsx'));
const exportedAfter = readMap(path.join(out, '地图关卡表2.xlsx'));
assert.deepEqual(exportedAfter, apply(exportedBefore));
/** 分别生成源配置与运行配置。 */
const sourceAfter = apply(sourceBefore), runtimeAfter = apply(runtimeBefore);
for (const [before, after] of [[sourceBefore, sourceAfter], [runtimeBefore, runtimeAfter]]) {
    assert.deepEqual(after[1], before[1]);
    for (let id = 2; id <= 200; id++) for (const field of plan.fields) {
        assert.deepEqual(after[id][field], exportedAfter[id][field]);
        assert.deepEqual(after[id][field].slice(3), before[id][field].slice(3));
        for (let index = 0; index < 3; index++) {
            /** 原增幅与新增幅只允许四位小数舍入误差。 */
            const oldRate = before[id][field][index] / before[id - 1][field][index] - 1;
            const newRate = after[id][field][index] / after[id - 1][field][index] - 1;
            const tolerance = 0.000051 / after[id - 1][field][index] * (2 + oldRate * 1.2);
            assert(Math.abs(newRate - oldRate * 1.2) <= tolerance, `${id}/${field}/${index}增幅不符`);
        }
    }
}
/** 写回前确认没有覆盖期间的外部编辑。 */
for (const [index, file] of plan.files.entries()) assert(fs.readFileSync(file).equals(fs.readFileSync(path.join(out, 'backup', ['地图关卡表2.xlsx', 'source-mapData.json', 'runtime-mapData.json'][index]))));
fs.copyFileSync(path.join(out, '地图关卡表2.xlsx'), plan.files[0]);
fs.writeFileSync(plan.files[1], JSON.stringify(sourceAfter, null, 2) + '\n', 'utf8');
fs.writeFileSync(plan.files[2], JSON.stringify(runtimeAfter, null, 2) + '\n', 'utf8');
/** 正式解析全部200关，核对三类属性及半场快照。 */
const { stage } = require('../../scripts/balanceV2.cjs');
for (let id = 1; id <= 200; id++) {
    /** 当前关卡正式运行缓存。 */
    const run = stage(id);
    for (const [field, scaling] of [['normalAttributeMultiplier', run.firstHalfScaling], ['eliteAttributeMultiplier', run.firstHalfEliteScaling], ['bossAttributeMultiplier', run.firstHalfBossScaling]]) {
        assert.deepEqual([scaling.health, scaling.attack, scaling.armor], runtimeAfter[id][field].slice(0, 3));
    }
    assert(run.plannedDuration > 0);
}
console.log('597个Excel单元格、两份JSON的修改范围、20%增幅与200关正式加载全部通过。');
