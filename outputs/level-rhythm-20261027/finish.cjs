'use strict';
/** 文件、路径、断言与摘要工具。 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
/** 唯一工程及配置目标，不提供运行目录写入入口。 */
const root = path.resolve(__dirname,'../..');
const sourceDir = path.join(root,'配置表_程序');
const generated = path.join(__dirname,'generated-json');
const plan = JSON.parse(fs.readFileSync(path.join(__dirname,'plan.json'),'utf8'));
const results = JSON.parse(fs.readFileSync(path.join(__dirname,'validation.json'),'utf8'));
/** 排除未调整的前十关，核对成型以后仍有Boss挑战窗口及双Boss单发叠压。 */
for(const row of results.combat.filter(value=>value.scenario==='正常散件'&&value.id>10)){
    if(results.stages[row.id-1].daytime){
        assert.ok(row.maturityUpperBound!==null,`本关经验不足以完成参照Build ${row.id}`);
        for(const boss of row.bosses) assert.ok(row.maturityUpperBound+boss.ttk+10<=results.stages[row.id-1].seconds,`成型后的Boss窗口不足 ${row.id}`);
    }
    if(row.twoBossSingleHitOverlap!==null) assert.ok(row.twoBossSingleHitOverlap<row.hp*.5,`双Boss单次命中叠压过高 ${row.id}`);
}
/** 只有本轮计算并验证过的关卡表允许落入源JSON目录。 */
const names = Object.keys(plan.tables);
for (const name of names) {
    /** 候选JSON必须成功解析，波次内容还须与计算计划完全一致。 */
    const file = `${name}.json`;
    const actual = JSON.parse(fs.readFileSync(path.join(generated,file),'utf8'));
    if (name.startsWith('spawnWaveData')) assert.deepEqual(actual,plan.tables[name],`波次导出偏差 ${name}`);
    fs.copyFileSync(path.join(generated,file),path.join(sourceDir,'gameConfig',file));
}
/** 保存所有将来需要加载的新表名，本轮不执行脚本改动或资源同步。 */
fs.writeFileSync(path.join(sourceDir,'地图波次/新增波次加载清单.txt'),Array.from({length:190},(_,index)=>`spawnWaveData${index+11}`).join('\n')+'\n','utf8');
/** 各里程碑的关卡、属性、经济与未验收事项。 */
const selected = [10,20,30,50,80,100,150,151,170,180,199,200];
const round = value => Number(value.toFixed(2));
const milestones = results.stages.filter(row=>selected.includes(row.id)).map(row=>{
    /** 同节点正常散件参照，Boss时间含护甲及半场倍率。 */
    const combat = results.combat.find(value=>value.id===row.id&&value.scenario==='正常散件');
    return `| ${row.id} | ${row.seconds} | ${row.waves} | ${row.elite} | ${row.boss} | ${row.clusterPulses} | ${row.bossTimeline.map(boss=>boss.at).join('/')} | ${combat.bosses.map(boss=>round(boss.ttk)).join('/')} |`;
}).join('\n');
/** 对比同种子普通玩家且无签到套的六部位齐备概率。 */
const ordinaryEconomy = results.economy.find(row=>row.games===12&&!row.sign);
const probabilities = ordinaryEconomy.after.milestones.map((row,index)=>`| ${row.id} | ${round(ordinaryEconomy.before.milestones[index].allPartsAtTargetQuality*100)}% | ${round(row.allPartsAtTargetQuality*100)}% |`).join('\n');
/** 自然生成资源与宝箱规则保持既定语义，新增精英/Boss的固定勾玉已在通关基数中抵消。 */
const boxesBefore = results.baseline.reduce((sum,row)=>sum+row.enemyBoxes,0);
const boxesAfter = results.stages.reduce((sum,row)=>sum+row.enemyBoxes,0);
const report = `# 200关关卡节奏迭代说明（源表待同步版）

日期：2026-10-27。范围：仅调整配置表_程序下关卡源表、生态表与对应JSON，以及本轮独立输出工具和记录。业务脚本未改，assets/res/gameConfig未改。本轮配置尚未生效，不影响当前演示包。

## 同步前必须处理的加载限制

当前assets/script/cfg/dataConfig.ts的REMOTE_CONFIG_TABLE_NAME_LIST只登记spawnWaveData1～10。本轮新增spawnWaveData11～200，只复制JSON到运行目录不能加载。需要用户后续通知同步时，一并补充表名登记；完整名单见地图波次/新增波次加载清单.txt。此登记尚未修改，不能宣称现在已经能在引擎内运行新关卡。未来同步必须同时带上地图表、生态表和190张波次表，并回归存档与双Boss表现。

## 源表与导出

- 地图关卡表2.xlsx：保留唯一id、bigLevel、smallLevel、levelName公式及其他系统配置；11～200关分别指向同编号spawnWaveData。
- 地图波次/1.xlsx及spawnWaveData1～10.json保持原样。源地图第2关原为白天却没有Boss，修正为黑夜map_1，与目前运行版和新手规则一致。
- 地图波次/关卡11-20.xlsx至关卡191-200.xlsx共19个工作簿，每本10张波次表；JSON直接由项目正式导表器导出，没有另写导出格式。
- 怪物生态表.xlsx：20～29关青蛙仅零散出现，移除其提前进入集群的候选；30关以后沿用生态规则。青铜、钟怪禁止集群。
- 普通波不再靠十阶段取模扰动数量，phaseCountMultipliers均为十个1；数量、时机、持续时间、集群方向直接填写各自波次表。
- 关卡总时长依旧等于最后常规波的startTime+30秒；末波持续30秒，全程连续刷新，没有另加计时系统。

## 本轮计算建议与节奏

以下时间、次数与倍率均是本轮计算建议，尚待引擎实测，不是用户逐项确认的固定值。前10关保留现有节奏；10/30/50/80/100/130/160/180关时长锚点为600/630/660/720/750/810/870/900秒，中间以5秒精度平滑过渡，180关以后封顶900秒。

章内按引入恢复、集群试压、精英考核、错峰围攻、白天讨伐、持续怪潮、双峰夹击、多点考核、终局生存、白天章末安排。后期增加精英组和集群方向，集群整组避开精英/Boss出生前20秒至后25秒，组间至少30秒；常规怪在考核附近降低投放密度。每次集群最多100只，场上总敌人上限仍沿用原配置，不用无限堆怪制造难度。

白天Boss改为单局38%或44%时点主动登场；保留单Boss胜利语义，未增加双Boss全杀任务。151关起黑夜分67%/81%时点投放两只Boss，单局总量不超过2，即使前一只未死也不会累计超过两只；该上限不含GM主动刷怪。黑夜仍只要求生存到天亮。两只Boss不是强制击杀目标，也不保证玩家一定同时遇到两只。

| 关 | 时长秒 | 总波数 | 精英总数 | Boss总数 | 集群脉冲次数 | Boss时点秒 | 成型基线单只Boss理论TTK秒 |
|---|---:|---:|---:|---:|---:|---|---|
${milestones}

精英总数按章节约2～7只，分成2～4个考核组；每个独立配置行一只，相邻3秒错开。实际精英种类仍由现有加载器按波次编号在生态eliteIds中轮换，真实结果保存在validation.json的eliteTimeline中。固定UI及开局50秒蜘蛛规则未改。

## 玩家成长反推

使用现有balanceV1模型的正式CharacterAttributeState、EquipmentData、TalentData、技能伤害快照和护甲公式；模型配置读取重定向到本轮源表导出目录。只在模型中排除套装属性和系统赠品贡献，游戏脚本没有变化。20关灰装5级、40关绿装4级、50关绿装10级、80关蓝装6级、100关蓝装15级、150关紫装8级、200关紫装18级；角色进阶、天赋与局外属性按真实配置计算。跨品质过渡关使用相邻节点输出插值，属于静态设计参照，不读取当前账号装备动态追平。

普通怪倍率通过二分反推，使后半场有效生命清理负荷约为正常成型散件群体输出的70%～86%；计算每只怪实际出生时刻、生命、护甲、波次倍率和半场倍率。精英约9～14秒单体考核；Boss同时反推生命与护甲，再用单次接触伤害约不超过基线生命14%的条件限制倍率。实际Boss TTK因此可低于最初160秒左右的软目标，表中使用最终导出数据计算，而不是照抄目标值。

伤害输出假设70%有效命中、四把4级武器；这不是开局伤害。另算三把3级偏弱构筑和五把4级强势构筑，分别记录升级预算与输出。按普通怪70%击杀拾取、不计宝箱词条计算成型阶段的上界：20/50/100/150/200关约为492/528/525/510/540秒；上述白天节点在成型后仍留有理论Boss击杀时间及10秒结算余量。Boss首次登场时通常尚未完全成型，真实随机选牌、走位与击杀延迟仍需实测，不能把经验预算当成必然拿到指定Build。

同时读取Boss当前解锁技能、环形弹幕等级、预警、冷却及单次命中参数，按正式护甲减伤计算。151及199关正常散件参照下，两只Boss各命中一次最大伤害技能的合计约占生命39%/38%；这不是整轮全弹命中或持续地火的总伤害，空间叠加仍需引擎验证。前10关未重新平衡，第10关到第11关保留章末考核后恢复段，并引入灯笼生态，不能把所有关卡说成严格单调难度。

## 奖励与经济

维持精英/Boss每只必掉固定勾玉和一个宝箱。新增敌人固定勾玉从本关基础通关勾玉中抵消，在收齐全部固定敌人掉落且未用招财猫的口径下，各关固定勾玉总量与旧版一致；黑夜不击杀Boss、漏掉精英或使用招财猫时，实际收益不等价。招财猫仍只翻倍调整后的基础通关勾玉，未改道具机制。

完整推进200关的配置内敌人宝箱总数由${boxesBefore}增至${boxesAfter}，不含额外探索。奖励类型概率与装备品质投放点未改。新增宝箱提高装备与材料供给，不能把它说成经济完全不变。按固定种子20261026、每组200账号、普通12局/补给16局每日、有/无签到套，共4组前后对照；账号推进全部成功、满活跃、每局额外探索2箱是显式假设，不是实测胜率。80/100节点目标品质为蓝，150/200为紫，以下仅表示六部位目标品质齐备，不代表全身满强化或签到紫装等同普通紫装。

| 节点 | 原配置齐备率（普通无签到套） | 新配置齐备率（普通无签到套） |
|---|---:|---:|
${probabilities}

强化材料仍是主要瓶颈，未改商店、物品价格、经验升级表、体力或签到奖励来强行补齐理想装备。更长对局按每次12体力沿用原规则，12/16局只是入场供给，不承诺玩家每天有足够时间打完全部15分钟关。

## 验证与剩余工作

- 全200关按正式EnemySpawnData解析，验证时长、全程连续刷怪、末波30秒、怪物引用、集群预算、青铜/钟怪禁用集群、精英数量、白天单Boss、黑夜总量最多2、固定勾玉及半场负荷舍入误差。
- 11～200关共${results.uniqueTimelines}种独立时间结构，波次数、精英阶段和集群安排不再只复用9/10模板。
- 正式导表结果验证通过；npm run typecheck通过。${results.protectedFiles}个演示配置及业务脚本文件摘要与本轮开始时一致。
- 尚未修改加载清单，也未同步运行目录，因此没有进行新配置引擎试玩、手机性能、多Boss血条/场景过渡/死亡拾取及读档实测；这些是后续生效前的必要验收项。数值模型不含空间走位、弹丸重叠与真实胜率。

## 复算与回滚

支持文件位于outputs/level-rhythm-20261027。build.cjs基于本轮backup生成plan.json；author.mjs使用表格工具修改源表并用正式导表器生成隔离JSON；verify.cjs执行200关检查和经济仿真；finish.cjs只把已验证关卡JSON写入配置表_程序/gameConfig，且检查保护目录。不要运行旧balance-v2/configure.mjs或旧export-map.cjs，它们包含写入运行目录的同步逻辑。

本轮原地图源表、生态源表、前十关波次和旧JSON保存在该目录backup。若回滚，先保存后续人工改动，再按本轮清单恢复对应源文件；新章节工作簿和JSON应按清单单独处理，不要整目录覆盖其他协作内容。本轮未提交版本库，也不自动同步运行目录。
`;
fs.writeFileSync(path.join(sourceDir,'关卡迭代说明.md'),report,'utf8');
/** 更新旧说明中已过期的复用口径，其余字段文档保持原样。 */
const waveNotesPath = path.join(sourceDir,'地图波次/怪物波次说明.md');
let notes = fs.readFileSync(path.join(__dirname,'backup/地图波次/怪物波次说明.md'),'utf8');
notes = notes.replace('关卡已扩充至1-40；11～40关按昼夜复用9／10波次模板。普通关卡配置`monsterEcologyId`后，普通怪ID作为数量预算占位，实际物种由独立生态表分配；支线精英池仍使用`ecologyMonsterIds`。原有波次时间、数量和集群方向数保持。无尽源表为`无尽.xlsx`，继续使用显式怪物ID。',
    '关卡源表已扩充至1-200；11～200关使用同编号独立波次表，分19个章节工作簿保存。普通怪ID仍作为预算占位，由monsterEcologyId对应生态池分配；精英类型按波次编号轮换。前十关保持原节奏，后续逐步延长到最长900秒。当前仅源表更新，运行目录未同步；新增表名还需后续补充加载清单，详见[关卡迭代说明](../关卡迭代说明.md)。无尽.xlsx保持原样。');
notes = notes.replace('## 第一大关当前配置','## 前十关保留配置');
notes = notes.replace('- 白天 Boss 固定首行、0 秒生成','- 前十关白天 Boss 固定首行、0 秒生成');
notes = notes.replace('- 普通波次表`baseMultiplier`统一为1；前十关`globalMultiplier`从1递增至3.5，新增关卡以3.5为基础每关增长1.2%。具体机制、数值与验收见[怪物配置调优实施记录](../../待处理事项/怪物配置调优实施记录.md)。',
    '- 前十关普通波次baseMultiplier保持原值；11～200关分波填写压力倍率，结合静态关卡全局倍率和普通怪独立倍率计算。不得把globalMultiplier单独当成普通怪最终强度。推导、经济变化和待验收项见[关卡迭代说明](../关卡迭代说明.md)。');
fs.writeFileSync(waveNotesPath,notes,'utf8');
const mapNotesPath = path.join(sourceDir,'地图关卡表.md');
notes = fs.readFileSync(path.join(__dirname,'backup/地图关卡表.md'),'utf8');
notes = notes.replace('`spawnWave` 当前填写 `spawnWaveData1`～`spawnWaveData10`，对应 `地图波次/1.xlsx` 内的十张工作表。',
    '`spawnWave`源表填写`spawnWaveData1`～`spawnWaveData200`；前十关在`地图波次/1.xlsx`，后续按十关存放于章节工作簿。本轮尚未同步运行目录，新增波次还需后续补充配置加载清单。');
notes = notes.replace('当前各关为 2。','当前各关为 12。');
notes = notes.replace('后续新增关卡为270秒。','后续关卡随本关首组固定精英的时间配置，详见独立波次。');
fs.writeFileSync(mapNotesPath,notes,'utf8');
/** 表格库产生的检查中间文件移入输出目录，不混入策划源表目录。 */
const workbooks = JSON.parse(fs.readFileSync(path.join(__dirname,'authored-workbooks.json'),'utf8'));
for(const relative of workbooks){
    const inspection = path.join(sourceDir,relative+'.inspect.ndjson');
    if(relative==='地图关卡表2.xlsx') continue;
    if(fs.existsSync(inspection)) fs.renameSync(inspection,path.join(__dirname,relative.replaceAll('/','_')+'.inspect.ndjson'));
}
/** 任何阶段都不得改变演示配置或业务脚本；同时检查新增和删除文件。 */
const protectedBefore = JSON.parse(fs.readFileSync(path.join(__dirname,'protected-before.json'),'utf8'));
const protectedNow = {};
for(const directory of ['assets/res/gameConfig','assets/script']) for(const name of fs.readdirSync(path.join(root,directory),{recursive:true})){
    const relative = path.join(directory,name).replaceAll('\\','/');
    if(fs.statSync(path.join(root,relative)).isFile()) protectedNow[relative]=crypto.createHash('sha256').update(fs.readFileSync(path.join(root,relative))).digest('hex');
}
assert.deepEqual(protectedNow,protectedBefore,'保护目录变化，保留用户修改并显式核查');
/** 写入实际交付清单与最终保护核验。 */
const changedFiles = [...workbooks.map(file=>'配置表_程序/'+file),...names.map(name=>'配置表_程序/gameConfig/'+name+'.json'),
    '配置表_程序/关卡迭代说明.md','配置表_程序/地图波次/新增波次加载清单.txt','配置表_程序/地图关卡表.md','配置表_程序/地图波次/怪物波次说明.md','配置表_程序/地图关卡表2.xlsx.inspect.ndjson'];
fs.writeFileSync(path.join(__dirname,'changed-files.json'),JSON.stringify(changedFiles,null,2)+'\n','utf8');
fs.writeFileSync(path.join(__dirname,'protection-final.json'),JSON.stringify({unchanged:true,files:Object.keys(protectedNow).length,sourceOnly:true},null,2)+'\n','utf8');
console.log(`已写入${names.length}份源JSON；演示目录与业务脚本${Object.keys(protectedNow).length}份文件保持原样。`);
