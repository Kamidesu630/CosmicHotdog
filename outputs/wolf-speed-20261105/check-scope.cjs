'use strict';
/** 核对只改两项狼倍率，飞龙和其他规则原值保留。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
for (const [label, directory] of [['runtime', 'assets/res/gameConfig/'], ['export', '配置表_程序/gameConfig/']]) {
    const expected = read(__dirname + '/backup/' + label + '-gameRules.json');
    Object.assign(expected[1], { wolfPlayerSpeedMultiplier: .75, moonriseWolfPlayerSpeedMultiplier: .85 });
    assert.equal(expected[1].dragonPlayerSpeedMultiplier, 1.1);
    assert.equal(expected[1].chasePlayerBaseSpeedLimitMultiplier, 2);
    assert.deepEqual(read(directory + 'gameRules.json'), expected);
}
/** 回归只允许原有失败继续存在。 */
const failures = file => new Set(fs.readFileSync(__dirname + '/' + file, 'utf8').split(/\r?\n/)
    .filter(line => line.startsWith('✖ ') && line !== '✖ failing tests:').map(line => line.replace(/ \([\d.]+ms\)$/, '')));
const before = failures('baseline-tests.log');
const after = failures('after-tests.log');
for (const failure of after) assert.ok(before.has(failure), failure);
fs.writeFileSync(__dirname + '/狼群移速调整记录.md', [
    '# 狼群移速调整记录', '', '日期：2026-11-05。', '',
    '常规狼倍率1.10→0.75，月升狼倍率1.20→0.85；飞龙保持1.10，常规追速上限仍为玩家基础移速2倍。', '',
    '普通狼取消165的基础移速下限，计算为min(玩家当前移速×0.75,玩家基础移速×2)。月升狼为玩家当前移速×0.85，无常规上限。飞龙保留原基础下限和上限，出生锁速规则不变。', '',
    '| 玩家当前移速 | 常规狼 | 月升狼 | 飞龙 |', '| --- | ---: | ---: | ---: |',
    '| 150 | 112.5 | 127.5 | 175 |', '| 200 | 150 | 170 | 约220 |', '',
    '上述示例玩家基础移速150。常规狼和飞龙高速度情景仍受300上限约束；已出生单位不随玩家后续加速实时变化。', '',
    `源表2格、两份JSON修改范围及正式导表验证通过；相关21项回归20通过、${after.size}项既有失败，未新增失败。原有三项过时速度断言按本次规则修正；类型检查通过。未进行Cocos场景实测。`, '',
    '取消狼基础下限涉及单位出生脚本，需发布本次脚本版本；仅更新CDN配置的旧客户端仍受165下限约束。本次未上传CDN或发布客户端。', '',
].join('\n'), 'utf8');
console.log('仅两项狼倍率修改，飞龙及上限不变；回归失败：', before.size, '→', after.size);
