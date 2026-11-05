/** 源表时间列按整数秒导出，30%边界向上取整，避免格式化丢失半秒。 */
const fs = require('node:fs'), path = require('node:path');
/** 当前计划和单位分类。 */
const file = path.join(__dirname, 'plan.json'), plan = JSON.parse(fs.readFileSync(file, 'utf8'));
for (const [name, rows] of Object.entries(plan.targets)) if (name.startsWith('spawnWaveData')) {
    for (const row of Object.values(rows)) if (row.enemyId.every(id => plan.targets.unitData[id].unitType === 'enemy')) {
        row.startTime = Math.ceil(row.startTime);
        row.duration = Math.ceil(row.duration);
    }
}
for (const row of plan.stats) { row.cut = Math.ceil(row.cut); row.clusterTimes = row.clusterTimes.map(Math.ceil); }
fs.writeFileSync(file, JSON.stringify(plan, null, 2), 'utf8');
