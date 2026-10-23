'use strict';
/** 正式源码执行器与断言。 */
const test=require('node:test');
const assert=require('node:assert/strict');
const {extractClass,readConfig}=require('./phase0TestHelpers.cjs');

test('序列帧及Spine技能攻击动作不触发普攻，恢复普通攻击后判定正常',()=>{
    /** 同时执行两种驱动的真实动画入口和攻击事件。 */
    const View=extractClass('assets/script/game/entity/unit/unitAnimation.ts',[
        'playAttackAnimation','playCustomOnceAnimation','playOnceAnimation','playLoopAnimation','playClipAnimation',
        'cancelAttackAnimation','clearFinishedCallback','readAnimationName','_syncAnimationTimeScale',
        'onAttack','onAttackTrigger','update',
        'onSpineAnimationFinished','onClipAnimationFinished',
    ],{Animation:{EventType:{FINISHED:'finished'}}});
    for(const useClip of [true,false]){
        /** 记录实际动画播放及普通攻击次数。 */
        const events=[];
        const view=Object.assign(new View(),{_useClipAnimation:useClip,_isPaused:false,_resumeTimeScale:1,ANIM_ATTACK:'attack',
            unitController:{unitData:{name:'测试怪物'},executeAttack:()=>events.push('hit')},
            _clipAnimation:{getState:()=>({}),off(){},on(){},resume(){},play:name=>events.push(name)},
            _spineComponent:{setCompleteListener(){},setAnimation:(_track,name)=>events.push(name),timeScale:1}});
        view.playAttackAnimation();
        view.playCustomOnceAnimation('attack');
        view.onAttackTrigger();
        view.update(1);
        assert.equal(events.filter(value=>value==='hit').length,0);
        view.playAttackAnimation();
        if(useClip)view.onAttackTrigger();
        else view.update(0.5);
        assert.equal(events.filter(value=>value==='hit').length,1);
        view._isPaused=true;
        view.onAttackTrigger();
        assert.equal(events.filter(value=>value==='hit').length,1);
        view.cancelAttackAnimation();
        view._isPaused=false;
        view.onAttackTrigger();
        assert.equal(events.filter(value=>value==='hit').length,1);
    }
});

test('普通技能效果结算一次后锁定攻击动作0.5秒，暂停冻结且回收取消',()=>{
    /** 最小战斗边界保留真实计时与结算方法。 */
    const events=[];
    const app={commonModel:{gameStatus:true},combatData:{unitRegistrySystem:{findTargetsInRangeByWorldPosition:()=>[]}}};
    const Brain=extractClass('assets/script/game/entity/unit/specialEnemyBrain.ts',[
        'processFrameTask','completeSpecialBehavior','finishTriggeredAnimation','cancelSpecialBehavior',
    ],{app});
    const brain=Object.assign(new Brain(),{_behavior:'bell',_castRemaining:0,_castVersion:0,_indicator:null,
        _triggeredAnimationDuration:0.5,_triggeredRemaining:0,_cooldownSeconds:8,_radius:100,
        unitStats:{isDead:false},node:{activeInHierarchy:true,worldPosition:{}},
        unitController:{campId:2,unitAnimation:{playCustomOnceAnimation:name=>events.push(name)},
            unlockEnemySkillBehavior:()=>events.push('unlock'),refreshCurrentStatusAnimation:()=>events.push('restore')}});
    brain.completeSpecialBehavior();
    assert.deepEqual(events,['attack']);
    app.commonModel.gameStatus=false;
    brain.processFrameTask(1);
    assert.equal(brain._triggeredRemaining,0.5);
    app.commonModel.gameStatus=true;
    brain.processFrameTask(0.49);
    assert.deepEqual(events,['attack']);
    brain.processFrameTask(0.02);
    assert.deepEqual(events,['attack','unlock','restore']);
    brain.completeSpecialBehavior();
    brain.cancelSpecialBehavior();
    assert.equal(brain._triggeredRemaining,0);
});

test('所有主动技能默认配置0.5秒，环形弹幕末轮等待动作完成且不多发弹丸',()=>{
    for(const row of Object.values(readConfig('enemySkillData'))){
        if(row.activationType!=='ACTIVE')continue;
        for(const config of Object.values(readConfig(row.table)))assert.equal(config.triggeredAnimationDuration,0.5);
    }
    /** 环形弹幕复用基类的触发锁定，不增加定时器。 */
    const Base=extractClass('assets/script/game/battle/systems/battleSkillSystem/bossSkill/baseEnemySkill.ts',[
        'requestTriggeredStateLockedFinish','resetTriggeredFinishState','updateTriggeredStateLock','shouldFinalizePendingTriggeredFinish',
    ]);
    Base.prototype.update=function(){};
    const Skill=extractClass('assets/script/game/battle/systems/battleSkillSystem/bossSkill/radialBarrage.ts',['update','finish']);
    Object.setPrototypeOf(Skill.prototype,Base.prototype);
    /** 末轮已发出，动画尚余半秒。 */
    let unlocked=0;
    const skill=Object.assign(new Skill(),{_casting:true,_emitting:false,_version:1,_round:1,configRounds:1,_resolve:null,
        _triggeredLockRemaining:0.5,shouldPauseSkillUpdate:()=>false,unlockSkillState:()=>unlocked++,consumeCooldownOnCompleted(){},
        emitRound(){throw new Error('末轮后不能继续发射');}});
    skill.finish(true);
    assert.equal(skill._casting,true);
    skill.update(0.49);
    assert.equal(unlocked,0);
    skill.update(0.02);
    assert.equal(unlocked,1);
    assert.equal(skill._casting,false);
});
