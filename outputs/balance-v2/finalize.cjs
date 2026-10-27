/** 验收清单与报告从当前产物生成，脚本不改动业务配置。 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const cp = require('node:child_process');
const assert = require('node:assert/strict');
/** 所有路径固定在项目内，不依赖调用时的工作目录。 */
const root = path.resolve(__dirname, '../..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8').replace(/^\uFEFF/, '');
const json = name => JSON.parse(read(name));
const write = (name, value) => fs.writeFileSync(path.join(root, name), value, 'utf8');
const out = 'outputs/balance-v2/';
const model = json(out + 'model.json');
const changes = json(out + 'cell-changes.json');
/** 检查失败名称及出现次数，防止同名失败掩盖新增回归。 */
const failures = value => {
    const counts = {};
    for (const match of value.replaceAll('\r', '').matchAll(/^not ok \d+ - (.*)$/gm)) counts[match[1]] = (counts[match[1]] || 0) + 1;
    return counts;
};
const baseline = failures(read(out + 'baseline-tests.tap'));
const log = read(out + 'final-tests.tap').replaceAll('\r', '');
const final = failures(log);
const addedFailures = Object.entries(final).filter(([name, count]) => count > (baseline[name] || 0));
assert.deepEqual(addedFailures, [], '出现新增失败，报告不得宣称通过回归');
const summary = Object.fromEntries([...log.matchAll(/^# (tests|pass|fail) (\d+)$/gm)].map(row => [row[1], Number(row[2])]));
/** 每张变更表都核对正式导出和游戏加载版本；另记录其余源表差异。 */
const names = [...new Set(changes.filter(row => row.field !== '说明').map(row => row.sheet))];
const parity = [];
for (const name of names) {
    const runtime = 'assets/res/gameConfig/' + name + '.json';
    const source = '配置表_程序/gameConfig/' + name + '.json';
    assert.deepEqual(json(source), json(runtime), '导出与运行配置不同：' + name);
    parity.push(name);
}
/** 所有模型数值必须有限，避免 NaN 在 JSON 序列化后变成 null。 */
for (const row of model.combat) {
    for (const key of ['attack', 'hp', 'armor', 'singleDps', 'bossSeconds', 'lateCrowdDps', 'lateContactDamage']) assert.ok(Number.isFinite(row[key]), key);
    for (const skill of row.enemySkillStress) assert.ok(Number.isFinite(skill.oneHitDamage));
}
assert.equal(model.stages.length, 200);
assert.equal(model.skills.length, 27);
assert.equal(model.enemies.length, 14);
assert.equal(model.equipment.stagnant.length, 0);
/** 改动文件、UTF-8及规则检查；输出文件夹中的备份和依赖不计入补丁。 */
const tracked = cp.execFileSync('git', ['diff', '--name-only', '-z'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] }).toString('utf8').split('\0').filter(Boolean);
const untracked = cp.execFileSync('git', ['ls-files', '--others', '--exclude-standard', '-z'], { cwd: root }).toString('utf8').split('\0').filter(name => name && !name.startsWith('outputs/'));
const files = [...new Set([...tracked, ...untracked])];
const decoder = new TextDecoder('utf-8', { fatal: true });
for (const file of files.filter(name => /\.(ts|cjs|mjs|json|md|prefab)$/.test(name))) decoder.decode(fs.readFileSync(path.join(root, file)));
const diff = cp.execFileSync('git', ['diff', '--binary'], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 30e6 });
const added = diff.toString('utf8').split('\n').filter(line => line.startsWith('+') && !line.startsWith('+++'));
assert.ok(!added.some(line => line.includes('?.')), '发现新增可选链');
assert.ok(!added.some(line => /^\+\s*@property/.test(line)), '发现新增Inspector业务属性');
fs.writeFileSync(path.join(root, out + 'changes.patch'), diff);
write(out + 'changed-files.txt', files.join('\n') + '\n');
/** 配置指纹对应本报告模型输入，后续调整可直接比较。 */
const hashes = {};
for (const file of files.filter(name => name.endsWith('.xlsx') || name.startsWith('assets/res/gameConfig/'))) hashes[file] = crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex');
const manifest = { date: '2026-10-27', tests: summary, baselineFailures: 55, addedFailures, configParity: parity,
    sourceWorkbooks: [...new Set(changes.map(row => row.file))], modelSeed: model.seed, hashes,
    browser: '预览服务HTTP200；自动化浏览器清单为空，未完成实际操作与手机性能测试。',
    incomplete: ['建造防御塔支线未接入随机任务调度', '寻找保险缺少配置与运行流程', '走位/弹幕重叠/手机帧率与真实胜率待引擎验收'] };
write(out + 'validation.json', JSON.stringify(manifest, null, 2) + '\n');
write(out + 'test-delta.json', JSON.stringify({ baseline, final, addedFailures, summary }, null, 2) + '\n');
/** 可直接导入表格工具的完整200关及28组战斗参考数据。 */
const csv = (rows, keys) => keys.join(',') + '\n' + rows.map(row => keys.map(key => JSON.stringify(row[key])).join(',')).join('\n') + '\n';
write(out + 'stages.csv', csv(model.stages, ['id', 'seconds', 'daytime', 'multiplier', 'expectedKills', 'expectedLevel', 'clearJade', 'guaranteedEnemyJade', 'enemyBoxes', 'lastPhaseEhpPerSecond']));
write(out + 'combat.csv', csv(model.combat, ['id', 'tier', 'attack', 'hp', 'armor', 'singleDps', 'bossSeconds', 'lateCrowdDps', 'lateContactDamage']));
/** 报告引用真实结果，不把假设中的通关、满活跃或装备品质等同实际胜率。 */
const normal = model.combat.filter(row => row.tier === '正常散件' || row.id <= 10 && row.tier === '零养成');
const combatTable = normal.map(row => `| ${row.id} | ${row.attack} / ${row.hp} / ${row.armor} | ${Math.round(row.singleDps)} / ${Math.round(row.lateCrowdDps)} | ${Math.round(model.stages[row.id - 1].lastPhaseEhpPerSecond)} | ${Math.round(row.bossSeconds)} | ${row.lateContactDamage.toFixed(1)} |`).join('\n');
const economics = model.economy.map(row => `| ${row.gamesPerDay}局 / ${row.signSet ? '含签到套' : '无签到套'} | ${row.milestones.filter(value => [80, 100, 150, 200].includes(value.id)).map(value => (value.allPartsAtTargetQuality * 100).toFixed(1) + '%').join(' | ')} |`).join('\n');
const shop = model.shops.at(-1);
const report = `# 数值平衡v2执行报告

日期：2026-10-27。依据：数值平衡v2.md、根目录RULES.md及最新五件套与背景文案要求；v1仅复用已存在的纯计算工具。工作区变更已落地，未提交Git。**本轮完成配置与核心代码实现、自动验算；仍未达到全部实战验收条件。**

## 已落地内容

- 1～200关配置、独立生态映射、十段普通怪数量节奏与静态压力曲线；原有已出生单位不追随玩家战力调整。前10关先验证，随后扩展。
- 普通怪仅经验；精英每章节5勾玉递增、Boss再加5，均额外一箱，箱在死亡原地；基础通关只发勾玉，第5关灰装另作系统保底。
- 宝箱类别30/30/10/25/5，前四关排除装备和碎片后归一化；品质随章节解锁，单件武器权重为其他单件一半。
- 12槽商店（8常规+4消耗专用）、每次固定1件、每日5次整店广告刷新；五档普通品质从初期即可刷新，不设通关门槛，玩家可攒钱提前购买；武器价格约1.25倍。新道具进入宝箱、商店与背包正式路径。
- 新签到、日周活跃随机碎片、阴司套装成就（勾魂链累计击杀50000只，拘魂令实际通关第30关自动发放）；旧签到和8槽当日商店存档迁移；账号任务仍沿用一次领取持久化。
- 阴司紫装由签到头/衣/靴和成就项链/护符组成五件套，所有套装统一2/4/5件，武器独立。已移除40006及9003武器成就；旧存档已有40006迁移为普通紫色符卷30031，保留实例编号、等级与位置。独立成长参数保留，但装备名称无前缀，背景只写故事。强化评价补偿每级10、进阶每次100单列，不用于伤害模型。
- 招财猫、糯米、水银、金刚符箓下一场新开局生效；重复使用仍扣库存、不叠加、不顺延，恢复旧局不消耗新预用道具。寻龙宝图沿用已有下一局定位机制。传送符箓按局内时钟蓄力3秒，只带已拾取战利品，不走胜利与解锁路径。
- 精英立即收全图经验；Boss掉落拾完可提前结束，未提前结束时第9秒收怪物经验和勾玉，第10秒同步补结算。提前结束检查包含手拾宝箱、异步生成账本及在途动画，保留流程版本保护，旧回调不能结束下一轮。奖励在异步节点生成前入账；对象池满载仅回收视觉，批量结算、续局压缩保存及回调幂等保留奖励数量。地图自然勾玉和所有箱子不自动收取。

## 数值依据与关键取舍

装备正式属性为floor(基础值×品质成长倍率)。特殊紫装初始倍率1.5，低于蓝装约半强化2.414；满级倍率4.4298，为普通紫装4.922的90%。整数属性会带来部位间舍入差异；未全局修改普通紫装倍率。两名角色无装备、无进阶的基础评价分1120/1130（排除默认暴伤），处于约1000±250范围。

朱砂公式为max(1, round(0.01×n²+0.1×n))，n=目标等级-5，目标6级开始消耗。源表数字字段按两位小数导出，最终以0.01及正式导出值验算，不能按曾尝试的0.005宣传材料成本。价格：朱砂30、复活币300、宝图120、招财猫150、糯米100、水银100、金刚符箓150、传送150，均为计算建议，待实战验收。

普通怪波次倍率与精英/Boss独立。第200关全局属性倍率11、普通波生命/攻击/护甲系数0.25，数量另由阶段数量倍率控制。关卡宝箱品质投放起点为5/5/51/111/151（灰/绿/蓝/紫/橙），按本次掉落所属关卡判断；不限制商店刷新、购买、装备持有或穿戴。通关及装备进度是基础验算指标。

按最新澄清：勾魂链仍为累计真实击杀50000只；拘魂令改为实际通关第30关，自动发入仓库并标记成就已领取，完全不使用击杀数判断。旧击杀进度未领取的清零后按通关记录重建；历史已通关30关的补发一次，已经领取过的不重复发放。第1关重复50次约${Math.round(model.killMilestones.firstStageFiftyRuns)}击杀，勾魂链约需首关118次；重刷第1关不能获得拘魂令。原109000击杀武器成就已随六件套方案取消。

已开放全部品质时，装备条件概率仍为42.5/32.5/22.5/2/0.5。实际整店紫装出现率${(shop.purpleRefreshRate * 100).toFixed(2)}%、橙装${(shop.orangeRefreshRate * 100).toFixed(2)}%，约${shop.purpleMeanRefreshes.toFixed(1)}/${shop.orangeMeanRefreshes.toFixed(1)}轮。历史2%/1%整店目标与现有装备占比、品质条件分布不同时写死，优先保留新12槽结构及条件概率。

按最新方案：自然恢复上限120，每局消耗12，满体力可玩10局；每10分钟恢复1点，全天理论恢复144点，分次登录日均约12局。广告每次15、每日最多3次，额外45点约3.75局，补给余额允许超过120。现有分享与广告共用每日三次体力补给额度。30天8/12/19点分次登录模拟，普通玩家日均${model.stamina[0].meanAfterFirstWeek.toFixed(1)}局、补给玩家${model.stamina[1].meanAfterFirstWeek.toFixed(1)}局；实际登录、满体力停恢复和补给时点会带来浮动，接受上下2～3局，不设每日入场次数硬限制。只每日单次登录通常只有满体力的10局。超出120的余额不截断，自然恢复暂停，消耗至120以下后重新计时。

## 战斗与成长参考

下表是常规四武器4级、70%命中假设的成型输出参照，短局未必能完成25次升级预算。Boss列使用301等效血甲，**非Boss关仅作横向压力对照**；未把该TTK当作真实单局通关时间。末段压力为正式怪潮有效血量/秒；接触伤害只列半场后一只基础怪单次命中，不含固定天赋减伤、闪避与护盾。敌技完整参数、单次护甲后伤害和反应/冷却在model.json中；多弹重叠与走位没有伪造模拟胜率。

| 关 | 攻击/生命/护甲 | 单体DPS/群怪DPS | 末段怪潮压力 | 301等效TTK秒 | 单次接触伤害 |
|---|---|---|---|---|---|
${combatTable}

500账号/情景的推进经济仿真如下，列为六部位达到节点目标品质概率（80/100蓝、150/200紫）。特殊赠品仍按紫色品质统计，**不表示同普通紫装有效属性相等**。

| 情景 | 80关 | 100关 | 150关 | 200关 |
|---|---|---|---|---|
${economics}

模型假设每关一次成功、额外探索2箱、活跃全领；普通玩家每日1轮商店，广告玩家6轮，只按真实预算购买更强装备和朱砂，不计分解收益与金币广告。重复部位、剩余勾玉/材料、天赋、角色进阶统计均在model.json。没有连续签到的玩家80关更符合蓝绿混搭，150关更符合蓝紫混搭；200关紫装仍有长尾。**没有保证每人准时凑齐六件，也没有验证全身满强化概率；材料是主要瓶颈。** 散件战斗参照与随机账号供给分开列出，不能拿理想参照替代经济实得。

召唤物901基础攻击25、间隔1秒、寿命20秒。阴司2/4/5件在理想存活与持续命中时贡献约16.7/25/50原始DPS；200关Boss护甲220下五件约15.6DPS，尚未计寻路损失。该部分为理论贡献，未宣称已经做完引擎实战。

技能核查覆盖27项玩家技能、14项敌技索引。符箓普通射程1500→700，保留初始3波/85%及进化参数；咒灵力普通散射半径50→150，修复小于爆炸半径75导致中心目标必吃三发的几何偏强，其他演化机制保留。怪物技能接入关卡出生倍率及半场攻击倍率，避免身体攻击变强但技能仍用基础伤害。钟声源表预警2秒与原运行1秒不一致，已统一为原运行1秒。其余技能参数清单保留，不以统一减半代替逐项证据。

## 验证结果与交付

- npm run typecheck通过；全量${summary.tests}项，${summary.pass}通过、${summary.fail}失败。改动前577项、522通过、55失败，按名称及次数核对无新增失败。已有失败仍需另行修复，不能称全量测试全绿。
- v2专项26项，覆盖200关、概率、12槽、五件套、背景文案、旧套装武器迁移、预用道具事务、敌技倍率、磁吸截止、3000份逻辑奖励、续局、逐件取整和旧回调防重、传送与招财猫、Boss提前结束及旧流程回调隔离、体力补给超上限与三次额度；另外4项启动存档时序回归及拘魂令通关发放测试已通过。
- ${manifest.sourceWorkbooks.length}份XLSX源文件、${parity.length}张运行表通过导出一致性核对；原生工作簿部件保留，最终保存文件已重导入渲染核对商店12槽、签到7日。UTF-8和新增可选链/Inspector属性检查通过。
- 随机种子20261026；宝箱每情景100000次，商店每情景30000轮，六部位集齐每情景5000账号，经济每情景500账号。
- Cocos-MCP初始化成功，服务cocos-mcp-server、工具16个；预览HTTP200。当前自动化浏览器清单为空，未完成引擎实战、手机性能、真实命中与真实胜率验收。

产物位于outputs/balance-v2：model.json完整验算，stages.csv/combat.csv曲线原始数据，validation.json配置SHA-256与验收清单，test-delta.json失败差异，cell-changes.json源表单元格清单，changed-files.txt改动文件，changes.patch已跟踪文件补丁，backup原始配置与源表。新增源码/脚本不包含在git diff补丁内，需按changed-files.txt一并保留。

复跑：项目根目录node scripts/balanceV2.cjs；npm run typecheck；node --test --test-reporter=tap scripts/*.test.cjs。源表重建在outputs/balance-v2运行node configure.mjs --extend，再从根目录运行node outputs/balance-v2/finalize.cjs。源表编辑依赖当前环境的Artifact Tool与Python路径，迁移机器需先配置相应依赖；游戏运行不依赖这些工具。

## 未完成项、风险与回滚

1. **支线尚未全部完成**：方尖碑与指定精英已有运行链路；方尖碑半径150、累计5秒、离圈每秒回退0.25秒、任务期限60秒。建塔只有配置未接入随机调度，寻找保险缺少配置与运行流程；不能宣称四类已验收。指定精英与方尖碑压力仍待真实地图走位验证。
2. 200关复用现有波次和地图资源，未新增200套美术地图；新道具复用现有图标，视觉区分需后续美术验收。初期套装与无签到人群的差距已在经济表暴露，不把签到设为战斗硬门槛。
3. 账号经济假设推进成功和活跃满领取；每日100活跃包含一次激励广告，周满活跃受广告和任务目标约束。失败重试、探索强度、材料购买顺序、技能进化和控制覆盖会改变真实进度，不能用本报告证明轻松通关或稳定帧率。
4. 回滚须同时恢复源码、XLSX、两份JSON，不能只换运行表。原始配置在backup；源码可参照changes.patch及changed-files.txt逐文件恢复到本轮前Git版本。回滚前备份当前工作区和用户存档；已发放奖励/迁移标记不能仅靠回滚表格撤销，避免重复迁移或强行扣除玩家资产。此报告不执行任何清库或回退。

阶段状态：A审计、B可复算模型、C核心试点已完成；D已扩展200关但支线功能和实战验收有缺口；E自动核对与交付已完成，整体验收仍待上述缺口关闭。
`;
write('待处理事项/数值平衡v2执行报告.md', report);
console.log(JSON.stringify({ tests: summary, tables: parity.length, workbooks: manifest.sourceWorkbooks.length, addedFailures }, null, 2));
