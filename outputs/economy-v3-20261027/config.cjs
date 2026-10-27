'use strict';
/** 配置读取及静态曲线插值，只构建候选数据，不写运行配置。 */
const fs = require('node:fs');
const path = require('node:path');
/** 本轮备份作为唯一输入，反复计算不会重复放大价格。 */
const read = name => JSON.parse(fs.readFileSync(path.join(__dirname,'backup/runtime',name+'.json'),'utf8'));
const cache = new Map();
const base = name => { if(!cache.has(name))cache.set(name,read(name));return cache.get(name); };
/** 静态关卡收入，不读取账号战力、购买历史或背包。 */
function interpolate(points,stage){
    const index=points.findIndex(row=>row[0]>=stage);
    if(index===0)return points[0][1];
    const [from,before]=points[index-1];
    const [to,after]=points[index];
    return before+(after-before)*(stage-from)/(to-from);
}
/** 由模型迭代的候选参数，品质价差分别验算，不强制同一个倍数。 */
function candidate(prices=[1100,3700,18000,100000,550000]){
    const tables={};
    for(const name of ['mapData','globalDropData','equipmentData','equipmentGrowthData','consumableData','gameRules','dailySignData','taskData','taskActivityRewardData','shopGoodsPoolData'])tables[name]=structuredClone(base(name));
    /** 每分钟基础金币锚点乘以本关真实配置时长，避免第一关短局效率倒挂。 */
    const anchors=[[1,30],[10,55],[20,85],[40,160],[80,500],[150,1400],[200,2100]];
    for(const [id,row] of Object.entries(tables.mapData)){
        const waves=Object.values(base(row.spawnWave)).filter(wave=>!wave.bossWave);
        const minutes=(Math.max(...waves.map(wave=>wave.startTime))+30)/60;
        row.rewardNum=[Math.round(minutes*interpolate(anchors,Number(id))/5)*5];
    }
    for(const row of Object.values(tables.equipmentData))if(!row.systemOnly)row.price=Math.round(prices[row.grade-1]*(row.itemType==='weapon'?1.25:1));
    /** 系统专属紫装保留原回收标价，避免把低初始强度赠品变成一次性巨款。 */
    for(const [id,row] of Object.entries(tables.equipmentGrowthData))row.costBase=[100,240,650,2500,9000][Number(id)-1];
    const itemPrices={20001:3000,20002:3000,20004:160,20005:1500,20006:900,20007:2800,20008:27000,20009:800,20010:600,20011:1000,20012:800};
    for(const [id,price] of Object.entries(itemPrices))tables.consumableData[id].price=price;
    Object.assign(tables.gameRules[1],{defaultGold:200,goldAdReward:40,sidebarGoldReward:30,salvageMultiplier:2,shopRefreshLimit:3});
    tables.dailySignData[1].rewardCounts=100;
    for(const row of Object.values(tables.taskActivityRewardData))for(let index=0;index<row.rewardIds.length;index++)if(row.rewardIds[index]===501)row.rewardCounts[index]=row.activityType==='daily'?[20,0,40,60,0][row.tier-1]:[60,120,180,0,240][row.tier-1];
    for(const row of Object.values(tables.taskData))if(row.goldReward!==undefined)row.goldReward=Math.max(20,Math.round(row.goldReward*.2/5)*5);
    for(const [id,row] of Object.entries(tables.globalDropData)){
        /** 保留奖励类别及概率，只按章节调整金币数量、补足强化材料子池供应。 */
        const stage=Number(id)===1?1:(Number(id)-2)*10+5;
        const goldIndex=row.rewardIds.indexOf(501);
        row.rewardNum[goldIndex]=Math.round(interpolate([[1,40],[20,65],[40,120],[80,320],[150,850],[200,1300]],Math.min(200,stage))/5)*5;
        row.rewardNum[row.rewardIds.indexOf(3)]=stage>=111?3:stage>=51?2:1;
        row.consumableWeights=row.consumableIds.map(itemId=>({20004:75,20005:5,20006:4,20008:2,20009:4,20010:3,20011:4,20012:3})[itemId]);
    }
    /** 只调整非装备供应；装备条件品质概率与单件武器半权重保持原值。 */
    for(const row of Object.values(tables.shopGoodsPoolData))if(row.enabled===1&&row.itemId===20004)row.weight*=4;
    return {tables,prices,anchors,get:name=>Object.hasOwn(tables,name)?tables[name]:base(name)};
}
module.exports={base,candidate,interpolate};
