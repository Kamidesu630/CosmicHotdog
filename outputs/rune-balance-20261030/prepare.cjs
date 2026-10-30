/** 保存本轮调整前配置，并生成每个单元格的修改计划。 */
const fs = require('node:fs');
const path = require('node:path');
/** 本次输出和备份目录。 */
const directory = 'outputs/rune-balance-20261030';
fs.mkdirSync(`${directory}/before`, { recursive: true });
/** 仅调整偏强的普通武器，符箓基准与其他武器保持原值。 */
const settings = [
    ['rocketStorm', '1001_咒灵力.xlsx', 1001, { damage: [55, 55, 55, 63, 63] }],
    ['chainLightning', '1002_五雷法.xlsx', 1002, { damage: [120, 144, 144, 144, 173] }],
    ['fireBow', '1007_火弓.xlsx', 1007, { damage: [40, 40, 48, 48, 58], dotDamageByLevel: [8, 8, 10, 10, 12] }],
    ['boomerang', '1009_血滴子.xlsx', 1009, { damage: [60, 60, 72, 72, 86] }],
    ['shotgunPierce', '1011_炎炎焰.xlsx', 1011, { damage: [45, 60, 75, 90, 105], burnDamageByLevel: [0, 0, 0, 0, 10] }],
];
/** 源表修改任务，所有行按编号定位。 */
const tasks = [];
for (const [table, name, skillId, values] of settings) {
    /** 当前运行配置及每行修改字段。 */
    const source = `配置表_程序/技能系统/玩家技能/${name}`;
    const rows = JSON.parse(fs.readFileSync(`assets/res/gameConfig/${table}.json`, 'utf8'));
    const changes = [];
    for (const [id, row] of Object.entries(rows)) {
        if (row.skillId !== skillId) continue;
        /** 当前等级的完整替换值。 */
        const fields = Object.fromEntries(Object.entries(values).map(([field, levels]) => [field, levels[row.level - 1]]));
        if (table === 'chainLightning') {
            /** 沿用逐跳乘算，让白板末目标保留首目标的20%。 */
            const decay = Number((1 - Math.pow(0.2, 1 / (row.jumpCountByLevel[0] - 1))).toFixed(9));
            fields.damageDecay = decay;
            fields.damageDecayByLevel = decay;
        }
        changes.push({ id: Number(id), fields });
    }
    tasks.push({ source, sheet: table, table, changes });
}
tasks.push({ source: '配置表_程序/词条系统.xlsx', sheet: 'optionData', table: 'optionData', changes: [
    { id: 84, fields: { desc: '释放连锁闪电并在敌人间跳跃，最后一个目标受到首目标20%的伤害' } },
    { id: 85, fields: { desc: '闪电伤害提升{damageByLevel:changePercent}%' } },
] });
for (const task of tasks) {
    fs.copyFileSync(task.source, `${directory}/before/${path.basename(task.source)}`);
    for (const root of ['assets/res/gameConfig', '配置表_程序/gameConfig']) {
        /** 分别备份运行版与导表版，保留原有差异供核验。 */
        const target = `${directory}/before/${root}`;
        fs.mkdirSync(target, { recursive: true });
        fs.copyFileSync(`${root}/${task.table}.json`, `${target}/${task.table}.json`);
    }
}
/** 所有普通武器基线，用于核对未调整技能。 */
for (const table of ['runeStrike', 'rabbitGun', 'orbitSword', 'trainCharge', 'iceArmor', 'orbitalCannon']) {
    fs.copyFileSync(`assets/res/gameConfig/${table}.json`, `${directory}/before/assets/res/gameConfig/${table}.json`);
}
fs.writeFileSync(`${directory}/plan.json`, JSON.stringify(tasks, null, 2), 'utf8');
console.log('六份源表与配置备份完成，修改计划已生成');
