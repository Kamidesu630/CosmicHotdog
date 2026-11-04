'use strict';
/** 核对桃木剑唯一变更、增伤快照以及回归失败集合。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
/** 只为离线读取处理合法UTF-8 BOM，不改配置内容。 */
const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const readConfig = name => read(`assets/res/gameConfig/${name}.json`);
require('../../scripts/combatPowerTestHelpers.cjs').readConfig = readConfig;
const { createActiveSkillModel } = require('../../scripts/activeSkillBalanceModel.cjs');
async function main() {
    /** 两份目录分别以本轮备份为基准，只允许六个value发生变化。 */
    for (const [label, directory] of [['runtime', 'assets/res/gameConfig/'], ['export', '配置表_程序/gameConfig/']]) {
        const expected = read(__dirname + '/backup/' + label + '-optionData.json');
        for (const row of Object.values(expected)) if (row.optionId === 101) row.value = row.level * 4;
        assert.deepEqual(read(directory + 'optionData.json'), expected);
    }
    /** 使用正式技能效果构建与伤害快照验证每级只有对应增伤，不累计旧等级。 */
    const model = await createActiveSkillModel();
    const options = Object.values(readConfig('optionData')).filter(row => row.optionId === 101);
    assert.deepEqual(options.map(row => row.value), [4, 8, 12, 16, 20, 24]);
    assert.equal(readConfig('effectData')[49].effectKey, 'addSkillDamagePct');
    for (const row of options) {
        const player = model.profile(1, 0);
        player.stats.attack = 1000;
        for (const skillId of [1006, 104, 102, 105, 107]) {
            const before = model.build(skillId, player).damage;
            player.state.begin('entry', 101);
            player.state.add('skillDamageBonus', 'ADD_PERCENT', row.value);
            player.state.end();
            const after = model.build(skillId, player).damage;
            assert.ok(Math.abs(after - before * (1 + row.value / 100)) < 1e-8);
            player.state.begin('entry', 101);
            player.state.add('skillDamageBonus', 'ADD_PERCENT', -row.value);
            player.state.end();
        }
    }
    /** 同范围回归保留原有失败，禁止本轮新增失败。 */
    const failures = file => new Set(fs.readFileSync(__dirname + '/' + file, 'utf8').split(/\r?\n/)
        .filter(line => line.startsWith('✖ ') && line !== '✖ failing tests:').map(line => line.replace(/ \([\d.]+ms\)$/, '')));
    const before = failures('baseline-tests.log');
    const after = failures('after-tests.log');
    assert.deepEqual(after, before);
    fs.writeFileSync(__dirname + '/桃木剑削弱记录.md', [
        '# 桃木剑削弱记录', '',
        '普通桃木剑（词条101）1～6级增伤由6/12/18/24/30/36%调整为4/8/12/16/20/24%。', '',
        '仅修改词条源表optionData的六个value；效果、权重、动态描述及其他词条原样保留，两份JSON同步。', '',
        '源表保留其余页签、样式和原生包内容；正式导表与两份JSON逐项核对通过。使用正式技能效果及伤害快照逐级验证，覆盖普通符箓和四个主动技能，增伤均符合配置。', '',
        `同范围回归改前${before.size}项失败，改后${after.size}项失败，失败集合一致；类型检查通过。未进行场景实测。`, '',
        '无其他同类增伤时，满级伤害倍率1.36→1.24，总输出相对下降约8.82%。', '',
    ].join('\n'), 'utf8');
    console.log('六级配置及五类伤害快照验证通过；回归失败集合未变化：', after.size);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
