'use strict';
/** 汇总当前运行配置中的全部玩家和怪物技能冷却，不修改配置。 */
const fs = require('node:fs');
/** 统一读取当前正式表，保留对合法UTF-8 BOM的支持。 */
const read = name => JSON.parse(fs.readFileSync(`assets/res/gameConfig/${name}.json`, 'utf8').replace(/^\uFEFF/, ''));
const groups = { weapons: [], advanced: [], hero: [], unused: [], enemy: [] };
for (const [index, enemy] of [['skillData', false], ['enemySkillData', true]]) {
    for (const [id, binding] of Object.entries(read(index))) {
        const rows = Object.values(read(binding.table)).filter(row => row.skillId === Number(id)).sort((left, right) => left.level - right.level);
        const record = { id: Number(id), table: binding.table, name: rows[0].name,
            levels: rows.map(row => ({ level: row.level, cooldown: row.cooldown === undefined ? null : row.cooldown,
                desc: row.desc })) };
        if (enemy) groups.enemy.push(record);
        else if (Number(id) === 1004 || Number(id) === 10004 || Number(id) === 101 || Number(id) === 106) groups.unused.push(record);
        else if (Number(id) >= 10000) groups.advanced.push(record);
        else if (Number(id) >= 1000) groups.weapons.push(record);
        else groups.hero.push(record);
    }
}
fs.writeFileSync(__dirname + '/result.json', JSON.stringify(groups, null, 2) + '\n', 'utf8');
for (const [group, rows] of Object.entries(groups)) {
    console.log(group);
    for (const row of rows) console.log(row.id, row.name, JSON.stringify(row.levels.map(level => level.cooldown)));
}
/** 明确零冷却、被动及持续技能的语义，避免表值被误读为实际施放频率。 */
const notes = {
    103: '被动：每击杀20个敌人触发增益，没有固定冷却',
    108: '自动寻宝定位周期，不属于攻击技能',
    10001: '持续发射，无轮间冷却；波次间隔0.25秒',
    10005: '表内冷却3秒，但飞剑永久持续，不是每3秒重新召唤',
    10008: '永久护盾，消耗后进入补充循环；不是每13秒自动伤害',
    10009: '需要结合飞镜回收等待，不能只按冷却推算频率',
    1004: '已明确废弃，不作为平衡比较对象',
    10004: '穿风刺的进化配置，仅列出表值',
    101: '当前两名角色未携带',
    106: '当前两名角色未携带；武器施放后按概率触发，无固定冷却',
};
/** 分级冷却数组保留原表语义，重复值合并为等级范围。 */
const display = cooldown => cooldown === null ? '无固定冷却' : (Array.isArray(cooldown) ? cooldown.join(' / ') : String(cooldown));
const lines = ['# 当前所有技能基础冷却清单', '', '核对日期：2026-11-04。只读assets/res/gameConfig当前运行配置，单位为秒，未计算天赋、星级额外属性、局内词条及临时加速效果。', '',
    '主动技能从施放时开始冷却。自动武器的完整循环还可能包括持续时间、多波发射或同靶回收等待；表内冷却不是两次命中之间的间隔。', '',
    '怪物技能另受AI出招选择、施法完成、起手限制和全局技能间隔约束，不代表怪物严格按该周期出招。0表示该技能没有额外固定冷却，不表示无限制每帧施放。', ''];
for (const [group, title] of [['weapons', '普通武器（1～5级）'], ['hero', '当前角色主动与被动（1～6级）'],
    ['advanced', '进化武器'], ['unused', '未携带与废弃技能'], ['enemy', '怪物技能']]) {
    lines.push('## ' + title, '', '| 编号 | 技能 | 等级 | 基础冷却 | 说明 |', '| --- | --- | --- | --- | --- |');
    for (const row of groups[group]) {
        const same = row.levels.every(level => display(level.cooldown) === display(row.levels[0].cooldown));
        const levels = row.levels.length === 1 ? String(row.levels[0].level) : `${row.levels[0].level}～${row.levels.at(-1).level}`;
        lines.push(`| ${row.id} | ${row.name} | ${levels} | ${same ? display(row.levels[0].cooldown) : row.levels.map(level => `${level.level}级：${display(level.cooldown)}`).join('；')} | ${Object.hasOwn(notes, row.id) && !group.includes('enemy') ? notes[row.id] : ''} |`);
    }
    lines.push('');
}
lines.push('## 当前角色对应关系', '',
    '- 姜世梅：灵符爆发8秒、惊涛骇浪30秒；被动杀戮加速无固定冷却，实际收益取决于击杀频率。',
    '- 霍燃燃：金光咒10/8/8/8/8/8秒、狐爷冲击16/16/16/16/12/12秒；寻龙诀定位周期7/7/7/5/5/5秒。', '',
    '全部仅列当前基础配置；其中惊涛骇浪30秒已包含最近调整。未修改任何技能配置。', '');
fs.writeFileSync(__dirname + '/所有技能冷却时间.md', lines.join('\n') + '\n', 'utf8');
