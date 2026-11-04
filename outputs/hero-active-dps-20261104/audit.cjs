'use strict';
/** 用正式技能效果和伤害快照核算两名角色的主动技能。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
/** 当前配置允许UTF-8 BOM；只替换离线工具的读取边界，不改业务文件。 */
const readConfig = name => JSON.parse(fs.readFileSync(`assets/res/gameConfig/${name}.json`, 'utf8').replace(/^\uFEFF/, ''));
require('../../scripts/combatPowerTestHelpers.cjs').readConfig = readConfig;
const { createActiveSkillModel } = require('../../scripts/activeSkillBalanceModel.cjs');
async function main() {
    /** 正式效果模型、角色配置及四个伤害主动技能。 */
    const model = await createActiveSkillModel();
    const heroes = readConfig('heroData');
    const bindings = [[1, 104, 'shotgunBurst'], [1, 102, 'explodeProjectile'], [2, 105, 'goldenShield'], [2, 107, 'foxRush']];
    const results = [];
    for (const [heroId, skillId, table] of bindings) {
        for (const row of Object.values(readConfig(table))) {
            /** 统一1000攻击、零暴击与零额外增伤，便于和普通武器比较。 */
            const player = model.profile(heroId, 0);
            player.stats.attack = 1000;
            player.stats._baseCritRate = 0;
            const result = model.build(skillId, player, row.level);
            const count = skillId === 104 ? row.projectileCountByLevel[0] * row.waveCountByLevel[0] : 1;
            const cooldown = row.cooldown[0];
            assert.equal(result.effect.skillDamageSnapshot.attack, 1000);
            const damagePerCast = result.damage * count;
            /** 初始裸装角色的实际攻击与基础暴击，排除模型默认武器的40攻击。 */
            const native = model.profile(heroId, 0);
            native.stats.attack = heroes[heroId].baseAttack;
            const nativeResult = model.build(skillId, native, row.level);
            const criticalRate = nativeResult.effect.skillDamageSnapshot.critRate;
            const criticalDamage = nativeResult.effect.skillDamageSnapshot.critDamage;
            const nativeExpected = nativeResult.damage * count / cooldown * (1 + criticalRate / 100 * criticalDamage / 100);
            results.push({ heroId, hero: heroes[heroId].name, skillId, name: row.name, level: row.level,
                damagePercent: result.effect.value, count, damagePerHit: result.damage,
                damagePerCast, cooldown, dps: damagePerCast / cooldown,
                nativeAttack: native.stats.attack, nativeCritRate: criticalRate, nativeExpectedDps: nativeExpected });
        }
    }
    fs.writeFileSync(__dirname + '/result.json', JSON.stringify(results, null, 2) + '\n', 'utf8');
    /** 四个主动均有六档，其他角色技能为被动，不混入直接伤害DPS。 */
    assert.equal(results.length, 24);
    const at = (id, level) => results.find(row => row.skillId === id && row.level === level);
    const fixed = value => value.toFixed(2);
    const summary = [
        ['姜世梅：灵符爆发，每波命中1枚示例', level => at(104, level).damagePerHit * 3 / at(104, level).cooldown],
        ['姜世梅：灵符爆发，全符箓命中上限', level => at(104, level).dps],
        ['姜世梅：惊涛骇浪，单目标命中一次', level => at(102, level).dps],
        ['霍燃燃：金光咒，单目标命中一次', level => at(105, level).dps],
        ['霍燃燃：狐爷冲击，单目标命中一次', level => at(107, level).dps],
        ['霍燃燃：狐爷冲击，每段都命中同靶上限', level => at(107, level).dps
            * (Object.values(readConfig('foxRush')).find(row => row.level === level).bounceCount + 1)],
    ];
    fs.writeFileSync(__dirname + '/两个角色主动技能DPS.md', [
        '# 两个角色主动技能DPS核算', '', '核算日期：2026-11-04。只读当前运行配置与正式技能效果，不修改业务数值或代码。', '',
        '## 统一口径', '',
        '- 两名角色均按1000攻击、零暴击、零额外增伤、零冷却加成，目标零护甲且生命足够结算。',
        '- 主动技能在施放时启动冷却，长期周期DPS＝每轮有效伤害÷冷却，不额外叠加释放时间。忽略瞄准等待、资源加载及首发弹丸到达延迟。',
        '- 姜世梅主动为灵符爆发（104）、惊涛骇浪（102）；霍燃燃主动为金光咒（105）、狐爷冲击（107）。杀戮加速（103）、寻龙诀（108）属于被动，不算作直接伤害主动。',
        '- 每波命中1枚为灵符的明确情景示例，不是实测命中率；全符箓命中为覆盖足够大或足够近目标的理论上限。', '',
        '| 技能与命中情景 | 1级 | 2级 | 3级 | 4级 | 5级 | 6级 |',
        '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
        ...summary.map(([name, calculate]) => `| ${name} | ${Array.from({ length: 6 }, (_, index) => fixed(calculate(index + 1))).join(' | ')} |`), '',
        '## 单次伤害及周期', '',
        '| 技能 | 1级每轮伤害 | 6级每轮伤害 | 冷却变化 |',
        '| --- | ---: | ---: | --- |',
        ...[[104, '8秒，各级相同'], [102, '20秒，各级相同'], [105, '1级10秒，2～6级8秒'], [107, '1～4级16秒，5～6级12秒']]
            .map(([id, cooldown]) => `| ${at(id, 1).name} | ${fixed(at(id, 1).damagePerCast)} | ${fixed(at(id, 6).damagePerCast)} | ${cooldown} |`), '',
        '灵符单轮伤害按所有符箓命中计算：一级3波×5枚×850＝12750，六级3波×7枚×1275＝26775。其他三项均按单目标一次命中，狐爷多次反弹命中另计。', '',
        '## 初始裸装角色，包含原生暴击期望', '',
        '姜世梅基础攻击300，霍燃燃360；不带装备、星级、天赋和词条，未加入初始武器攻击。两者基础暴击率20%、额外暴击伤害50%，但按当前正式技能继承规则，四个主动中只有灵符爆发继承该暴击收益。', '',
        '| 角色技能 | 1级DPS | 6级DPS | 条件 |', '| --- | ---: | ---: | --- |',
        ...[104, 102, 105, 107].map(id => `| ${at(id, 1).hero}·${at(id, 1).name} | ${fixed(at(id, 1).nativeExpectedDps)} | ${fixed(at(id, 6).nativeExpectedDps)} | ${id === 104 ? '所有符箓命中，含20%暴击期望' : '单目标命中一次，不暴击'} |`), '',
        '## 机制解读', '',
        '1. 灵符爆发：扇形发射且弹道带通道及随机偏移，小怪不应默认吃满15～21枚。对单体每轮命中H枚时，DPS＝单枚伤害×H÷8；穿过或命中多个敌人时另算实际总伤害。',
        '2. 惊涛骇浪：单次范围爆炸，范围收益不增加同一目标的命中次数；单体DPS不高，但三级、五级扩大覆盖，群伤需要按实际命中人数评估。',
        '3. 金光咒：伤害半径150，另有1.5秒无敌和实际总伤害转永久护盾。转盾比例依次50%、50%、50%、65%、65%、75%；盾按实际扣血合计，不能按过量伤害计。无敌和护盾收益未算作DPS。',
        '4. 狐爷冲击：贯穿并在可视边缘反弹，反弹后清除上一段命中去重记录。反弹次数依次1、3、3、5、5、5；同靶可再次命中，但次数取决于路径。每段都命中上限为单次DPS×（反弹次数＋1），不代表稳定命中。',
        '5. 姜世梅杀戮加速被动会按击杀频率提高主动冷却推进速度，本表未计该收益，不能将无击杀条件下DPS直接当作清群实战值。', '',
        '## 验证与边界', '',
        '通过正式SkillRuntimeData、技能效果构建和伤害快照计算读取当前1～6级数据；统一攻击及暴击隔离断言通过。当前配置存在UTF-8 BOM，离线读取边界明确处理BOM，未修改配置文件。未进行Cocos场景实测，也未模拟移动、死亡、实际反弹轨迹及敌群分布。', '',
    ].join('\n'), 'utf8');
    console.table(results.map(({ hero, name, level, damagePerCast, cooldown, dps, nativeCritRate, nativeExpectedDps }) =>
        ({ hero, name, level, damagePerCast, cooldown, dps, nativeCritRate, nativeExpectedDps })));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
