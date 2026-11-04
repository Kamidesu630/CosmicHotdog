'use strict';
/** 正式导表、文件摘要与数据断言依赖。 */
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict'), ts = require('typescript');
const XLSX = require('../../extensions/excel-to-json-plugin/node_modules/xlsx');
/** 本轮目录、配置计划与待写入文件。 */
const out = __dirname, plan = JSON.parse(fs.readFileSync(path.join(out, 'plan.json'), 'utf8')), writes = [];
/** 复用正式导表函数，不执行全目录导出。 */
const compiled = ts.transpileModule(fs.readFileSync('extensions/excel-to-json-plugin/src/main.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const convert = new Function('require', 'exports', 'console', compiled + '\nreturn processExcelData;')(name => name === 'xlsx' ? XLSX : require(name), {}, { log() {}, error: console.error });
/** 将计划中的字段改动应用到当前对象副本。 */
function apply(value, changes) {
    /** 只修改目标字段的副本。 */
    const result = structuredClone(value);
    for (const change of changes) result[change.id][change.field] = change.after;
    return result;
}
for (const [table, book] of Object.entries(plan.tables)) {
    /** 当前表的精确改动及正式导出前后结果。 */
    const changes = plan.changes.filter(change => change.table === table);
    const beforeSheet = XLSX.readFile(path.join(out, 'backup/books', book)).Sheets[table];
    const afterSheet = XLSX.readFile(path.join(out, 'workbooks', book)).Sheets[table];
    const before = convert(XLSX.utils.sheet_to_json(beforeSheet, { raw: false }), beforeSheet.A1.v);
    const after = convert(XLSX.utils.sheet_to_json(afterSheet, { raw: false }), afterSheet.A1.v);
    assert.deepEqual(after, apply(before, changes), `${table}正式导表与计划不一致`);
    for (const [folder, filename] of [['source', `配置表_程序/gameConfig/${table}.json`], ['runtime', `assets/res/gameConfig/${table}.json`]]) {
        /** 两个目录分别保留各自已有的无关差异。 */
        const original = JSON.parse(fs.readFileSync(path.join(out, 'backup', folder, `${table}.json`), 'utf8'));
        const value = apply(original, changes);
        for (const change of changes) assert.deepEqual(value[change.id][change.field], after[change.id][change.field]);
        writes.push({ filename, value });
    }
}
for (const [filename, hash] of Object.entries(plan.hashes)) assert.equal(crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex'), hash, `正式文件已出现其他编辑：${filename}`);
for (const book of Object.values(plan.tables)) fs.copyFileSync(path.join(out, 'workbooks', book), `配置表_程序/${book}`);
for (const { filename, value } of writes) fs.writeFileSync(filename, JSON.stringify(value, null, 2) + '\n', 'utf8');
/** 确认精英生命没有因过渡产生关卡倒退。 */
const { stage, table } = require('../../scripts/balanceV2.cjs');
for (let id = 1; id <= 200; id++) {
    assert.equal(stage(id).firstHalfEliteScaling.health, table('mapData')[id].eliteAttributeMultiplier[0]);
    if (id > 1) assert(table('mapData')[id].eliteAttributeMultiplier[0] >= table('mapData')[id - 1].eliteAttributeMultiplier[0]);
}
/** 记录本轮实际修改范围与技能参数，不进行胜率或装备平衡核算。 */
const lines = ['# 前期精英压迫感调整', '', '日期：2026-11-04。', '',
    '- 第1—20关精英生命倍率乘2；第21—39关按2^((40－关卡)/20)过渡，第40关起回到原有属性曲线，保持生命逐关不降。',
    '- 精英主动技能前摇与后摇缩短20%；技能自身冷却减少2秒，原本为0的冷却保持0。召唤、弹丸数量、范围和伤害不改。',
    '- 精英施法后的额外随机间隔按用户最新要求恢复原版3—6秒；狙击鬼卷轴仍无额外间隔；Boss独立间隔保持原规则。',
    '- 灵符爆发等玩家主动技能及其伤害保持原值。',
    '- 相关5本源工作簿、5份源JSON和5份运行JSON已同步；原始版本在本目录backup。', '',
    '| 技能表 | 编号 | 字段 | 调整前 | 调整后 |', '|---|---:|---|---|---|'];
for (const change of plan.changes.filter(value => value.table !== 'mapData')) lines.push(`| ${change.table} | ${change.skillId} | ${change.field} | ${change.before} | ${change.after} |`);
fs.writeFileSync(path.join(out, '实施记录.md'), lines.join('\n') + '\n', 'utf8');
console.log('5本源表和两份配置已同步，200关精英生命连续成长检查通过。');
