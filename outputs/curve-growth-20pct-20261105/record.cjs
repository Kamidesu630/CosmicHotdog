'use strict';
/** 文件读写、路径和结果断言。 */
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
/** 当前输出、修改前快照与当前正式地图。 */
const out = __dirname;
const before = JSON.parse(fs.readFileSync(path.join(out, 'backup/runtime-mapData.json'), 'utf8'));
const after = JSON.parse(fs.readFileSync('assets/res/gameConfig/mapData.json', 'utf8'));
const fields = ['normalAttributeMultiplier', 'eliteAttributeMultiplier', 'bossAttributeMultiplier'];
/** 实施口径与关键关卡前后对比。 */
const lines = ['# 关卡递增曲线放大20%实施记录', '', '日期：2026-11-05。', '',
    '第1关保持基准，第2—200关普通怪、精英和Boss的生命、攻击、护甲相邻关增幅乘1.2。原增幅5%变为6%，然后逐关复利累积；零增幅仍为零。', '',
    '计算：新本关未舍入倍率＝新上一关未舍入倍率×[1＋（旧本关倍率÷旧上一关倍率−1）×1.2]。最终写表保留四位小数。', '',
    '本次仅改动地图表597个既有属性数组单元格中的前三项；第1关、教程、移速、经验、半场强化、波次、数量、时长、技能和装备获取保持原值。原精英早期双倍生命与过渡形状纳入旧配置，不再额外叠加一次。', '',
    'Excel使用表格工具编辑后仅合入目标单元格；其他单元格、工作表、样式、公式和原生部件保留。两份JSON分别基于各自原数据同步，避免覆盖教程和无关字段差异。', '',
    '| 关卡 | 类别 | 新生命倍率 | 相较旧生命 | 新攻击倍率 | 相较旧攻击 | 新护甲倍率 | 相较旧护甲 |',
    '|---:|---|---:|---:|---:|---:|---:|---:|'];
for (const id of [1, 20, 40, 100, 200]) for (const [index, field] of fields.entries()) {
    /** 当前关卡前三项前后差异。 */
    const oldValues = before[id][field], newValues = after[id][field];
    lines.push(`| ${id} | ${['普通怪', '精英', 'Boss'][index]} | ${newValues[0]} | ${(newValues[0] / oldValues[0]).toFixed(4)}倍 | ${newValues[1]} | ${(newValues[1] / oldValues[1]).toFixed(4)}倍 | ${newValues[2]} | ${(newValues[2] / oldValues[2]).toFixed(4)}倍 |`);
}
lines.push('', '已通过597个单元格原生保留、正式导表全对象一致性、两份JSON修改范围、全部199组相邻关增幅及200关正式解析检查。引擎实战未复验。', '',
    '当前全部关卡环比见outputs/level-audit-20261104/关卡数值模型验算.md；修改前报告、原表和JSON位于backup。', '');
fs.writeFileSync(path.join(out, '实施记录.md'), lines.join('\n'), 'utf8');
for (const file of ['配置表_程序/gameConfig/mapData.json', 'assets/res/gameConfig/mapData.json', '配置表_程序/地图关卡表.md', 'outputs/level-audit-20261104/audit.cjs', 'outputs/level-audit-20261104/关卡数值模型验算.md', path.join(out, '实施记录.md')]) assert(!fs.readFileSync(file, 'utf8').includes('\uFFFD'), file);
console.log('实施记录已生成，修改文件UTF-8复检通过。');
