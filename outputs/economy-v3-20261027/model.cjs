'use strict';
/** 文件、路径、断言与项目锁定编译器。 */
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const ts=require('typescript');
const {base,candidate}=require('./config.cjs');
const {load}=require('../../scripts/phase0TestHelpers.cjs');
const {stage}=require('../../scripts/balanceV2.cjs');
/** 复用正式随机奖励、商店、装备、任务与签到实现。 */
const {TreasureBoxRewardData}=load('assets/script/game/battle/systems/treasureBoxRewardData.ts');
const {DailyShopData}=load('assets/script/model/dailyShopData.ts');
const {EquipmentData}=load('assets/script/model/equipmentData.ts');
const {DailySignData}=load('assets/script/model/dailySignData.ts');
const {TaskRuntimeData}=load('assets/script/cfg/taskRuntimeData.ts');
const {buildCombatPowerWeights,calculateCombatPower}=load('assets/script/model/combatPowerCalculator.ts');
/** 只保留时间和计数的引擎边界；TaskSystem的领取、前置与周期规则全部运行正式代码。 */
const app={timeMgr:{dailyPeriod:1,weeklyPeriod:1,refresh(){}},notification:{emit(){}},combatData:{mapId:1}};
const container={exports:{}};
new Function('require','module','exports',ts.transpileModule(fs.readFileSync(path.resolve(__dirname,'../../assets/script/game/globalSystem/taskSystem.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText)(name=>{
    if(name==='../../app')return {default:app};
    if(name==='../../appEventType')return load('assets/script/appEventType.ts');
    throw new Error(`任务模型出现未声明依赖：${name}`);
},container,container.exports);
const TaskSystem=container.exports.TaskSystem;
/** 固定种子与离散探索箱数。 */
const rng=seed=>{let state=seed>>>0;return()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};};
const poisson=(mean,random)=>{let product=1;let count=0;do{product*=random();count++;}while(product>Math.exp(-mean));return count-1;};
/** 每关真实波次，只缓存与经济配置无关的敌人数量和时间。 */
const stages=Array.from({length:200},(_,index)=>{
    const runtime=stage(index+1);
    return {id:index+1,seconds:runtime.plannedDuration,waves:runtime.waveList};
});
/** 价差验收节点、六部位和正常成长目标。 */
const milestones=[20,30,40,50,60,80,100,120,150,170,200];
const parts=['head','clothing','legs','weapon','necklace','amulet'];
const targetGrade=id=>id<=30?1:id<=60?2:id<=120?3:4;
const targetEnhance=id=>id<=20?5:id<=40?5:id<=60?10:id<=80?8:id<=120?15:id<=150?10:20;
/** 7/10局是尝试次数，失败、重刷、广告与签到单独列为情景参数。 */
const profiles={
    active:{name:'高活跃10局',games:10,win:.82,replay:.08,exploration:1,claim:.98,sign:true,shopAds:0,goldAds:0,double:0,gearBias:false},
    normal:{name:'普通7局',games:7,win:.72,replay:.12,exploration:.7,claim:.85,sign:true,shopAds:0,goldAds:0,double:0,gearBias:false},
    failure:{name:'高失败7局',games:7,win:.50,replay:.18,exploration:.5,claim:.75,sign:true,shopAds:0,goldAds:0,double:0,gearBias:false},
    noSign:{name:'不依赖签到套',games:10,win:.82,replay:.08,exploration:1,claim:.98,sign:false,shopAds:0,goldAds:0,double:0,gearBias:false},
    gear:{name:'装备强化优先',games:10,win:.82,replay:.08,exploration:1,claim:.98,sign:true,shopAds:0,goldAds:0,double:0,gearBias:true},
    ads:{name:'独立广告补给',games:13,win:.85,replay:.05,exploration:1.4,claim:.99,sign:true,shopAds:3,goldAds:3,double:.25,gearBias:false},
    farm:{name:'固定刷第一关',games:10,win:.96,replay:1,exploration:.6,claim:.95,sign:true,shopAds:0,goldAds:0,double:0,gearBias:false,farmOnly:1},
};
/** 创建候选经济环境，正式属性计算缓存按物品与强化等级复用。 */
function environment(config){
    const get=config.get;
    const equipment=get('equipmentData');
    const consumables=get('consumableData');
    const rules=get('gameRules')[1];
    const weights=buildCombatPowerWeights(get('combatPowerWeightData'));
    const gear=new EquipmentData(()=>equipment,()=>{},grade=>({...get('equipmentGrowthData')[grade],grade}),attrs=>calculateCombatPower(attrs,weights));
    const scores=new Map();
    const score=item=>{const key=`${item.itemId}:${item.enhanceLevel}`;if(!scores.has(key))scores.set(key,gear.getItemPower(item).attributePower);return scores.get(key);};
    const taskData=new TaskRuntimeData({getTable:get});
    taskData.buildRuntimeData();taskData._isReady=true;
    const pools=stages.map(row=>new TreasureBoxRewardData(get('mapData')[row.id],get('globalDropData'),equipment,()=>{}));
    return {get,equipment,consumables,rules,gear,score,taskData,pools,legacyCat:config.legacyCat===true};
}
/** 单账号日历式现金账本。初始库存、免费奖励、分解和实际购买分别记账。 */
function account(env,profile,trial,stop=200){
    const {get,equipment,consumables,rules,score,taskData,pools}=env;
    const random=rng(20261027+trial*65537);
    const slots=new Map();
    const warehouse=new Map();
    const inventory=new Map();
    const fragments=[0,0];
    const cleared=new Set();
    const unlocked=new Set(Object.entries(get('shopUpgradeData')).filter(([,row])=>row.isDefault).map(([id])=>Number(id)));
    const ledger={income:{initial:rules.defaultGold,clear:0,monster:0,box:0,task:0,sign:0,sidebar:0,ads:0,cat:0,salvage:0},spent:{gear:0,enhance:0,material:0,talent:0,upgrade:0,fragment:0,consumable:0}};
    const snapshots=[];
    /** 实际持有属性与曾经获得的部位分开记录，避免把低品质高强化误判成没有装备。 */
    const encountered=new Set();
    const attributes=()=>{
        const result={attack:0,armor:0,maxHp:0,moveSpeed:0,critRate:0,critDamage:0};
        for(const item of slots.values())for(const effect of env.gear.getInstanceAttributes(item,item.enhanceLevel))result[effect.key]+=effect.value;
        return result;
    };
    let balance=rules.defaultGold;
    let next=1;
    let day=0;
    let attempt=0;
    let talent=0;
    let star=0;
    let purchases=0;
    let received=0;
    let materialsSpent=0;
    let failures=0;
    let minutes=0;
    let phaseBudget=0;
    let previousSnapshotIncome=rules.defaultGold;
    let previousSnapshotSpent=0;
    const upgradeLevels={};
    /** 库存零值是正常业务状态，固定配置缺失则直接抛错。 */
    const count=id=>inventory.has(id)?inventory.get(id):0;
    const income=(amount,source)=>{assert.ok(Number.isSafeInteger(amount)&&amount>=0);balance+=amount;ledger.income[source]+=amount;};
    const spend=(amount,source)=>{assert.ok(Number.isSafeInteger(amount)&&amount>0&&amount<=balance);balance-=amount;ledger.spent[source]+=amount;};
    /** 合理分解：保留当前装备与每部位一件更高成长潜力候选，其余换回配置规定的金币。 */
    const salvage=item=>income(Math.floor(equipment[item.itemId].price*rules.salvageMultiplier/100),'salvage');
    const addGear=itemId=>{
        const row=equipment[itemId];
        encountered.add(`${row.grade}:${row.itemType}`);
        const item={itemId,enhanceLevel:row.initEnhanceLevel};
        const previous=slots.get(row.itemType);
        received++;
        if(previous===undefined||score(item)>score(previous)){
            slots.set(row.itemType,item);
            if(previous!==undefined)salvage(previous);
        }else{
            const cap=get('equipmentGrowthData')[row.grade].maxLevel;
            const potential=score({...item,enhanceLevel:cap});
            const pending=warehouse.get(row.itemType);
            if(potential>score(previous)&&(pending===undefined||potential>score({...pending,enhanceLevel:get('equipmentGrowthData')[equipment[pending.itemId].grade].maxLevel}))){
                if(pending!==undefined)salvage(pending);
                warehouse.set(row.itemType,item);
            }else salvage(item);
        }
    };
    const grant=(id,amount,source)=>{
        if(id===501)income(amount,source);
        else if(Object.hasOwn(equipment,id))for(let index=0;index<amount;index++)addGear(id);
        else if(id===20001||id===20002)fragments[id-20001]+=amount;
        else if(id===20007)for(let index=0;index<amount;index++)fragments[Math.floor(random()*2)]++;
        else{assert.ok(Object.hasOwn(consumables,id));inventory.set(id,count(id)+amount);}
    };
    /** 正式任务系统所需的账号与时间边界。 */
    const user={taskProgressMap:{},taskCycleData:{daily:{period:'',point:0,claimedTierList:[]},weekly:{period:'',point:0,claimedTierList:[]},weeklyLoginDayList:[]},
        saveToLocalCache(){},hasClearedMap:id=>cleared.has(id),addGold:amount=>income(amount,'task'),
        equipment:{addItem:id=>addGear(id)},grantTaskActivityReward:(id,amount)=>grant(id,amount,'task'),
        addUnlockedAttributeSlot(){},addUnlockedWeaponSlot(){},unlockColorAffix(){}};
    app.userModel=user;
    app.dataConfig={getTable:get};
    app.heroDataSystem={unlockAvailableEntryId(){},unlockAvailableWeaponEntryId(){},unlockHero(){},unlockAvailableShopUpgrade:id=>unlocked.add(id),getShopUpgradeConfig:id=>get('shopUpgradeData')[id]};
    app.colorAffixRuntimeData={getRuntime(){return {};}};
    const tasks=new TaskSystem(taskData,user);
    tasks._isReady=true;
    for(const line of taskData.taskLineRuntimeList)tasks.ensureTaskProgressData(line.taskId,line.stageList[0].stageId);
    /** 只领取已完成且前置已领取的任务，周奖励按进度即时解锁，不预支后几天。 */
    const claim=()=>{
        for(const line of taskData.taskLineRuntimeList){
            const progress=user.taskProgressMap[line.taskId];
            if(progress.isClaimable&&!progress.isFinished&&tasks.isTaskUnlocked(line)&&random()<profile.claim)tasks.claimTaskReward(line.taskId);
        }
        for(const type of ['daily','weekly'])for(const reward of taskData.getActivityRewards(type))if(user.taskCycleData[type].point>=reward.requiredPoint&&!user.taskCycleData[type].claimedTierList.includes(reward.tier)&&random()<profile.claim)tasks.claimTaskActivityReward(type,reward.tier);
    };
    const event=(key,target,value,max=false)=>{if(max)tasks.recordTaskProgressByMax(key,target,value);else tasks.recordTaskProgressByAdd(key,target,value);};
    const sign=new DailySignData(()=>get('dailySignData'),(id,amount)=>grant(id,amount,'sign'));
    Object.defineProperty(sign,'today',{get:()=>day*86400000});
    const shop=new DailyShopData(get,()=>{},()=>balance,(id,amount,price)=>{
        spend(price,Object.hasOwn(equipment,id)?'gear':id===20004?'material':consumables[id].itemType.includes('Fragment')||consumables[id].itemType==='fragment'?'fragment':'consumable');
        purchases++;grant(id,amount,'box');event('dailyShopBuy','all',1);
    },()=>rules.shopRefreshLimit);
    shop.buildConfig();
    /** 商店自然日通过测试边界推进；buy与refreshGoods仍执行正式限购和扣费。 */
    const shopDay=shop.getDay();
    addGear(30001);
    /** 只预留下一次强化与下一次天赋的真实费用，避免旧模型的售价三倍购买门槛。 */
    const reserve=()=>{
        const costs=[...slots.values()].filter(item=>item.enhanceLevel<get('equipmentGrowthData')[equipment[item.itemId].grade].maxLevel).map(item=>Math.ceil(get('equipmentGrowthData')[equipment[item.itemId].grade].costBase*get('equipmentGrowthData')[equipment[item.itemId].grade].costRate**(item.enhanceLevel-1)));
        return (costs.length===0?0:Math.min(...costs))+(talent<100?get('talentData')[talent+1].price:0);
    };
    /** 消费意愿情景：保留40%累计现金用于装备，装备优先情景保留55%；这不是游戏购买门槛。 */
    const gearReserve=()=>Math.max(0,Math.floor(Object.values(ledger.income).reduce((sum,value)=>sum+value,0)*(profile.gearBias ? .55 : .40))-ledger.spent.gear);
    const growthCash=()=>Math.max(0,balance-gearReserve());
    const growthPlan=()=>{
        /** 目标是玩家投资偏好的模拟，不是游戏里的等级或品质购买限制。 */
        const stage=Math.min(200,next);
        const desiredTalent=Math.min(100,Math.floor(stage/(profile.gearBias?2.8:2)));
        while(talent<desiredTalent&&growthCash()>=get('talentData')[talent+1].price+reserve())spend(get('talentData')[++talent].price,'talent');
        for(const id of unlocked){
            const row=get('shopUpgradeData')[id];
            const level=Object.hasOwn(upgradeLevels,id)?upgradeLevels[id]:0;
            const desired=Math.min(Object.keys(get(row.upgradeTable)).length,Math.floor(stage/20));
            if(level<desired&&growthCash()>=get(row.upgradeTable)[level+1].cost+reserve()){
                spend(get(row.upgradeTable)[level+1].cost,'upgrade');upgradeLevels[id]=level+1;
            }
        }
        /** 按真实属性增益/金币优先强化，避免仅因签到装备显示紫色就过早耗尽资金。 */
        const efficiency=item=>{
            const growth=get('equipmentGrowthData')[equipment[item.itemId].grade];
            return item.enhanceLevel===growth.maxLevel?0:(score({...item,enhanceLevel:item.enhanceLevel+1})-score(item))/Math.ceil(growth.costBase*growth.costRate**(item.enhanceLevel-1));
        };
        for(const item of [...slots.values(),...warehouse.values()].sort((left,right)=>efficiency(right)-efficiency(left))){
            const row=equipment[item.itemId];
            const growth=get('equipmentGrowthData')[row.grade];
            const cap=Math.min(growth.maxLevel,targetEnhance(stage));
            for(let step=0;step<2&&item.enhanceLevel<cap;step++){
                const price=Math.ceil(growth.costBase*growth.costRate**(item.enhanceLevel-1));
                const material=get('equipmentEnhanceMaterialData')[1];
                const n=item.enhanceLevel+1-material.startLevel+1;
                const need=n<=0?0:Math.max(1,Math.round(material.quadraticRate*n*n+material.linearRate*n));
                if(growthCash()<price||count(20004)<need)break;
                spend(price,'enhance');inventory.set(20004,count(20004)-need);materialsSpent+=need;item.enhanceLevel++;event('equipEnhance','all',1);
            }
        }
        for(const [part,item] of warehouse){
            if(score(item)>score(slots.get(part))){salvage(slots.get(part));slots.set(part,item);warehouse.delete(part);}
        }
        while(star<5&&fragments[0]>=get('heroStarGrowthData')[100101+star].fragmentCost){fragments[0]-=get('heroStarGrowthData')[100101+star].fragmentCost;star++;}
    };
    const shopping=()=>{
        /** 所有品质均参与比较，按真实即时属性和满级潜力判断是否值得购置。 */
        for(const offer of shop.getOffers().sort((a,b)=>a.price-b.price)){
            if(offer.remainingCount===0)continue;
            let useful=false;
            if(offer.isEquipment){
                const item={itemId:offer.itemId,enhanceLevel:equipment[offer.itemId].initEnhanceLevel};
                const current=slots.get(equipment[item.itemId].itemType);
                const pending=warehouse.get(equipment[item.itemId].itemType);
                useful=current===undefined||score(item)>score(current)*1.04;
                if(current!==undefined&&!useful){
                    const potential=score({...item,enhanceLevel:get('equipmentGrowthData')[equipment[item.itemId].grade].maxLevel});
                    useful=potential>score({...current,enhanceLevel:get('equipmentGrowthData')[equipment[current.itemId].grade].maxLevel})*1.08&&pending===undefined;
                }
            }else{
                const id=offer.itemId;
                useful=id===20004?count(id)<(next<40?8:24)
                    :id===20007||id===20001||id===20002?star<2&&balance>offer.price*2
                    :id===20008?(profile.win+(1-profile.win)*(count(20005)>0 ? .45 : 0))*get('mapData')[Math.min(200,next)].rewardNum[0]>offer.price*1.03&&count(id)<1
                    :id===20005?count(id)<1
                    :count(id)<1&&balance>offer.price+reserve()&&random()<(profile.gearBias ? .08 : .20);
            }
            if(useful&&(offer.isEquipment?balance:growthCash())>=offer.price+reserve())assert.equal(shop.buy(offer.slotId,shop.revision),'success');
        }
    };
    const snapshot=stageId=>{
        const totalIncome=Object.values(ledger.income).reduce((sum,value)=>sum+value,0);
        const totalSpent=Object.values(ledger.spent).reduce((sum,value)=>sum+value,0);
        assert.equal(totalIncome-totalSpent,balance,'现金账本不守恒');
        const grade=targetGrade(stageId);
        const typical=Object.values(equipment).find(row=>row.grade===grade&&row.itemType==='head'&&!row.systemOnly).price;
        const nextPrice=Object.values(equipment).find(row=>row.grade===grade+1&&row.itemType==='head'&&!row.systemOnly).price;
        /** 累计购装资金与当前余额分别展示，历史购装支出不被伪装成当前可用现金。 */
        const budget=balance+ledger.spent.gear;
        const grades=parts.map(part=>slots.has(part)?equipment[slots.get(part).itemId].grade:0);
        const enhances=parts.map(part=>slots.has(part)?slots.get(part).enhanceLevel:0);
        const missingCost=parts.reduce((sum,part,index)=>sum+(grades[index]>=grade?0:Math.round(typical*(part==='weapon'?1.25:1))),0);
        snapshots.push({stage:stageId,day,attempt,failures,minutes,balance,totalIncome,totalSpent,ledger:structuredClone(ledger),
            purchaseBudget:budget,powerCurrent:budget/typical,powerNext:budget/nextPrice,cashCurrent:balance/typical,
            phaseIncome:totalIncome-previousSnapshotIncome,phaseSpent:totalSpent-previousSnapshotSpent,
            grades,enhances,missingCost,canFillMissing:balance>=missingCost,attributes:attributes(),
            seenAllParts:parts.every(part=>[...encountered].some(key=>{const [quality,name]=key.split(':');return name===part&&Number(quality)>=grade;})),
            talent,star,upgradeLevels:{...upgradeLevels},materials:count(20004),materialsSpent,purchases,received});
        previousSnapshotIncome=totalIncome;previousSnapshotSpent=totalSpent;phaseBudget=budget;
    };
    const originalRandom=Math.random;
    Math.random=random;
    try{
        while((next<=stop||profile.farmOnly!==undefined)&&attempt<(profile.farmOnly===undefined?900:200)){
            if(attempt%profile.games===0){
                day++;app.timeMgr.dailyPeriod=`D${day}`;app.timeMgr.weeklyPeriod=`W${Math.floor((day-1+trial%7)/7)}`;
                tasks.refreshTaskPeriods();
                if(profile.sign&&day<=7)sign.claim(day);
                else if(!profile.sign&&day===1)sign.claim(1);
                if(random()<profile.claim)income(rules.sidebarGoldReward,'sidebar');
                for(let index=0;index<profile.goldAds;index++){income(rules.goldAdReward*3,'ads');event('rewardAdComplete','all',1);}
                if(profile.games>10)event('rewardAdComplete','all',3);
                shop._state={day:shopDay,configVersion:3,refreshCount:0,slots:shop.rollSlots()};
                claim();growthPlan();shopping();
            }
            attempt++;
            /** 决定推进或重刷已解锁低关，关卡配置不根据账号调整。 */
            const id=profile.farmOnly!==undefined?profile.farmOnly:next>1&&random()<profile.replay?Math.max(1,next-1-Math.floor(random()*Math.min(10,next-1))):next;
            const row=stages[id-1];app.combatData.mapId=id;
            const map=get('mapData')[id];
            const buffs=new Set();
            for(const itemId of [20008,20009,20010,20011,20006])if(count(itemId)>0){inventory.set(itemId,count(itemId)-1);buffs.add(itemId);}
            let won=random()<profile.win;
            if(!won&&count(20005)>0){inventory.set(20005,count(20005)-1);won=random()<.45;}
            /** 失败在中后段发生，丢失暂存战利品；真实击杀仍计任务。 */
            const elapsed=won?row.seconds:row.seconds*(.40+random()*.4);
            minutes+=elapsed/60;
            const pending=[];
            let monsterGold=0;
            let boxGold=0;
            let kills=0;
            let elites=0;
            let bosses=0;
            for(const wave of row.waves){
                if(wave.startTime>=elapsed)continue;
                for(const entry of wave.enemySpawnList){
                    const unit=get('unitData')[entry.enemyId];
                    const available=wave.duration===0?entry.count:Math.min(entry.count,Math.floor((elapsed-wave.startTime)/entry.spawnInterval));
                    const killed=unit.unitType==='enemy'?Math.floor(available*(.60+random()*.2)):unit.unitType==='boss'?(won&&map.daytime?available:random()<.45?available:0):random()<.90?available:0;
                    kills+=killed;
                    if(unit.unitType==='elites')elites+=killed;
                    if(unit.unitType==='boss')bosses+=killed;
                    event('killEnemy',unit.typeKey,killed);
                    if(unit.unitType!=='enemy'){
                        monsterGold+=killed*(Math.ceil(id/10)*5+(unit.unitType==='boss'?5:0));
                        for(let box=0;box<killed;box++)if(random()<.92){pending.push(...pools[id-1].rollReward(random,false,!env.legacyCat&&unit.unitType==='boss'));event('openChest','inGame',1);}
                    }
                }
            }
            /** 起始箱仅金币/词条，其余探索箱按随机数量和拾取率处理。 */
            pending.push(...pools[id-1].rollReward(random,true));event('openChest','inGame',1);
            for(let box=0,boxes=poisson(profile.exploration*(buffs.has(20006)?1.35:1),random);box<boxes;box++)if(random()<.9){pending.push(...pools[id-1].rollReward(random));event('openChest','inGame',1);}
            for(const reward of pending)if(reward.kind==='item'&&reward.itemId===501)boxGold+=reward.count;
            event('pickupItem','gold',monsterGold+boxGold);event('pickupItem','exp',kills);
            event('pickupItem','heal',Math.floor(kills/500));
            event('heroSkillCast','all',Math.floor(elapsed/25));event('criticalHit','all',Math.floor(kills*.6));
            event('surviveTime','all',Math.floor(elapsed),true);
            const level=Math.min(40,Math.floor(1+Math.sqrt(kills)*.58));event('heroLevel',trial%3===0&&next>3?'hero_2':'hero_1',level,true);
            if(level>=15&&random()<.3)event('weaponLevel','1009',2,true);
            if(level>=22&&random()<.25)event('weaponLevel','1003',4,true);
            if(level>=26&&random()<.35)event('weaponAdvance','all',1);
            if(random()<.08)event('capturePoint','all',1);
            /** 生命门槛近似仅用于解锁任务，不用于决定胜率或伪装引擎实战。 */
            const hp=500+talent*3+attributes().maxHp;
            event('heroMaxHealth','all',hp,true);
            if(won){
                const double=random()<profile.double;
                const clear=map.rewardNum[0];
                income(clear,'clear');if(buffs.has(20008))income(clear,'cat');
                income(monsterGold,'monster');income(boxGold,'box');
                if(double){income(clear*(env.legacyCat&&buffs.has(20008)?2:1)+monsterGold+boxGold,'ads');event('rewardAdComplete','all',1);}
                for(const reward of pending){
                    if(reward.kind==='equipment')grant(reward.equipmentId,1,'box');
                    else if(reward.kind==='item'&&reward.itemId!==501)grant(reward.itemId,reward.count,'box');
                }
                if(!cleared.has(id)&&id===5)addGear(601);
                cleared.add(id);tasks.recordClearStageByCurrentMap();
                if(id===next)next++;
            }else failures++;
            claim();growthPlan();shopping();claim();
            if(profile.shopAds>0&&attempt%profile.games>0&&attempt%profile.games<=Math.min(profile.shopAds,rules.shopRefreshLimit)){
                assert.equal(shop.refreshGoods(),true);event('rewardAdComplete','all',1);shopping();claim();
            }
            if(won&&milestones.includes(id)&&!snapshots.some(value=>value.stage===id))snapshot(id);
        }
        if(profile.farmOnly!==undefined)snapshot(profile.farmOnly);
    }finally{Math.random=originalRandom;}
    return {snapshots,next,attempt,days:day,balance,ledger,phaseBudget};
}
/** 均值和10/50/90分位，区分典型账号与低运气/高失败情景。 */
const distribution=values=>{const sorted=[...values].sort((a,b)=>a-b);return {mean:values.reduce((sum,value)=>sum+value,0)/values.length,p10:sorted[Math.floor((sorted.length-1)*.1)],p50:sorted[Math.floor((sorted.length-1)*.5)],p90:sorted[Math.floor((sorted.length-1)*.9)]};};
function simulate(config,profileName,samples=200){
    const env=environment(config);
    const profile=profiles[profileName];
    const rows=Array.from({length:samples},(_,trial)=>account(env,profile,trial));
    const points=(profile.farmOnly===undefined?milestones:[profile.farmOnly]).map(stage=>{
        const reached=rows.map(row=>row.snapshots.find(value=>value.stage===stage)).filter(row=>row!==undefined);
        if(reached.length===0)return {stage,reached:0};
        const stats={stage,reached:reached.length};
        for(const key of ['day','attempt','balance','totalIncome','totalSpent','purchaseBudget','powerCurrent','powerNext','cashCurrent','talent','star','materials','materialsSpent','purchases','received'])stats[key]=distribution(reached.map(row=>row[key]));
        stats.allPartsAtTarget=reached.filter(row=>row.grades.every(grade=>grade>=targetGrade(stage))).length/reached.length;
        stats.seenAllParts=reached.filter(row=>row.seenAllParts).length/reached.length;
        stats.canFillMissing=reached.filter(row=>row.canFillMissing).length/reached.length;
        stats.meanEnhance=distribution(reached.map(row=>row.enhances.reduce((sum,value)=>sum+value,0)/6));
        stats.attributes=Object.fromEntries(Object.keys(reached[0].attributes).map(key=>[key,distribution(reached.map(row=>row.attributes[key]))]));
        stats.income=Object.fromEntries(Object.keys(reached[0].ledger.income).map(key=>[key,distribution(reached.map(row=>row.ledger.income[key])).mean]));
        stats.spent=Object.fromEntries(Object.keys(reached[0].ledger.spent).map(key=>[key,distribution(reached.map(row=>row.ledger.spent[key])).mean]));
        return stats;
    });
    return {profile:profileName,assumptions:profile,samples,points};
}
module.exports={environment,account,simulate,profiles,stages,distribution};
if(require.main===module){
    const config=candidate();
    const samples=Number(process.argv[2]===undefined?40:process.argv[2]);
    const result=simulate(config,'active',samples);
    fs.writeFileSync(path.join(__dirname,'probe.json'),JSON.stringify(result,null,2),'utf8');
    console.table(result.points.map(row=>({stage:row.stage,days:row.day.p50,income:Math.round(row.totalIncome.mean),balance:Math.round(row.balance.mean),purchase:row.powerCurrent.mean.toFixed(2),next:row.powerNext.mean.toFixed(2),gear:row.allPartsAtTarget,enhance:row.meanEnhance.mean.toFixed(1),talent:row.talent.mean.toFixed(1)})));
}
