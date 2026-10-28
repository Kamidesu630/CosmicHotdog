'use strict';
/** 测试入口、断言及实际源码方法执行器。 */
const test=require('node:test');
const assert=require('node:assert/strict');
const {extractClass}=require('./phase0TestHelpers.cjs');
/** 玩家控制测试中用于区分普通单位的组件类型边界。 */
class UnitController {}

/** 串联钟怪命中、控制状态和对象池特效，仅替换引擎及资源边界。 */
function createBattle(deferSpawn=false){
    /** 特效生成、播放及回收记录。 */
    const spawned=[];
    const recycled=[];
    const played=[];
    /** 钟声范围特效调用记录，与玩家减速特效分别核对。 */
    const bellEffects=[];
    let finishSpawn;
    /** 玩家无怪物锚点，减速必须使用身体后层。 */
    const heroNode={name:'player',getChildByName:()=>null};
    const bodyBack={name:'bodyBack'};
    const runtime={unitId:1,node:heroNode,stats:{isDead:false,takeDamage(){}}};
    const app={commonModel:{gameStatus:true},combatData:{worldRoot:{effectRoot:{}},heroData:{node:heroNode,bodyBack},battleTimeSystem:{deltaSeconds:0,elapsedSeconds:0},
        unitRegistrySystem:{getUnitByNode:()=>runtime,getUnit:()=>runtime,findTargetsInRangeByWorldPosition:()=>[runtime]}},objectPoolManager:{
        spawnAndInit:(key,data,parent)=>{
            const node={active:false};
            spawned.push({key,data,parent,node});
            return deferSpawn?new Promise(resolve=>{finishSpawn=()=>resolve(node);}):Promise.resolve(node);
        },getCachedScript:()=>({playAnimation:()=>played.push('play')}),recycle:(key,node)=>recycled.push({key,node})}};
    /** 视觉管理执行真实去重、挂点和异步取消。 */
    const Vfx=extractClass('assets/script/game/battle/systems/battleStatusVfxSystem.ts',[
        'applyControlStatusVfx','resolveEffectAnchorNode','buildInstanceKey','buildSourceKey','readPoolKey','spawnControlStatusVfx',
        'removeControlStatusVfx','recycleStatusVfx','clearStatusVfxImmediatelyByUnitId','clearStatusVfxByUnitIdInternal','recycleStatusVfxImmediately',
    ],{app,UnitController});
    const vfx=Object.assign(new Vfx(),{_statusVfxInstanceMap:new Map()});
    app.combatData.battleStatusVfxSystem=vfx;
    app.objectPoolManager.spawnEffectAndRecycle=(key,parent,position,scale)=>{
        bellEffects.push({key,parent,position,scale});
        return Promise.resolve();
    };
    /** 控制效果保留真实刷新、计时、来源去重与清理逻辑。 */
    const Control=extractClass('assets/script/game/battle/systems/battleEffectSystem/battleEffectSystem.ts',[
        'applyControlEffect','findControlEffectIndex','removeControlEffectAt','update','clearEffectsByUnitNode','clearControlEffectsByUnitId','clearTimedEffectsByUnitId',
    ],{app,UnitController});
    const control=Object.assign(new Control(),{_isPaused:false,_controlEffectList:[],_timedEffectList:[],_knockbackEffectList:[],_damageOverTimeList:[],
        _superArmorSourceSetMap:new Map(),ensureTargetNode:()=>runtime,isUnitIdSuperArmored:()=>false,
        refreshTimedEffectModifiers(){},updateDamageOverTime(){},updateKnockbackEffects(){},clearKnockbackEffectsByUnitId(){}});
    app.combatData.battleEffectSystem=control;
    /** 钟声实际结算方法，不在测试中重写减速调用。 */
    const Bell=extractClass('assets/script/game/battle/systems/battleSkillSystem/bossSkill/bell.ts',['applySkillEffect'],{app});
    const bell=Object.assign(new Bell(),{configRadius:100,configDamageMultiplier:1,
        configSlowPercent:30,configSlowDuration:5,configSkillId:303,node:{worldPosition:{x:12,y:34,z:0,clone(){return {x:this.x,y:this.y,z:this.z};}}},caster:{campId:2,unitStats:{attack:12}}});
    /** 死亡入口执行真实控制效果清理。 */
    const Hero=extractClass('assets/script/game/entity/hero/heroController.ts',['enterDeadState'],{app,HeroStatus:{DEAD:'dead'}});
    const hero=Object.assign(new Hero(),{node:heroNode,setStatus(){}});
    return {app,bell,control,vfx,hero,bodyBack,spawned,recycled,played,bellEffects,finishSpawn:()=>finishSpawn()};
}

test('钟声释放位置使用独立快照，根节点缩放按技能直径除以100',()=>{
    /** 空范围也应生成释放特效，钟怪移动不改变已提交的位置。 */
    const battle=createBattle();
    battle.app.combatData.unitRegistrySystem.findTargetsInRangeByWorldPosition=()=>[];
    for(const radius of [50,100,175]){
        battle.bell.configRadius=radius;
        battle.bell.applySkillEffect();
    }
    battle.bell.node.worldPosition.x=999;
    assert.deepEqual(battle.bellEffects.map(effect=>effect.scale),[1,2,3.5]);
    for(const effect of battle.bellEffects){
        assert.equal(effect.key,'bellEffect');
        assert.equal(effect.parent,battle.app.combatData.worldRoot.effectRoot);
        assert.deepEqual(effect.position,{x:12,y:34,z:0});
    }
});

test('钟声减速命中玩家后复用slow特效并挂bodyBack，重复命中刷新且不重复生成',async()=>{
    /** 两次命中共用同一个状态与特效。 */
    const battle=createBattle();
    battle.bell.applySkillEffect();
    await Promise.resolve();
    assert.equal(battle.control._controlEffectList.length,1);
    assert.equal(battle.control._controlEffectList[0].value,30);
    assert.equal(battle.spawned[0].key,'slow');
    assert.equal(battle.spawned[0].parent,battle.bodyBack);
    assert.deepEqual(battle.played,['play']);
    battle.control._controlEffectList[0].remainingDuration=1;
    battle.bell.applySkillEffect();
    await Promise.resolve();
    assert.equal(battle.control._controlEffectList.length,1);
    assert.equal(battle.control._controlEffectList[0].remainingDuration,5);
    assert.equal(battle.spawned.length,1);
});

test('暂停冻结减速，时间到期同步回收特效',async()=>{
    /** 实际计时与回收链路。 */
    const battle=createBattle();
    battle.bell.applySkillEffect();
    await Promise.resolve();
    battle.app.commonModel.gameStatus=false;
    battle.app.combatData.battleTimeSystem.deltaSeconds=10;
    battle.control.update(10);
    assert.equal(battle.control._controlEffectList[0].remainingDuration,5);
    battle.app.commonModel.gameStatus=true;
    battle.app.combatData.battleTimeSystem.deltaSeconds=5;
    battle.control.update(5);
    assert.equal(battle.control._controlEffectList.length,0);
    assert.equal(battle.vfx._statusVfxInstanceMap.size,0);
    assert.equal(battle.recycled.length,1);
});

test('玩家死亡清理减速与特效，异步出池晚于死亡不会残留特效',async()=>{
    for(const deferred of [false,true]){
        /** 同时覆盖已经显示及尚未取出对象池的状态。 */
        const battle=createBattle(deferred);
        battle.bell.applySkillEffect();
        if(!deferred)await Promise.resolve();
        battle.hero.enterDeadState();
        assert.equal(battle.control._controlEffectList.length,0);
        assert.equal(battle.vfx._statusVfxInstanceMap.size,0);
        if(deferred){battle.finishSpawn();await Promise.resolve();}
        assert.equal(battle.recycled.length,1);
        assert.equal(battle.played.length,deferred?0:1);
    }
});

test('普通怪物减速仍使用原anchors/body挂点',()=>{
    /** 玩家专属挂点不改变已有怪物状态表现。 */
    const battle=createBattle();
    const body={name:'monsterBody'};
    const anchors={getChildByName:name=>name==='body'?body:null};
    const target={getChildByName:name=>name==='anchors'?anchors:null};
    assert.equal(battle.vfx.resolveEffectAnchorNode('slow',target),body);
});
