'use strict';
/** 文件、摘要和配置断言。 */
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
/** 本轮目录与半场倍率；数组顺序为生命、攻击、护甲、移速、经验。 */
const out = __dirname;
const fields = { secondHalfMultiplier: [1.35, 1.25, 1, 1, 1.15], secondHalfBossMultiplier: [1.3, 1.2, 1, 1, 1.15],
    secondHalfEliteMultiplier: [1.5, 1.3, 1, 1, 1.15], secondHalfClusterWolfMultiplier: [1.5, 1.5, 1, 1, 1.15] };
/** 本轮待写数据和被覆盖文件的摘要。 */
const changes = [], hashes = {};
const source = JSON.parse(fs.readFileSync(path.join(out, 'backup/配置表_程序/gameConfig/mapData.json'), 'utf8'));
const runtime = JSON.parse(fs.readFileSync(path.join(out, 'backup/assets/res/gameConfig/mapData.json'), 'utf8'));
for (let id = 1; id <= 200; id++) for (const [field, after] of Object.entries(fields)) {
    assert.deepEqual(source[id][field], runtime[id][field], `${id}/${field}源与运行字段不一致`);
    changes.push({ id: String(id), field, before: source[id][field], after });
}
for (const filename of ['配置表_程序/地图关卡表2.xlsx', '配置表_程序/gameConfig/mapData.json', 'assets/res/gameConfig/mapData.json']) {
    assert(fs.readFileSync(filename).equals(fs.readFileSync(path.join(out, 'backup', filename))), `正式文件已变化：${filename}`);
    hashes[filename] = crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex');
}
fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify({ fields, changes, hashes }, null, 2) + '\n', 'utf8');
console.log('第1—200关四类半场倍率已登记，教程关保持现值。');
