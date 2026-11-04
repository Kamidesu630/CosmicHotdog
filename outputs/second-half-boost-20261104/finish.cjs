'use strict';
/** 正式导表、摘要与断言依赖。 */
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict'), ts = require('typescript');
const XLSX = require('../../extensions/excel-to-json-plugin/node_modules/xlsx');
/** 本轮目录和固定配置计划。 */
const out = __dirname, plan = JSON.parse(fs.readFileSync(path.join(out, 'plan.json'), 'utf8'));
const compiled = ts.transpileModule(fs.readFileSync('extensions/excel-to-json-plugin/src/main.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const convert = new Function('require', 'exports', 'console', compiled + '\nreturn processExcelData;')(name => name === 'xlsx' ? XLSX : require(name), {}, { log() {}, error: console.error });
/** 仅更新常规200关的四个半场字段，保留教程和目录差异。 */
function apply(before) {
    /** 当前配置副本。 */
    const result = structuredClone(before);
    for (const change of plan.changes) result[change.id][change.field] = change.after;
    return result;
}
/** 正式读取工作簿，检查新列确实能导出。 */
function read(filename) {
    /** 工作簿中的地图表。 */
    const sheet = XLSX.readFile(filename).Sheets.mapData;
    return convert(XLSX.utils.sheet_to_json(sheet, { raw: false }), sheet.A1.v);
}
assert.deepEqual(read(path.join(out, '地图关卡表2.xlsx')), apply(read(path.join(out, 'backup/配置表_程序/地图关卡表2.xlsx'))));
for (const [filename, hash] of Object.entries(plan.hashes)) assert.equal(crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex'), hash, `正式文件出现其他编辑：${filename}`);
fs.copyFileSync(path.join(out, '地图关卡表2.xlsx'), '配置表_程序/地图关卡表2.xlsx');
for (const filename of ['配置表_程序/gameConfig/mapData.json', 'assets/res/gameConfig/mapData.json']) {
    /** 各目录分别保留自己的原始数据，只写目标字段。 */
    const before = JSON.parse(fs.readFileSync(path.join(out, 'backup', filename), 'utf8'));
    fs.writeFileSync(filename, JSON.stringify(apply(before), null, 2) + '\n', 'utf8');
}
fs.writeFileSync(path.join(out, '实施记录.md'), '# 下半场分类强化\n\n日期：2026-11-04。第1—200关普通怪及非狼集群生命+35%、攻击+25%；精英生命+50%、攻击+30%；Boss生命+30%、攻击+20%；配表集群狼生命和攻击均+50%。均相对本关同种怪上半场，不相互叠乘。护甲、速度不变，经验仍+15%。\n\n沿用普通波与集群来源标记，新增精英和集群狼独立五项倍率；第1—3关配表狼群同样生效。月升、方尖碑与召唤不自动套用配表集群狼倍率，继续采用自身原有生成规则。旧配置未提供新字段时保持原协议。所有倍率在加载时合成并于出生时锁定，旧存档出生快照不重算。\n\n已同步源Excel和两份地图JSON，原始版本见本目录backup。\n', 'utf8');
console.log('源表和两份地图JSON已同步，正式导表及修改范围检查通过。');
