'use strict';
/** 复用正式属性与战斗效果执行器。 */
const { createBattle } = require('./phase1CharacterAttribute.test.cjs');
const { root, extractClass } = require('./phase0TestHelpers.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

/** 只实现击退向量所需操作。 */
class Direction {
    constructor(x = 1, y = 0) { this.x = x; this.y = y; }
    length() { return Math.hypot(this.x, this.y); }
    set(other) { this.x = other.x; this.y = other.y; }
    multiplyScalar(scale) { this.x *= scale; this.y *= scale; }
}

/** 真实效果系统配上可观测的移动和生命。 */
function setup() {
    /** 每次独立加载局内数据。 */
    const { hero, system, app, units, BattleAttributeStats } = createBattle();
    hero.initHeroAttribute();
    Object.assign(app.combatData, {useCityRifle:true,cityWeapon:'rifle',heroData:{node:hero.node}});
    /** 测试环境使用简化向量，击退方法本身从正式源码载入。 */
    const Knockback = extractClass('assets/script/game/battle/systems/battleEffectSystem/battleEffectSystem.ts',
        ['applyKnockbackEffect'], {Vec3:Direction}, true);
    system.applyKnockbackEffect = Knockback.prototype.applyKnockbackEffect;
    /** 目标保留正式承伤和属性结算。 */
    const stats = new BattleAttributeStats();
    stats.node = {name:'普通感染者',isValid:true};
    stats._baseMaxHealth = stats._currentHealth = 1000;
    stats.onCurrentHealthChanged = () => {};
    /** 实际位移累计。 */
    let pushed = 0;
    /** 同节点复用时需要用新编号隔离。 */
    const target = {unitId:2,node:stats.node,stats,unitType:'enemy',controller:{unitData:{key:'city_zombie_110',unitType:'enemy'}},
        move:{moveByKnockback(direction,distance){ pushed+=direction.x*distance; return true; }}};
    units.set(stats.node,target);
    /** 仅替换应用依赖。 */
    const source = fs.readFileSync(path.join(root,'assets/script/game/battle/systems/cityRifleStatus.ts'),'utf8');
    /** 正式命中回调。 */
    const api = {};
    new Function('require','exports',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,
        target:ts.ScriptTarget.ES2020}}).outputText)(()=>({default:app}),api);
    /** 游戏时间由时钟推进。 */
    function tick(seconds){app.combatData.battleTimeSystem.deltaSeconds=seconds;system.update(seconds);}
    /** 攻击快照始终为一百，不依赖直接命中伤害。 */
    function hit(burn,push){api.applyCityRifleStatus(target,new Direction(),burn,push,100);}
    return {app,system,target,stats,units,tick,hit,pushed:()=>pushed};
}

test('步枪点燃独立归因，五级单层刷新不延迟跳伤，暂停和过期不追加伤害',()=>{
    /** 属性读数不应影响独立伤害。 */
    const {app,system,stats,tick,hit}=setup();
    app.combatData.cityEntries={level:()=>5};
    hit(1,0);
    tick(0.75);
    for(let i=0;i<20;i++)hit(5,0);
    assert.equal(system._damageOverTimeList.length,1);
    /** 检查施放伤害、来源与非直接命中标记。 */
    const entry=system._damageOverTimeList[0];
    assert.equal(entry.context.sourceType,'cityRifleBurn');
    assert.equal(entry.context.sourceId,5);
    assert.equal(entry.context.casterNode,app.combatData.heroData.node);
    assert.equal(entry.effectList[0].value,40);
    assert.equal(entry.tickRemaining,0.25);
    /** 捕获正式承伤入口参数。 */
    const original=stats.takeDamage;
    stats.takeDamage=function(...args){assert.equal(args[2],false);assert.equal(args[4],true);return original.apply(this,args);};
    app.commonModel.gameStatus=false;tick(1);assert.equal(stats.currentHp,1000);
    app.commonModel.gameStatus=true;tick(0.25);assert.equal(stats.currentHp,960);
    tick(3);assert.equal(stats.currentHp,880);
    assert.equal(system._damageOverTimeList.length,0);
});

test('步枪点燃不同帧率到期均完整三跳',()=>{
    for (const fps of [10,50,60,90,120,144]) {
        /** 每个帧率独立结算同一轮点燃。 */
        const {stats,tick,hit}=setup();
        hit(1,0);
        for(let frame=0;frame<4*fps;frame++)tick(1/fps);
        assert.equal(stats.currentHp,976);
    }
});

test('普通感染者击退随等级变化，重复命中只刷新，精英和首领仍可点燃但免疫击退',()=>{
    /** 观察实际击退移动累计。 */
    const {target,system,tick,hit,pushed}=setup();
    hit(0,1);tick(0.12);
    assert.equal(pushed(),8);
    hit(0,5);hit(0,5);
    assert.equal(system._knockbackEffectList.length,1);
    tick(0.12);
    assert.equal(pushed(),48);
    for(const kind of ['elites','boss']){
        target.controller.unitData.unitType=kind;
        hit(1,5);
        assert.equal(system._knockbackEffectList.length,0);
        assert.equal(system._damageOverTimeList.length,1);
    }
});

test('步枪状态隔离旧关、其他武器、死亡与复用目标',()=>{
    /** 节点回收后仍不得继承原状态。 */
    const {app,units,target,system,tick,hit,stats,pushed}=setup();
    app.combatData.useCityRifle=false;hit(5,5);
    app.combatData.useCityRifle=true;
    for(const weapon of ['smg','shotgun','hmg']){app.combatData.cityWeapon=weapon;hit(5,5);}
    app.combatData.cityWeapon='rifle';
    stats._currentHealth=0;hit(5,5);stats._currentHealth=1000;
    assert.equal(system._damageOverTimeList.length,0);
    assert.equal(system._knockbackEffectList.length,0);
    hit(1,1);
    units.set(target.node,{...target,unitId:3});
    hit(1,1);
    tick(2);
    assert.equal(system._damageOverTimeList.length,0);
    assert.equal(system._knockbackEffectList.length,0);
    assert.equal(stats.currentHp,1000);
    assert.equal(pushed(),0);
});
