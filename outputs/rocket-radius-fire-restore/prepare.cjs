/** 提升火箭爆炸范围，并恢复火圈削弱前的每跳伤害。 */
const fs = require('node:fs');
const path = require('node:path');
/** 本次工作目录与两份配置源表。 */
const directory = 'outputs/rocket-radius-fire-restore';
const rocket = JSON.parse(fs.readFileSync('assets/res/gameConfig/rocketStorm.json', 'utf8'));
const tasks = [
    { source: '配置表_程序/技能系统/玩家技能/1001_咒灵力.xlsx', sheet: 'rocketStorm', table: 'rocketStorm',
        changes: Object.entries(rocket).map(([id, row]) => ({ id: Number(id), fields: row.skillId === 1001
            ? { explosionRadius: row.explosionRadius * 1.5, explosionRadiusByLevel: row.explosionRadiusByLevel[0] * 1.5 }
            : { explosionRadius: row.explosionRadius * 1.5 } })) },
    { source: '配置表_程序/技能系统/玩家技能/1007_火弓.xlsx', sheet: 'fireBow', table: 'fireBow',
        changes: [35, 35, 42, 42, 50].map((damage, index) => ({ id: 10071 + index, fields: { dotDamageByLevel: damage } })) },
];
fs.mkdirSync(`${directory}/before`, { recursive: true });
for (const task of tasks) {
    fs.copyFileSync(task.source, `${directory}/before/${path.basename(task.source)}`);
    for (const root of ['assets/res/gameConfig', '配置表_程序/gameConfig']) {
        fs.mkdirSync(`${directory}/before/${root}`, { recursive: true });
        fs.copyFileSync(`${root}/${task.table}.json`, `${directory}/before/${root}/${task.table}.json`);
    }
}
fs.writeFileSync(`${directory}/plan.json`, JSON.stringify(tasks, null, 2), 'utf8');
