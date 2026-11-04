'use strict';
/** 核对血参唯一配置范围、回归集合并生成实际回血说明。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
/** 当前百分比成长和允许变化的三个字段。 */
const values = [30, 60, 90, 120, 160, 200];
const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
for (const [label, directory] of [['runtime', 'assets/res/gameConfig/'], ['export', '配置表_程序/gameConfig/']]) {
    const expected = read(__dirname + '/backup/' + label + '-optionData.json');
    for (const row of Object.values(expected)) if (row.optionId === 113) {
        Object.assign(row, { effectId: 44, value: values[row.level - 1], desc: '自然回血量提升{value}%' });
    }
    assert.deepEqual(read(directory + 'optionData.json'), expected);
}
/** 同范围测试失败名称不受运行耗时影响。 */
const failures = file => new Set(fs.readFileSync(__dirname + '/' + file, 'utf8').split(/\r?\n/)
    .filter(line => line.startsWith('✖ ') && line !== '✖ failing tests:').map(line => line.replace(/ \([\d.]+ms\)$/, '')));
const before = failures('baseline-tests.log');
const after = failures('after-tests.log');
assert.deepEqual(after, before);
fs.writeFileSync(__dirname + '/血参百分比改造记录.md', [
    '# 血参百分比与回血精度调整', '',
    '血参改为自然回血量提升，沿用效果44 addHealthRegenPct；各级为30%、60%、90%、120%、160%、200%。200%为额外提升200%，即原自然回血的3倍，不按最大生命值计算。', '',
    '| 等级 | 自然回血加成 | 姜世梅每秒回血 | 霍燃燃每秒回血 |', '| --- | ---: | ---: | ---: |',
    ...values.map((value, index) => `| ${index + 1} | ${value}% | ${Math.floor(10 * (1 + value / 100))} | ${Math.floor(20 * (1 + value / 100))} |`), '',
    '上表为无其他回血加成。现有局外与局内属性层级不改：百分比依照原有层级合成，已有回血天赋、商店、星级或套装会继续影响最终值。', '',
    '取消CharacterAttributeState.get对回血的二次十点取整；角色面板heroDataSystem同样改为整数点。保留属性引擎统一整数取整，不支持小于1点的逐秒小数回血。其他属性取整方式不变。', '',
    '沿用每个战斗整秒结算，无重复帧回血，跨秒正常补算，死亡时不回血；本次未新增update或逐帧扫描。', '',
    '源表共18格（六级效果、数值、描述）变化，正式导表和两份JSON核对通过，其余词条保持原值。此前固定回血减半候选从未写回，本轮直接以原固定回血配置为基准替换。', '',
    `专项3项测试通过，面板13点显示、整数回血粒度测试通过；同范围回归27项、22通过、${after.size}项既有失败，失败集合与修改前相同。类型检查通过，未进行Cocos场景实测。`, '',
].join('\n'), 'utf8');
console.log('配置范围核对通过，回归失败集合未变化：', after.size);
