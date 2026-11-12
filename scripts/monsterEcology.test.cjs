/** 测试入口与行为断言。 */
const test = require('node:test');
const assert = require('node:assert/strict');
/** 配置与正式源码执行器。 */
const { load, extractClass, readConfig } = require('./phase0TestHelpers.cjs');
/** 执行共用技能读取器，仅替换配置入口。 */
const { loadSource } = require('./combatPowerTestHelpers.cjs');
const { getEnemySkillConfig } = loadSource('assets/script/game/entity/unit/enemySkillConfig.ts', { dataConfig: { getTable: readConfig } });
/** 正式生态与首领成长算法。 */
const { buildClusterWaveEntries, buildEcologyCounts, resolveWolfSpeed, getBrideSkillProgress } = load('assets/script/game/battle/systems/spawn/monsterEcology.ts');
const { readEnemySpawnScaling } = load('assets/script/game/battle/systems/spawn/enemyStageBalance.ts');
/** 最小战斗边界，不替换正式生态和波次方法。 */
const app = { dataConfig: { getTable: readConfig }, combatData: {} };
/** 执行真实关卡装载与预热统计。 */
const Stage = extractClass('assets/script/game/battle/systems/spawn/enemySpawnData.ts', [
    'buildSpawnRuntime','buildWaveRuntime','applyMonsterEcology','buildStageWarmupSummary',
    'sortWaveRuntime','sortEndlessWaveRuntime','sortNumber','parseRequiredIntegerArray',
    'parseRequiredNumber','parseOptionalPositiveNumber','assertSameArrayLength','parseRequiredPositiveNumber','applyPhaseBudget',
], { app, buildClusterWaveEntries, buildEcologyCounts, readEnemySpawnScaling, BattleMode:{NORMAL:'normal',ENDLESS:'endless'}, ENDLESS_SPAWN_WAVE_TABLE_NAME:'endlessData', BATTLE_CLEAR_EXTEND_SECOND:30 });

test('两百关真实加载保留波次时间、方向数和曲线预算，生态与支线池独立', () => {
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
            /** 新关卡明确配置十阶段预算；旧关仍保持源表总量。 */
            const duration = map.stageDuration === undefined ? Math.max(...Object.values(source).filter(value => !value.bossWave).map(value => value.startTime)) + 30 : map.stageDuration;
            const phase = Math.min(9, Math.floor(row.startTime / duration * 10));
            const multiplier = map.waveProgressMode === 'remaining' || map.phaseCountMultipliers === undefined || map.phaseCountMultipliers.length === 0 ? 1 : map.phaseCountMultipliers[phase];
            /** 普通波原始预算，开场散怪另沿用现有的线性密度曲线。 */
            const configuredCount = row.count.reduce((sum, n, index) => sum + (units[row.enemyId[index]].unitType === 'enemy'
                ? Math.max(1, Math.round(n * Math.max(1, row.clusterWave) * multiplier)) : n * Math.max(1, row.clusterWave)), 0);
            /** 曲线从每秒半只增长到原表密度，积分后得到实际开场数量。 */
            const openingCurve = map.waveProgressMode === 'remaining' && row.startTime === 0 && row.duration > 0 && !wave.isClusterWave && !wave.bossWave;
            assert.equal(wave.totalCount, openingCurve ? Math.round((row.duration * 0.5 + configuredCount) / 2) : configuredCount);
            assert.equal(wave.enemySpawnList.reduce((sum,entry)=>sum+entry.count,0),wave.totalCount);
            for (const entry of wave.enemySpawnList) {
                assert.ok(units[entry.enemyId]);
                if (wave.isClusterWave && units[entry.enemyId].unitType==='enemy' && !entry.isClusterCompanion) assert.equal(units[entry.enemyId].canCluster,true);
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

test('基础生态边界及零散解锁正确，已解锁青铜与钟怪允许集群而召唤怪排除',()=>{
    /** 实际生态表。 */
    const rows=readConfig('monsterEcologyData');
    for(const [id,weights] of [[1,[100,0,0,0]],[10,[100,0,0,0]],[11,[70,30,0,0]],
        [24,[70,30,0,0]],[25,[50,30,20,0]],[29,[50,30,20,0]],[30,[30,30,20,20]],[35,[30,30,20,20]]]) assert.deepEqual(rows[id].weights,weights);
    for(const [id,stage] of [[104,15],[106,17],[105,20],[108,25],[103,35]]) {
        assert.ok(!rows[stage-1].rareIds.includes(id));
        assert.ok(rows[stage].rareIds.includes(id));
    }
    for(const [id,row] of Object.entries(rows)) {
        assert.ok(!row.clusterIds.includes(104));
        if(Number(id)>=35) assert.ok(row.clusterIds.includes(103));
        if(Number(id)>=17) assert.ok(row.clusterIds.includes(106));
    }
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
        assert.deepEqual(skills.skills,[101,108,110,...[103,104,105,106].slice(0,Math.min(4,count-1))]);
        assert.equal(skills.barrageLevel,Math.min(8,1+Math.floor((count-1)/2)));
        assert.ok(!skills.skills.includes(102));
    }
    for (const invalid of [undefined,0,-1,1.5,NaN,'2']) assert.throws(()=>getBrideSkillProgress(invalid),/Boss等级/);
});

test('首领普通生成、重试、读档及GM均读取当前地图配置，不读取旧遭遇次数',async()=>{
    /** 本次生成收到的参数。 */
    const generated=[];
    app.combatData={mapId:2,worldRoot:{entityRoot:{}},commonBattleHUD:{activateNightBossQuest(){}}};
    app.audioMgr={playBossLaughClip(){}};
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
    /** 第2关不同入口均为一级阶段。 */
    const unit=new Unit();
    for(const data of generated) {
        assert.equal(data.bossLevel,1);
        assert.deepEqual(unit.buildSpawnData(data).useSkill,[101,108,110]);
    }
    app.combatData.mapId=4;
    await spawn.getEnemyObject(301,{},1,{spawnScaling:scaling});
    assert.equal(generated.at(-1).bossLevel,2);
    assert.deepEqual(unit.buildSpawnData(generated.at(-1)).useSkill,[101,108,110,103]);
});

test('每两关提高Boss一级，200关达到100级且源配置与运行配置一致',()=>{
    /** 运行配置与导出源配置。 */
    const maps=readConfig('mapData');
    const source=JSON.parse(require('node:fs').readFileSync('配置表_程序/gameConfig/mapData.json','utf8'));
    for(const [id,map] of Object.entries(maps)) {
        if(Number(id)===0) continue;
        assert.equal(map.bossLevel,Math.ceil(Number(id)/2),`Boss等级不符合两关进度：${id}`);
        assert.equal(source[id].bossLevel,map.bossLevel);
    }
    assert.equal(maps[200].bossLevel,100);
});

test('飞龙追速函数按当前配置保留基础下限和两倍上限',()=>{
    /** 追速倍率直接取当前配置，不使用函数内固定默认值。 */
    const rules = readConfig('gameRules')[1];
    assert.equal(resolveWolfSpeed(175,150,150,rules.dragonPlayerSpeedMultiplier,rules.chasePlayerBaseSpeedLimitMultiplier),175);
    assert.ok(Math.abs(resolveWolfSpeed(175,200,150,rules.dragonPlayerSpeedMultiplier,rules.chasePlayerBaseSpeedLimitMultiplier)-220)<1e-9);
    assert.equal(resolveWolfSpeed(175,500,150,rules.dragonPlayerSpeedMultiplier,rules.chasePlayerBaseSpeedLimitMultiplier),300);
    assert.equal(resolveWolfSpeed(175,50,150,rules.dragonPlayerSpeedMultiplier,rules.chasePlayerBaseSpeedLimitMultiplier),175);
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
    const Stats=extractClass('assets/script/game/entity/unit/unitStats.ts',['takeDamage','setDamageTypeMultiplier','removeDamageTypeMultiplier','refreshDamageTypeMultipliers'],{app:context,getEnemySkillConfig,ShowNumber:{showDamage(){}}});
    /** 配置远程抗性的青铜怪。 */
    const bronze=new Stats();
    Object.assign(bronze,{_isDead:false,node:{worldPosition:{}},unitController:{unitData:readConfig('unitData')[106],campId:2,unitType:'enemy',activateBossHatredByPlayerAttack(){}},
        getIncomingDamageBonusPercent:()=>0,hitFlashRed(){},isGmLockHpEnabled:()=>true,calculateTakenDamage:damage=>damage*0.5});
    bronze._damageTypeModifiers=new Map();
    bronze.setDamageTypeMultiplier(bronze,'RANGED',0.5);
    assert.equal(bronze.takeDamage(100,context.combatData.heroData.node,false,1001,false,false,'RANGED'),27.5);
    assert.equal(bronze.takeDamage(100,context.combatData.heroData.node,false,1005,false,false,'MELEE'),55);
    bronze.unitController.unitData=readConfig('unitData')[105];
    bronze.setDamageTypeMultiplier(bronze,'MELEE',0.5);
    assert.equal(bronze.takeDamage(100,context.combatData.heroData.node,false,1005,false,false,'MELEE'),27.5);
    bronze.unitController.unitData=readConfig('unitData')[101];
    bronze.removeDamageTypeMultiplier(bronze);
    assert.equal(bronze.takeDamage(100,context.combatData.heroData.node,false,1005,false,false,'MELEE'),55);
});

test('环形弹幕配置引用有效，逐级错位轮次且达到性能上限后停止加量',()=>{
    /** 实际弹幕表。 */
    const rows=Object.values(readConfig('radialBarrage')).filter(row=>row.skillId===108).sort((left,right)=>left.level-right.level);
    assert.deepEqual(rows.map(row=>row.rounds),[1,1,1,2,2,3,3,3,3]);
    assert.ok(rows.every(row=>row.projectileCount<=24&&row.rounds<=3
        &&Number.isFinite(row.projectileSpeed)&&row.projectileSpeed>0));
    assert.ok(rows.every((row,index)=>index===0||row.projectileSpeed>=rows[index-1].projectileSpeed));
    assert.equal(readConfig('enemySkillData')[102],undefined);
    assert.deepEqual(readConfig('unitData')[201].useSkill,[201]);
    assert.equal(readConfig('unitData')[202].useSkill,undefined);
    assert.deepEqual(readConfig('unitData')[203].useSkill,[306]);
});

test('灯笼暂停冻结、击杀取消；钟怪独立技能结算范围伤害和共享减速',async()=>{
    /** 真实技能组件在统一战斗上下文中执行。 */
    const battle=require('./enemySkillTestHelpers.cjs').createSkillContext();
    const damages=[];
    battle.app.combatData.unitRegistrySystem.findTargetsInRangeByWorldPosition=()=>[
        {node:{},stats:{isDead:false,takeDamage:damage=>damages.push(damage)}},
    ];
    const targets=battle.app.combatData.unitRegistrySystem.findTargetsInRangeByWorldPosition();
    battle.app.combatData.unitRegistrySystem.findTargetsInRangeByWorldPosition=()=>targets;
    battle.app.combatData.unitRegistrySystem.getUnitByNode=node=>targets.find(target=>target.node===node);
    const lantern=battle.createSkill(301);
    const completed=lantern.triggerByTargetNode(battle.app.combatData.heroData.node,3);
    battle.app.commonModel.gameStatus=false;
    lantern.update(5);
    assert.equal(lantern._castRemaining,3);
    battle.app.commonModel.gameStatus=true;
    lantern.update(2.99);
    assert.deepEqual(damages,[]);
    lantern.update(0.02);
    assert.equal(await completed,true);
    assert.deepEqual(damages,[44]);
    assert.equal(lantern.caster.unitStats.isDead,true);
    const killed=battle.createSkill(301);
    const cancelled=killed.triggerByTargetNode(battle.app.combatData.heroData.node,3);
    killed.caster.unitStats.isDead=true;
    killed.onCasterDeath();
    killed.update(10);
    assert.equal(await cancelled,false);
    assert.equal(damages.length,1);
    const bell=battle.createSkill(303);
    const ringing=bell.triggerByTargetNode(battle.app.combatData.heroData.node,0);
    const slow=battle.events.find(row=>row[0]==='slow');
    assert.deepEqual(slow.slice(1,4),['slow',30,5]);
    assert.deepEqual(slow[4],{sourceType:'monsterBell',sourceId:303,casterNode:bell.node});
    assert.equal(bell.caster.unitStats.isDead,false);
    bell.update(0.5);
    assert.equal(await ringing,true);
});

test('环形弹幕实际生成均匀直线弹丸，第二轮错位，取消跨帧生成不留下孤立弹丸',async()=>{
    /** 弹丸方向和回收记录。 */
    const directions=[];
    const recycled=[];
    /** 极简方向值，与实际发射数学相同。 */
    class Vec3 { constructor(x,y,z){Object.assign(this,{x,y,z});} clone(){return new Vec3(this.x,this.y,this.z);} }
    /** 施法者类型边界。 */
    class UnitController {}
    app.combatData={unitRegistrySystem:{},worldRoot:{bulletRoot:{}}};
    app.objectPoolManager={spawnAndInit:async key=>{assert.equal(key,'bullet_2');return {};},getCachedScript:()=>({initBullet:direction=>directions.push(direction)}),
        recycle:(key,node)=>recycled.push(node)};
    /** 实际发射与取消方法。 */
    const Skill=extractClass('assets/script/game/battle/systems/battleSkillSystem/bossSkill/radialBarrage.ts',[
        'emitRound','finish','cancelSkill',
    ],{app,Vec3,UnitController,getEnemySkillConfig:()=>({row:readConfig('radialBarrage')[1]})});
    /** 两轮弹幕施法实例。 */
    const skill=new Skill();
    /** 共享发射入口执行真实源码，保留原方向和取消断言。 */
    const fs=require('node:fs');
    const ts=require('typescript');
    const source=ts.transpileModule(fs.readFileSync('assets/script/game/battle/systems/battleSkillSystem/bossSkill/enemyBarrageEmitter.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
    const exports={};
    new Function('require','exports',source)(name=>name==='cc'?{Vec3}:{default:app},exports);
    skill.barrageVersion=0;
    skill.invalidateBarrage=function(){this.barrageVersion++;};
    skill.emitBarrage=function(row,center,scale,offset){
        const version=this.barrageVersion;
        return exports.emitEnemyBarrage(this.node,center,2,156,row,()=>version===this.barrageVersion,scale,offset);
    };
    Object.assign(skill,{_version:1,_round:0,_casting:true,_emitting:true,_resolve:null,configDamage:78,
        configProjectileCount:12,configProjectileSpeed:100,configProjectileAngle:360,configRounds:2,configRoundInterval:1.2,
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

test('召唤遵守人口上限，名额释放后才继续生成',async()=>{
    /** 正式注册表与边界依赖。 */
    const runtimes=[];
    const registry={getUnitsByType:()=>runtimes,getUnitByNode:node=>runtimes.find(runtime=>runtime.node===node),getUnit:id=>runtimes.find(runtime=>runtime.unitId===id)};
    app.dataConfig={getTable:()=>({1:{globalMultiplier:1,normalWaveMultiplier:1}})};
    app.combatData={mapId:1,unitRegistrySystem:registry};
    const Spawn=extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts',['spawnSummonedUnits','getFieldEnemyCount','hasReachedEnemyMaxCount'],{app,BattleUnitType:{ENEMY:'enemy'},SummonEffect:{play:async(position,onSummon)=>onSummon()}});
    /** 满员场景的施法者与生成器。 */
    const owner={node:{worldPosition:{clone:()=>({x:0,y:0,z:0})}},unitStats:{isDead:false}};
    runtimes.push({unitId:1,node:owner.node,controller:{unitData:{}}});
    const spawn=Object.assign(new Spawn(),{_enemyMaxCount:1,_pendingEnemySpawnCount:0,ensureEnemyPoolLoaded:async()=>{},spawnEnemyByInitData:async(id,position,multiplier,data)=>{const node={};runtimes.push({unitId:2,node,controller:{unitData:data}});return node;}});
    await spawn.spawnSummonedUnits(owner,[101],[2],40);
    assert.equal(runtimes.length,1);
    spawn._enemyMaxCount=2;
    await spawn.spawnSummonedUnits(owner,[101],[2],40);
    assert.equal(runtimes.length,2);
    assert.equal(spawn.hasReachedEnemyMaxCount(),true);
    runtimes.pop();
    assert.equal(spawn.hasReachedEnemyMaxCount(),false);
});
