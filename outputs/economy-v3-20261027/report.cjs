'use strict';
/** 从最终模拟结果生成可追溯说明，数字不手工抄写。 */
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const {candidate,base}=require('./config.cjs');
const result=require('./results.json');
const analysis=require('./analysis.json');
const growth=require('./growth-check.json');
const config=candidate();
const root=path.resolve(__dirname,'../..');
const main=result.results.find(row=>row.profile==='active');
const anchors=[20,40,80,150,200];
const amount=value=>Math.round(value).toLocaleString('en-US');
const percent=value=>(value*100).toFixed(1)+'%';
const table=(headers,rows)=>'| '+headers.join(' | ')+' |\n| '+headers.map(()=>'---').join(' | ')+' |\n'+rows.map(row=>'| '+row.join(' | ')+' |').join('\n');
/** 源表、程序JSON和运行JSON在报告前再次核对；不覆盖其他并行工作。 */
for(const [name,expected] of Object.entries(config.tables))for(const directory of ['配置表_程序/gameConfig','assets/res/gameConfig'])assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root,directory,name+'.json'),'utf8')),expected,name);
const hashes=JSON.parse(fs.readFileSync(path.join(__dirname,'before-hashes.json'),'utf8'));
const changed=[];
for(const [file,hash] of Object.entries(hashes))if(crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex')!==hash)changed.push(file);
/** 所有关卡波次、元文件、固定奖励与成长强度配置都必须保持本轮操作前原样。 */
for(const file of Object.keys(hashes).filter(file=>file.startsWith('assets/res/gameConfig/')&&(file.endsWith('.meta')||/spawnWaveData\d+\.json$/.test(file)||['unitData','talentData','heroStarGrowthData','equipmentSetData','equipmentEnhanceMaterialData','dailyShopSlotData'].some(name=>file.endsWith('/'+name+'.json')))))assert.ok(!changed.includes(file),`${file}不属于经济调整范围`);
fs.writeFileSync(path.join(__dirname,'verification.json'),JSON.stringify({tablesSynced:10,changedFields:require('./changes.json').length,allMetadataPreserved:true,all200WaveTablesPreserved:true,changedSinceBackup:changed},null,2)+'\n','utf8');
const sections=[
'# 关卡经济实施说明（2026-10-27）',
'本轮已更新6本Excel源表，以及配置表_程序/gameConfig与assets/res/gameConfig中的10张经济表，共394个运行字段。采用《待处理事项/关卡经济.md》的整体路线；按最新对话，最长战斗15分钟，商店从初期即可刷新全部普通品质，不添加关卡购买门槛。',
'## 一、结论与口径',
'原价格与总奖励脱节：同一模型下，旧配置20关灰装等价购买力约'+result.baseline[0].points[0].powerCurrent.mean.toFixed(1)+'件，150关紫装约'+result.baseline[0].points.find(row=>row.stage===150).powerCurrent.mean.toFixed(1)+'件。新配置将20/40/80/150关压回约一套当前品质、1～2件下一品质，同时留下强化、材料、天赋和属性商店支出。',
'这里的「装备等价购买力」=(当前余额+历史实际购装支出)/当前品质普通部位单价，等价于累计收入减去所有已发生的非购装支出。它是累计价格尺度，历史支出不能再次消费。当前现金单独列出；免费装备不折算成额外现金，只有实际分解后记收入。六部位整套含一件1.25倍价格武器，因此真实整套成本为6.25倍普通部位单价，不能把6件等价购买力写成必定买齐一套。',
'## 二、装备和分解',
table(['品质','普通部位单价','武器单价','六部位整套','六件从1级强化至满级金币'],analysis.sets.map(row=>[['灰','绿','蓝','紫','橙'][row.grade-1],amount(row.body),amount(row.weapon),amount(row.sixParts),amount(row.maxEnhanceGold)])),
'分解返还=向下取整(装备配置售价×2%)；不返还历史强化金币或朱砂。普通灰/绿/蓝/紫/橙部位分别返22/74/360/2,000/11,000，武器相应按自身售价计算。买入再分解必定亏损，不存在循环套利。系统专属免费装备保留原300回收标价、现返6，避免给免费赠品制造高额套现收益；不进入普通随机商店池。',
'各品质强化costBase由80/120/180/260/380改为100/240/650/2,500/9,000，单次仍按ceil(costBase×1.1^(当前等级-1))。品质属性倍率、每级6%成长、5/10/15/20/25级上限及朱砂公式不变。角色进阶仍只扣对应碎片，不虚构金币费用；天赋和属性商店价格不改，实际费用全部计入账本。',
'## 三、收入、道具与供应',
'通关仅发基础金币。基础金币=实际配置分钟数×静态关卡每分钟金币曲线，取最近的5金币；曲线节点1/10/20/40/80/150/200关分别为30/55/85/160/500/1,400/2,100金币/分钟。运行表已填入最终数值，不增加运行时曲线计算，不读取玩家战力动态改价。',
table(['关卡','配置分钟','基础金币'],analysis.efficiency.map(row=>[row.stage,row.minutes.toFixed(2),amount(row.base)])),
'精英固定金币仍为ceil(关卡/10)×5，Boss额外+5；普通怪不新增金币。探索概率、精英/Boss宝箱来源和装备条件品质权重不改。普通宝箱仍每次只抽一种奖励：金币/词条/消耗品/装备/碎片=30/30/10/25/5；前4关仍为30/30/10归一化。当前工程并行更新的Boss箱排除词条已计入最终模拟，未覆盖该脚本。',
'宝箱金币数按章节增长；消耗品奖励数量在51关前为1、51～110关为2、111关起为3。子池权重为朱砂75、复活币5、宝图4、招财猫2、糯米4、水银3、金刚4、传送3。保留原奖励种类，增加中后期材料供应；只改数量和子池分配。商店朱砂商品权重×4，其他商品权重不动，新增道具槽仍不产生装备。',
table(['道具','新单价'],Object.entries({20001:'指定角色碎片1',20002:'指定角色碎片2',20004:'朱砂',20005:'复活币',20006:'宝图',20007:'随机角色碎片',20008:'招财猫',20009:'糯米',20010:'水银',20011:'金刚',20012:'传送'}).map(([id,name])=>[name,amount(config.tables.consumableData[id].price)])),
'初始金币200；首日签到100，其余签到装备、复活币、碎片不改；每日活跃金币合计120，每周合计600，道具奖励和20/50/80/100/120门槛不变。普通成就金币约为旧值20%，最低20且按5取整；特殊装备与解锁奖励不改。侧边栏30，金币广告配置40（现有三倍领取入口实际为120/次），只在独立广告情景计入。',
'招财猫售价27,000，只对胜利基础通关金币增加一份，失败不返道具，不影响怪物、宝箱、任务或拾取奖励。末关额外奖励31,500，单独购入的盈亏平衡胜率约85.7%，适合后期有把握时使用，前中期不值得常态购买。免费获得的猫仍有价值。发现原广告补发会再次乘猫，已对gameView.ts做最小修正：猫单独2份，广告单独2份，两者合计3份基础金币；重复广告事件仍幂等。局内战利品的广告翻倍沿用原结算，不扩大猫的作用范围。',
'## 四、商店与获取长尾',
'保留12槽：4装备专槽+4混合槽+4消耗品专槽。混合槽不保证装备，因此装备抽取机会最多8次，不能按12次计算。每槽每批购买1件；日常刷新保持原逻辑，广告整店刷新上限由5降为3。非装备原有广告恢复购买保留，独立广告账号没有默认使用全部额外恢复额度。',
'所有普通品质初期均可刷新。装备条件品质分布仍为42.5%/32.5%/22.5%/2%/0.5%，单件武器相对同品质普通防具权重为50%；这是抽到装备之后的条件概率，不是整次商店至少出现一次的概率。实际整店概率使用正式商店抽样另列。',
table(['正式商店刷新样本数','每次平均装备数','整次至少1件紫装','整次至少1件橙装'],[[analysis.shop.samples,(analysis.shop.counts.equipment/analysis.shop.samples).toFixed(2),percent(analysis.shop.purpleRefreshRate),percent(analysis.shop.orangeRefreshRate)]]),
'## 五、批量模拟结果',
'固定种子20261027；高活跃主情景1,200账号，普通/高失败/无签到套/装备优先/独立广告/固定刷第一关各500账号，共4,200候选账号；旧配置对照600账号。尝试失败和重复挑战计入对局次数，日周任务按真实TaskSystem进度、前置、领取和周期结算；不预支后续周奖励。真实Shop/Box/Gear/Sign代码负责抽取、扣费、入库，所有账号逐节点核对现金守恒。',
table(['关卡','累计收入均值','累计支出均值','当前余额均值','累计购装资金等价当前品质','当前现金可买当前品质','累计购装资金等价下一品质'],main.points.filter(row=>anchors.includes(row.stage)).map(row=>[row.stage,amount(row.totalIncome.mean),amount(row.totalSpent.mean),amount(row.balance.mean),row.powerCurrent.mean.toFixed(2),row.cashCurrent.mean.toFixed(2),row.powerNext.mean.toFixed(2)])),
table(['关卡','购买力P10/P50/P90','实际穿戴达到目标品质六部位','曾获取目标及以上品质六部位','平均强化等级','天赋等级中位数','角色星级中位数'],main.points.filter(row=>anchors.includes(row.stage)).map(row=>[row.stage,[row.powerCurrent.p10,row.powerCurrent.p50,row.powerCurrent.p90].map(x=>x.toFixed(2)).join('/'),percent(row.allPartsAtTarget),percent(row.seenAllParts),row.meanEnhance.mean.toFixed(1),row.talent.p50,row.star.p50])),
'「实际穿戴」会保留暂时更强的低品质高强化装备；「曾获取」包括已获得但未穿戴的较高品质候选，不包括只见过却未购买的商店商品。两者均不是价格购买力。低运气账号不能被均值保证，仍可能缺武器或特定部位。',
table(['情景','尝试/日','基础胜率','到20关/200关天数中位数','20灰/40绿/80蓝/150紫购买力均值','200关平均强化'],result.results.filter(row=>row.profile!=='farm').map(row=>[row.assumptions.name,row.assumptions.games,percent(row.assumptions.win),row.points[0].day.p50+'/'+row.points.at(-1).day.p50,row.points.filter(point=>[20,40,80,150].includes(point.stage)).map(point=>point.powerCurrent.mean.toFixed(2)).join('/'),row.points.at(-1).meanEnhance.mean.toFixed(1)])),
'高失败账号到达同一关卡花费更多自然日，获得更多真实日常和商店机会，所以按「到达节点」比较时资金未必更少；其推进天数显著更长，不能将此解释为失败刷钱更优。无签到套情景仅保留首日现金，后续签到装备及碎片全部不计；200关仍可形成紫装为主的散件成长。',
'模型消费偏好：普通账号预留累计现金40%用于装备，装备优先55%；这是明确的玩家行为假设，游戏里没有预留、价格门槛或强制消费比例。其余预算用于实际天赋、属性升级、强化、材料与道具。若玩家完全不养成或长期囤币，现金购买力会更高，不能宣称所有消费习惯都满足同一个6件目标。',
'## 六、养成与效率核验',
'额外120个主情景账号用实际装备属性、星级、天赋和属性商店购买等级重建正式CharacterAttributeState；固定同一常规局内构筑，与现有独立关卡设计使用的散件参照比较，排除套装召唤。',
table(['关卡','输出相对参照P10/P50','有效生命相对参照P10/P50'],growth.points.filter(row=>[20,40,80,100,150,200].includes(row.stage)).map(row=>[row.stage,row.dpsRatio.p10.toFixed(2)+'/'+row.dpsRatio.p50.toFixed(2),row.ehpRatio.p10.toFixed(2)+'/'+row.ehpRatio.p50.toFixed(2)])),
'20/40/150关典型账号接近参照，200关紫装为主的典型账号高于原参照，无需把橙装作为数值前提。80～100关输出约为参照的86%～87%、有效生命约90%，是需要实机重点观察的换装过渡区；表中胜率并非由该输出反推，也不是实测通关率。不将经济模拟冒充战斗AI、走位或伤害实测。',
'效率下表计入基础金币、精英/Boss固定金币、探索和掉落箱金币；统一82%胜率，失败耗时按配置时长60%、失败暂存战利品丢失。无主动付费道具时该局金币无购买支出，未分摊账号长期养成成本；任务/签到/分解不作为重复单局固定收益。实际长期各类支出另见账本。',
table(['关卡','每次尝试预期金币','每分钟预期金币','每点体力预期金币'],analysis.efficiency.map(row=>[row.stage,row.expectedAttemptGold.toFixed(1),row.expectedMinuteGold.toFixed(1),row.expectedStaminaGold.toFixed(1)])),
'从1关到200关，单位时间和单位体力收益明显递增。即使把第一关按更高96%胜率、后期按50%胜率比较，高关基础收入的量级仍有优势；实际Boss提前结束、传送和老账号清场速度应结合实机耗时复核。每局仍12体力，120库存、每600秒恢复1；正式体力方法验证10局/日无广告和13局/日三次体力广告均可持续，不把首次满体力当额外长期收入。',
'## 七、明细与边界',
table(['关卡','基础通关','怪物金币','宝箱金币','任务金币','签到','侧边栏','分解','累计购装','强化金币','朱砂购买','天赋','属性商店','碎片购买','其他道具'],main.points.filter(row=>anchors.includes(row.stage)).map(row=>[row.stage,...['clear','monster','box','task','sign','sidebar','salvage'].map(key=>amount(row.income[key])),...['gear','enhance','material','talent','upgrade','fragment','consumable'].map(key=>amount(row.spent[key]))])),
'基础假设：主情景82%基础胜率、8%重复挑战；普通72%/12%，高失败50%/18%；复活币库存可带来45%失败挽救概率。精英击杀90%，黑夜Boss击杀45%，白天胜利时击杀Boss；掉落箱拾取92%，额外探索箱平均1（普通0.7），拾取90%。任务中技能、角色等级、捕获点等频率为模型假设，奖励领取规则运行正式代码。最终模型已接入并行工作新增的Boss宝箱分类。',
'本轮价格基线以散件养成为主，不保证五件套。局内随机金币增益/完整走阴五件套的条件掉金币不预支为固定收入，实际成套后只会产生额外优势；金币升级最高24%对当前1金币基础值逐件向下取整仍为1，不按聚合总额虚增24%。特定套装刷金与极端局内词条组合需要实测。商店广告恢复道具购买属于额外选择，核心无广告场景不依赖它。',
'本轮不调整200关波次、15分钟时长、精英/Boss数量与固定金币公式、怪物属性、技能、套装机制、角色/天赋强度和商店品质购买资格。并行的其他脚本及技能资源改动保留，未纳入本轮经济变更归属。',
'## 八、文件和验证',
'源表：物品表.xlsx、地图关卡表2.xlsx、游戏基础参数.xlsx、每日签到表.xlsx、任务表.xlsx、商店表.xlsx；对应JSON：mapData、globalDropData、equipmentData、equipmentGrowthData、consumableData、gameRules、dailySignData、taskData、taskActivityRewardData、shopGoodsPoolData。源表经项目正式导表器导出后与模型逐字段一致，再同步两个目录；保留原样式、公式缓存和所有非目标原生部件。',
'复算入口：node outputs/economy-v3-20261027/run.cjs；成长对照：node outputs/economy-v3-20261027/growth-check.cjs；效率与套装成本：node outputs/economy-v3-20261027/analyze.cjs。候选配置在config.cjs，输入快照在backup；results.json包含所有情景P10/P50/P90、现金和完整分类账。changes.json逐字段记录前后值，verification.json记录范围校验，workbook-verification.json记录源表校验。以上脚本只读项目配置，author/sync是已完成的写入步骤，不应当作日常复算入口反复覆盖工作。',
'验证：npm run typecheck通过；经济相关12组测试共151项通过，新增招财猫与广告叠加幂等测试。签到测试更新首日100金币预期后，其余两个旧界面模拟问题（缺少道具显示依赖、Promise模拟缺少catch）在操作前配置下同样可复现，见sign-baseline.log；未修改无关业务脚本来掩盖失败。Cocos MCP initialize/tools/list通过，共16工具；未运行引擎内整局实战，因此不宣称200关实测通关验收完成。',
];
fs.writeFileSync(path.join(root,'配置表_程序/关卡经济实施说明.md'),sections.join('\n\n')+'\n','utf8');
/** 最终工作簿副本放独立输出中，供审阅与源目录逐字节核对。 */
const deliverables=path.join(__dirname,'deliverables');
fs.mkdirSync(deliverables,{recursive:true});
for(const [file] of require('./authored-workbooks.json'))fs.copyFileSync(path.join(root,'配置表_程序',file),path.join(deliverables,file));
console.log('实施说明与配置范围核验已生成。');
