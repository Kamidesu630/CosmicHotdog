'use strict';
/** 文件入口，逐项撤销旧600秒约束，保留其他数值调整。 */
const fs = require('node:fs');
/** 文本修改统一显式UTF-8。 */
const edit = (file, transform) => fs.writeFileSync(file, transform(fs.readFileSync(file, 'utf8')), 'utf8');
for (const file of ['scripts/balanceV2.test.cjs', 'scripts/levelConfigLoading.test.cjs']) edit(file, text => text
    .replaceAll('plannedDuration <= 600', 'plannedDuration <= 900').replaceAll('plannedDuration, 600', 'plannedDuration, 900'));
edit('scripts/monsterEcology.test.cjs', text => text
    .replace('const timeScale = map.durationLimitSeconds === undefined ? 1 : Math.min(1, map.durationLimitSeconds / duration);', 'const timeScale = 1;')
    .replace('时长上限只缩放时间轴，数量预算仍按原时间轴所在阶段读取。', '沿用源表时间轴，数量预算按本关原定时长所属阶段读取。'));
edit('scripts/balanceAudit2.test.cjs', text => text.replace('200关时间轴最多600秒', '200关时间轴最多900秒')
    .replace('const scale = Math.min(1, 600 / originalDuration);', 'const scale = 1;').replace('Math.min(600, originalDuration)', 'originalDuration'));
edit('scripts/balanceAudit2Calibrate.cjs', text => text.replace(/^.*row\.durationLimitSeconds = 600;\r?\n/m, '').replace(", 'durationLimitSeconds'", ''));
edit('outputs/balance-audit2/apply-map.mjs', text => text.replace(/^.*durationLimitSeconds:.*\r?\n/m, ''));
for (const file of ['assets/res/gameConfig/mapData.json', '配置表_程序/gameConfig/mapData.json']) {
    /** 现行关卡配置只移除废弃字段。 */
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const row of Object.values(data)) delete row.durationLimitSeconds;
    fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
}
/** 旧建议的时间压缩证据作废；后续复算使用当前真实时间轴。 */
const proposal = JSON.parse(fs.readFileSync('outputs/balance-audit2/proposal.json', 'utf8'));
for (const entry of proposal.edits) delete entry.values.durationLimitSeconds;
for (const entry of proposal.evidence) {
    delete entry.after.durationLimitSeconds;
    delete entry.minLateMargin;
    delete entry.minDevelopedMargin;
    delete entry.maxBossSeconds;
    const waves = JSON.parse(fs.readFileSync('assets/res/gameConfig/' + entry.before.spawnWave + '.json', 'utf8'));
    entry.seconds = Math.max(...Object.values(waves).filter(wave => !wave.bossWave).map(wave => wave.startTime)) + 30;
}
proposal.durationCorrection = '2026-10-29：900秒仅为上限，各关保留原定波次时间，旧压缩模型证据不再适用。';
fs.writeFileSync('outputs/balance-audit2/proposal.json', JSON.stringify(proposal, null, 2) + '\n', 'utf8');
edit('scripts/balanceAudit2Finalize.cjs', text => text.replace(", 'durationLimitSeconds'", '').replace('row.seconds <= 600', 'row.seconds <= 900')
    .replace('Boss耗时过长，200关预定时长900秒。', 'Boss耗时过长。200关原定900秒符合最新方案，不属于偏差。')
    .replace('新增bossWaveMultiplier、eliteWaveMultiplier、durationLimitSeconds三字段。大于600秒的时间轴在加载时等比压缩，保持时序和每波数量，计时面板同步限制。', '仅保留bossWaveMultiplier、eliteWaveMultiplier两字段。按2026-10-29最新澄清，900秒仅是最大预定时长；每关保留原有波次时序，不统一拉长，已删除600秒压缩逻辑与durationLimitSeconds。'));
