'use strict';
/** 本轮候选配置只读取备份，不重复缩减已调整的数值。 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
/** 固定输入与候选输出路径。 */
const directory = __dirname;
const original = JSON.parse(fs.readFileSync(path.join(directory, 'backup/runtime-talentData.json'), 'utf8'));
const candidate = structuredClone(original);
/** 仅攻击保留四成、两类固定附伤保留三成。 */
const rates = { attack: 0.4, monsterDamageBonus: 0.3, bossDamageBonus: 0.3 };
const changes = [];
for (const row of Object.values(candidate)) {
    if (Object.hasOwn(rates, row.talentType)) {
        /** 本级调整前与调整后新增量，继续保持整数属性。 */
        const before = row.value;
        row.value = Math.round(before * rates[row.talentType]);
        changes.push({ level: row.level, type: row.talentType, before, after: row.value });
    }
}
assert.equal(changes.length, 30);
fs.writeFileSync(path.join(directory, 'candidate.json'), JSON.stringify(candidate, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(directory, 'changes.json'), JSON.stringify(changes, null, 2) + '\n', 'utf8');
/** 复用前次审计脚本，只在离线读取边界注入候选，不修改运行表。 */
const source = fs.readFileSync(path.join(directory, '../damage-audit-20261103/audit.cjs'), 'utf8');
const injected = source.replace("function table(name) {", "function table(name) {\n    if (name === 'talentData') return require('./candidate.json');")
    .replace('attributes.attack, 790)', 'attributes.attack, 520)')
    .replace('function number(row, key) {', "profiles.push({ name: '天赋100与六件最高品质', talent: 100, grade: 5, enhance: 25, types: ['weapon', 'head', 'clothing', 'legs', 'necklace', 'amulet'] });\nfunction number(row, key) {")
    .replace('rows.length, 11200)', 'rows.length, 12800)');
assert.notEqual(injected, source);
fs.writeFileSync(path.join(directory, 'candidate-audit.cjs'), injected, 'utf8');
console.log('候选调整完成：', changes.length, '级；首级攻击', candidate[1].value);
