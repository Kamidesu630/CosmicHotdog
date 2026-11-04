'use strict';
/** 核对回归没有新增失败，记录正式配置的DPS和本轮范围。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
/** 去除测试耗时并合并重复失败条目。 */
const failures = file => new Set(fs.readFileSync(__dirname + '/' + file, 'utf8').split(/\r?\n/)
    .filter(line => line.startsWith('✖ ') && line !== '✖ failing tests:')
    .map(line => line.replace(/ \([\d.]+ms\)$/, '')));
/** 本轮前后回归失败集合。 */
const before = failures('baseline-tests.log');
const after = failures('after-tests.log');
for (const name of after) assert.ok(before.has(name), '新增回归失败：' + name);
assert.equal(before.size, 16);
assert.equal(after.size, 15);
/** 最新完整对比结果，除咒灵力字段之外均须等于改前数据。 */
const previous = require('./comparison-before.json');
const current = require('../skill-dps-20261104/comparison.json');
for (const row of current.results) for (const [key, value] of Object.entries(row)) {
    if (!key.startsWith('rocket')) assert.equal(value, previous.results[row.level - 1][key], key);
}
/** 保存当前运行配置的逐级输出。 */
const dps = current.results.map(row => ({ level: row.level, dps: row.rocketSpiderExpected }));
assert.deepEqual(dps.map(row => Math.round(row.dps)), [207, 354, 497, 746, 977]);
fs.writeFileSync(__dirname + '/dps.json', JSON.stringify(dps, null, 2) + '\n', 'utf8');
fs.writeFileSync(__dirname + '/咒灵力调整记录.md', [
    '# 咒灵力调整记录', '', '日期：2026-11-04，已写回源表及两份正式JSON。', '',
    '- 各级散布半径150、发射间隔0.05秒、冷却3秒。',
    '- 三级爆炸半径由75改为50，四五级同为50；一二级仍为37.5。',
    '- 四级只提升单发伤害，30%→45%；五级只提升数量，24→36发。',
    '- 四级升级说明改为动态显示飞弹伤害提升，不再宣称射速提升。',
    '- 技能源表8格参数、词条源表1格说明，共9格；保留原有格式和其他包内容。进化技能超级咒术娃保持原值。', '',
    '| 等级 | 期望DPS |', '| --- | ---: |', ...dps.map(row => `| ${row.level} | ${row.dps.toFixed(2)} |`), '',
    '口径：1000攻击、零暴击及额外增伤、零护甲的静止蜘蛛受击圆，落点概率期望，包含发射与冷却。非Cocos场景实测。', '',
    '验证：源表经正式导表函数转换与两份JSON完全一致；相关2项测试、类型检查及diff检查通过。相同范围回归39项，24通过、15失败；改前为23通过、16失败，修正了本次涉及的过时升级说明断言，未新增失败。', '',
    '各技能DPS汇总文档和comparison.json已按当前配置刷新，其余技能比较结果保持不变。', '',
].join('\n'), 'utf8');
console.log('回归无新增失败，其余技能DPS不变，最新咒灵力DPS：', dps);
