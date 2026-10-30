/** 按最新源表调整升级增量，避免交换整行造成后续升级倒退。 */
const fs = require('node:fs');
const path = require('node:path');
/** 最新源表、工作目录与按技能定位的行读取方法。 */
const directory = 'outputs/skill-upgrade-order';
const sources = JSON.parse(fs.readFileSync(`${directory}/sources.json`, 'utf8'));
const rows = (table, id) => sources[table].rows.filter(row => row.skillId === id).sort((left, right) => left.level - right.level);
const round = value => Number(value.toFixed(9));
/** 辟邪剑二级和四级原有伤害增幅，三级原有伤害增幅继续继承。 */
const swords = rows('orbitSword', 1005);
const secondDamage = round(swords[0].damage * swords[3].damage / swords[2].damage);
const thirdDamage = round(secondDamage * swords[2].damage / swords[1].damage);
/** 五雷法二级先加两个目标，后续继承，五级再增加两个。 */
const chains = rows('chainLightning', 1002);
const jumps = [chains[0].jumpCountByLevel, chains[0].jumpCountByLevel + 2,
    chains[0].jumpCountByLevel + 2, chains[0].jumpCountByLevel + 2, chains[0].jumpCountByLevel + 4];
/** 每张源表的最小单元格修改计划。 */
const tasks = [
    { table: 'rocketStorm', changes: sources.rocketStorm.rows.filter(row => row.id !== null)
        .map(row => ({ id: row.id, fields: { projectileFlySpeed: 660 } })) },
    { table: 'fireBow', changes: rows('fireBow', 1007).map(row => ({ id: row.id, fields: { dotRadius: round(row.dotRadius * 0.7) } })) },
    { table: 'orbitSword', changes: [
        { id: swords[1].id, fields: { damage: secondDamage, rotateSpeedByLevel: swords[0].rotateSpeedByLevel } },
        { id: swords[2].id, fields: { damage: thirdDamage, rotateSpeedByLevel: swords[0].rotateSpeedByLevel } },
    ] },
    { table: 'chainLightning', changes: chains.map((row, index) => {
        /** 与原设计一致，白板完整连锁的末目标保留首目标约20%。 */
        const fields = { jumpCountByLevel: jumps[index], damageDecay: round(1 - Math.pow(0.2, 1 / (jumps[index] - 1))),
            damageDecayByLevel: round(1 - Math.pow(0.2, 1 / (jumps[index] - 1))) };
        if (row.level === 2) fields.damage = chains[0].damage;
        return { id: row.id, fields };
    }) },
    { table: 'optionData', changes: [
        { id: 100, fields: { desc: sources.optionData.rows.find(row => row.id === 102).desc } },
        { id: 102, fields: { desc: sources.optionData.rows.find(row => row.id === 100).desc } },
        { id: 85, fields: { desc: '闪电跳跃目标数量增加{jumpCountByLevel:delta}个' } },
        { id: 86, fields: { desc: sources.optionData.rows.find(row => row.id === 85).desc } },
        { id: 88, fields: { desc: sources.optionData.rows.find(row => row.id === 88).desc + '，跳跃目标数量增加{jumpCountByLevel:delta}个' } },
    ] },
];
fs.mkdirSync(`${directory}/before`, { recursive: true });
for (const task of tasks) {
    task.source = sources[task.table].source;
    task.sheet = task.table;
    fs.copyFileSync(task.source, `${directory}/before/${path.basename(task.source)}`);
    for (const root of ['assets/res/gameConfig', '配置表_程序/gameConfig']) {
        fs.mkdirSync(`${directory}/before/${root}`, { recursive: true });
        fs.copyFileSync(`${root}/${task.table}.json`, `${directory}/before/${root}/${task.table}.json`);
    }
}
fs.writeFileSync(`${directory}/plan.json`, JSON.stringify(tasks, null, 2), 'utf8');
console.log(`辟邪剑新二、三级伤害：${secondDamage}/${thirdDamage}；五雷法目标数：${jumps.join('/')}`);
