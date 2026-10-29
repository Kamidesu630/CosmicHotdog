'use strict';
/** 文件、路径和项目正式模块。 */
const fs=require('node:fs'),path=require('node:path');
const {read,growth,tier,loader}=require('../level-rhythm-20261027/model.cjs');
/** 本轮独立目录、所有变更表和原始备份。 */
const out=__dirname,root=path.resolve(out,'../..'),tables={},before={};
const names=['mapData','unitData','monsterEcologyData','enemySkillData','deathCharge','waveBarrage','radialBarrage','summonUnits',...Array.from({length:200},(_,i)=>'spawnWaveData'+(i+1))];
fs.mkdirSync(path.join(out,'backup-json'),{recursive:true});
for(const name of names){before[name]=fs.existsSync(path.join(out,'backup-json',name+'.json'))?JSON.parse(fs.readFileSync(path.join(out,'backup-json',name+'.json'),'utf8')):read(name);tables[name]=structuredClone(before[name]);fs.writeFileSync(path.join(out,'backup-json',name+'.json'),JSON.stringify(before[name],null,2),'utf8');}
/** 节点间线性成长，所有属性独立插值。 */
function curve(points,id){for(let i=1;i<points.length;i++)if(id<=points[i][0])return points[i-1][1]+(points[i][1]-points[i-1][1])*(id-points[i-1][0])/(points[i][0]-points[i-1][0]);return points.at(-1)[1];}
/** 与正式导表器一致，业务小数保留两位。 */
const round=value=>Math.round(value*100)/100;
/** 所有亚种复用现有美术资源，但使用独立对象池键和技能实例。 */
function variant(id,base,name,skills){tables.unitData[id]={...structuredClone(tables.unitData[base]),key:'enemy_elite_'+id,name,useSkill:skills};}
variant(211,201,'波纹鬼卷轴',[211]);variant(212,201,'弹幕鬼卷轴',[212]);variant(213,201,'强化鬼卷轴',[213]);variant(214,201,'强化波纹鬼卷轴',[214]);variant(215,201,'狙击鬼卷轴',[215]);
variant(221,203,'强化鬼婆',[221]);variant(222,203,'远程召唤鬼婆',[222]);variant(223,203,'随机召唤鬼婆',[223]);
/** 技能表内采用唯一行键，编号与等级仍由正式工厂解析。 */
function addSkill(id,type,table,row){tables.enemySkillData[id]={skillType:type,table,damageType:'RANGED',activationType:'ACTIVE'};tables[table][Math.max(...Object.keys(tables[table]).map(Number))+1]={skillId:id,level:1,...row};}
/** 波纹以瞄准为中心发射三道，狙击使用单道长射程和更长预警。 */
for(const [id,name,length,count,reaction,cooldown]of [[211,'弱化波纹齐射',800,3,1.5,9],[214,'强化波纹齐射',1400,3,1.5,9],[215,'狙击波纹齐射',6000,1,2.5,14]])addSkill(id,'waveBarrage','waveBarrage',{name,damage:360,cooldown,reaction,searchRange:length,triggeredAnimationDuration:.5,barrageCount:count,barrageLength:length,barrageWidth:65,edgeRadius:10,rounds:1,barrageAngle:60});
/** 三发大弹幕直接发射，不附带Boss的分裂弹。 */
addSkill(212,'radialBarrage','radialBarrage',{name:'弱化散弹齐射',damage:300,cooldown:10,reaction:1,searchRange:800,triggeredAnimationDuration:.5,projectileCount:3,projectileSpeed:200,projectileRange:800,projectileAngle:60,bulletId:3,rounds:1,roundInterval:1});
addSkill(216,'radialBarrage','radialBarrage',{name:'冲锋附加环形弹幕',damage:240,cooldown:1,reaction:0,searchRange:450,triggeredAnimationDuration:.5,projectileCount:8,projectileSpeed:100,projectileRange:450,rounds:1,roundInterval:1});
addSkill(213,'deathCharge','deathCharge',{...structuredClone(Object.values(tables.deathCharge).find(r=>r.skillId===201)),name:'强化鬼卷轴冲撞',extraBarrageId:216,extraBarrageLevel:1});
/** 参数展开后重新锁定编号，避免复制原技能编号。 */
Object.values(tables.deathCharge).at(-1).skillId=213;
/** 普通鬼婆召唤蜘蛛与狼，强化后替换为狼与灯笼。 */
Object.assign(Object.values(tables.summonUnits).find(r=>r.skillId===306),{summonUnitIds:[110,101],summonCounts:[3,2]});
addSkill(221,'summoner','summonUnits',{name:'强化鬼婆召唤',reaction:0,cooldown:14,searchRange:600,radius:80,summonUnitIds:[101,152],summonCounts:[3,2],spawnRadius:40,triggeredAnimationDuration:.5});
for(const [id,name,random]of [[222,'定点自爆召唤',false],[223,'随机定点召唤',true]])addSkill(id,'summoner','summonUnits',{name,reaction:3,cooldown:18,searchRange:900,radius:100,summonUnitIds:[152],summonCounts:[6],spawnRadius:85,triggeredAnimationDuration:.5,anchorTarget:1,...(random?{randomSummonMin:6,randomSummonMax:10}:{})});
/** 首领生命曲线先校准前十关，再连续连接后续章节。 */
const bossHp=[[1,160000],[4,180000],[5,220000],[10,300000],[20,380000],[50,500000],[100,850000],[150,1150000],[200,1450000]];
/** 正常成型散件输出参照，仅作清怪预算；前二十关天赋、升星和商店为零。 */
const references=[1,10,20,30,50,80,100,150,200].map(id=>{
const profile={...tier(id),...(id<=20?{talent:0,star:0,upgrade:0}:{}),...(id<=10?{enhance:1,fullGear:false}:{})};
const p=growth.player(profile,growth.builds[1]);return {id,profile,hp:p.state.get('maxHp'),armor:p.state.get('armor'),...growth.output(p,growth.builds[1],0,false)};});
/** 正式解析器读取本轮内存配置。 */
const Stage=loader(name=>Object.hasOwn(tables,name)?tables[name]:read(name));
const runtime=id=>{const stage=Object.assign(new Stage(),{_mapId:id,_battleMode:'normal'});stage.buildSpawnRuntime();return stage._currentStageRuntime;};
/** 逐关保留时长与波次顺序，新增中场精英并统一属性来源。 */
for(let id=1;id<=200;id++){
const map=tables.mapData[id],ecology=tables.monsterEcologyData[map.monsterEcologyId],rows=Object.values(tables[map.spawnWave]);
const duration=Math.max(...rows.filter(w=>!w.bossWave).map(w=>w.startTime))+30;
map.controlDifficultyMultiplier=map.globalMultiplier;map.globalMultiplier=1;map.normalWaveMultiplier=1;map.enemyMaxCount=250;map.phaseCountMultipliers=Array(10).fill(1);
map.normalAttributeMultiplier=[round(curve([[1,1],[2,1.1],[3,1.65],[4,1.9],[5,2],[10,2.4],[20,2.7],[50,3.5],[100,4.7],[150,5.5],[200,6.3]],id)),round(curve([[1,1],[3,1.3],[10,1.8],[20,2.2],[50,3.2],[100,4.5],[200,6]],id)),round(curve([[1,1],[20,1.1],[100,1.7],[200,2.2]],id)),1,1];
map.eliteAttributeMultiplier=[round(curve([[1,1],[3,1.8],[10,3],[20,4],[50,7],[100,12],[200,22]],id)),round(curve([[1,1],[10,1.8],[20,2.2],[100,4.5],[200,6]],id)),round(curve([[1,1],[20,1.5],[100,3],[200,4.5]],id)),1,1];
map.bossAttributeMultiplier=[round(curve(bossHp,id)/180000),round(curve([[1,1],[10,1.8],[20,2.1],[100,3.5],[200,4.5]],id)),round(curve([[1,1],[20,1.5],[100,2.5],[200,3.5]],id)),1,1];
/** 半场强化只增加新生怪，不再随技能或攻击上限重算生命。 */
map.secondHalfMultiplier=[1.25,1.15,1,1,1.15];map.secondHalfBossMultiplier=[1.1,1.1,1,1,1.15];
/** 前五十秒保留教学蜘蛛；其后增加狼群并从第六关引入飞龙。 */
ecology.clusterIds=id>=6?[110,101,108]:[110,101];ecology.clusterWeights=id>=6?[20,id<20?55:45,id<20?25:35]:[25,75];
/** 后期保留灯笼集群位置，飞龙主要挤占狼群比例。 */
if(id>=11){ecology.clusterIds.push(152);ecology.clusterWeights.push(15);}
/** 普通精英池按实际解锁节点替换，不再固定轮换触手模板。 */
ecology.eliteIds=id<=5?[201]:[...(id>=21?[213]:[201]),211,...(id>=26?[214]:[]),215,...(id>=11?[212]:[]),...(id>=11?[221]:[203]),...(id>=16?[222,223]:[])];
for(const row of rows)row.baseMultiplier=1;
/** 早期走位训练前移，不新增刷怪名额。 */
const clusters=rows.filter(row=>row.isClusterWave&&row.startTime>=50);
if(id>=3&&id<=10)for(let i=0;i<Math.min(2,clusters.length);i++)clusters[i].startTime=75+i*5;
if(id>=6){clusters[0].enemyId=[108];clusters[0].count=[clusters[0].count.reduce((sum,count)=>sum+count,0)];}
/** 第三关起在中场额外增加一只精英，既有精英考核保留。 */
if(id>=3)rows.push({startTime:Math.round(duration/2),enemyId:[201],count:[1],duration:0,isClusterWave:false,clusterWave:0,bossWave:false,hatred:true,clearPrevEnemy:false,baseMultiplier:1});
/** 原第三关末波含精英，拆出独立行，保证普通波与精英倍率各自明确。 */
const fixed=[];
for(const row of rows){if(row.enemyId.some(uid=>tables.unitData[uid].unitType==='enemy')&&row.enemyId.some(uid=>tables.unitData[uid].unitType==='elites')){
for(let i=row.enemyId.length-1;i>=0;i--)if(tables.unitData[row.enemyId[i]].unitType==='elites'){fixed.push({...structuredClone(row),enemyId:[row.enemyId[i]],count:[row.count[i]],duration:0});row.enemyId.splice(i,1);row.count.splice(i,1);}
}}
rows.push(...fixed);rows.sort((a,b)=>a.startTime-b.startTime||Number(b.bossWave)-Number(a.bossWave));
tables[map.spawnWave]=Object.fromEntries(rows.map((row,index)=>[index+1,row]));
map.eliteStartTime=id<=2?map.eliteStartTime:Math.min(...rows.filter(w=>w.enemyId.some(uid=>tables.unitData[uid].unitType==='elites')).map(w=>w.startTime));
}
/** 使用当前护甲公式估算每个四分之一时段的有效生命投放负荷。 */
function loads(id){const run=runtime(id),result=[0,0,0,0];for(const w of run.waveList)for(const e of w.enemySpawnList){const u=tables.unitData[e.enemyId];if(u.unitType!=='enemy')continue;for(let n=0;n<e.count;n++){const at=w.startTime+n*e.spawnInterval,s=at>=run.plannedDuration/2?run.secondHalfScaling:run.firstHalfScaling;result[Math.min(3,Math.floor(at/run.plannedDuration*4))]+=u.health*w.baseMultiplier*s.health*(1+u.armor*w.baseMultiplier*s.armor/1000);}}return result.map(v=>v/(run.plannedDuration/4));}
/** 只降低超出成型输出预算的密集波名额，避免人口堆积和第十关孤立高峰。 */
const tuning=[];
for(let id=3;id<=200;id++){
const map=tables.mapData[id],reference=curve(references.map(r=>[r.id,r.crowd]),id),beforeLoads=loads(id);
for(let pass=0;pass<3;pass++){
const load=loads(id),run=runtime(id);
for(const w of Object.values(tables[map.spawnWave])){
if(!w.enemyId.every(uid=>tables.unitData[uid].unitType==='enemy'))continue;
const q=Math.min(3,Math.floor(w.startTime/run.plannedDuration*4)),limit=reference*(q===0?.65:q===1?.75:.85),factor=Math.min(1,limit/load[q]);
if(factor<.99)w.count=w.count.map(count=>Math.max(1,Math.floor(count*factor)));
}
}
tuning.push({id,referenceCrowd:round(reference),beforeLoads:beforeLoads.map(round),afterLoads:loads(id).map(round)});
}
/** 本轮源表修改归属，全部导出仍使用项目正式转换器。 */
const workbooks=[['地图关卡表2.xlsx',['mapData']],['怪物表.xlsx',['unitData']],['怪物生态表.xlsx',['monsterEcologyData']],['技能系统/怪物技能/!怪物技能索引表.xlsx',['enemySkillData']],['技能系统/怪物技能/101_死亡冲撞.xlsx',['deathCharge']],['技能系统/怪物技能/105_波纹齐射.xlsx',['waveBarrage']],['技能系统/怪物技能/108_环形低速弹幕.xlsx',['radialBarrage']],['技能系统/怪物技能/302_召唤.xlsx',['summonUnits']],['地图波次/1.xlsx',Array.from({length:10},(_,i)=>'spawnWaveData'+(i+1))],...Array.from({length:19},(_,i)=>['地图波次/关卡'+(i*10+11)+'-'+(i*10+20)+'.xlsx',Array.from({length:10},(_,j)=>'spawnWaveData'+(i*10+j+11))])];
/** 原始工作簿备份独立于运行目录，生成失败不覆盖配置。 */
for(const[file]of workbooks){const target=path.join(out,'backup-workbooks',file);fs.mkdirSync(path.dirname(target),{recursive:true});if(!fs.existsSync(target))fs.copyFileSync(path.join(root,'配置表_程序',file),target);}
fs.writeFileSync(path.join(out,'plan.json'),JSON.stringify({tables,workbooks,references,tuning},null,2),'utf8');
console.log(JSON.stringify({tables:names.length,workbooks:workbooks.length,references,tuning:tuning.filter(r=>[3,4,10,11,20,100,200].includes(r.id))},null,2));
