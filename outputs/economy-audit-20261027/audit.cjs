'use strict';
/** 只读核算运行配置的收入、售价和回收关系，不修改游戏配置。 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { table, summarizeStage, rng } = require('../../scripts/balanceV2.cjs');
const { load } = require('../../scripts/phase0TestHelpers.cjs');
/** 正式商店抽样及当前经济配置。 */
const { DailyShopData } = load('assets/script/model/dailyShopData.ts');
const equipment = table('equipmentData');
const items = table('consumableData');
const rules = table('gameRules')[1];
const maps = table('mapData');
const growth = table('equipmentGrowthData');
const activities = Object.values(table('taskActivityRewardData'));
/** 活跃度现金奖励单独核算，不把道具或碎片折算成可花货币。 */
const cash = row => row.rewardIds.reduce((sum, id, index) => sum + (id === 501 ? row.rewardCounts[index] : 0), 0);
const dailyCash = activities.filter(row => row.activityType === 'daily').reduce((sum, row) => sum + cash(row), 0);
const weeklyCash = activities.filter(row => row.activityType === 'weekly').reduce((sum, row) => sum + cash(row), 0);
/** 普通可购买装备的品质售价范围，以及真实强化总消耗。 */
const prices = [];
for (let grade = 1; grade <= 5; grade++) {
    /** 当前品质正常装备和逐级强化费用。 */
    const rows = Object.values(equipment).filter(row => row.grade === grade && !row.systemOnly);
    const armor = rows.filter(row => row.itemType !== 'weapon').map(row => row.price);
    const weapons = rows.filter(row => row.itemType === 'weapon').map(row => row.price);
    let enhanceGold = 0;
    for (let level = 1; level < growth[grade].maxLevel; level++) enhanceGold += Math.ceil(growth[grade].costBase * growth[grade].costRate ** (level - 1));
    prices.push({ grade, nonWeapon:[Math.min(...armor),Math.max(...armor)],weapon:[Math.min(...weapons),Math.max(...weapons)],
        enhanceGold,maxLevel:growth[grade].maxLevel,salvageAtMinPrice:Math.floor(Math.min(...armor)*rules.salvageMultiplier/100) });
}
/** 不计宝箱、广告、分解及成就的明确收入下界，仍要求相关关卡获胜。 */
const progression = [1,2,3,5,10,12,20].map(count => {
    /** 前若干关的基础通关奖励与配置中全部精英/Boss固定掉落。 */
    const rows = Array.from({length:count},(_,index)=>summarizeStage(index+1));
    const clearCash = rows.reduce((sum,row)=>sum+row.clearJade,0);
    const enemyCash = rows.reduce((sum,row)=>sum+row.guaranteedEnemyJade,0);
    return { clears:count,clearCash,enemyCash,cashWithStartAndDayOneSign:clearCash+rules.defaultGold+table('dailySignData')[1].rewardCounts,
        enemyBoxes:rows.reduce((sum,row)=>sum+row.enemyBoxes,0) };
});
/** 招财猫必须按获胜概率与基础通关奖励计算，而不是把全局收入翻倍。 */
const luckyCat = [1,10,50,100,200].map(id=>({id,price:items[20008].price,baseClear:maps[id].rewardNum[0],
    extraNetOnWin:maps[id].rewardNum[0]-items[20008].price,breakEvenWinRate:items[20008].price/maps[id].rewardNum[0]}));
/** 单局货币及装备条件价格与回收现金的解析期望。 */
const stageCash = [1,10,20,50,100,150,200].map(id=>{
    const row = summarizeStage(id);
    const pool = table('globalDropData')[maps[id].dropGroupId];
    const total = pool.rewardWeights.reduce((sum,value)=>sum+value,0);
    const goldIndex = pool.rewardIds.indexOf(501);
    const equipIndex = pool.rewardIds.indexOf(2);
    const goldPerBox = pool.rewardWeights[goldIndex]/total*pool.rewardNum[goldIndex];
    /** 品质条件分布和单件武器半权重，与正式宝箱候选口径一致。 */
    let salvagePerEquipment = 0;
    const qualityTotal = pool.equipmentQualityWeights.reduce((sum,value)=>sum+value,0);
    for(let grade=1;grade<=5;grade++){
        const rows = Object.values(equipment).filter(item=>item.grade===grade&&!item.systemOnly);
        const weight = rows.reduce((sum,item)=>sum+(item.itemType==='weapon'?1:2),0);
        const price = rows.reduce((sum,item)=>sum+Math.floor(item.price*rules.salvageMultiplier/100)*(item.itemType==='weapon'?1:2),0)/weight;
        salvagePerEquipment += pool.equipmentQualityWeights[grade-1]/qualityTotal*price;
    }
    const boxes = row.enemyBoxes+2;
    return {id,baseClear:row.clearJade,enemyFixedCash:row.guaranteedEnemyJade,configuredEnemyBoxes:row.enemyBoxes,
        goldPerBox,expectedCashWithTwoExplorationBoxes:row.clearJade+row.guaranteedEnemyJade+boxes*goldPerBox,
        theoreticalSalvageIfAllBoxGearSold:equipIndex===-1?0:boxes*pool.rewardWeights[equipIndex]/total*salvagePerEquipment};
});
/** 固定种子抽样整店标价，不设置无限钱包下的购买策略来伪装经济节奏。 */
const shop = new DailyShopData(table,()=>{},()=>0,()=>{throw new Error('本审计不应执行购买');});
shop.buildConfig();
const originalRandom = Math.random;
const random = rng(20261027);
const samples = 10000;
const shopTotals = [];
let purple = 0;
let orange = 0;
Math.random=random;
try{
    for(let index=0;index<samples;index++){
        /** 本次完整刷新实际抽中的12件商品。 */
        const offers = shop.rollSlots().map(slot=>table('shopGoodsPoolData')[slot.goodsId].itemId);
        let total = 0;
        let hasPurple = false;
        let hasOrange = false;
        for(const id of offers){
            const row = Object.hasOwn(equipment,id)?equipment[id]:items[id];
            assert.ok(Number.isSafeInteger(row.price)&&row.price>0);
            total+=row.price;
            if(Object.hasOwn(equipment,id)){hasPurple=hasPurple||row.grade===4;hasOrange=hasOrange||row.grade===5;}
        }
        shopTotals.push(total);
        if(hasPurple)purple++;
        if(hasOrange)orange++;
    }
}finally{Math.random=originalRandom;}
shopTotals.sort((a,b)=>a-b);
/** 既有仿真不包含的项目单列，不能把它们默认当作零。 */
const result = {dailyCash,weeklyCash,defaultGold:rules.defaultGold,dayOneSignCash:table('dailySignData')[1].rewardCounts,
    goldAdReward:rules.goldAdReward,salvageMultiplier:rules.salvageMultiplier,prices,
    fourBuffBundle:[20008,20009,20010,20011].reduce((sum,id)=>sum+items[id].price,0),
    progression,luckyCat,stageCash,
    shop:{samples,seed:20261027,meanAllTwelve:shopTotals.reduce((sum,value)=>sum+value,0)/samples,
        medianAllTwelve:shopTotals[Math.floor(samples*.5)],p90AllTwelve:shopTotals[Math.floor(samples*.9)],purpleRefreshRate:purple/samples,orangeRefreshRate:orange/samples},
    previousModelGaps:['未计普通成就现金、金币广告、双倍结算与装备分解。','只在余额达到标价3倍且最大成长潜力更高时购买装备。',
        '消耗道具只购买朱砂，未模拟招财猫、增伤、减伤、复活等购买决策。','自动购买天赋和强化会消耗余额，不能用剩余金币直接证明商品不便宜。'],
    assumptions:['累计通关现金要求对应关卡全部获胜；敌人固定收益需要实际击杀拾取，黑夜Boss不保证击杀。',
        '两个探索箱是情景假设，不是每局保底；回收列是全部装备都卖出的理论上限，不是新玩家真实收益。','每日/每周现金需达到各自活跃档位，不应当作每次登录自动获得。']};
fs.writeFileSync(path.join(__dirname,'audit.json'),JSON.stringify(result,null,2)+'\n','utf8');
console.log(JSON.stringify(result,null,2));
