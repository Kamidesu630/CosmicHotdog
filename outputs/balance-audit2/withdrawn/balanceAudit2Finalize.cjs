'use strict';
/** 文件、路径、指纹、断言与版本差异工具。 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { DIRECTORY } = require('./balanceAudit2.cjs');
/** 报告只读取最终复算产物，不从建议稿填充验收数字。 */
const read = file => JSON.parse(fs.readFileSync(path.join(DIRECTORY, file), 'utf8').replace(/^\ufeff/, ''));
const before = read('before.json');
const after = read('after.json');
/** 两角色、三档命中及零养成/紫装/橙装的独立压力复核。 */
const sensitivity = read('sensitivity.json');
assert.ok(before.economies.every(row => row.options.samples === 500));
const map = JSON.parse(fs.readFileSync('assets/res/gameConfig/mapData.json', 'utf8'));
const original = read('backup/mapData.json');
const allowed = new Set(['normalWaveMultiplier', 'phaseCountMultipliers', 'bossWaveMultiplier', 'eliteWaveMultiplier']);
/** 正式转换器的两位小数舍入单独列出，不能混称所有其余字段逐字节相等。 */
const rounding = [];
for (const [id, row] of Object.entries(map)) for (const [key, value] of Object.entries(row)) {
    if (allowed.has(key)) continue;
    const previous = original[id][key];
    if (JSON.stringify(previous) === JSON.stringify(value)) continue;
    const compare = (left, right) => typeof left === 'number' && typeof right === 'number' && Math.abs(left - right) <= .005000001;
    assert.ok(compare(previous, value) || Array.isArray(previous) && Array.isArray(value) && previous.length === value.length
        && previous.every((entry, index) => entry === value[index] || compare(entry, value[index])), `意外改动：${id}.${key}`);
    rounding.push({ id: Number(id), field: key, before: previous, after: value });
}
assert.deepEqual(map, JSON.parse(fs.readFileSync('配置表_程序/gameConfig/mapData.json', 'utf8')));
assert.equal(after.weaponLevelCap, 2);
assert.ok(after.reference.every(row => row.seconds <= 900));
assert.ok(after.economies.every(row => row.options.samples === 500));
/** 同名测试按出现次数比较，保留真实既有失败。 */
const testLog = file => fs.readFileSync(file, 'utf8').replace(/^\ufeff/, '');
const failures = text => text.split(/\r?\n/).filter(line => line.startsWith('not ok ')).map(line => line.replace(/^not ok \d+ - /, ''));
const baselineText = testLog(path.join(DIRECTORY, 'baseline-tests.tap'));
const finalText = testLog(path.join(DIRECTORY, 'final-tests.tap'));
const baseFailures = failures(baselineText);
const finalFailures = failures(finalText);
const added = [...finalFailures];
for (const name of baseFailures) { const index = added.indexOf(name); if (index >= 0) added.splice(index, 1); }
assert.deepEqual(added, [], '存在新增回归失败');
/** 核心数据采用关卡基线与较差运气账号分别验收。 */
const checks = [];
for (const cohort of after.economies) {
    for (const end of cohort.milestones) checks.push({ scenario: cohort.options, stage: end.id, crowdMarginP10: end.lateMarginP10, bossSecondsP90: end.bossSecondsP90,
        passed: end.lateMarginP10 >= 1.2 && end.bossSecondsP90 <= 90 });
}
const changedFiles = [...new Set([
    ...execFileSync('git', ['diff', '--name-only', '-z'], { encoding: 'utf8' }).split('\0'),
    ...execFileSync('git', ['ls-files', '--others', '--exclude-standard', '-z', '--', 'scripts', '待处理事项'], { encoding: 'utf8' }).split('\0'),
])].filter(file => file.length > 0 && file !== '配置表_程序/~$词条系统.xlsx');
const configChanges = changedFiles.filter(file => file.startsWith('assets/res/gameConfig/'));
assert.deepEqual(configChanges, ['assets/res/gameConfig/mapData.json']);
/** 运行配置完整指纹和源表回滚依据。 */
const hashes = {};
for (const file of ['配置表_程序/地图关卡表2.xlsx', ...fs.readdirSync('assets/res/gameConfig').filter(file => file.endsWith('.json')).map(file => 'assets/res/gameConfig/' + file)])
    hashes[file] = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const validation = { weaponLevelCap: 2, checks, allAccountChecksPassed: checks.every(row => row.passed),
    baselineFailures: baseFailures.length, finalFailures: finalFailures.length, addedFailures: added,
    sourceJsonSynchronized: true, exportRounding: rounding, hashes, changedFiles, sensitivity,
    engine: { editorConnected: true, scene: 'game', paused: true, browserInventory: [],
        status: '未完成真实战斗验收；浏览器不可用，编辑器动态导入运行模块失败。' } };
fs.writeFileSync(path.join(DIRECTORY, 'validation.json'), JSON.stringify(validation, null, 2) + '\n', 'utf8');
/** CSV保留所有200关、三构筑与逐阶段压力，方便后续复核。 */
const csv = (file, rows, columns) => fs.writeFileSync(path.join(DIRECTORY, file), '\ufeff' + columns.join(',') + '\n'
    + rows.map(row => columns.map(key => row[key] === null ? '' : String(row[key])).join(',')).join('\n') + '\n', 'utf8');
csv('combat.csv', after.reference, ['id', 'heroId', 'build', 'seconds', 'attack', 'hp', 'armor', 'minimumMargin', 'lateMargin', 'bossSeconds', 'contactHitsToDeath']);
csv('phases.csv', after.reference.flatMap(row => row.phases.map(phase => ({ id: row.id, build: row.build, ...phase }))),
    ['id', 'build', 'phase', 'level', 'attack', 'hp', 'armor', 'dps', 'pressure', 'margin']);
csv('economy.csv', after.economies.flatMap((row, index) => row.milestones.map(stage => ({ cohort: index + 1, ...stage }))),
    ['cohort', 'id', 'days', 'targetQualityRate', 'availableQualityRate', 'fullyEnhancedRate', 'meanEnhance', 'jadeP50', 'talentP50', 'starP50', 'lateMarginP10', 'bossSecondsP90']);
/** 人类报告使用最终正式配置的结果，主动区分模型通过和实战未验收。 */
const numeric = value => value === null ? '—' : Number(value.toFixed(2));
const ratio = value => `${(value * 100).toFixed(1)}%`;
const milestoneIds = [1, 10, 20, 30, 40, 50, 80, 100, 150, 200];
const comparison = milestoneIds.map(id => {
    const oldRow = before.reference.find(row => row.id === id && row.build === '均衡');
    const row = after.reference.find(row => row.id === id && row.build === '均衡');
    return `| ${id} | ${numeric(oldRow.lateMargin)} → ${numeric(row.lateMargin)} | ${numeric(oldRow.bossSeconds)} → ${numeric(row.bossSeconds)} | ${oldRow.seconds} → ${row.seconds} |`;
}).join('\n');
const cohorts = ['自然体力／无特殊套', '自然体力／领取特殊套', '补给与商店广告／领取特殊套', '自然体力／少探索／每四关半程失败一次'];
const economicRows = after.economies.flatMap((cohort, index) => cohort.milestones.filter(row => [20, 50, 80, 100, 150, 200].includes(row.id)).map(row =>
    `| ${cohorts[index]} | ${row.id} | ${row.days} | ${ratio(row.availableQualityRate)} | ${numeric(row.meanEnhance)} | ${row.talentP50}／${row.starP50} | ${numeric(row.lateMarginP10)} | ${numeric(row.bossSecondsP90)} |`)).join('\n');
const text = `# 数值验算2执行报告

日期：2026-10-29。依据：根目录RULES.md、数值平衡v2.md和本次对话。已按900秒仅为上限的最新口径重新验算。完成静态配置修正、可重复联动模型及自动回归；真实战斗验收未完成。

## 本次口径与结论

- 局内普通武器在验算中最高2级，不改游戏中实际可选等级，也不恢复已停用的进化武器。角色进阶赋予的角色技能等级仍按实际星级计算。
- 物品、装备、强化价格、品质、商店、签到、天赋、角色成长和技能机制保持现状。仅运行mapData发生配置变化。
- 当前武器物品只有灰、绿两档，蓝紫橙武器不存在。因此文档“六部位完整蓝／紫装”严格达标率仍为0，不能称原目标已全部满足。兼容现状的基线为五件防具随阶段成长、武器最高使用当前绿色物品。
- 修改前，2级武器条件下中后期怪潮需求显著超过常规输出，Boss耗时过长。200关原定900秒符合最新方案，不属于偏差。修正后，200关四组账号的计算验收${validation.allAccountChecksPassed ? '通过' : '仍有缺口'}：P10末段清怪余量至少1.2、P90首领理论耗时不超过90秒。该阈值为本轮计算建议，不是玩家真实胜率。
- 当前入场15体力，自然恢复上限120、600秒恢复1、三次补给各15；正式方法30日分时登录，稳定日均${numeric(after.stamina[0].meanAfterFirstWeek)}／${numeric(after.stamina[1].meanAfterFirstWeek)}局。未使用旧报告的12／16局口径，也未把入场局数当成每天新通关数。

## 实施与复算

Phase A：审计确认十倍战斗数值、每局15体力、商城广告3次、武器物品仅灰绿、角色进阶技能升级及常驻召唤物等现状，旧报告不能直接复用。

Phase B：直接运行正式属性状态、天赋、装备成长、星级和技能伤害快照；修正all属性继承、更漏冷却、青铜远程减伤、青蛙近战减伤、随机散布、多段与持续时间。最终复测补齐正式装备开局武器词条与绿色武器对应技能20%增伤，普通增伤加算且不影响其他技能；额外选择受当前五武器槽限制。按十段预算分配武器和词条，开局没有最终构筑。

Phase C：先生成前10关建议，保留首关蜘蛛血量与符箓非暴击两发基准；数量压力不足时调整阶段预算，而非把全部杂兵削成一级远程一击必杀。精英与Boss只调整独立波次。

Phase D：扩展200关；normalWaveMultiplier与十段数量预算静态配置，仅保留bossWaveMultiplier、eliteWaveMultiplier两字段。按2026-10-29最新澄清，900秒仅是最大预定时长；每关保留原有波次时序，不统一拉长，已删除600秒压缩逻辑与durationLimitSeconds。没有随玩家战力动态追平。

Phase E：源XLSX已备份、改表、渲染、保存后再导入复查；正式转换器同步程序和运行两份JSON。转换器会把数字舍入至两位小数，本轮另外记录${rounding.length}处非目标字段舍入，最大允许误差0.005，全部验算读取最终JSON。

## 战斗对照

下表为均衡构筑；清怪余量=群体有效输出／每秒怪物有效血量，1以上表示模型中的处理能力超过新增压力。Boss为真实出生波倍率及半场系数下的理论耗时；夜间Boss是可选对照，不要求击杀。角色主动技能、消耗品、套装、恢复和控制不作为散件保底，单独列在systems中。

| 关卡 | 末段清怪余量：原→新 | Boss秒：原→新 | 预定秒：原→新 |
|---|---|---|---|
${comparison}

完整200关三种构筑共600条，逐阶段6000条，见combat.csv和phases.csv。其他构筑包括穿透和持续；27项实际技能与进化配置完整导出，普通武器一二级22档、两角色六星段24条主动技能伤害另列。

两角色分别按50%／70%／85%命中率另做敏感性核对，完整18组见sensitivity.json。第200关角色1在70%命中下，零养成末段余量${numeric(sensitivity.find(row => row.name === '零养成' && row.heroId === 1 && row.hit === .7).lateMargin)}、正常散件${numeric(sensitivity.find(row => row.name === '正常散件' && row.heroId === 1 && row.hit === .7).lateMargin)}、橙色防具补强${numeric(sensitivity.find(row => row.name === '橙色防具补强' && row.heroId === 1 && row.hit === .7).lateMargin)}。正常散件在50%命中下仍约${numeric(sensitivity.find(row => row.name === '正常散件' && row.heroId === 1 && row.hit === .5).lateMargin)}，橙装提供额外容错；这些情景不包含主动技能和套装输出。

## 实际账号与成长

随机种子20261028，修改前后各四组，每组500账号。日历来自真实体力方法，按每日末、每七日末领取活跃奖励，不预支；商店刷新不跨轮保留旧商品；实际货币、朱砂和碎片逐笔收支守恒；首通能力使用本关奖励到账前的快照。

“当前可用品质齐备”是五件防具达目标品质，武器只要求项目当前可用上限，不等于原文六件同品质。“平均强化”包含不同品质装备，不能解释为全部满强化。

| 情景 | 关 | 日数 | 当前可用品质齐备 | 平均强化 | 天赋／星级中位数 | 末段余量P10 | Boss秒P90 |
|---|---|---|---|---|---|---|---|
${economicRows}

经济情景是固定消费策略，不代表唯一最优养成路线。特殊紫装低等级即穿戴但优先投入其高潜力强化时，可能挤占其他成长预算；报告完整保留这种差异。随机重复部位、六部位品质、强化满级概率、现金、材料和碎片余额在账号样本与economy.csv中。

物品装备不改的边界意味着：不会保证每人准时凑齐目标品质。未计入的分解收入、普通成就金币、金币广告和额外支线收益未冒充已模拟收入；实际可用资源可能更多。前三组假设成功推进，第四组每四关固定半程失败一次，仅获半数拾取且没有基础通关奖励；这是敏感性输入，不能解释为实际通关率75%。

## 技能、Buff、套装与经济边界

主动技能24条使用正式效果构建，进阶属性与技能等级分开列。杀戮加速和寻龙诀等被动、每个套装及敌技全参数完整保留；未把额外控制、护盾或召唤收益隐含加入散件输出。

阴司召唤当前为常驻，2／4件最多1名、5件最多2名，每名死亡后30／20秒重召；存活时原始DPS上限250／250／500。死亡、索敌、近战接触与护甲会降低贡献，不能沿用旧报告20秒寿命的16.7／25／50。

敌技逐里程碑列实际出生伤害倍率、护甲后单段伤害、施法配置与三种最高单段同时命中压力。多弹全中、狂暴十倍及地图走位仍需真实战斗验证。招财猫只翻基础通关币；糯米、水银与金刚符箓收益列于systems.buffs，固定天赋增减伤与最低有效10点保持当前十倍计量。

宝箱每阶段100000次、商店每情景30000轮，直接运行正式抽样。未改奖励类型或物品价格；报告保留前4关章节专池、武器半权重及整店紫橙出现率。升到各品质上限的单件金币成本为467／3263／18189／127906／796489，品质成长与材料消耗均保持现状。

## 验证、限制与回滚

- 类型检查通过。全量710项：517通过、193项既有失败；起始703项508通过195失败，新增7项专项通过，另有2项旧口径断言随当前15体力改正。按失败名称和次数比较，没有新增失败，不能称全量全绿。
- Cocos-MCP已连通，编辑器场景game，当前暂停；动态导入运行模块失败。浏览器工具库存为空，不能打开本机7456预览完成实际战斗；没有伪造胜率、手机帧率或全地图走位验收。
- 命中70%、覆盖目标数、70%击杀拾取、额外0／2箱均为显式假设。早期允许暂时积怪和走位，后段容量通过不等于整局必胜；重刷、技能抽取随机性、地图路线、召唤持续存活及四类支线仍有验证边界。
- 首关血量、物品装备参数、存档字段及已领取奖励保持现状；新增静态关卡参数在加载时校验，非法配置显式报错。旧存档已有单位保留保存倍率，未来出生单位采用新配置；旧局时间进度兼容仍需引擎续局抽查。
- 原关卡源表与JSON见backup；代码差异见changes.patch，新增脚本需一并保留。回滚时同时恢复源表、两份JSON及出生倍率脚本，不清理用户资产，不改任务领取标记。本轮不提交Git。

复跑：node scripts/balanceAudit2.cjs before 500；node scripts/balanceAudit2.cjs after 500；npm run typecheck；node --test --test-reporter=tap scripts/*.test.cjs；node scripts/balanceAudit2Finalize.cjs。重新改源表前使用本轮backup作为起点，运行校准脚本、outputs/balance-audit2/apply-map.mjs后必须重新跑after和验证。不要使用旧balance-v2/configure.mjs覆盖本轮的新口径。
`;
fs.writeFileSync('待处理事项/数值验算2执行报告.md', text, 'utf8');
fs.writeFileSync(path.join(DIRECTORY, 'changes.patch'), execFileSync('git', ['diff', '--', ...changedFiles.filter(file => !file.endsWith('.xlsx'))], { maxBuffer: 20 * 1024 * 1024 }), 'utf8');
console.log(JSON.stringify({ allAccountChecksPassed: validation.allAccountChecksPassed, checks, addedFailures: added, roundingCount: rounding.length }, null, 2));
if (!validation.allAccountChecksPassed) process.exitCode = 1;
