/** 同步统一装备预算所需的属性评分权重，不修改实际属性 */
const fs = require('node:fs');
/** 每个默认灰色部位均对应20原始评分，即200显示战力 */
const weights = { attack: 20 / 40, armor: 20 / 80, maxHp: 20 / 550, moveSpeed: 20 / 5, critRate: 20 / 3, critDamage: 20 / 10 };
for (const folder of ['assets/res/gameConfig', '配置表_程序/gameConfig']) {
    /** 当前目录的正式权重表 */
    const file = folder + '/combatPowerWeightData.json';
    /** 保留原有字段、功能属性权重和条目顺序 */
    const table = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const row of Object.values(table)) if (Object.hasOwn(weights, row.key)) row.weight = weights[row.key];
    fs.writeFileSync(file, JSON.stringify(table, null, 2) + '\n', 'utf8');
}
