'use strict';
/** 正式源码读取、路径解析和断言工具 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const ts = require('typescript');
/** 项目目录与正式配置读取入口 */
const root = path.resolve(__dirname, '../..');
const read = name => JSON.parse(fs.readFileSync(path.join(root, 'assets/res/gameConfig', name + '.json'), 'utf8').replace(/^\uFEFF/, ''));
/** 普通词条和技能总索引 */
const options = Object.values(read('optionData'));
const skills = read('skillData');
/** 使用实际技能配置构造描述构建器的应用依赖 */
const app = { combatData: { isEndlessMode: false }, skillRuntimeData: { getSkillRuntimeConfig(skillId, level = 1) {
    /** 当前技能等级的完整配置 */
    const row = Object.values(read(skills[skillId].table)).find(row => row.skillId === skillId && row.level === level);
    assert.ok(row);
    return { ...row, damageByLevel: row.damage, cooldownByLevel: row.cooldown };
} } };
/** 正式玩家可见描述构建器 */
const compiled = ts.transpileModule(fs.readFileSync(path.join(root,
    'assets/script/game/battle/ui/EntrySelect/entrySelectDescBuilder.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const container = { exports: {} };
new Function('require', 'exports', 'module', compiled)(name => {
    if (name === '../../../../app') return { default: app };
    if (name === '../../../../cfg/skillRuntimeData') return { readSkillRuntimeString: (config, field) => config[field] };
    throw new Error(`未声明的描述依赖: ${name}`);
}, container.exports, container);
/** 五处明确要求的玩家可见描述 */
const expected = [
    [1008, 2, '替身符补充间隔缩短20%'],
    [1008, 4, '替身符补充间隔缩短20%'],
    [1003, 2, '红煞基础攻击间隔缩短20%'],
    [1002, 3, '闪电伤害提升50%'],
    [1002, 4, '闪电攻击间隔缩短50%'],
];
/** 当前验证的词条和等级 */
for (const [id, level, description] of expected) {
    /** 当前真实候选词条及最终描述 */
    const row = options.find(row => row.optionId === id && row.level === level);
    const text = container.exports.EntrySelectDescBuilder.buildWeaponDescription({
        weaponEntryLevelRuntime: { ...row, entryId: id, isAdvance: false },
    }).replace(/<[^>]+>/g, '');
    assert.equal(text, description);
    console.log(`${row.name} ${level}级：${text}`);
}
/** 验证升级后的真实间隔和伤害，包含后续等级继承 */
assert.deepEqual([1, 2, 3, 4, 5].map(level => app.skillRuntimeData.getSkillRuntimeConfig(1008, level).cooldown[0]), [15, 12, 12, 9.6, 9.6]);
assert.deepEqual([1, 2, 3, 4, 5].map(level => app.skillRuntimeData.getSkillRuntimeConfig(1003, level).cooldown[0]), [6, 4.8, 4.8, 4, 4]);
assert.deepEqual([1, 2, 3, 4, 5].map(level => app.skillRuntimeData.getSkillRuntimeConfig(1002, level).cooldown[0]), [2, 2, 2, 1, 1]);
assert.deepEqual([1, 2, 3, 4, 5].map(level => app.skillRuntimeData.getSkillRuntimeConfig(1002, level).damage[0]), [138, 138, 207, 207, 248.69]);
console.log('五处描述及后续等级的实际数值验证通过。');
