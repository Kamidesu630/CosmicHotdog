'use strict';
/** 核对三种普通武器只改冷却，正式运行时读取与原始配置一致。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
/** 离线工具显式处理合法UTF-8 BOM，不修改文件内容。 */
const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const readConfig = name => read(`assets/res/gameConfig/${name}.json`);
require('../../scripts/combatPowerTestHelpers.cjs').readConfig = readConfig;
const { createActiveSkillModel } = require('../../scripts/activeSkillBalanceModel.cjs');
async function main() {
    const model = await createActiveSkillModel();
    for (const [name, skillId, cooldown] of [['orbitSword', 1005, 5], ['fireBow', 1007, 3.5], ['rocketStorm', 1001, 4.5]]) {
        /** 两目录分别按备份核对，禁止误改进化、伤害、范围和持续等属性。 */
        for (const [label, directory] of [['runtime', 'assets/res/gameConfig/'], ['export', '配置表_程序/gameConfig/']]) {
            const expected = read(__dirname + '/backup/' + label + '-' + name + '.json');
            for (const row of Object.values(expected)) if (row.skillId === skillId) row.cooldown = [cooldown];
            assert.deepEqual(read(directory + name + '.json'), expected);
        }
        for (let level = 1; level <= 5; level++) assert.deepEqual(model.runtime.getSkillRuntimeConfig(skillId, level).cooldownByLevel, [cooldown]);
    }
    /** 回归失败集合排除耗时和重复汇总。 */
    const failures = file => new Set(fs.readFileSync(__dirname + '/' + file, 'utf8').split(/\r?\n/)
        .filter(line => line.startsWith('✖ ') && line !== '✖ failing tests:').map(line => line.replace(/ \([\d.]+ms\)$/, '')));
    const before = failures('baseline-tests.log');
    const after = failures('after-tests.log');
    assert.deepEqual(after, before);
    fs.writeFileSync(__dirname + '/普通武器冷却调整.md', [
        '# 普通武器冷却调整', '',
        '| 技能 | 修改前各级冷却 | 修改后各级冷却 |', '| --- | ---: | ---: |',
        '| 普通辟邪剑 | 3秒 | 5秒 |', '| 普通火弓 | 2.5秒 | 3.5秒 |', '| 普通咒灵力 | 3秒 | 4.5秒 |', '',
        '均覆盖普通技能1～5级；进化技能完全保留，伤害、数量、范围、持续时间、射速等其他字段原样保留。', '',
        '源表三张合计15格改动。原生格式及其他页签保留，正式导表结果核对通过；两份JSON和SkillRuntimeData逐级读取符合目标。', '',
        `辟邪剑2项专项测试及类型检查通过；同范围回归失败集合与修改前一致，共${after.size}项既有失败。未进行Cocos场景实测。`, '',
        '所有技能冷却时间清单已刷新。此前伤害验算文档属于对应日期配置快照，本轮延长冷却后需按新周期重新计算，不能继续套用旧DPS。', '',
    ].join('\n'), 'utf8');
    console.log('15级正式运行时冷却与改动范围验证通过，回归无新增失败：', after.size);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
