'use strict';
/** 只回退最近三种普通武器的冷却，保留进化与其他参数。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
/** 本轮源表、技能编号、旧值和目标冷却。 */
const directory = __dirname;
const jobs = [['1005_辟邪剑.xlsx', 'orbitSword', 1005, 5, 3], ['1007_火弓.xlsx', 'fireBow', 1007, 3.5, 2.5], ['1001_咒灵力.xlsx', 'rocketStorm', 1001, 4.5, 3]];
const changes = [];
fs.mkdirSync(directory + '/backup', { recursive: true });
for (const [file, name, skillId, before, cooldown] of jobs) {
    fs.copyFileSync('配置表_程序/技能系统/玩家技能/' + file, directory + '/backup/' + file);
    for (const [label, source] of [['runtime', 'assets/res/gameConfig/'], ['export', '配置表_程序/gameConfig/']]) {
        fs.copyFileSync(source + name + '.json', directory + '/backup/' + label + '-' + name + '.json');
    }
    const candidate = JSON.parse(fs.readFileSync(directory + '/backup/runtime-' + name + '.json', 'utf8').replace(/^\uFEFF/, ''));
    let count = 0;
    for (const [id, row] of Object.entries(candidate)) if (row.skillId === skillId) {
        assert.deepEqual(row.cooldown, [before]);
        changes.push({ table: name, id, field: 'cooldown', before: row.cooldown, after: [cooldown] });
        row.cooldown = [cooldown];
        count++;
    }
    assert.equal(count, 5);
    fs.writeFileSync(directory + '/candidate-' + name + '.json', JSON.stringify(candidate, null, 2) + '\n', 'utf8');
}
assert.equal(changes.length, 15);
fs.writeFileSync(directory + '/changes.json', JSON.stringify(changes, null, 2) + '\n', 'utf8');
console.log('三种普通武器共15个冷却字段，进化技能不改。');

