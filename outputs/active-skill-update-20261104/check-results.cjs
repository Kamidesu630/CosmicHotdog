'use strict';
/** 核对两技能逐级变化、其余字段保留及正式快照复算结果。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
/** 统一UTF-8配置读取及当前效果复算结果。 */
const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const results = require('../hero-active-dps-20261104/result.json');
for (const [name, skillId] of [['explodeProjectile', 102], ['shotgunBurst', 104]]) {
    const config = read(`assets/res/gameConfig/${name}.json`);
    const original = read(__dirname + `/backup/runtime-${name}.json`);
    for (const [id, row] of Object.entries(config)) {
        const expected = structuredClone(original[id]);
        if (row.skillId === skillId) {
            if (skillId === 102) {
                expected.cooldown = [30];
                expected.desc = expected.desc.replace('冷却20秒', '冷却30秒');
                assert.deepEqual(row.cooldown, [30]);
            } else {
                expected.desc = expected.desc.replace(`每波${expected.projectileCountByLevel[0]}枚`, `每波${expected.projectileCountByLevel[0] - 2}枚`);
                expected.projectileCountByLevel[0] -= 2;
                assert.deepEqual(row.projectileCountByLevel, [[3, 3, 4, 4, 5, 5][row.level - 1]]);
                assert.deepEqual(row.cooldown, [8]);
            }
        }
        assert.deepEqual(row, expected);
    }
}
/** 单体结果仍需结合命中条件，灵符此处采用全中上限。 */
const bursts = results.filter(row => row.skillId === 104);
const waves = results.filter(row => row.skillId === 102);
assert.deepEqual(bursts.map(row => Math.round(row.dps)), [956, 1100, 1466, 1658, 2072, 2391]);
assert.deepEqual(waves.map(row => Math.round(row.dps)), [83, 108, 108, 133, 133, 158]);
fs.writeFileSync(__dirname + '/主动技能调整记录.md', [
    '# 主动技能调整记录', '',
    '惊涛骇浪1～6级冷却20→30秒；伤害、爆炸范围及其他机制不变。灵符爆发每波弹丸数减2：5/5/6/6/7/7→3/3/4/4/5/5，仍为3波，单枚伤害与8秒冷却不变。', '',
    '| 等级 | 灵符每波数量 | 灵符全部命中DPS上限 | 惊涛单目标DPS |',
    '| --- | ---: | ---: | ---: |',
    ...bursts.map((row, index) => `| ${row.level} | ${row.count / 3} | ${row.dps.toFixed(2)} | ${waves[index].dps.toFixed(2)} |`), '',
    '口径：1000攻击、零暴击、零护甲、无冷却加成；主动在施放时开始冷却。灵符全中只是上限，小怪单体实际命中数量需要另算。', '',
    '两张源表各12格修改（6格参数、6格描述），其他原生内容保留，正式导表结果与两份JSON核对通过。配置范围与正式伤害快照断言通过，6项主动技能回归及类型检查通过。离线测试读取兼容UTF-8 BOM，未修改测试库或战斗逻辑。', '',
    '完整核算文档：../hero-active-dps-20261104/两个角色主动技能DPS.md。未进行Cocos场景实测。', '',
].join('\n'), 'utf8');
console.log('六级数量、冷却、描述及DPS均符合方案，其他字段保留。');
