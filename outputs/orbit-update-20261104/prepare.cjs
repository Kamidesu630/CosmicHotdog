'use strict';
/** 从本轮备份生成候选，避免重复执行时累积削减。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
/** 两份待改配置及仅允许变化的普通技能字段。 */
const orbit = JSON.parse(fs.readFileSync(__dirname + '/backup/runtime-orbitSword.json', 'utf8'));
const options = JSON.parse(fs.readFileSync(__dirname + '/backup/runtime-optionData.json', 'utf8'));
const changes = [];
for (const [id, row] of Object.entries(orbit)) if (row.skillId === 1005) {
    /** 所有普通等级固定同一组基础参数，只保留2至6把剑的数量成长。 */
    const values = { damage: [33], cooldown: [3], durationByLevel: [7], rotateSpeedByLevel: [230],
        hitDiameterByLevel: [130], slowPercent: 0, desc: '在自身周围召唤环绕飞剑，对靠近的目标造成伤害。' };
    for (const [field, value] of Object.entries(values)) if (JSON.stringify(row[field]) !== JSON.stringify(value)) {
        changes.push({ table: 'orbitSword', id, field, before: row[field], after: value });
        row[field] = value;
    }
}
for (const [id, row] of Object.entries(options)) if (row.optionId === 1005 && row.level > 1) {
    changes.push({ table: 'optionData', id, field: 'desc', before: row.desc, after: '增加{swordCountByLevel:delta}把剑' });
    row.desc = '增加{swordCountByLevel:delta}把剑';
}
assert.equal(changes.filter(row => row.table === 'optionData').length, 4);
fs.writeFileSync(__dirname + '/candidate-orbitSword.json', JSON.stringify(orbit, null, 2) + '\n', 'utf8');
fs.writeFileSync(__dirname + '/candidate-optionData.json', JSON.stringify(options, null, 2) + '\n', 'utf8');
fs.writeFileSync(__dirname + '/changes.json', JSON.stringify(changes, null, 2) + '\n', 'utf8');
/** 候选重放沿用此前核验过的正式施放、命中与几何方法。 */
const source = fs.readFileSync(__dirname + '/../orbit-stationary-20261104/audit.cjs', 'utf8');
const needle = "const table = name => JSON.parse(fs.readFileSync(`assets/res/gameConfig/${name}.json`, 'utf8').replace(/^\\uFEFF/, ''));";
assert.ok(source.includes(needle));
const injected = source.replace(needle, "const table = name => name === 'orbitSword' ? require('./candidate-orbitSword.json') : JSON.parse(fs.readFileSync(`assets/res/gameConfig/${name}.json`, 'utf8').replace(/^\\uFEFF/, ''));")
    .replace("'/orbit.json'", "'/candidate-dps.json'");
fs.writeFileSync(__dirname + '/candidate-audit.cjs', injected, 'utf8');
fs.writeFileSync(__dirname + '/runtime-audit.cjs', source.replace("'/orbit.json'", "'/runtime-dps.json'"), 'utf8');
console.log('候选变更字段数：', changes.length);
