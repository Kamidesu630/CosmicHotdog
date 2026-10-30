/** 将数值预算、调整前后结果和验证边界整理为可复查文档。 */
const fs = require('node:fs');
/** 当前配置与本轮改动前配置。 */
const read = (table, before = false) => JSON.parse(fs.readFileSync(
    `${before ? 'outputs/rune-balance-20261030/before/assets/res/gameConfig' : 'assets/res/gameConfig'}/${table}.json`, 'utf8'));
const row = (table, level, before = false) => Object.values(read(table, before))
    .find(value => value.skillId < 10000 && value.level === level);
/** 仅用于可比情景的攻击系数每秒值，不代表实战伤害统计。 */
function output(table, level, before = false) {
    /** 当前级别完整机制参数。 */
    const config = row(table, level, before);
    if (table === 'runeStrike') return config.damage[0] * config.projectileCount * config.waveCountByLevel[0]
        / (config.cooldown[0] + (config.waveCountByLevel[0] - 1) * config.waveInterval);
    if (table === 'boomerang') return config.damage[0] * config.projectileCountByLevel[0] * 2 / config.cooldown[0];
    if (table === 'rocketStorm') return config.damage[0] * config.projectileCount * config.waveCountByLevel[0]
        / (config.cooldown[0] + (config.waveCountByLevel[0] - 1) * config.waveInterval);
    if (table === 'chainLightning') {
        /** 连锁的每一个目标相加，而非将多目标伤害当成单目标伤害。 */
        const count = config.jumpCountByLevel[0];
        const sum = Array.from({ length: count }, (_, index) => config.damage[0] * Math.pow(1 - config.damageDecayByLevel[0], index))
            .reduce((total, value) => total + value, 0);
        return sum / (config.cooldown[0] + (count - 1) * config.jumpInterval);
    }
    if (table === 'fireBow') return (config.damage[0] + config.dotDamageByLevel[0] * Math.round(config.dotDuration[0] / config.dotTickInterval))
        * config.projectileCount * config.waveCountByLevel[0]
        / (config.cooldown[0] + (config.waveCountByLevel[0] - 1) * config.waveInterval);
    if (table === 'shotgunPierce') return config.damage[0] * config.projectileCountByLevel[0] * config.projectileCountPerWave
        / (config.cooldown[0] + (config.projectileCountByLevel[0] - 1) * config.waveInterval)
        + config.burnDamageByLevel[0] / config.burnTickInterval;
    throw new Error(`未定义验算情景：${table}`);
}
/** 表格显示名与本轮调整技能。 */
const names = { runeStrike: '符箓', rocketStorm: '咒灵力', chainLightning: '五雷法', fireBow: '火弓',
    boomerang: '八卦飞镜', shotgunPierce: '炎炎焰' };
const tables = Object.keys(names);
/** 调整前后五个等级的独立核算结果。 */
const audit = Object.fromEntries(tables.map(table => [table, Array.from({ length: 5 }, (_, index) => ({
    level: index + 1, before: output(table, index + 1, true), after: output(table, index + 1),
}))]));
/** 全部数值采用百分比攻击系数，保持说明与配置一致。 */
let text = '# 数值验算3：以符箓为基准的普通武器伤害平衡\n\n'
    + '日期：2026-10-30。适用于普通武器1～5级。保留符箓、其他普通武器、主动技能和进化武器原参数；本轮只下调五个收益偏高的普通武器。\n\n'
    + '伤害基础统一为攻击力×伤害系数，沿用原有暴击、增伤和目标减伤。以下系数均为攻击力百分比。频率、数量、范围、持续时间及命中逻辑未改动。\n\n'
    + '## 基准与预算\n\n'
    + '符箓一级每弹85%，连续3波，冷却2.5秒；波次之间等待两次0.1秒，因此主弹理论持续输出为255%÷2.7≈94.44%攻击力/秒。其余等级同样计入波次等待。四、五级散射另算，不把散射必然命中当前目标作为主弹基准。\n\n'
    + '穿透、爆炸、连锁和驻留火圈能同时覆盖多个敌人，单击伤害不与符箓强行拉平；先约束单目标满命中或整链预算，再保留各技能的覆盖优势。\n\n'
    + '## 五级伤害系数调整\n\n| 技能 | 调整前1～5级 | 调整后1～5级 | 附加调整 |\n|---|---|---|---|\n';
for (const table of tables.filter(table => table !== 'runeStrike')) {
    /** 两版直接伤害序列及独立持续伤害的说明。 */
    const old = Array.from({ length: 5 }, (_, index) => row(table, index + 1, true).damage[0]).join(' / ');
    const current = Array.from({ length: 5 }, (_, index) => row(table, index + 1).damage[0]).join(' / ');
    const note = table === 'chainLightning' ? '全等级末目标约为首目标20%；二级改为提升首击伤害20%'
        : table === 'fireBow' ? '火圈每跳35 / 35 / 42 / 42 / 50 → 8 / 8 / 10 / 10 / 12'
        : table === 'shotgunPierce' ? '五级点燃每秒20% → 10%'
        : table === 'boomerang' ? '保留去程与回程各一次命中' : '保留二级从3枚增加到6枚的成长';
    text += `| ${names[table]} | ${old} | ${current} | ${note} |\n`;
}
text += '\n## 理论输出对照\n\n下表单位为%攻击力/秒，格式为“调整前 → 调整后”，不计暴击、增伤、护甲及弹丸飞行延迟。\n\n'
    + '| 情景 | 一级 | 二级 | 三级 | 四级 | 五级 |\n|---|---|---|---|---|---|\n';
for (const table of tables) text += `| ${names[table]} | ${audit[table].map(value => `${value.before.toFixed(2)} → ${value.after.toFixed(2)}`).join(' | ')} |\n`;
text += '\n- 符箓：全部主弹命中单目标，四、五级散射不计入此行。\n'
    + '- 咒灵力：所有爆炸重叠命中同一目标；这是单目标上界。\n'
    + '- 八卦飞镜：所有飞镜去程、回程均命中同一目标；分母只用冷却，不计可能的额外调度等待。\n'
    + '- 五雷法：对不同目标的整链伤害总和，不能视作首个目标的秒伤。分母计入连锁间隔。\n'
    + '- 火弓：每箭命中，目标持续留在全部火圈内；每圈创建时立即命中，1.6秒共8次，2秒共10次。火圈独立叠加。\n'
    + '- 炎炎焰：每波3弹全部重叠命中同一大体型目标，点燃按同源刷新后的持续每秒跳伤计入。四、五级上界允许达到符箓含散射预算的115%，实际远距离通常只有中间弹命中。\n\n'
    + '## 五雷法衰减与升级\n\n沿用现有逐跳乘算，不增加运行时代码。五目标每跳衰减约33.1259695%，六目标每跳衰减约27.5220336%，让白板完整连锁的末目标保留约20%。不采用每跳直接衰减80%的写法。一级首击120%、末击约24%；五级首击173%、末击约34.6%。额外目标数词条若增加跳数，仍按原机制继续衰减。\n\n'
    + '二级原本降低衰减，改为首击伤害120%→144%；三级增加目标数，四级降低冷却，五级提高伤害。源词条描述同步读取真实系数。\n\n'
    + '## 验证与范围\n\n已逐单元格核对六份Excel源表，保留全部无关页签、内容和原始格式，仅加宽五雷法的逐级衰减列以完整显示小数；通过项目正式导表器核对全部修改字段，运行配置与导表目录同步。新增预算测试覆盖五个等级、正式连锁伤害方法及正常帧/长帧的火圈结算。\n\n'
    + '以上是统一情景下的数值预算，不是实战击杀效率或通关表现。尚需在同关卡、同角色白板下比较杂兵清理、精英击杀与首领输出；本轮不声称已经完成实战平衡。\n';
fs.writeFileSync('docs/技能伤害平衡_符箓基准.md', text, 'utf8');
fs.writeFileSync('outputs/rune-balance-20261030/audit.json', JSON.stringify(audit, null, 2), 'utf8');
console.log('五级数值对照与预算说明已生成');
