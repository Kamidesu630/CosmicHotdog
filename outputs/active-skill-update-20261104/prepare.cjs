'use strict';
/** 只调整惊涛骇浪冷却和灵符爆发数量，同步技能内说明。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
/** 两张技能源表、原始备份及逐格变化清单。 */
const directory = __dirname;
const jobs = [['102_惊涛骇浪.xlsx', 'explodeProjectile', 102], ['104_灵符爆发.xlsx', 'shotgunBurst', 104]];
const changes = [];
fs.mkdirSync(directory + '/backup', { recursive: true });
for (const [file, name, skillId] of jobs) {
    fs.copyFileSync('配置表_程序/技能系统/玩家技能/' + file, directory + '/backup/' + file);
    for (const [label, source] of [['runtime', 'assets/res/gameConfig/'], ['export', '配置表_程序/gameConfig/']]) {
        fs.copyFileSync(source + name + '.json', directory + '/backup/' + label + '-' + name + '.json');
    }
    const candidate = JSON.parse(fs.readFileSync(directory + '/backup/runtime-' + name + '.json', 'utf8').replace(/^\uFEFF/, ''));
    for (const [id, row] of Object.entries(candidate)) if (row.skillId === skillId) {
        /** 数值与文本同轮更新，其他字段完全保留。 */
        const values = skillId === 102 ? { cooldown: [30], desc: row.desc.replace('冷却20秒', '冷却30秒') }
            : { projectileCountByLevel: [row.projectileCountByLevel[0] - 2],
                desc: row.desc.replace(`每波${row.projectileCountByLevel[0]}枚`, `每波${row.projectileCountByLevel[0] - 2}枚`) };
        assert.notEqual(values.desc, row.desc);
        for (const [field, value] of Object.entries(values)) {
            changes.push({ table: name, id, field, before: row[field], after: value });
            row[field] = value;
        }
    }
    fs.writeFileSync(directory + '/candidate-' + name + '.json', JSON.stringify(candidate, null, 2) + '\n', 'utf8');
}
assert.equal(changes.length, 24);
fs.writeFileSync(directory + '/changes.json', JSON.stringify(changes, null, 2) + '\n', 'utf8');
console.log('候选已生成：两张表共12格参数、12格描述。');
