'use strict';
/** 断言、测试入口与真实方法执行器。 */
const test=require('node:test');
const assert=require('node:assert/strict');
const {extractClass,readConfig}=require('./phase0TestHelpers.cjs');
/** 状态和距离运算只隔离引擎依赖。 */
const UnitStatus={IDLE:'idle',CHASE:'chase',ATTACK:'attack',DIE:'die'};
const Vec3={squaredDistance:(a,b)=>(a.x-b.x)**2+(a.y-b.y)**2+(a.z-b.z)**2};

/** 串联真实特殊脑、普通脑、状态机及移动范围校验，复现原报错链。 */
function createMonster(id,distance,cooldown=0){
    /** 当前单位、技能和目标位置。 */
    const data=readConfig('unitData')[id];
    const skillId=data.useSkill[0];
    const index=readConfig('enemySkillData')[skillId];
    const skill=Object.values(readConfig(index.table)).find(row=>row.skillId===skillId);
    const target={x:distance,y:0,z:0};
    const events=[];
    /** 可切换暂停及硬控的战斗上下文。 */
    const app={commonModel:{gameStatus:true},combatData:{battleTimeSystem:{elapsedSeconds:0},heroData:{node:{worldPosition:target},stats:{isDead:false}},
        battleEffectSystem:{isUnitHardControlled:()=>false},unitRegistrySystem:{getUnitWorldPositionByNode:(_node,position)=>Object.assign(position,{x:0,y:0,z:0})}}};
    const Brain=extractClass('assets/script/game/entity/unit/enemyBrain.ts',
        ['processFrameTask','tryCastReadySkill','castSkill','onSkillFinished','updateDecisionTimers'],{app,UnitStatus,Vec3});
    const Controller=extractClass('assets/script/game/entity/unit/unitController.ts',['setStatus','getCurrentStatus','isBusy','lockEnemySkillBehavior'],{UnitStatus});
    const Move=extractClass('assets/script/game/entity/unit/unitMove.ts',['moveToAttackRange']);
    const move=Object.assign(new Move(),{startMovement(){events.push(['move',this._attackRange]);},stop(){},faceTarget(){},processStationarySeparation(){},setPlayerFlowTargetActive(){}});
    const controller=Object.assign(new Controller(),{unitData:data,_isBusy:false,_status:UnitStatus.IDLE,_enemySkillBehaviorLockCount:0,unitMove:move,
        forceStunIdleState(){events.push(['stun']);},unitAnimation:{playIdleAnimation(){},playRunAnimation(){},
            playAttackAnimation(callback){events.push(['attack']);controller.finishAttack=callback;}}});
    const brain=Object.assign(new Brain(),{unitController:controller,unitStats:{...data,isDead:false},node:{activeInHierarchy:true,worldPosition:{x:0,y:0,z:0}},
        _cooldownUntil:cooldown,_skillsReady:true,_skills:[],
        _attackTimer:data.attackInterval,_attackTarget:target,_selfWorldPosition:{},_heroNode:app.combatData.heroData.node,
        refreshAttackTarget(){},_getAttackTargetWorldPosition:()=>target,shouldChaseCurrentTarget:()=>true,
        });
    Object.defineProperty(brain,'attackTargetPosition',{get:()=>target});
    /** 技能接口替身只隔离施法过程，技能优先与普攻决策执行真实代码。 */
    brain._skills=[{isCasting:false,configSearchRange:skill.searchRange,isSkillReady:()=>brain._cooldownUntil<=0,
        triggerByTargetNode:async()=>{events.push(['skill']);brain._castRemaining=skill.reaction;}}];
    controller.unitBrain=brain;
    controller.unitStats=brain.unitStats;
    return {app,brain,controller,events,skill};
}

test('远程怪物射程接近且低于符箓，怪物类型保留差异且追击范围覆盖攻击距离',()=>{
    /** 全部单位与召唤分表。 */
    const units=readConfig('unitData');
    /** 玩家一级符箓的索敌距离作为怪物远程射程基准 */
    const playerRange=readConfig('runeStrike')[10061].searchRange;
    for(const unit of Object.values(units))assert.ok(unit.attackRange>0,unit.name+'必须有普攻范围');
    for(const id of [104,106,203]){
        assert.ok(units[id].attackRange>=playerRange*0.8&&units[id].attackRange<playerRange);
        assert.ok(units[id].chaseRange>=units[id].attackRange);
    }
    assert.equal(new Set([104,106,203].map(id=>units[id].attackRange)).size,3);
    for(const id of [104,203]){
        const unit=units[id];
        const skill=Object.values(readConfig('summonUnits')).find(row=>row.skillId===unit.useSkill[0]);
        assert.equal(skill.searchRange,playerRange);
        assert.ok(unit.attackRange<skill.searchRange);
        assert.equal(unit.useBulletId,1);
        assert.equal(unit.bulletNum,1);
        assert.equal(unit.angle,0);
        assert.equal(unit.brainTypeOverride,'enemy');
        assert.ok(skill.cooldown>0);
    }
    for(const id of [103,152]){
        assert.equal(units[id].attackRange,50);
        assert.equal(units[id].useBulletId,0);
    }
    assert.deepEqual(Object.values(readConfig('summonUnits')).find(row=>row.skillId===306).summonCounts,[4,2]);
});

test('技能就绪时优先施法，冷却时普攻；已有普攻完成后再放就绪技能',()=>{
    for(const id of [103,104,152,203,221,222,223]){
        /** 同时处于普攻与技能范围内，技能不能被普攻抢占。 */
        const ready=createMonster(id,20);
        ready.brain.processFrameTask(0.1);
        assert.deepEqual(ready.events,[['skill']]);
        assert.equal(ready.brain._castRemaining,ready.skill.reaction);
        /** 冷却中的同种怪物实际进入原普通攻击状态。 */
        const cooling=createMonster(id,20,2);
        cooling.brain.processFrameTask(0.1);
        assert.deepEqual(cooling.events,[['attack']]);
        cooling.brain._cooldownUntil=0;
        cooling.brain.processFrameTask(0.1);
        assert.deepEqual(cooling.events,[['attack']]);
        cooling.controller.finishAttack();
        cooling.brain.processFrameTask(0.1);
        assert.deepEqual(cooling.events,[['attack'],['skill']]);
    }
});

test('超出技能范围时追击传入有效普攻范围，连续追击不再触发零范围异常',()=>{
    for(const id of [103,104,152,203]){
        /** 两次连续决策分别覆盖首次CHASE及保持CHASE的状态分支。 */
        const monster=createMonster(id,700);
        monster.brain.processFrameTask(0.1);
        monster.brain.processFrameTask(0.1);
        assert.deepEqual(monster.events,[['move',monster.brain.unitStats.attackRange],['move',monster.brain.unitStats.attackRange]]);
    }
});

test('暂停、死亡、硬控不会因普攻基础能力而绕过限制',()=>{
    for(const mode of ['pause','dead','stun']){
        /** 每种限制均从技能就绪、可普攻的状态验证。 */
        const monster=createMonster(103,20);
        if(mode==='pause')monster.app.commonModel.gameStatus=false;
        if(mode==='dead')monster.brain.unitStats.isDead=true;
        if(mode==='stun')monster.app.combatData.battleEffectSystem.isUnitHardControlled=()=>true;
        monster.brain.processFrameTask(0.1);
        assert.deepEqual(monster.events,mode==='stun'?[['stun']]:[]);
    }
});

test('普攻组件按配置选择近战或远程，巫婆弹丸数量与散射参数有效',()=>{
    /** 隔离组件挂载，配置分支和远程参数读取仍执行正式方法。 */
    class UnitRangedAttack{}
    class UnitMeleeAttack{}
    const Controller=extractClass('assets/script/game/entity/unit/unitController.ts',['_resolveUnitAttackComponent'],{UnitRangedAttack,UnitMeleeAttack});
    const Ranged=extractClass('assets/script/game/entity/unit/unitRangedAttack.ts',['_initializeRangedConfig'],{app:{dataConfig:{getTable:readConfig}}});
    for(const id of [103,104,152,203]){
        const controller=Object.assign(new Controller(),{unitData:readConfig('unitData')[id],_rangedAttackComponent:null,_meleeAttackComponent:null,
            getComponent:()=>null,node:{addComponent:Type=>new Type()}});
        const component=controller._resolveUnitAttackComponent();
        assert.ok(component instanceof ([104,203,221,222,223].includes(id)?UnitRangedAttack:UnitMeleeAttack));
        if(component instanceof UnitRangedAttack){
            const ranged=Object.assign(new Ranged(),{unitController:controller});
            ranged._initializeRangedConfig();
            assert.equal(ranged._baseBulletNum,3);
            assert.equal(ranged._angle,30);
            assert.equal(ranged._bulletData.scriptName,'PrimaryBullet');
        }
    }
});

test('远程起手后目标失效时取消发射并解除攻击锁，有效目标仍正常生成弹丸', async () => {
    for (const reason of ['empty', 'unregistered', 'valid']) {
        /** 记录索引访问、攻击取消和实际弹丸生成 */
        const events = [];
        const target = {};
        const app = { combatData: { unitRegistrySystem: {
            getUnitByNode(node) {
                assert.notEqual(node, null, '远程发射不得查询空目标');
                events.push('lookup');
                return reason === 'unregistered' ? null : { node: target };
            },
        } } };
        const Attack = extractClass('assets/script/game/entity/unit/unitRangedAttack.ts', ['executeAttack'], {
            app, Vec3: { subtract() {} },
        });
        const attack = Object.assign(new Attack(), {
            unitBrain: { attackTarget: reason === 'empty' ? null : target, attackTargetPosition: {} },
            unitController: { campId: 1, forceAiIdleState() { events.push('cancel'); },
                views: { body: { getWorldPosition() {} } } },
            _fireWorldPosition: {}, _targetWorldPosition: { set() {} }, _singleBulletDirection: { normalize() {} },
            _buildShotCombatData: () => ({ attack: 25 }),
            async _spawnBulletsByDirection(direction, data, node) { assert.equal(node, target); events.push('bullet'); },
        });
        await attack.executeAttack();
        assert.deepEqual(events, reason === 'empty' ? ['cancel']
            : reason === 'unregistered' ? ['lookup', 'cancel'] : ['lookup', 'bullet']);
    }
});
