'use strict';
/** 测试、断言与正式源码执行器。 */
const test=require('node:test');
const assert=require('node:assert/strict');
const {extractClass}=require('./phase0TestHelpers.cjs');

/** 保留实际施法计时、异步取池和取消流程，仅隔离资源边界。 */
function createCaster(deferred=false){
    /** 记录每一帧进度、坐标、动作、普通AI及回收。 */
    const progress=[];
    const positions=[];
    const events=[];
    const pending=[];
    let busy=false;
    /** 可推进的局内时钟，暂停时不推进。 */
    const app={commonModel:{gameStatus:true},combatData:{battleTimeSystem:{elapsedSeconds:0},
        heroData:{node:{worldPosition:{x:0,y:0,z:0}},stats:{isDead:false}},worldRoot:{mapRoot:{}},
        unitRegistrySystem:{findTargetsInRangeByWorldPosition:()=>[]},battleEffectSystem:{isUnitHardControlled:()=>false}},objectPoolManager:{
        spawnAndInit:()=>deferred?new Promise(resolve=>pending.push(resolve)):Promise.resolve({active:false}),
        recycle:()=>events.push('recycle'),getCachedScript:()=>({setRadius(){},setProgress:value=>progress.push(value),
            setAnchorWorldPosition:position=>positions.push({...position}),refreshIndicator(){}})}};
    const Brain=extractClass('assets/script/game/entity/unit/specialEnemyBrain.ts',[
        'processFrameTask','update','showWarning','cancelSpecialBehavior','completeSpecialBehavior','finishTriggeredAnimation',
    ],{app,Vec3:{UP:{x:0,y:1,z:0},squaredDistance:()=>0},UnitStatus:{IDLE:'idle'}});
    Object.setPrototypeOf(Brain.prototype,{processFrameTask:()=>events.push('normal')});
    /** 未施法时不启用组件update，普通AI仍能手动调度。 */
    const brain=Object.assign(new Brain(),{enabled:false,_castRemaining:0,_triggeredRemaining:0,_cooldownUntil:0,
        _castDuration:3,_triggeredAnimationDuration:0.5,_cooldownSeconds:8,_castVersion:0,_triggerRangeSq:10000,_radius:100,
        _behavior:'bell',_indicator:null,_indicatorView:null,_center:{},unitStats:{isDead:false},
        node:{activeInHierarchy:true,isValid:true,worldPosition:{x:0,y:0,z:0},getWorldPosition(position){Object.assign(position,this.worldPosition);}},
        unitController:{isBusy:()=>busy,setStatus(){},lockEnemySkillBehavior(){busy=true;},unlockEnemySkillBehavior(){busy=false;},
            refreshCurrentStatusAnimation:()=>events.push('restore'),unitAnimation:{playCustomOnceAnimation:()=>events.push('attack')}}});
    /** 引擎每帧和AI抽帧可分别推进，避免测试掩盖重复计时。 */
    const frame=delta=>{if(app.commonModel.gameStatus)app.combatData.battleTimeSystem.elapsedSeconds+=delta;brain.update(delta);};
    return {app,brain,progress,positions,events,pending,frame};
}

test('读条每帧连续刷新且AI抽帧不重复扣时，动作完成后关闭逐帧更新',async()=>{
    /** 60Hz画面和每6帧AI任务，模拟普通怪近距离档位。 */
    const battle=createCaster();
    battle.brain.processFrameTask(0.1);
    await Promise.resolve();
    assert.equal(battle.brain.enabled,true);
    for(let frame=0;frame<60;frame++){
        battle.frame(1/60);
        if(frame%6===0)battle.brain.processFrameTask(0.1);
    }
    assert.ok(Math.abs(battle.brain._castRemaining-2)<1e-10);
    assert.equal(battle.progress.length,61);
    assert.ok(Math.abs(battle.progress.at(-1)-1/3)<1e-10);
    for(let index=1;index<battle.progress.length;index++)assert.ok(Math.abs(battle.progress[index]-battle.progress[index-1]-1/180)<1e-10);
    battle.brain.node.worldPosition.x=25;
    battle.frame(1/60);
    assert.equal(battle.positions.at(-1).x,25);
    for(let frame=0;frame<120;frame++)battle.frame(1/60);
    assert.equal(battle.events.filter(event=>event==='attack').length,1);
    assert.equal(battle.brain.enabled,true);
    for(let frame=0;frame<31;frame++)battle.frame(1/60);
    assert.equal(battle.brain.enabled,false);
    assert.equal(battle.events.filter(event=>event==='restore').length,1);
    /** AI传入的大间隔不能提前消耗刚开始的冷却。 */
    battle.brain.processFrameTask(20);
    assert.equal(battle.events.at(-1),'normal');
    battle.app.combatData.battleTimeSystem.elapsedSeconds=battle.brain._cooldownUntil;
    battle.brain.processFrameTask(0.1);
    assert.equal(battle.brain.enabled,true);
    assert.equal(battle.brain._castRemaining,3);
});

test('暂停冻结读条，警示跨帧取池完成后显示当前进度',async()=>{
    /** 资源延迟期间仍使用同一施法时钟。 */
    const battle=createCaster(true);
    battle.brain.processFrameTask(0.1);
    battle.frame(1);
    battle.app.commonModel.gameStatus=false;
    battle.frame(10);
    assert.equal(battle.brain._castRemaining,2);
    battle.pending[0]({active:false});
    await Promise.resolve();
    assert.ok(Math.abs(battle.progress[0]-1/3)<1e-10);
    battle.app.commonModel.gameStatus=true;
    battle.frame(0.5);
    assert.equal(battle.brain._castRemaining,1.5);
    assert.equal(battle.progress.at(-1),0.5);
});

test('死亡或回收取消逐帧推进，迟到警示立即回收而不重新显示',async()=>{
    /** 取消发生于异步出池之前，沿用施法版本隔离。 */
    const battle=createCaster(true);
    battle.brain.processFrameTask(0.1);
    battle.brain.unitStats.isDead=true;
    battle.brain.cancelSpecialBehavior();
    assert.equal(battle.brain.enabled,false);
    battle.pending[0]({active:false});
    await Promise.resolve();
    battle.frame(10);
    assert.equal(battle.progress.length,0);
    assert.deepEqual(battle.events,['recycle']);
});
