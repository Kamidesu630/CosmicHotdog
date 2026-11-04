'use strict';
/** 核对已落地火弓的升级契约、驻留输出与回归差异。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
/** 正式运行配置和前次比较结果。 */
const config = JSON.parse(fs.readFileSync('assets/res/gameConfig/fireBow.json', 'utf8'));
const previous = require('./comparison-before.json');
const current = require('../skill-dps-20261104/comparison.json');
const results = [];
for (const row of Object.values(config).filter(row => row.skillId === 1007)) {
    /** 各级已确认的直接伤害、跳伤、数量及持续时间。 */
    const level = row.level;
    assert.equal(row.dotRadius, 48);
    assert.deepEqual(row.damage, [level === 5 ? 58 : 40]);
    assert.deepEqual(row.dotDamageByLevel, [level <= 2 ? 25 : level === 5 ? 42 : 35]);
    assert.deepEqual(row.waveCountByLevel, [level === 1 ? 1 : 2]);
    assert.deepEqual(row.cooldown, [2.5]);
    assert.deepEqual(row.dotDuration, [level >= 4 ? 2 : 1.6]);
    assert.deepEqual(row.slowPercentByLevel, [level === 5 ? 15 : 0]);
    assert.equal(row.slowDuration, 0.5);
    assert.equal(row.dotTickInterval, 0.2);
    /** 各波从首箭时刻起，目标在一秒边界前离开所有火圈。 */
    const count = row.waveCountByLevel[0] * row.projectileCount;
    const cycle = row.cooldown[0] + (row.waveCountByLevel[0] - 1) * row.waveInterval;
    let ticks = 0;
    for (let wave = 0; wave < row.waveCountByLevel[0]; wave++) {
        for (let tick = 0; tick * row.dotTickInterval < row.dotDuration[0] - 1e-8; tick++) {
            if (wave * row.waveInterval + tick * row.dotTickInterval < 1 - 1e-8) ticks += row.projectileCount;
        }
    }
    results.push({ level, damage: row.damage[0], dotDamage: row.dotDamageByLevel[0], count,
        ticks, oneSecondDps: (count * row.damage[0] + ticks * row.dotDamageByLevel[0]) * 10 / cycle,
        fullDps: current.results[level - 1].bowDps });
}
assert.deepEqual(results.map(row => Math.round(row.oneSecondDps)), [660, 1269, 1654, 1654, 2062]);
for (const row of current.results) for (const [key, value] of Object.entries(row)) {
    if (key !== 'bowDps') assert.equal(value, previous.results[row.level - 1][key], '其他技能结果变化：' + key);
}
/** 回归失败只可保留改动前已有条目。 */
const failures = file => new Set(fs.readFileSync(__dirname + '/' + file, 'utf8').split(/\r?\n/)
    .filter(line => line.startsWith('✖ ') && line !== '✖ failing tests:')
    .map(line => line.replace(/ \([\d.]+ms\)$/, '')));
const before = failures('baseline-tests.log');
const after = failures('after-tests.log');
for (const failure of after) assert.ok(before.has(failure), '新增失败：' + failure);
fs.writeFileSync(__dirname + '/dps.json', JSON.stringify(results, null, 2) + '\n', 'utf8');
fs.writeFileSync(__dirname + '/火弓调整记录.md', [
    '# 火弓调整记录', '', '日期：2026-11-04。已落地源表与两份JSON，不修改战斗代码。', '',
    '- 各级火圈基础半径48、直径96；范围属性加成后实际覆盖会扩大。',
    '- 各级冷却2.5秒、跳伤间隔0.2秒、波次间隔0.1秒。',
    '- 二级箭数1→2；三级箭伤保持40%，火圈每跳25%→35%；四级火圈1.6→2秒；五级箭伤58%、火圈每跳42%，减速15%持续0.5秒。',
    '- 三级和五级升级说明同步实际效果。源表共22格授权变更，其他包部件保持原字节。', '',
    '| 等级 | 每轮箭数 | 箭伤 | 火圈每跳 | 驻留1秒DPS | 吃满火圈DPS |',
    '| --- | ---: | ---: | ---: | ---: | ---: |',
    ...results.map(row => `| ${row.level} | ${row.count} | ${row.damage}% | ${row.dotDamage}% | ${row.oneSecondDps.toFixed(2)} | ${row.fullDps.toFixed(2)} |`), '',
    '口径：1000攻击，无暴击及额外增伤，目标零护甲；箭全中。怪物从首箭命中起驻留1秒，随后离开所有火圈，离开时刻不结算；一级5跳，二级起两圈共10跳。DPS计入发射与冷却。完整驻留列则计入每圈整个生命周期。', '',
    '缩小范围会降低覆盖与实际驻留时间；固定假设驻留1秒时不再额外扣减伤害。减速延长驻留的收益未纳入。以上为离线估算，未进行Cocos场景实测。', '',
    `验证：源表经正式导表器转换与导出JSON一致；运行JSON保留修改前已有的无关差异。配置与DPS断言通过，其他技能结果不变；回归改前${before.size}项失败，改后${after.size}项失败，无新增失败。`, '',
    '已有差异：运行目录咒灵力三级说明为“飞弹爆炸范围提升50%”，导出目录和源表仍为动态模板。本次保留该差异，不覆盖这条无关说明。', '',
].join('\n'), 'utf8');
console.log('火弓配置及DPS通过，回归无新增失败：', before.size, after.size);
console.table(results);
