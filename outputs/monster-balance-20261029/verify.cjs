'use strict';
/** 运行配置、正式解析器和本轮计划。 */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {stage,table}=require('../../scripts/balanceV2.cjs');
const plan=JSON.parse(fs.readFileSync(path.join(__dirname,'plan.json'),'utf8'));
/** 逐关记录当前配置实际投放，不使用旧护甲近似。 */
const rows=[];
for(let id=1;id<=200;id++){
const run=stage(id),map=table('mapData')[id],counts={},specials=[],quarters=[0,0,0,0];
let ordinary=0,elite=0;
for(const wave of run.waveList)for(const entry of wave.enemySpawnList){
const unit=table('unitData')[entry.enemyId];
if(unit.unitType==='enemy'){
ordinary+=entry.count;counts[entry.enemyId]=(Object.hasOwn(counts,entry.enemyId)?counts[entry.enemyId]:0)+entry.count;
for(let n=0;n<entry.count;n++){
const at=wave.startTime+n*entry.spawnInterval,scaling=at>=run.plannedDuration/2?run.secondHalfScaling:run.firstHalfScaling;
const hp=unit.health*wave.baseMultiplier*scaling.health,armor=unit.armor*wave.baseMultiplier*scaling.armor;
quarters[Math.min(3,Math.floor(at/run.plannedDuration*4))]+=hp*(1+armor/1000)/(run.plannedDuration/4);
}
}else{
const first=wave.startTime<run.plannedDuration/2,scaling=unit.unitType==='boss'?(first?run.firstHalfBossScaling:run.secondHalfBossScaling):(first?run.firstHalfEliteScaling:run.secondHalfEliteScaling);
if(unit.unitType==='elites')elite+=entry.count;
specials.push({id:entry.enemyId,at:wave.startTime,count:entry.count,health:Math.round(unit.health*wave.baseMultiplier*scaling.health),attack:Math.round(unit.attack*wave.baseMultiplier*scaling.attack),armor:Math.round(unit.armor*wave.baseMultiplier*scaling.armor),type:unit.unitType});
}}
assert.equal(run.enemyMaxCount,250);
if(id>=6)assert(run.waveList.some(w=>w.isClusterWave&&w.enemySpawnList.some(e=>e.enemyId===108)),id+'缺少飞龙集群');
if(id>=3&&id<=10)assert(run.waveList.some(w=>w.isClusterWave&&w.startTime===75));
rows.push({id,daytime:map.daytime,seconds:run.plannedDuration,ordinary,elite,counts,normalHealthScaling:run.firstHalfScaling.health,bossHealthScaling:run.firstHalfBossScaling.health,quarterLoad:quarters.map(Math.round),specials});
}
/** 所有技能索引唯一引用、对象池键和资源路径。 */
const keys=new Set();
for(const[id,unit]of Object.entries(table('unitData'))){assert(!keys.has(unit.key),id+'对象池键重复');keys.add(unit.key);assert(fs.existsSync(path.join('assets/res/battle/entity/enemy',unit.prefab+'.prefab')),id+'预制体缺失');if(unit.useSkill!==undefined)for(const skill of unit.useSkill)assert(table('enemySkillData')[skill]);}
for(const[id,skill]of Object.entries(table('enemySkillData')))assert.equal(Object.values(table(skill.table)).filter(row=>row.skillId===Number(id)&&row.level===1).length,1);
for(const[name,value]of Object.entries(plan.tables)){assert.deepEqual(table(name),value,name);assert.deepEqual(JSON.parse(fs.readFileSync('配置表_程序/gameConfig/'+name+'.json','utf8')),value,name);}
fs.writeFileSync(path.join(__dirname,'validation.json'),JSON.stringify({tables:Object.keys(plan.tables).length,levels:rows},null,2)+'\n','utf8');
console.log(JSON.stringify({tables:Object.keys(plan.tables).length,levels:rows.length,samples:rows.filter(row=>[3,4,5,6,10,11,15,20,50,100,150,200].includes(row.id))},null,2));
