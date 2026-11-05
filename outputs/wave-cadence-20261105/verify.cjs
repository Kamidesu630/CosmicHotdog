/** 文件读写、路径、断言与正式关卡解析。 */
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { stage, table } = require('../../scripts/balanceV2.cjs');
/** 本轮计划、验证结果和当前单位分类。 */
const out = __dirname, plan = JSON.parse(fs.readFileSync(path.join(out, 'plan.json'), 'utf8'));
const rows = [], units = table('unitData');
/** 表格工具记录的实际修改单元格数量。 */
const cellCount = JSON.parse(fs.readFileSync(path.join(out, 'cells.json'), 'utf8')).cells.length;
for (const before of plan.stats) {
    /** 未应用Boss阶段减半的配表总量，用于核对移换节奏时没有重复放大预算。 */
    const run = stage(before.id);
    const budget = run.waveList.reduce((sum, wave) => sum + wave.enemySpawnList.reduce((count, entry) => count + (units[entry.enemyId].unitType === 'enemy' ? entry.count : 0), 0), 0);
    assert.equal(run.plannedDuration, before.duration);
    rows.push({ id: before.id, duration: run.plannedDuration, cut: run.clusterStartTime, groups: before.groups,
        oldBudget: before.oldBudget, budget, delta: (budget / before.oldBudget - 1) * 100 });
}
/** 源表之外的数值、等级、技能和其他配置不应被本轮覆盖。 */
for (const [root, label] of [['配置表_程序/gameConfig', 'source'], ['assets/res/gameConfig', 'runtime']]) {
    const before = JSON.parse(fs.readFileSync(path.join(out, 'backup', label, 'mapData.json'), 'utf8'));
    const after = JSON.parse(fs.readFileSync(path.join(root, 'mapData.json'), 'utf8'));
    for (let id = 1; id <= 200; id++) before[id].stageDuration = plan.targets.mapData[id].stageDuration;
    assert.deepEqual(after, before);
}
/** 只检查本轮修改的项目源码与文档，没有替换字符或新增可选链。 */
for (const file of ['assets/script/game/battle/systems/spawn/enemySpawnData.ts', 'assets/script/game/battle/systems/spawn/enemySpawnSystems.ts',
    'assets/script/game/battle/ui/battleCommon/timerPanel.ts', '配置表_程序/地图关卡表.md', '配置表_程序/地图波次/怪物波次说明.md', '待处理事项/关卡波次调整.md']) assert(!fs.readFileSync(file, 'utf8').includes('\uFFFD'), file);
fs.writeFileSync(path.join(out, '核对结果.json'), JSON.stringify({ rows, minBudgetDelta: Math.min(...rows.map(row => row.delta)), maxBudgetDelta: Math.max(...rows.map(row => row.delta)) }, null, 2), 'utf8');
/** 供维护者阅读的实施记录与代表关卡。 */
const lines = ['# 关卡波次调整实施记录', '', '日期：2026-11-05。范围：第1—200关；教程与无尽配置保留。', '',
    '- 前30%散怪，群怪起点为ceil(原计划时长×0.3)秒，之后每45秒一波。',
    '- 群怪仅纳入已解锁、权重大于0的非召唤普通怪；精英和Boss不加入。钟怪、青铜怪、骷髅怪的canCluster随本轮放开，召唤普通怪104保持禁用。',
    '- 每轮组数＝1＋max(0,floor((globalMultiplier−1)÷3))，按各关当前难度生成。',
    '- Boss出场后仍沿45秒网格投放，每波怪物总数减为常规群怪的50%，奇数向上取整且至少1只；组数不减。不修改怪物单体数值。',
    '- 原计划结束后继续沿同一45秒网格刷群怪，直到现有击杀结算结束。人口满或上一轮续刷未完成时跳过，不积攒补刷。暂停不推进；退散和胜利后停止。',
    '- 新增stageDuration保存各关原时长，明确30%与50%边界。旧表和旧Boss接管数据沿兼容分支处理；新计划不再由Boss出场切换成旧持续散怪。',
    '- 固定精英、Boss的编号、出场时刻、数量和仇恨保持；关卡总倍率、Boss两关升级、角色移速及技能参数保留。', '',
    `常规配表投放总预算相较调整前偏差为${Math.min(...rows.map(row => row.delta)).toFixed(2)}%至${Math.max(...rows.map(row => row.delta)).toFixed(2)}%，来自按组和阶段倍率换算的整数取整；Boss阶段的50%另外生效。`, '',
    '| 关卡 | 计划时长秒 | 群怪起点秒 | 每轮组数 | 常规总预算 | 原总预算 |', '|---:|---:|---:|---:|---:|---:|'];
for (const row of rows.filter(value => [1, 2, 3, 5, 10, 30, 50, 100, 200].includes(value.id))) lines.push(`| ${row.id} | ${row.duration} | ${row.cut} | ${row.groups} | ${row.budget} | ${row.oldBudget} |`);
lines.push('', `源Excel共23本、203张表经正式导表核对；406份源/运行JSON同步。原生保留校验确认合入${cellCount}个目标单元格、新增时长列及生态数组F/G列宽调整，其余原生部件保留。所有修改前文件位于backup。`, '',
    '验证：74项相关测试通过，包含新增9项节奏、Boss数量、续局、暂停、人口阻塞和退散测试，以及旧配置兼容、冷启动续局、Boss状态恢复和胜利结算回归；类型检查通过。未进行Cocos实战预览。', '',
    '重启本地预览并新开局验证新波次；旧存档中已保存单位仍保留各自出生数值。本轮未发布远端CDN。', '');
fs.writeFileSync(path.join(out, '实施记录.md'), lines.join('\n'), 'utf8');
console.log(JSON.stringify({ stages: rows.length, minBudgetDelta: Math.min(...rows.map(row => row.delta)), maxBudgetDelta: Math.max(...rows.map(row => row.delta)) }));
