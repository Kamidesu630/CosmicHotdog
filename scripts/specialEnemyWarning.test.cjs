'use strict';
/** 测试入口、断言与完整正式技能模块执行器。 */
const test=require('node:test');
const assert=require('node:assert/strict');
const {createSkillContext}=require('./enemySkillTestHelpers.cjs');

/** 每帧推进画面和局内时钟，技能空闲时不运行update。 */
function frame(battle,skill,delta){
    if(battle.app.commonModel.gameStatus)battle.app.combatData.battleTimeSystem.elapsedSeconds+=delta;
    if(skill.enabled)skill.update(delta);
}

test('独立技能读条每帧连续刷新并跟随，动作完成后关闭逐帧更新',async()=>{
    /** 圆形预警使用完整钟声技能及基类。 */
    const battle=createSkillContext();
    const skill=battle.createSkill(303);
    const result=skill.triggerByTargetNode(battle.app.combatData.heroData.node,3);
    await Promise.resolve();
    for(let index=0;index<60;index++)frame(battle,skill,1/60);
    assert.ok(Math.abs(skill._castRemaining-2)<1e-10);
    assert.equal(battle.progress.length,61);
    assert.ok(Math.abs(battle.progress.at(-1)-1/3)<1e-10);
    for(let index=1;index<battle.progress.length;index++)assert.ok(Math.abs(battle.progress[index]-battle.progress[index-1]-1/180)<1e-10);
    skill.node.worldPosition.x=25;
    frame(battle,skill,1/60);
    assert.equal(battle.positions.at(-1).x,25);
    for(let index=0;index<120;index++)frame(battle,skill,1/60);
    assert.equal(battle.events.filter(row=>row[0]==='attack').length,1);
    assert.equal(skill.enabled,true);
    for(let index=0;index<31;index++)frame(battle,skill,1/60);
    assert.equal(await result,true);
    assert.equal(skill.enabled,false);
    assert.equal(skill.isSkillReady(),false);
    battle.app.combatData.battleTimeSystem.elapsedSeconds=skill._cooldownUntil;
    assert.equal(skill.isSkillReady(),true);
});

test('暂停冻结读条，警示跨帧取池完成后显示当前进度',async()=>{
    /** 异步资源完成时使用当前读条进度。 */
    const battle=createSkillContext({},true);
    const skill=battle.createSkill(303);
    const result=skill.triggerByTargetNode(battle.app.combatData.heroData.node,3);
    frame(battle,skill,1);
    battle.app.commonModel.gameStatus=false;
    frame(battle,skill,10);
    assert.equal(skill._castRemaining,2);
    battle.pending[0]({active:false});
    await Promise.resolve();
    assert.ok(Math.abs(battle.progress[0]-1/3)<1e-10);
    battle.app.commonModel.gameStatus=true;
    frame(battle,skill,0.5);
    assert.equal(skill._castRemaining,1.5);
    assert.equal(battle.progress.at(-1),0.5);
    skill.cancelSkill();
    assert.equal(await result,false);
});

test('死亡、取消与换战斗隔离迟到警示，回收后初始化重置冷却且不遗留行为锁',async()=>{
    for(const mode of ['death','cancel','battle']){
        /** 每种生命周期独立验证迟到资源回收。 */
        const battle=createSkillContext({},true);
        const skill=battle.createSkill(303);
        const result=skill.triggerByTargetNode(battle.app.combatData.heroData.node,3);
        if(mode==='death')skill.caster.unitStats.isDead=true;
        if(mode==='battle')battle.app.combatData.unitRegistrySystem={};
        skill.cancelSkill();
        battle.pending[0]({active:false});
        await Promise.resolve();
        assert.equal(await result,false);
        assert.equal(skill.enabled,false);
        assert.equal(skill.caster.busy,false);
        assert.equal(battle.progress.length,0);
        assert.equal(battle.events.filter(row=>row[0]==='recycle').length,1);
        skill.caster.unitStats.isDead=false;
        skill._cooldownUntil=999;
        skill.initUI();
        assert.equal(skill.isSkillReady(),true);
    }
});
