'use strict';
/** 测试入口、文件读取、断言和正式源码执行器。 */
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const {extractClass}=require('./phase0TestHelpers.cjs');

/** 复用真实死亡结算，仅隔离任务、掉落和资源边界。 */
function createDeath(){
    /** 记录结算次数和实际死亡表现。 */
    const events=[];
    const app={combatData:{heroData:{stats:{equipmentSetEffects:{onEnemyDeath:()=>events.push('equipment')}}},
        battleSkillSystem:{notifyEnemyKilled:()=>events.push('kill')},battleEffectSystem:{clearEffectsByUnitNode:()=>events.push('clear')},
        unitRegistrySystem:{unregisterUnitByNode:()=>events.push('unregister')}},
        notification:{emit:()=>events.push('event')},taskSystem:{recordKillEnemy:()=>events.push('task')}};
    const Stats=extractClass('assets/script/game/entity/unit/unitStats.ts',['dieBySelfDestruct','onCurrentHealthZero'],{app,AppEventType:{ENEMY_DEAD_EVENT:'dead'}});
    const stats=Object.assign(new Stats(),{_isDead:false,_lastDamageCasterNode:{},_lastDamageAllowsEquipmentSet:true,node:{},
        unitController:{campId:2,unitData:{},recycleRampageEffect(){},die:isSelf=>events.push(isSelf?'selfDeath':'normalDeath')},
        recycleHpUi(){},isBossUnit:()=>false,shouldReportEnemyKilled:()=>true,shouldRecordEnemyTask:()=>true,readTaskTypeKey:()=> 'enemy_melee',
        cancelActiveEnemySkills:()=>events.push('cancelSkills'),spawnDeathDrops:()=>{events.push('drops');return 1;}});
    return {app,events,stats};
}

test('自爆与普通死亡共用结算且只执行一次，召唤物仍不提供击杀任务和套装收益',()=>{
    /** 自爆入口明确传递本次表现，不把它写进可复用单位配置。 */
    const self=createDeath();
    self.stats.dieBySelfDestruct();
    self.stats.dieBySelfDestruct();
    assert.equal(self.stats._currentHealth,0);
    // 自爆沿当前正式规则不记为玩家主动击杀任务，死亡注销和回收仍各执行一次。
    assert.deepEqual(self.events,['equipment','kill','cancelSkills','clear','event','unregister','drops','selfDeath']);
    /** 同一对象进入下一生命周期后，普通血量归零仍使用默认死亡表现。 */
    self.stats._isDead=false;
    self.stats.onCurrentHealthZero();
    assert.equal(self.events.at(-1),'normalDeath');
    const summoned=createDeath();
    summoned.stats.unitController.unitData.summonerUnitId=10;
    summoned.stats.dieBySelfDestruct();
    assert.ok(!summoned.events.includes('equipment'));
    assert.ok(!summoned.events.includes('kill'));
    assert.ok(!summoned.events.includes('task'));
    assert.equal(summoned.events.at(-1),'selfDeath');
});

test('独立自爆技能生效即伤害和死亡，不进入攻击动作阶段',async()=>{
    /** 执行真实自爆组件及完整施法基类。 */
    const battle=require('./enemySkillTestHelpers.cjs').createSkillContext();
    const damages=[];
    /** 返回仍登记的同一目标实例，执行真实生命周期复查。 */
    const target={node:{},stats:{isDead:false,takeDamage:damage=>damages.push(damage)}};
    battle.app.combatData.unitRegistrySystem.findTargetsInRangeByWorldPosition=()=>[target];
    battle.app.combatData.unitRegistrySystem.getUnitByNode=()=>target;
    const skill=battle.createSkill(301);
    assert.equal(await skill.triggerByTargetNode(battle.app.combatData.heroData.node,0),true);
    assert.deepEqual(damages,[44]);
    assert.equal(skill.caster.unitStats.isDead,true);
    assert.equal(skill.isCasting,false);
    assert.equal(skill.enabled,false);
    assert.equal(battle.events.filter(row=>row[0]==='attack').length,0);
    assert.equal(battle.events.filter(row=>row[0]==='death').length,1);
});

test('自爆本体立即回收，独立特效不因本体复用移动，普通死亡仍走原状态',async()=>{
    /** 真实技能与通用死亡表现分别验证，资源异步独立于本体。 */
    const battle=require('./enemySkillTestHelpers.cjs').createSkillContext({},true);
    const skill=battle.createSkill(301);
    skill.node.worldPosition.x=5;
    skill.node.worldPosition.y=8;
    const Controller=extractClass('assets/script/game/entity/unit/unitController.ts',['die'],{UnitStatus:{DIE:'die'}});
    const unit=Object.assign(new Controller(),{recycle:()=>battle.events.push(['unitRecycle']),setStatus:status=>battle.events.push(['status',status])});
    skill.caster.unitStats.dieBySelfDestruct=()=>unit.die(true);
    assert.equal(await skill.triggerByTargetNode(battle.app.combatData.heroData.node,0),true);
    assert.equal(battle.events.at(-1)[0],'unitRecycle');
    const spawned=battle.events.find(row=>row[0]==='spawn');
    assert.equal(spawned[1],'selfDestruct');
    assert.equal(spawned[2].autoRecycleOnFinished,true);
    assert.equal(spawned[3],battle.app.combatData.worldRoot.effectRoot);
    assert.deepEqual({...spawned[4]},{x:5,y:8,z:0});
    skill.node.worldPosition.x=100;
    assert.equal(spawned[4].x,5);
    battle.pending[0]({active:false,getChildByName:()=>({getComponent:()=>({width:128})}),setScale(){}});
    await Promise.resolve();await Promise.resolve();
    assert.equal(battle.events.at(-1)[0],'effectPlay');
    unit.die();
    assert.deepEqual(battle.events.at(-1),['status','die']);
});

test('切换战斗后迟到的爆炸特效回收，动画播放结束沿用EffectPlayAnim自动回池',async()=>{
    /** 旧战斗队列不应在新战斗显示爆炸。 */
    const events=[];
    let finishSpawn;
    const app={combatData:{unitRegistrySystem:{},worldRoot:{effectRoot:{}}},objectPoolManager:{
        spawnAndInit:()=>new Promise(resolve=>{finishSpawn=resolve;}),recycle:()=>events.push('recycle'),getCachedScript:()=>{throw new Error('旧战斗不应播放');}}};
    const Skill=extractClass('assets/script/game/battle/systems/battleSkillSystem/bossSkill/selfDestruct.ts',['playSelfDestructEffect'],{app});
    const pending=new Skill().playSelfDestructEffect({});
    app.combatData.unitRegistrySystem={};
    finishSpawn({});await pending;
    assert.deepEqual(events,['recycle']);
    /** 实际动画结束处理使用对象池键回收，而非依赖怪物回调。 */
    const Effect=extractClass('assets/script/game/common/effectPlayAnim.ts',['onAnimationFinished','recycleSelf'],{app,Animation:{EventType:{FINISHED:'finished'}}});
    const effect=Object.assign(new Effect(),{_animation:{off(){}},_onFinishedCallback:null,_poolKey:'selfDestruct',_recycleToken:0,node:{isValid:true}});
    effect.onAnimationFinished();
    assert.deepEqual(events,['recycle','recycle']);
});

test('入场预加载登记用户提供的自爆预制体和通用播放脚本，默认动画为单次播放',()=>{
    /** 从正式源码读取注册参数，避免遗漏对象池键或填错资源包。 */
    const source=fs.readFileSync('assets/script/game/battle/systems/mapInitSystems.ts','utf8');
    const ast=ts.createSourceFile('mapInitSystems.ts',source,ts.ScriptTarget.Latest,true);
    let registration;
    function visit(node){
        if(ts.isCallExpression(node)&&node.expression.getText(ast).endsWith('.registerConfigByPath')&&node.arguments[0].getText(ast)==="'selfDestruct'")registration=node.arguments.map(arg=>arg.getText(ast));
        ts.forEachChild(node,visit);
    }
    visit(ast);
    assert.deepEqual(registration,["'selfDestruct'","'enemySkill/selfDestruct/prefab/selfDestruct'",'2','100',"'skill'","'EffectPlayAnim'"]);
    const prefab=JSON.parse(fs.readFileSync('assets/res/battle/skill/enemySkill/selfDestruct/prefab/selfDestruct.prefab','utf8'));
    const animation=prefab.find(row=>row.__type__==='cc.Animation');
    const clip=JSON.parse(fs.readFileSync('assets/res/battle/skill/enemySkill/selfDestruct/anim/selfDestructAnim.anim','utf8'))[0];
    assert.ok(animation._defaultClip.__uuid__);
    assert.equal(animation.playOnLoad,false);
    assert.equal(clip.wrapMode,1);
    assert.ok(clip._duration>0&&clip.speed>0);
});
