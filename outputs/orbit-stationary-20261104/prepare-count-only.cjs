'use strict';
/** 只在离线核算中冻结一级参数，比较单独增加刀数的成长。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
/** 已验证的正式方法重放脚本及其配置读取入口。 */
const source = fs.readFileSync(__dirname + '/audit.cjs', 'utf8');
const original = "const rowAt = (name, id, level) => Object.values(table(name)).find(row => row.skillId === id && row.level === level);";
const replacement = `const rowAt = (name, id, level) => {
    /** 当前级数保留刀数，其他战斗参数采用一级配置。 */
    const rows = Object.values(table(name));
    const current = rows.find(row => row.skillId === id && row.level === level);
    const first = rows.find(row => row.skillId === id && row.level === 1);
    return { ...first, level, swordCountByLevel: current.swordCountByLevel };
};`;
assert.ok(source.includes(original));
/** 假设结果使用独立文件，不覆盖原始核验结果或游戏配置。 */
const candidate = source.replace(original, replacement).replace("'/orbit.json'", "'/count-only.json'");
fs.writeFileSync(__dirname + '/count-only.cjs', candidate, 'utf8');
