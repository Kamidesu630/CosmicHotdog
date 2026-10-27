'use strict';
/** 独立效率、完整套装成本及真实成长参照，避免只校验售价倍数。 */
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {candidate,base}=require('./config.cjs');
const {environment,stages}=require('./model.cjs');
const {growth,tier}=require('../level-rhythm-20261027/model.cjs');
const {stamina,shopProbability}=require('../../scripts/balanceV2.cjs');
const config=candidate();
const env=environment(config);
let seed=20261027;
const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
const output={efficiency:[],sets:[],reference:[],shop:shopProbability(1,20000),stamina:[stamina(10,0),stamina(13,3)]};
for(const id of [1,10,20,40,80,150,200]){
    const map=config.get('mapData')[id];
    const row=stages[id-1];
    let elite=0,boss=0;
    for(const wave of row.waves)for(const entry of wave.enemySpawnList){const type=config.get('unitData')[entry.enemyId].unitType;if(type==='elites')elite+=entry.count*.9;if(type==='boss')boss+=entry.count*(map.daytime?1:.45);}
    let gold=0,startGold=0,bossGold=0;
    for(let index=0;index<20000;index++){
        for(const reward of env.pools[id-1].rollReward(random))if(reward.kind==='item'&&reward.itemId===501)gold+=reward.count;
        for(const reward of env.pools[id-1].rollReward(random,true))if(reward.kind==='item'&&reward.itemId===501)startGold+=reward.count;
        for(const reward of env.pools[id-1].rollReward(random,false,true))if(reward.kind==='item'&&reward.itemId===501)bossGold+=reward.count;
    }
    const fixed=elite*Math.ceil(id/10)*5+boss*(Math.ceil(id/10)*5+5);
    const chest=startGold/20000+gold/20000*(.9+elite*.92)+bossGold/20000*boss*.92;
    const winIncome=map.rewardNum[0]+fixed+chest;
    const expected=winIncome*.82;
    output.efficiency.push({stage:id,minutes:row.seconds/60,base:map.rewardNum[0],fixed,chest,winIncome,expectedAttemptGold:expected,expectedMinuteGold:expected/(row.seconds/60*(.82+.18*.6)),expectedStaminaGold:expected/map.physical});
}
for(let grade=1;grade<=5;grade++){
    const enhancement=config.get('equipmentGrowthData')[grade];
    const cost=(level)=>Array.from({length:level-1},(_,index)=>Math.ceil(enhancement.costBase*enhancement.costRate**index)).reduce((a,b)=>a+b,0)*6;
    output.sets.push({grade,body:config.prices[grade-1],weapon:Math.round(config.prices[grade-1]*1.25),sixParts:config.prices[grade-1]*5+Math.round(config.prices[grade-1]*1.25),maxEnhanceGold:cost(enhancement.maxLevel),costBase:enhancement.costBase,previousCostBase:base('equipmentGrowthData')[grade].costBase});
}
for(const id of [20,40,50,80,100,150,170,200]){
    const ref=tier(id);
    const data=growth.player(ref,growth.builds[1]);
    output.reference.push({stage:id,tier:ref,attack:data.state.get('attack'),maxHp:data.state.get('maxHp'),armor:data.state.get('armor')});
}
for(const row of output.efficiency)assert.ok(row.expectedMinuteGold>=output.efficiency[0].expectedMinuteGold*.99,'高关收益效率倒挂');
fs.writeFileSync(path.join(__dirname,'analysis.json'),JSON.stringify(output,null,2)+'\n','utf8');
console.table(output.efficiency);
console.table(output.sets);
console.log('体力模型',output.stamina);
