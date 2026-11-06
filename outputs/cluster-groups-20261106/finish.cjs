'use strict';
/** 文件、路径、断言与项目正式导表依赖。 */
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict'), ts = require('typescript');
const XLSX = require('../../extensions/excel-to-json-plugin/node_modules/xlsx');
/** 本轮计划、待写回工作簿和配置。 */
const out = __dirname, plan = JSON.parse(fs.readFileSync(path.join(out, 'plan.json'), 'utf8'));
/** 完成后的只读复核不会再次写入或要求源文件仍等于修改前。 */
const verifyOnly = process.argv.includes('--verify-only');
const compiled = ts.transpileModule(fs.readFileSync('extensions/excel-to-json-plugin/src/main.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const convert = new Function('require', 'exports', 'console', compiled + '\nreturn processExcelData;')(name => name === 'xlsx' ? XLSX : require(name), {}, { log() {}, error: console.error });
/** 所有源表先验证完毕，再统一写回项目。 */
for (const [file, names] of Object.entries(plan.books)) {
    /** 保留原生部件后的工作簿。 */
    const book = XLSX.readFile(path.join(out, 'workbooks', file));
    for (const name of names) {
        /** 源表通过正式协议转换后的对象。 */
        const sheet = book.Sheets[name], actual = convert(XLSX.utils.sheet_to_json(sheet, { raw: false }), sheet.A1.v);
        assert.deepEqual(actual, plan.targets[name], `${file}/${name}正式导出与计划不一致`);
    }
    if (!verifyOnly) assert(fs.readFileSync(path.join('配置表_程序', file)).equals(fs.readFileSync(path.join(out, 'backup/books', file))), `${file}期间被外部修改`);
}
if (verifyOnly) { console.log('201张最终源表正式导出复核通过。'); process.exit(0); }
/** 源目录和运行目录只应用各自明确字段，保留无关差异。 */
const pending = [];
for (const [name, target] of Object.entries(plan.targets)) for (const [root, label] of [['配置表_程序/gameConfig', 'source'], ['assets/res/gameConfig', 'runtime']]) {
    /** 当前目录的原始副本。 */
    const file = path.join(root, `${name}.json`), before = JSON.parse(fs.readFileSync(path.join(out, 'backup', label, `${name}.json`), 'utf8'));
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), before, `${file}期间被修改`);
    const after = structuredClone(before);
    if (name.startsWith('spawnWaveData')) {
        assert.deepEqual(before, JSON.parse(fs.readFileSync(path.join(out, 'backup/source', `${name}.json`), 'utf8')));
        pending.push({ file, value: target });
    } else {
        for (const id of Object.keys(after)) {
            if (name === 'mapData') {
                if (Number(id) >= 1 && Number(id) <= 200) {
                    after[id].stageDuration = target[id].stageDuration;
                    after[id].waveProgressMode = target[id].waveProgressMode;
                }
            } else if (name === 'unitData') after[id].canCluster = target[id].canCluster;
            else {
                after[id].clusterIds = target[id].clusterIds;
                after[id].clusterWeights = target[id].clusterWeights;
            }
        }
        pending.push({ file, value: after });
    }
}
for (const file of Object.keys(plan.books)) fs.copyFileSync(path.join(out, 'workbooks', file), path.join('配置表_程序', file));
for (const entry of pending) fs.writeFileSync(entry.file, JSON.stringify(entry.value, null, 2) + '\n', 'utf8');
console.log(`${Object.keys(plan.books).length}本源工作簿、${Object.keys(plan.targets).length}张表通过正式导表，${pending.length}份JSON已同步。`);
