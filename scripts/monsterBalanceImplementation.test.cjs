'use strict';
/** 真实配置、关卡解析器和引擎隔离入口。 */
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {stage,table}=require('./balanceV2.cjs');
const {extractClass}=require('./phase0TestHelpers.cjs');
const {createSkillContext,skillRoot}=require('./enemySkillTestHelpers.cjs');
/** 本次变更前配置，用于验证时长和中场追加数量。 */
const before=JSON.parse(fs.readFileSync('outputs/monster-balance-20261029/backup-json/mapData.json','utf8'));
test('200关独立属性连续成长，中场额外精英和250人口均经正式加载器生效',()=>{
    /** 上一关各分类基础生命。 */
    const previous={enemy:0,elites:0,boss:0};
    for(let id=1;id<=200;id++){
        /** 正式运行结果与变更前普通波时长。 */
        const run=stage(id),map=table('mapData')[id];
        const oldWaves=JSON.parse(fs.readFileSync('outputs/monster-balance-20261029/backup-json/'+before[id].spawnWave+'.json','utf8'));
        assert.equal(run.plannedDuration,map.waveProgressMode==='remaining'?map.stageDuration:Math.max(...Object.values(oldWaves).filter(w=>!w.bossWave).map(w=>w.startTime))+30);
        assert.equal(run.enemyMaxCount,250);
        for(const[type,scaling]of [['enemy',run.firstHalfScaling],['elites',run.firstHalfEliteScaling],['boss',run.firstHalfBossScaling]]){
            assert(scaling.health>=previous[type],id+'/'+type);previous[type]=scaling.health;
            assert(scaling.health>0&&scaling.attack>0&&scaling.armor>0);
        }
        if(id>=3){
            /** 第3关首波精英已改为150秒，其余关卡保持中场追加。 */
            const eliteTime=map.waveProgressMode==='remaining'?60+Math.floor(run.waveList.filter(w=>w.isClusterWave).length/2)*30:id===3?150:Math.round(run.plannedDuration/2);
            assert(run.waveList.some(w=>w.startTime===eliteTime&&w.enemySpawnList.some(e=>table('unitData')[e.enemyId].unitType==='elites')),`关卡${id}精英时间不符`);
        }
        const ecology=table('monsterEcologyData')[map.monsterEcologyId];
        for(const w of run.waveList)for(const e of w.enemySpawnList)if(table('unitData')[e.enemyId].unitType==='elites')assert(ecology.eliteIds.includes(e.enemyId));
        assert.equal(ecology.clusterIds.includes(108),id>=6);
        if(id<=5)assert.deepEqual(ecology.eliteIds,[201]);
        if(id>=21)assert(!ecology.eliteIds.includes(201));
        if(id>=26)assert(ecology.eliteIds.includes(211)&&ecology.eliteIds.includes(214));
    }
});
test('精英随机抽取有多种结果，同一关卡重复加载与读档预热构成一致',()=>{
    /** 收集多个波次中实际抽取的亚种。 */
    const selected=new Set();
    for(let id=16;id<=30;id++){
        const first=stage(id),second=stage(id);
        assert.deepEqual(first.waveList,second.waveList);
        for(const w of first.waveList)for(const e of w.enemySpawnList)if(table('unitData')[e.enemyId].unitType==='elites')selected.add(e.enemyId);
    }
    assert(selected.size>=5);
});
test('定点召唤缩短预警后仍锁定施法时的位置，取消时不生成',async()=>{
    /** 正式召唤组件和可移动玩家。 */
    const battle=createSkillContext(),hero=battle.app.combatData.heroData.node;
    hero.worldPosition.set(100,200,0);
    const skill=battle.createSkill(222);
    const completed=skill.triggerByTargetNode(hero);
    await Promise.resolve();
    assert.equal(skill.configRadius,100);
    hero.worldPosition.set(600,700,0);
    skill.update(2.3);
    assert(!battle.events.some(row=>row[0]==='summon'));
    skill.update(.1+1e-8);
    const summon=battle.events.find(row=>row[0]==='summon');
    assert.deepEqual(summon.slice(2,5),[[152],[6],85]);
    assert.equal(summon[5].x,100);assert.equal(summon[5].y,200);
    skill.update(1);await completed;
    const cancelled=battle.createSkill(222);
    const pending=cancelled.triggerByTargetNode(hero);cancelled.cancelSkill();cancelled.update(5);
    assert.equal(await pending,false);
    assert.equal(battle.events.filter(row=>row[0]==='summon').length,1);
});
test('随机召唤每次6到10只且只选择本关已开放常规怪物',()=>{
    /** 第十六关普通生态以及正式技能上下文。 */
    const battle=createSkillContext(),map=table('mapData')[16],ecology=table('monsterEcologyData')[map.monsterEcologyId];
    battle.app.combatData.mapId=16;
    const pool=ecology.enemyIds.filter((id,i)=>ecology.weights[i]>0).concat(ecology.rareIds.filter((id,i)=>ecology.rareWeights[i]>0),ecology.clusterIds.filter((id,i)=>ecology.clusterWeights[i]>0));
    const skill=battle.createSkill(223);
    for(let i=0;i<30;i++)skill.applySkillEffect();
    for(const call of battle.events.filter(row=>row[0]==='summon')){
        const total=call[3].reduce((sum,count)=>sum+count,0);assert(total>=6&&total<=10);
        for(const id of call[2])assert(pool.includes(id));
    }
});
test('弱化大弹幕三颗母弹各分裂三发，母弹与子弹均左右各30度',async()=>{
    /** 复用真实弹幕发射器，只隔离对象池。 */
    const battle=createSkillContext({},false,true),directions=[],keys=[],bullets=[];
    battle.app.combatData.worldRoot.bulletRoot={};
    battle.app.objectPoolManager.spawnAndInit=async key=>{keys.push(key);return {};};
    battle.app.objectPoolManager.getCachedScript=()=>{
        /** 保留真实发射器设置的母弹回调与飞行参数。 */
        const bullet={initBullet:direction=>directions.push(direction)};
        bullets.push(bullet);
        return bullet;
    };
    const row=Object.values(table('scatterBarrage')).find(row=>row.skillId===212);
    assert.equal(table('enemySkillData')[212].skillType,'scatterBarrage');
    assert.equal(table('enemySkillData')[212].table,'scatterBarrage');
    const {emitEnemyBarrage}=battle.load(skillRoot+'enemyBarrageEmitter.ts');
    const origin=new battle.cc.Vec3();
    await emitEnemyBarrage({},origin,2,100,row,()=>true,1,Math.PI/2);
    assert.equal(directions.length,3);
    for(let i=0;i<3;i++)assert(Math.abs(Math.atan2(directions[i].y,directions[i].x)-(60+i*30)*Math.PI/180)<1e-10);
    assert(keys.every(key=>key===table('bulletData')[3].key));
    assert.equal(row.projectileSpeed,200);
    for(let index=0;index<3;index++){
        assert.equal(bullets[index].flyDistance,200);
        bullets[index].onFlightEnd(origin,directions[index]);
    }
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(bullets.length,12);
    assert(keys.slice(3).every(key=>key===table('bulletData')[2].key));
    for(let index=3;index<12;index++){
        assert.equal(bullets[index].flySpeed,300);
        assert.equal(bullets[index].flyDistance,700);
        assert.equal(bullets[index].onFlightEnd,undefined);
        /** 三颗母弹的同一侧子弹按异步发射顺序依次出池。 */
        const expected=(60+(index-3)%3*30+(Math.floor((index-3)/3)-1)*30)*Math.PI/180;
        assert(Math.abs(Math.atan2(directions[index].y,directions[index].x)-expected)<1e-10);
    }
});

test('狙击鬼卷轴取消两层冷却，其余精英保留施法间隔',()=>{
    /** 正式精英收尾方法及狙击配置。 */
    const Elite=extractClass('assets/script/game/entity/unit/eliteBrain.ts',['onSkillFinished']);
    const row=Object.values(table('waveBarrage')).find(row=>row.skillId===215);
    assert.equal(row.cooldown,0);
    for(const id of [212,215,221]){
        /** 各精英使用实际单位配置。 */
        const brain=Object.assign(new Elite(),{unitController:{unitData:table('unitData')[id]},_isSkillCastPending:true});
        brain.onSkillFinished(true);
        assert.equal(brain._isSkillCastPending,false);
        if(id===215) assert.equal(brain._skillCastIntervalRemaining,0);
        else assert(brain._skillCastIntervalRemaining>=3&&brain._skillCastIntervalRemaining<6);
        brain.onSkillFinished(false);
        assert.equal(brain._skillCastIntervalRemaining,0);
    }
});
test('波纹亚种三道居中及单道狙击，预警射程与索敌范围一致',()=>{
    /** 正式波纹方向方法，排除渲染资源边界。 */
    const battle=createSkillContext({},false,true);
    const Wave=extractClass(skillRoot+'waveBarrage.ts',['buildBarrageDirectionList','ensureDirectionCacheSize','readBarrageCount'],{Vec3:battle.cc.Vec3});
    for(const id of [211,214,215]){
        const row=Object.values(table('waveBarrage')).find(row=>row.skillId===id);
        const host=Object.assign(new Wave(),{configBarrageCount:row.barrageCount,configBarrageAngle:row.barrageAngle,_barrageRound:0,_barrageDirectionList:[],_lockedDirection:new battle.cc.Vec3(1,0,0),_rotatedDirection:new battle.cc.Vec3()});
        host.buildBarrageDirectionList();
        const angles=host._barrageDirectionList.map(v=>Math.round(Math.atan2(v.y,v.x)*180/Math.PI));
        assert.deepEqual(angles,id===215?[0]:[-30,0,30]);
        assert.equal(row.searchRange,row.barrageLength);
    }
});
test('异步取池预留人口，失败释放名额并向调用方暴露错误',async()=>{
    /** 实际生成入口及延迟对象池。 */
    let finish;
    const app={combatData:{worldRoot:{entityRoot:{}}},objectPoolManager:{spawnAndInit:()=>new Promise(resolve=>{finish=resolve;})}};
    const Spawn=extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts',['getEnemyObject','hasReachedEnemyMaxCount'],{app});
    const spawn=Object.assign(new Spawn(),{_unitAllData:{110:table('unitData')[110]},_pendingEnemySpawnCount:0,_enemyMaxCount:250,getFieldEnemyCount:()=>249});
    const pending=spawn.getEnemyObject(110,{},1);
    assert.equal(spawn.hasReachedEnemyMaxCount(),true);
    finish({});await pending;
    assert.equal(spawn._pendingEnemySpawnCount,0);
    app.objectPoolManager.spawnAndInit=async()=>{throw new Error('对象池失败');};
    await assert.rejects(spawn.getEnemyObject(110,{},1),/对象池失败/);
    assert.equal(spawn._pendingEnemySpawnCount,0);
});

test('独立生命攻击倍率只应用一次，旧出生快照恢复不被新关卡倍率覆盖',()=>{
    /** 正式生成器、单位初始化与技能伤害方法。 */
    const run=stage(20);
    const app={combatData:{battleMode:0,battleTimeSystem:{elapsedSeconds:0}}};
    const Spawn=extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts',['isFirstHalf', 'getSpawnScaling'],{app,BattleMode:{ENDLESS:1}});
    const spawn=Object.assign(new Spawn(),{currentStageRuntime:run,nextWaveIndex:1});
    app.combatData.enemySpawnSystems=spawn;
    const Unit=extractClass('assets/script/game/entity/unit/unitController.ts',['buildSpawnData'],{app});
    const request={...table('unitData')[110],battleEnemyId:110,baseMultiplier:1};
    const first=new Unit().buildSpawnData(request);
    assert.equal(first.health,request.health*run.firstHalfScaling.health);
    assert.equal(first.attack,request.attack*run.firstHalfScaling.attack);
    spawn.nextWaveIndex=Math.ceil(run.waveList.length/2)+1;
    const second=new Unit().buildSpawnData(request);
    assert.equal(second.health,request.health*run.secondHalfScaling.health);
    assert.equal(second.attack,request.attack*run.secondHalfScaling.attack);
    assert.equal(new Unit().buildSpawnData({...request,spawnScaling:first.spawnScaling}).health,first.health);
    const Damage=extractClass(skillRoot+'baseEnemySkill.ts',['buildScaledSkillDamage']);
    const damage=Object.assign(new Damage(),{_unitController:{baseMultiplier:1,stageAttributeMultiplier:1,unitData:{spawnScaling:run.secondHalfEliteScaling}}});
    assert.equal(damage.buildScaledSkillDamage(480),480*run.secondHalfEliteScaling.attack);
});
