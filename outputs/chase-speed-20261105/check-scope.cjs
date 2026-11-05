'use strict';
/** 核对两份规则JSON仅改变三项追速倍率。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
/** 原始备份和正式配置均允许合法UTF-8 BOM。 */
const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
for (const [label, directory] of [['runtime', 'assets/res/gameConfig/'], ['export', '配置表_程序/gameConfig/']]) {
    const expected = read(__dirname + '/backup/' + label + '-gameRules.json');
    Object.assign(expected[1], { wolfPlayerSpeedMultiplier: 1.1, dragonPlayerSpeedMultiplier: 1.1, moonriseWolfPlayerSpeedMultiplier: 1.2 });
    assert.equal(expected[1].chasePlayerBaseSpeedLimitMultiplier, 2);
    assert.deepEqual(read(directory + 'gameRules.json'), expected);
}
fs.writeFileSync(__dirname + '/追速倍率调整记录.md', [
    '# 追速倍率调整记录', '', '日期：2026-11-05。', '',
    '- 常规狼：玩家当前移速×1.25→×1.10。',
    '- 飞龙：玩家当前移速×1.25→×1.10。',
    '- 月升追加狼：玩家当前移速×1.35→×1.20。', '',
    '常规狼及飞龙的自身速度下限和玩家基础移速2倍上限保持不变；出生时锁速，已出生单位不会随玩家移速实时变化。月升狼继续独立计算，不叠加常规倍率或常规上限。', '',
    '示例：玩家当前移速200、基础移速150时，常规狼与飞龙约220，月升狼240。玩家当前移速150时，常规狼165、飞龙因基础下限仍为175、月升狼180。', '',
    '游戏基础参数源表gameRules第1行仅修改3格，原生其余包内容保留；两份JSON及正式导表逐项核对通过。移动追速说明和地图说明同步当前值。', '',
    '动态配置初始化、重载后实际出生、基础下限、上限、月升独立倍率、旧单位锁速和非法参数验证通过（2项测试）；类型检查通过。未进行Cocos场景实测。', '',
    '本次未上传CDN。远端版本需发布gameRules.json，已接入客户端完整重启加载新配置后生效。', '',
].join('\n'), 'utf8');
console.log('仅三项追速倍率改变，其余游戏规则保持原值。');
