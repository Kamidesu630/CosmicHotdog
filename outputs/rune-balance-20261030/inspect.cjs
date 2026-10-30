/** 只读汇总普通武器每级伤害与机制参数。 */
const fs = require('node:fs');
for (const file of fs.readdirSync('assets/res/gameConfig')) {
    if (!file.endsWith('.json')) continue;
    /** 当前配置内的普通武器行。 */
    const rows = Object.values(JSON.parse(fs.readFileSync(`assets/res/gameConfig/${file}`, 'utf8')))
        .filter(row => row.skillId >= 1001 && row.skillId <= 1011 && row.damage !== undefined);
    if (rows.length === 0) continue;
    console.log(file, JSON.stringify(rows.map(row => Object.fromEntries(Object.entries(row).filter(([key]) =>
        ['level','damage','cooldown','waveCountByLevel','projectileCountByLevel','scatterCountByLevel','tickInterval','durationByLevel','rotateSpeedByLevel','dotDamageByLevel','dotDuration','explosionCountByLevel'].includes(key))))));
}
