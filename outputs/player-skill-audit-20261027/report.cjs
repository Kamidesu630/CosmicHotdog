'use strict';
/** 将完整验算结果写成逐技能可阅读报告，不修改业务数据。 */
module.exports = function(report) {
    /** 文件输出与格式化工具。 */
    const fs = require('node:fs');
    const path = require('node:path');
    const number = value => value === null || value === undefined ? '—' : Number(value.toFixed(2)).toString();
    const lines = ['# 全部玩家技能数值验算', '', `配置快照：${report.generatedAt}。随机种子：${report.seed}。`, '',
        `覆盖${report.skillCount}项技能、${report.levelCount}条实际等级配置，连同旧数组兼容档位共${report.evaluatedLevelCount}个等级样本、${report.scenarioCount}种角色/构筑，共${report.results.length}条数值结果。`, '',
        '本次只新增离线验算脚本、结果与报告；不调整业务代码、配置或源表。关卡时长不在检查范围。', '',
        '普通武器逐级计算1～5级；角色技能读取全部实际等级；进化武器先计算正常进化入口的1级，另覆盖黄金回旋旧伤害数组的2～5级兼容分支。兼容档位不等于正常进化后自动取得的等级，表中已标注。全部数组均由真实技能组件读取。', '',
        '使用当前完整英雄属性、效果系统及技能类的构造、初始化和数值方法。资源、声音和空间查询只在明确的执行边界替换；每项附带命中/驻留条件，结果不等同引擎试玩或实际通关率。', '',
        '## 已确认的关键事实与风险', '',
        '- 炎炎焰各级总弹数为1/2/2/3/3，常规一波最多3发；不是1/2/2/3/3波乘3发。低级群清和单体输出存在偏弱风险。',
        '- 冰甲1～2级没有爆发，3级才解锁；普通替身符保留至受击，5级可储2层。旧shieldDuration字段不代表普通版自动过期。',
        '- 金钟罩重新施放会覆盖旧护盾，空放会使已有数值盾归零；“永久护盾”不能解释成永久累计。',
        '- 金钟罩使用受击返回的计算伤害转盾，过量伤害未按目标剩余生命截断；攻击40击杀1血目标仍给20盾。',
        '- 杀戮加速的主动冷却增益只被当前配置中的惊涛骇浪继承；灵符爆发不继承。狐爷区域的主动冷却增益也不被霍燃燃自身105/107继承。',
        '- 狂暴扎连续命中约0.84秒触发2秒眩晕，重复触发刷新；对非霸体目标有长期压制风险，霸体会免疫控制。',
        '- 黄金回旋稳定贴身DPS约112.20，低于普通5级辟邪剑约131.96，下降约15%；永久持续与击退价值另计。',
        '- 永续冰甲单次爆发79.90，普通5级为141.10；进化改为5秒冻结，不能把其进化收益解释成伤害提升。',
        '- 超级大爆对精英/Boss的单次爆炸上限低于普通5级双爆；进化优势主要是全图普通怪处决，属于定位取舍。',
        '- 子母回旋刃的散射忽略触发目标；同目标多枚主弹串行，不能把5枚主弹和25枚散射全部乘到同一个Boss。',
        '- 超级大爆的普通怪全图处决与1.5倍经验单独计算，精英/Boss仍按范围伤害处理。', '',
        '## 数值口径', '',
        '以下主表统一用姜世梅开局攻击34、生命500、护甲5、移速150；霍燃燃开局攻击40等实际属性，以及桃木剑/暴击/范围/持续/更漏/移速各3级的局内构筑结果，在result.json中逐项保存。', '',
        '单次伤害列为非暴击、零护甲；条件DPS计真实继承后的暴击期望、正式冷却、连发等待。主动技能的冷却在开始施放时启动，不重复加释放时长。近战按持续贴身，持续技按完整驻留，远程按各自说明。回旋镖主表先显示发射预算，串行修正另列；冰甲是受击消耗频率上限，非稳定输出。', '',
        '另对全部伤害技能计算固定九目标空间预算：目标x=90/150/210、y=-60/0/60，圆形半径30.3，不移动且不移除死亡目标。随机圆落点每组3000次、灵符通道每组500次。这个预算用于比较覆盖，不是清怪胜率或有效击杀DPS；蛇形轨迹、击退后的再接触以及移动目标需引擎验证。', '',
        '## 八种进化与普通5级对照', '',
        '| 普通 → 进化 | 普通条件DPS | 进化条件DPS | 比值 | 口径 |', '|---|---:|---:|---:|---|'];
    for (const row of report.evolution) lines.push(`| ${row.normal} → ${row.advanced} | ${number(row.previousDps)} | ${number(row.advancedDps)} | ${number(row.ratio)} | ${row.condition} |`);
    lines.push('', '进化冰甲另有冻结，进化轨道炮另有全图处决，表内比值不代表综合强弱。穿风刺进化表内为未触发眩晕增伤的基础输出，连续眩晕后的更高输出另列。', '');
    /** 定位技能可能在本次协作期间更新，比较数据直接取本轮最终配置，避免保留旧数字。 */
    const huntLevels = report.mechanisms.treasureHunt.levels;
    lines.push('## 寻龙诀最新配置对照', '', '| 等级 | 范围 | 目标数 | 最远弧线横向缩放 | 1000距离最大偏差° | 3000距离最大偏差° | 最远距离最大偏差° |',
        '|---|---:|---:|---:|---:|---:|---:|');
    for (const row of huntLevels) lines.push(`| ${row.level} | ${row.maxDistance} | ${row.maxTargets} | ${row.maxBgScaleX} | ${number(row.near.maxErrorDeg)} | ${number(row.middle.maxErrorDeg)} | ${number(row.far.maxErrorDeg)} |`);
    if (huntLevels.length >= 4 && huntLevels[3].near.maxErrorDeg > huntLevels[2].near.maxErrorDeg) {
        lines.push('', `明确差异：4级近距离最大偏差${number(huntLevels[3].near.maxErrorDeg)}°，高于3级${number(huntLevels[2].near.maxErrorDeg)}°。当前公式按实际宽度/该级最大宽度的比例计算误差，缩小最大宽度并未保证所有距离精度单调改善；应区分视觉弧线变窄与计算误差变小。`);
    }
    lines.push('');
    for (const id of [...new Set(report.results.map(row => row.id))]) {
        /** 当前技能全等级基线与代表性说明。 */
        const rows = report.results.filter(row => row.id === id && row.context === '姜世梅开局');
        lines.push(`## ${id} ${rows[0].name}`, '', '| 等级 | 单次可触发非暴击伤害 | 冷却秒 | 周期秒 | 单体接触次数/系数 | 条件DPS | 九目标空间预算/秒 |', '|---|---:|---:|---:|---:|---:|---:|');
        for (const row of rows) lines.push(`| ${row.level}${row.compatibilityVariant ? '（数组兼容）' : ''} | ${number(row.hit === null ? null : row.id === 1008 && !row.utility.burstEnabled ? 0 : row.hit.raw)} | ${number(row.cooldown)} | ${number(row.cycle)} | ${number(row.contactHits)} | ${number(row.contactDps)} | ${number(row.spatial.damageBudgetPerSecond)} |`);
        lines.push('');
        for (const note of new Set(rows.flatMap(row => row.notes))) lines.push('- ' + note);
        lines.push('', '关键机制数据：', '', '```json', JSON.stringify(rows.map(row => ({ level: row.level, ...row.utility })), null, 2), '```', '');
    }
    lines.push('## 被动、控制、转盾与串行调度验证', '', '```json', JSON.stringify(report.mechanisms, null, 2), '```', '',
        '## 执行验证', '', `本轮${report.checks.length}项自动数值与机制核查通过。覆盖实际初始化/效果构建及${report.sourceMethods.length}种实际调用方法。全部输入源码与运行表记录SHA-256，验算过程中发生变化会直接失败。`, '',
        '逐技能数值检查完成不代表全部技能已平衡：尤其是全弹重叠、持续贴身、控制压制和多技能组合仍有操作与空间条件。上面的明确行为偏差应先确认设计，再另行修改；本轮未自动改数值。', '',
        '复跑：`node outputs/player-skill-audit-20261027/audit.cjs`。原始结果：`result.json`。', '');
    fs.writeFileSync(path.join(__dirname, '全部玩家技能验算报告.md'), lines.join('\n'), 'utf8');
};
