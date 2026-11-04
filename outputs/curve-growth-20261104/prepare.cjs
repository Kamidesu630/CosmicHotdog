'use strict';
/** 文件、路径与结构断言。 */
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
/** 本轮输出与备份目录。 */
const out = __dirname, backup = path.join(out, 'backup');
/** 待同步的三个正式文件。 */
const files = ['配置表_程序/地图关卡表2.xlsx', '配置表_程序/gameConfig/mapData.json', 'assets/res/gameConfig/mapData.json'];
/** 失败重试继续使用首次备份，并确认正式文件尚未改变。 */
if (!fs.existsSync(backup)) {
    fs.mkdirSync(backup);
    for (const [index, file] of files.entries()) fs.copyFileSync(file, path.join(backup, ['地图关卡表2.xlsx', 'source-mapData.json', 'runtime-mapData.json'][index]));
} else {
    for (const [index, file] of files.entries()) assert(fs.readFileSync(file).equals(fs.readFileSync(path.join(backup, ['地图关卡表2.xlsx', 'source-mapData.json', 'runtime-mapData.json'][index]))), `正式文件已变化：${file}`);
}
/** 源目录与运行目录当前地图。 */
const original = JSON.parse(fs.readFileSync(files[1], 'utf8'));
const runtime = JSON.parse(fs.readFileSync(files[2], 'utf8'));
/** 三类怪物各自的血量、攻击和护甲复合增长系数。 */
const fields = ['normalAttributeMultiplier', 'eliteAttributeMultiplier', 'bossAttributeMultiplier'];
for (let id = 1; id <= 200; id++) for (const field of fields) assert(JSON.stringify(original[id][field]) === JSON.stringify(runtime[id][field]), `${id}/${field}源与运行属性不一致`);
const factors = Object.fromEntries(fields.map(field => [field, original[20][field].slice(0, 3).map((value, index) => Math.pow(value / original[1][field][index], 1 / 19))]));
/** 修改后的地图，仅延续第21至200关三个属性字段的前三项。 */
const target = structuredClone(original);
for (let id = 21; id <= 200; id++) for (const field of fields) for (let index = 0; index < 3; index++) {
    /** 从原第20关外推，避免逐关舍入累积。 */
    const value = Math.max(original[id][field][index], Number((original[20][field][index] * Math.pow(factors[field][index], id - 20)).toFixed(4)));
    assert(Number.isFinite(value) && value >= original[id][field][index], `${id}/${field}/${index}未提升`);
    target[id][field][index] = value;
}
fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify({ fields, factors, files, target }, null, 2) + '\n', 'utf8');
console.log('已备份三个正式文件；第21—200关延续第1—20关的平均复合增速。');
