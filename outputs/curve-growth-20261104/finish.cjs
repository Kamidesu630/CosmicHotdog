'use strict';
/** 正式导表与文件一致性校验依赖。 */
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'), ts = require('typescript');
/** 沿用项目导表器所使用的Excel解析库。 */
const XLSX = require('../../extensions/excel-to-json-plugin/node_modules/xlsx');
/** 本轮计划和不可变备份。 */
const out = __dirname, plan = JSON.parse(fs.readFileSync(path.join(out, 'plan.json'), 'utf8'));
const sourceBefore = JSON.parse(fs.readFileSync(path.join(out, 'backup/source-mapData.json'), 'utf8'));
const runtimeBefore = JSON.parse(fs.readFileSync(path.join(out, 'backup/runtime-mapData.json'), 'utf8'));
/** 提取当前正式导表函数，只对本次地图表进行转换。 */
const compiled = ts.transpileModule(fs.readFileSync('extensions/excel-to-json-plugin/src/main.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const convert = new Function('require', 'exports', 'console', compiled + '\nreturn processExcelData;')(name => name === 'xlsx' ? XLSX : require(name), {}, { log() {}, error: console.error });
/** 正式读取指定工作簿的地图数据。 */
function readMap(filename) {
    /** 原生工作表与正式导出对象。 */
    const sheet = XLSX.readFile(filename).Sheets.mapData;
    return convert(XLSX.utils.sheet_to_json(sheet, { raw: false }), sheet.A1.v);
}
/** 单独更新各目录原有对象，避免覆盖既有差异。 */
function apply(before) {
    /** 当前对象副本。 */
    const result = structuredClone(before);
    for (let id = 21; id <= 200; id++) for (const field of plan.fields) result[id][field] = plan.target[id][field];
    return result;
}
/** 核对Excel正式导出只发生计划中的三个字段变化。 */
const exportedBefore = readMap(path.join(out, 'backup/地图关卡表2.xlsx'));
const exportedAfter = readMap(path.join(out, '地图关卡表2.xlsx'));
assert.deepEqual(exportedAfter, apply(exportedBefore));
/** 分别保留源目录与运行目录的原始数据。 */
const sourceAfter = apply(sourceBefore), runtimeAfter = apply(runtimeBefore);
for (const [before, after] of [[sourceBefore, sourceAfter], [runtimeBefore, runtimeAfter]]) {
    for (let id = 0; id <= 20; id++) if (Object.hasOwn(before, id)) assert.deepEqual(after[id], before[id]);
    for (let id = 21; id <= 200; id++) for (const field of plan.fields) {
        assert.deepEqual(after[id][field], exportedAfter[id][field]);
        assert.deepEqual(after[id][field].slice(3), before[id][field].slice(3));
        for (let index = 0; index < 3; index++) assert(after[id][field][index] >= before[id][field][index]);
    }
}
/** 写入前再次核对正式文件，避免覆盖期间出现的外部编辑。 */
for (const [index, filename] of plan.files.entries()) assert(fs.readFileSync(filename).equals(fs.readFileSync(path.join(out, 'backup', ['地图关卡表2.xlsx', 'source-mapData.json', 'runtime-mapData.json'][index]))), `正式文件已变化：${filename}`);
fs.copyFileSync(path.join(out, '地图关卡表2.xlsx'), plan.files[0]);
fs.writeFileSync(plan.files[1], JSON.stringify(sourceAfter, null, 2) + '\n', 'utf8');
fs.writeFileSync(plan.files[2], JSON.stringify(runtimeAfter, null, 2) + '\n', 'utf8');
/** 同步后用正式加载器确认全部200关能加载，快照倍率与配置一致。 */
const { stage } = require('../../scripts/balanceV2.cjs');
for (let id = 1; id <= 200; id++) {
    /** 本关正式运行缓存。 */
    const runtime = stage(id);
    assert.equal(runtime.firstHalfScaling.health, runtimeAfter[id].normalAttributeMultiplier[0]);
    assert.equal(runtime.firstHalfEliteScaling.health, runtimeAfter[id].eliteAttributeMultiplier[0]);
    assert.equal(runtime.firstHalfBossScaling.health, runtimeAfter[id].bossAttributeMultiplier[0]);
    assert(runtime.plannedDuration > 0);
}
/** 面向维护的实施记录，不进行玩家战力或胜率验算。 */
const lines = ['# 第21至200关曲线提升实施记录', '', '日期：2026-11-04。按用户要求直接提高后续关卡，不做装备、天赋或通关平衡核算。', '',
    '- 第1—20关及教程关保持原配置。',
    '- 第21—200关生命、攻击、护甲，按各类别第1—20关的平均复合增速延续；护甲不低于本轮修改前配置。',
    '- 计算方式：第20关属性倍率×（第20关倍率÷第1关倍率）^((本关编号－20)÷19)，结果保留四位小数；护甲取该结果与原值的较大值。',
    '- 只修改normalAttributeMultiplier、eliteAttributeMultiplier、bossAttributeMultiplier前三项；移速、经验、半场倍率、数量、日夜、时长、Boss技能节点均保持原值。',
    '- 源Excel与源JSON、运行JSON的目标字段已同步；各目录原有的宝箱权重、教程关等无关差异分别保留。',
    '- 工作簿仅修改540个既有单元格；原生公式、格式、其他工作表及其余ZIP部件保持一致。',
    '- 已通过正式导表一致性、修改范围检查与200关正式加载检查；不代表已完成引擎实战。', '',
    '| 类别 | 每关生命增幅 | 每关攻击增幅 | 第200关生命倍率 | 第200关攻击倍率 | 第200关护甲倍率 |',
    '|---|---:|---:|---:|---:|---:|'];
for (const [index, field] of plan.fields.entries()) lines.push(`| ${['普通怪', '精英', 'Boss'][index]} | ${((plan.factors[field][0] - 1) * 100).toFixed(4)}% | ${((plan.factors[field][1] - 1) * 100).toFixed(4)}% | ${runtimeAfter[200][field].slice(0, 3).join(' | ')} |`);
lines.push('', '原文件备份位于本目录backup。此前outputs/level-audit-20261104报告属于修改前历史快照，不再表示本次调整后的现值。', '');
fs.writeFileSync(path.join(out, '实施记录.md'), lines.join('\n'), 'utf8');
console.log('源Excel、源JSON、运行JSON已同步；前20关、无关字段、540个目标单元格与200关正式加载检查通过。');
