'use strict';
/** 文件、路径与严格断言。 */
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
/** 本轮备份目录、正式文件与三类属性字段。 */
const out = __dirname, backup = path.join(out, 'backup');
const files = ['配置表_程序/地图关卡表2.xlsx', '配置表_程序/gameConfig/mapData.json', 'assets/res/gameConfig/mapData.json'];
const names = ['地图关卡表2.xlsx', 'source-mapData.json', 'runtime-mapData.json'];
const fields = ['normalAttributeMultiplier', 'eliteAttributeMultiplier', 'bossAttributeMultiplier'];
assert(!fs.existsSync(backup), '本轮备份已存在，不重复放大。');
fs.mkdirSync(backup, { recursive: true });
for (const [index, file] of files.entries()) fs.copyFileSync(file, path.join(backup, names[index]));
for (const file of ['audit.cjs', 'result.json', '关卡数值模型验算.md']) fs.copyFileSync(path.join('outputs/level-audit-20261104', file), path.join(backup, file));
fs.copyFileSync('配置表_程序/地图关卡表.md', path.join(backup, '地图关卡表.md'));
/** 修改前源表、运行表以及放大后的完整目标。 */
const before = JSON.parse(fs.readFileSync(files[1], 'utf8'));
const runtime = JSON.parse(fs.readFileSync(files[2], 'utf8'));
const target = structuredClone(before);
for (let id = 1; id <= 200; id++) for (const field of fields) assert.deepEqual(before[id][field], runtime[id][field]);
for (const field of fields) for (let index = 0; index < 3; index++) {
    /** 复利计算保留完整精度，仅在写配置时舍入四位小数。 */
    let value = before[1][field][index];
    for (let id = 2; id <= 200; id++) {
        /** 原有相邻关增幅以及放大后的增长系数。 */
        const rate = before[id][field][index] / before[id - 1][field][index] - 1;
        assert(rate >= 0, `${id}/${field}/${index}原曲线下降`);
        value *= 1 + rate * 1.2;
        target[id][field][index] = Number(value.toFixed(4));
        assert(Number.isFinite(value) && target[id][field][index] >= before[id][field][index]);
    }
}
fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify({ fields, files, target }, null, 2) + '\n', 'utf8');
/** 复用既有作者与原生保留脚本，仅调整本轮范围和预览。 */
let author = fs.readFileSync('outputs/curve-growth-20261104/author.mjs', 'utf8');
author = author.replace('id >= 21', 'id >= 2').replaceAll('540', '597')
    .replaceAll("[['boundary', 'Z22:AB28'], ['end', 'Z199:AB204']]", "[['start', 'Z4:AB10'], ['boundary', 'Z22:AB28'], ['end', 'Z199:AB204']]")
    .replace('mapData!Z25:AB204', 'mapData!Z6:AB204');
fs.writeFileSync(path.join(out, 'author.mjs'), author, 'utf8');
fs.writeFileSync(path.join(out, 'preserve.py'), fs.readFileSync('outputs/curve-growth-20261104/preserve.py', 'utf8').replaceAll('540', '597'), 'utf8');
fs.symlinkSync('C:/Users/Administrator/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', path.join(out, 'node_modules'), 'junction');
/** 关键关卡相较旧版的累计生命倍率，便于核对放大结果。 */
console.log(JSON.stringify([20, 40, 100, 200].map(id => ({ id, healthVsBefore: fields.map(field => target[id][field][0] / before[id][field][0]) })), null, 2));
