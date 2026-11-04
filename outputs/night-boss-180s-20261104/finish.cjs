'use strict';
/** 文件、路径、摘要与正式导表依赖。 */
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict'), ts = require('typescript');
const XLSX = require('../../extensions/excel-to-json-plugin/node_modules/xlsx');
/** 本轮计划、正式导表器与待写入JSON。 */
const out = __dirname, plan = JSON.parse(fs.readFileSync(path.join(out, 'plan.json'), 'utf8')), jsonWrites = [];
const compiled = ts.transpileModule(fs.readFileSync('extensions/excel-to-json-plugin/src/main.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const convert = new Function('require', 'exports', 'console', compiled + '\nreturn processExcelData;')(name => name === 'xlsx' ? XLSX : require(name), {}, { log() {}, error: console.error });
/** 文件摘要用于防止覆盖中途发生的外部修改。 */
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
for (const [filename, changes] of Object.entries(plan.books)) {
    /** 原工作簿与完成原生保留的修改版本。 */
    const beforeBook = XLSX.readFile(path.join(out, 'backup/books', filename));
    const afterBook = XLSX.readFile(path.join(out, 'workbooks', filename));
    for (const change of changes) {
        /** 正式导出前后数据，确认只修改目标波次的出场秒数。 */
        const beforeSheet = beforeBook.Sheets[change.table], afterSheet = afterBook.Sheets[change.table];
        const before = convert(XLSX.utils.sheet_to_json(beforeSheet, { raw: false }), beforeSheet.A1.v);
        const after = convert(XLSX.utils.sheet_to_json(afterSheet, { raw: false }), afterSheet.A1.v);
        before[change.wave].startTime = change.after;
        assert.deepEqual(after, before, change.table);
        for (const [folder, filename] of [['source', change.sourcePath], ['runtime', change.runtimePath]]) {
            /** 原JSON单独更新，保留各目录已有内容。 */
            const value = JSON.parse(fs.readFileSync(path.join(out, 'backup', folder, `${change.table}.json`), 'utf8'));
            assert.equal(value[change.wave].startTime, change.before);
            value[change.wave].startTime = change.after;
            assert.equal(value[change.wave].startTime, after[change.wave].startTime);
            jsonWrites.push({ filename, value });
        }
    }
}
for (const [filename, expected] of Object.entries(plan.protectedHashes)) assert.equal(hash(filename), expected, `正式文件已变化：${filename}`);
for (const filename of Object.keys(plan.books)) fs.copyFileSync(path.join(out, 'workbooks', filename), `配置表_程序/地图波次/${filename}`);
for (const { filename, value } of jsonWrites) fs.writeFileSync(filename, JSON.stringify(value, null, 2) + '\n', 'utf8');
/** 正式加载全部关卡，目标Boss剩余时间必须恰好180秒。 */
const { stage, table } = require('../../scripts/balanceV2.cjs');
const targetFiles = new Set(jsonWrites.map(write => write.filename));
for (let id = 1; id <= 200; id++) {
    /** 当前运行数据与本次变更项。 */
    const runtime = stage(id), change = plan.changes.find(value => value.id === id);
    if (change !== undefined) {
        const bossWaves = runtime.waveList.filter(wave => wave.bossWave);
        assert.equal(bossWaves.length, 1);
        assert.equal(runtime.plannedDuration, change.seconds);
        assert.equal(runtime.plannedDuration - bossWaves[0].startTime, 180);
    }
}
for (const [filename, expected] of Object.entries(plan.protectedHashes)) if (filename.endsWith('.json') && !targetFiles.has(filename)) assert.equal(hash(filename), expected, `无关波次发生变化：${filename}`);
/** 本轮实施记录和逐关出场时间。 */
const lines = ['# 夜晚Boss出场时间调整', '', '日期：2026-11-04。第1—149关中原本配置夜晚Boss的117关，统一在距离天亮180秒时登场。', '',
    '- 第1—3关仍无Boss；白天关、150关以后波次及双Boss安排均保留原配置。',
    '- 仅修改117张波次表的Boss行startTime；关卡时长、怪物数量、属性、其他波次及通关条件保持原值。',
    '- 已同步15本源工作簿、117份源JSON和117份运行JSON。',
    '- 正式导表、原生Excel部件保留、无关波次摘要及全部200关正式加载检查通过。', '',
    '| 关卡 | 总时长秒 | 原出场秒 | 新出场秒 | 距离天亮秒 |', '|---|---:|---:|---:|---:|'];
for (const change of plan.changes) lines.push(`| ${change.id} | ${change.seconds} | ${change.before} | ${change.after} | 180 |`);
lines.push('', '原工作簿和两份JSON分别备份在本目录backup/books、backup/source、backup/runtime。', '');
fs.writeFileSync(path.join(out, '实施记录.md'), lines.join('\n'), 'utf8');
console.log('已同步117关夜晚Boss时间，全部200关正式加载及无关配置保护检查通过。');
