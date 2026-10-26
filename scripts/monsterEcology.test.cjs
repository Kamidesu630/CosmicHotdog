/** 测试入口与行为断言。 */
const test = require('node:test');
const assert = require('node:assert/strict');
/** 配置与正式源码执行器。 */
const { load, extractClass, readConfig } = require('./phase0TestHelpers.cjs');
/** 执行共用技能读取器，仅替换配置入口。 */
const { loadSource } = require('./combatPowerTestHelpers.cjs');
const { getEnemySkillConfig } = loadSource('assets/script/game/entity/unit/enemySkillConfig.ts', { dataConfig: { getTable: readConfig } });
/** 正式生态与首领成长算法。 */
const { buildEcologyCounts, resolveWolfSpeed, getBrideSkillProgress } = load('assets/script/game/battle/systems/spawn/monsterEcology.ts');
const { readEnemySpawnScaling } = load('assets/script/game/battle/systems/spawn/enemyStageBalance.ts');
/** 最小战斗边界，不替换正式生态和波次方法。 */
const app = { dataConfig: { getTable: readConfig }, combatData: {} };
/** 执行真实关卡装载与预热统计。 */
const Stage = extractClass('assets/script/game/battle/systems/spawn/enemySpawnData.ts', [
    'buildSpawnRuntime','buildWaveRuntime','applyMonsterEcology','buildStageWarmupSummary',
    'sortWaveRuntime','sortEndlessWaveRuntime','sortNumber','parseRequiredIntegerArray',
    'parseRequiredNumber','parseOptionalPositiveNumber','assertSameArrayLength','parseRequiredPositiveNumber',
], { app, buildEcologyCounts, readEnemySpawnScaling, BattleMode:{NORMAL:'normal',ENDLESS:'endless'}, ENDLESS_SPAWN_WAVE_TABLE_NAME:'endlessData', BATTLE_CLEAR_EXTEND_SECOND:30 });

test('四十关真实加载保留波次时间、方向数、总预算，生态与支线池独立', () => {
    /** 所有怪物配置。 */
    const units = readConfig('unitData');
    for (const [mapId,map] of Object.entries(readConfig('mapData'))) {
        /** 当前关卡实际解析器。 */
        const stage = new Stage();
        Object.assign(stage,{_mapId:Number(mapId),_battleMode:'normal'});
        stage.buildSpawnRuntime();
        /** 原始波次表。 */
        const source = readConfig(map.spawnWave);
        for (const wave of stage._currentStageRuntime.waveList) {
            /** 当前原始波次。 */
            const row = source[wave.wave];
            assert.equal(wave.startTime,row.startTime);
            assert.equal(wave.totalCount,row.count.reduce((sum,n)=>sum+n,0)*Math.max(1,row.clusterWave));
            assert.equal(wave.enemySpawnList.reduce((sum,entry)=>sum+entry.count,0),wave.totalCount);
            for (const entry of wave.enemySpawnList) {
                assert.ok(units[entry.enemyId]);
                if (wave.isClusterWave && units[entry.enemyId].unitType==='enemy') assert.equal(units[entry.enemyId].canCluster,true);
            }
        }
        assert.ok(map.ecologyMonsterIds.every(id=>units[id].unitType==='elites'));
        /** 重试同一关，抽样结果完全一致。 */
        const replay = new Stage();
        Object.assign(replay,{_mapId:Number(mapId),_battleMode:'normal'});
        replay.buildSpawnRuntime();
        assert.deepEqual(replay._currentStageRuntime.waveList,stage._currentStageRuntime.waveList);
    }
});

test('基础生态边界及零散解锁正确，青铜与钟怪禁止集群',()=>{
    /** 实际生态表。 */
    const rows=readConfig('monsterEcologyData');
    for(const [id,weights] of [[1,[100,0,0,0]],[10,[100,0,0,0]],[11,[70,30,0,0]],
        [24,[70,30,0,0]],[25,[50,30,20,0]],[29,[50,30,20,0]],[30,[30,30,20,20]],[35,[30,30,20,20]]]) assert.deepEqual(rows[id].weights,weights);
    for(const [id,stage] of [[104,15],[106,17],[105,20],[108,25],[103,35]]) {
        assert.ok(!rows[stage-1].rareIds.includes(id));
        assert.ok(rows[stage].rareIds.includes(id));
    }
    for(const row of Object.values(rows)) assert.ok(!row.clusterIds.includes(103)&&!row.clusterIds.includes(106));
    /** 大样本检验基础池内部比例，零散怪先分配预算。 */
    const row={...rows[30],rareIds:[101],rareWeights:[10]};
    const counts=buildEcologyCounts(row,100000,false,42);
    const basic=100000-counts.get(101);
    row.enemyIds.forEach((id,index)=>assert.ok(Math.abs(counts.get(id)/basic-row.weights[index]/100)<0.01));
    assert.equal([...counts.values()].reduce((sum,count)=>sum+count,0),100000);
    assert.throws(()=>buildEcologyCounts({...row,rareWeights:[110]},1,false,1),/零散/);
});

test('地图显式首领等级控制解锁与弹幕，非法配置直接报错',()=>{
    for(let count=1;count<=30;count++) {
        /** 当前首领技能组合。 */
        const skills=getBrideSkillProgress(count);
        assert.deepEqual(skills.skills,[101,108,...[103,104,105,106].slice(0,Math.min(4,count-1))]);
        assert.equal(skills.barrageLevel,Math.min(8,1+Math.floor((count-1)/2)));
        assert.ok(!skills.skills.includes(102));
    }
    for (const invalid of [undefined,0,-1,1.5,NaN,'2']) assert.throws(()=>getBrideSkillProgress(invalid),/Boss等级/);
});

test('首领普通生成、重试、读档及GM均读取当前地图配置，不读取旧遭遇次数',async()=>{
    /** 本次生成收到的参数。 */
    const generated=[];
    app.combatData={mapId:5,worldRoot:{entityRoot:{}}};
    app.objectPoolManager={spawnAndInit:async(key,data)=>{generated.push(data);return {};}};
    /** 正式首领生成入口。 */
    const Spawn=extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts',['getEnemyObject'],{app});
    /** 正式单位技能初始化逻辑。 */
    const Unit=extractClass('assets/script/game/entity/unit/unitController.ts',['buildSpawnData'],{app,getBrideSkillProgress});
    /** 首领配置及无半场强化的恢复倍率。 */
    const spawn=Object.assign(new Spawn(),{_unitAllData:readConfig('unitData')});
    const scaling={health:1,attack:1,armor:1,speed:1,experience:1};
    await spawn.getEnemyObject(301,{},1,{spawnScaling:scaling});
    await spawn.getEnemyObject(301,{},1,{spawnScaling:scaling});
    await spawn.getEnemyObject(301,{},1,{spawnScaling:scaling,bossAppearanceCount:99});
    await spawn.getEnemyObject(301,{},1,{spawnScaling:scaling,skipBossDeathSettlement:true});
    /** 同一地图不同入口均为二级解锁阶段。 */
    const unit=new Unit();
    for(const data of generated) {
        assert.equal(data.bossLevel,2);
        assert.deepEqual(unit.buildSpawnData(data).useSkill,[101,108,103]);
    }
    app.combatData.mapId=10;
    await spawn.getEnemyObject(301,{},1,{spawnScaling:scaling});
    assert.equal(generated.at(-1).bossLevel,7);
    assert.deepEqual(unit.buildSpawnData(generated.at(-1)).useSkill,[101,108,103,104,105,106]);
});

test('狼出生速度跟随正常玩家移速，超高速构筑仍保留收益',()=>{
    assert.equal(resolveWolfSpeed(165,150,150),165);
    assert.equal(resolveWolfSpeed(165,200,150),216);
    assert.equal(resolveWolfSpeed(165,50,150),165);
    assert.equal(resolveWolfSpeed(165,500,150),300);
});

test('辟邪剑和进化是唯一近战技能，分类减伤与护甲及天赋正确相乘',()=>{
    /** 实际技能索引。 */
    const skills=readConfig('skillData');
    assert.deepEqual(Object.entries(skills).filter(([,row])=>row.damageType==='MELEE').map(([id])=>Number(id)),[1005,10005]);
    assert.ok(Object.values(skills).every(row=>row.damageType==='MELEE'||row.damageType==='RANGED'));
    /** 不触发英雄套装的最小伤害环境。 */
    const context={combatData:{heroData:{node:{},stats:{getTalentDamageBonus:()=>10,equipmentSetEffects:{beforeDirectHit(){},afterDirectHit(){}}}},
        unitRegistrySystem:{getUnitByNode:()=>({unitId:1})}},audioMgr:{playEnemyHurtClip(){},playEnemyCriticalHitClip(){}}};
    /** 正式受击方法，锁血分支仍执行完整分类减伤。 */
    context.dataConfig={getTable:readConfig};
    const Stats=extractClass('assets/script/game/entity/unit/unitStats.ts',['takeDamage','initializePassiveSkills'],{app:context,getEnemySkillConfig,ShowNumber:{showDamage(){}}});
    /** 配置远程抗性的青铜怪。 */
    const bronze=new Stats();
    Object.assign(bronze,{_isDead:false,node:{worldPosition:{}},unitController:{unitData:readConfig('unitData')[106],campId:2,unitType:'enemy',activateBossHatredByPlayerAttack(){}},
        getIncomingDamageBonusPercent:()=>0,hitFlashRed(){},isGmLockHpEnabled:()=>true,calculateTakenDamage:damage=>damage*0.5});
    bronze.initializePassiveSkills();
    assert.equal(bronze.takeDamage(100,context.combatData.heroData.node,false,1001,false,false,'RANGED'),27.5);
    assert.equal(bronze.takeDamage(100,context.combatData.heroData.node,false,1005,false,false,'MELEE'),55);
    bronze.unitController.unitData=readConfig('unitData')[105];
    bronze.initializePassiveSkills();
    assert.equal(bronze.takeDamage(100,context.combatData.heroData.node,false,1005,false,false,'MELEE'),27.5);
    bronze.unitController.unitData=readConfig('unitData')[101];
    bronze.initializePassiveSkills();
    assert.equal(bronze.takeDamage(100,context.combatData.heroData.node,false,1005,false,false,'MELEE'),55);
});

test('环形弹幕配置引用有效，逐级错位轮次且达到性能上限后停止加量',()=>{
    /** 实际弹幕表。 */
    const rows=Object.values(readConfig('radialBarrage'));
    assert.deepEqual(rows.map(row=>row.rounds),[1,1,2,2,3,3,3,3]);
    assert.ok(rows.every(row=>row.projectileCount<=24&&row.rounds<=3&&row.projectileSpeed<150));
    assert.equal(readConfig('enemySkillData')[102],undefined);
    assert.deepEqual(readConfig('unitData')[201].useSkill,[201]);
    assert.equal(readConfig('unitData')[202].useSkill,undefined);
    assert.deepEqual(readConfig('unitData')[203].useSkill,[306]);
});

test('灯笼倒计时暂停冻结，击杀取消；钟怪完成时只有范围伤害和共享减速',()=>{
    /** 范围伤害、控制与回收记录。 */
    const events=[];
    app.commonModel={gameStatus:true};
    app.objectPoolManager={recycle:(...args)=>events.push(['recycle',...args])};
    app.combatData={unitRegistrySystem:{findTargetsInRangeByWorldPosition:()=>[
        {node:{},stats:{isDead:false,takeDamage:damage=>events.push(['damage',damage])}},
    ]},battleEffectSystem:{applyControlEffect:(...args)=>events.push(['control',...args])}};
    /** 实际特殊怪计时与结算方法。 */
    const Brain=extractClass('assets/script/game/entity/unit/specialEnemyBrain.ts',[
        'processFrameTask','cancelSpecialBehavior','completeSpecialBehavior','finishTriggeredAnimation',
    ],{app,UnitStatus:{IDLE:'idle'}});
    /** 生成正在读条的怪物测试实例。 */
    const create=behavior=>{
        /** 当前大脑与最小节点边界。 */
        const brain=new Brain();
        Object.assign(brain,{_castRemaining:3,_castDuration:3,_cooldown:0,_castVersion:1,_indicator:null,_indicatorView:null,
            _center:{},_behavior:behavior,_radius:100,_cooldownSeconds:8,_damageMultiplier:2,_skillId:303,_slowPercent:30,_slowDuration:5,
            _triggeredAnimationDuration:0.5,_triggeredRemaining:0,
            node:{activeInHierarchy:true,worldPosition:{},getWorldPosition(){}},unitStats:{isDead:false,attack:22,currentHp:75},
            unitController:{unitData:{},campId:2,unitAnimation:{playCustomOnceAnimation(){}},refreshCurrentStatusAnimation(){},unlockEnemySkillBehavior(){},setStatus(){}}});
        return brain;
    };
    /** 暂停期间不推进三秒倒计时。 */
    const lantern=create('selfDestruct');
    app.commonModel.gameStatus=false;
    lantern.processFrameTask(5);
    assert.equal(lantern._castRemaining,3);
    app.commonModel.gameStatus=true;
    lantern.processFrameTask(2.99);
    assert.deepEqual(events,[]);
    lantern.processFrameTask(0.02);
    assert.deepEqual(events,[['damage',44]]);
    assert.equal(lantern.unitStats.currentHp,75);
    lantern.processFrameTask(0.5);
    assert.equal(lantern.unitStats.currentHp,0);
    /** 击杀触发取消，之后没有爆炸结算。 */
    const killed=create('selfDestruct');
    killed.unitStats.isDead=true;
    killed.cancelSpecialBehavior();
    killed.processFrameTask(10);
    assert.equal(events.length,1);
    /** 钟怪只使用slow，同一个技能来源负责刷新而不是叠加。 */
    const bell=create('bell');
    bell.processFrameTask(3);
    assert.equal(events[2][1],'slow');
    assert.equal(events[2][2],30);
    assert.equal(events[2][3],5);
    assert.deepEqual(events[2][4],{sourceType:'monsterBell',sourceId:303,casterNode:bell.node});
    assert.equal(bell.unitStats.currentHp,75);
});

test('环形弹幕实际生成均匀直线弹丸，第二轮错位，取消跨帧生成不留下孤立弹丸',async()=>{
    /** 弹丸方向和回收记录。 */
    const directions=[];
    const recycled=[];
    /** 极简方向值，与实际发射数学相同。 */
    class Vec3 { constructor(x,y,z){Object.assign(this,{x,y,z});} }
    /** 施法者类型边界。 */
    class UnitController {}
    app.combatData={unitRegistrySystem:{},worldRoot:{bulletRoot:{}}};
    app.objectPoolManager={spawnAndInit:async()=>({}),getCachedScript:()=>({initBullet:direction=>directions.push(direction)}),
        recycle:(key,node)=>recycled.push(node)};
    /** 实际发射与取消方法。 */
    const Skill=extractClass('assets/script/game/battle/systems/battleSkillSystem/bossSkill/radialBarrage.ts',[
        'emitRound','finish','cancelSkill',
    ],{app,Vec3,UnitController});
    /** 两轮弹幕施法实例。 */
    const skill=new Skill();
    Object.assign(skill,{_version:1,_round:0,_casting:true,_emitting:true,_resolve:null,configDamage:78,
        configProjectileCount:12,configProjectileSpeed:100,configRounds:2,configRoundInterval:1.2,
        node:{getComponent:()=>({campId:2}),worldPosition:{clone:()=>({x:0,y:0,z:0})}},
        buildScaledSkillDamage:value=>value*2,unlockSkillState(){},consumeCooldownOnCompleted(){},
        playTriggeredStageAnimation(){},startTriggeredStateLock(){},requestTriggeredStateLockedFinish:()=>false,resetTriggeredFinishState(){}});
    await skill.emitRound(1);
    assert.equal(directions.length,12);
    assert.equal(directions[0].x,1);
    assert.ok(Math.abs(directions[3].y-1)<1e-12);
    await skill.emitRound(1);
    assert.equal(directions.length,24);
    assert.ok(Math.abs(directions[12].x-Math.cos(Math.PI/12))<1e-12);
    assert.equal(skill._casting,false);
    /** 对象池跨帧时死亡取消，取出的节点必须回收。 */
    let finishSpawn;
    app.objectPoolManager.spawnAndInit=()=>new Promise(resolve=>{finishSpawn=resolve;});
    Object.assign(skill,{_version:3,_round:0,_casting:true});
    const pending=skill.emitRound(3);
    skill.cancelSkill();
    finishSpawn({});
    await pending;
    assert.equal(recycled.length,1);
    assert.equal(directions.length,24);
});

test('巫婆满员后仍直接召唤，召唤狼计入总人数并阻止后续常规刷新直到人数下降',async()=>{
    /** 当前登记单位。 */
    const runtimes=[];
    /** 当前登记表。 */
    const registry={getUnitsByType:()=>runtimes,getUnitByNode:node=>runtimes.find(runtime=>runtime.node===node),
        getUnit:id=>runtimes.find(runtime=>runtime.unitId===id)};
    app.combatData={unitRegistrySystem:registry};
    /** 正式召唤入口，替换对象池边界。 */
    const Spawn=extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts',[
        'spawnSummonedUnits','getFieldEnemyCount','hasReachedEnemyMaxCount',
    ],{app,BattleUnitType:{ENEMY:'enemy'}});
    /** 生成器测试实例。 */
    const spawn=new Spawn();
    Object.assign(spawn,{_enemyMaxCount:8,
        ensureEnemyPoolLoaded:async()=>{},spawnEnemyByInitData:async(id,position,multiplier,data)=>{
            /** 正常登记的召唤单位。 */
            const node={};
            runtimes.push({unitId:runtimes.length+1,node,controller:{unitData:data}});
            assert.equal(data.dropPoolId,0);
            assert.equal(data.excludeFromVictoryCondition,true);
            return node;
        }});
    /** 八只独立巫婆。 */
    const witches=Array.from({length:8},()=>({node:{worldPosition:{clone:()=>({x:0,y:0,z:0})}},unitStats:{isDead:false},baseMultiplier:2}));
    witches.forEach(owner=>runtimes.push({unitId:runtimes.length+1,node:owner.node,controller:{unitData:{}}}));
    assert.equal(spawn.hasReachedEnemyMaxCount(),true);
    await spawn.spawnSummonedUnits(witches[0],[101],[2],40);
    await spawn.spawnSummonedUnits(witches[0],[101],[2],40);
    await spawn.spawnSummonedUnits(witches[0],[101],[2],40);
    assert.equal(runtimes.filter(runtime=>runtime.controller.unitData.summonerUnitId===1).length,6);
    await Promise.all(witches.map(owner=>spawn.spawnSummonedUnits(owner,[101],[2],40)));
    assert.equal(runtimes.filter(runtime=>runtime.controller.unitData.summonerUnitId!==undefined).length,22);
    assert.equal(spawn.getFieldEnemyCount(),30);
    assert.equal(spawn.hasReachedEnemyMaxCount(),true);
    runtimes.splice(8);
    assert.equal(spawn.hasReachedEnemyMaxCount(),true);
    runtimes.pop();
    assert.equal(spawn.hasReachedEnemyMaxCount(),false);
});
