'use strict';
/** 测试入口、断言及正式源码执行工具。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { extractClass, readConfig } = require('./phase0TestHelpers.cjs');
const { createSkillContext } = require('./enemySkillTestHelpers.cjs');

test('普通怪通过统一技能工厂加载四个独立技能，单位表不持有技能参数', () => {
    const battle=createSkillContext();
    for(const unit of Object.values(readConfig('unitData'))){
        for(const field of ['triggerRange','castDuration','effectRadius','behaviorCooldown','skillDamageMultiplier','resistanceType'])assert.equal(Object.hasOwn(unit,field),false);
    }
    for(const [id,name] of [[301,'SelfDestruct'],[302,'SummonUnits'],[303,'Bell'],[304,'DamageResistance'],[305,'DamageResistance'],[306,'SummonUnits']]){
        const skill=battle.createSkill(id);
        assert.equal(skill.constructor.name,name);
        assert.ok(skill instanceof battle.BaseEnemySkill);
        assert.equal(skill.configSkillId,id);
        assert.equal(skill.enabled,false);
    }
    const witch=battle.createSkill(302);
    assert.equal(witch.configReactionDuration,0);
    assert.equal(witch.configCooldownSeconds,12);
    assert.deepEqual(witch.configSummonUnitIds,[101]);
    assert.deepEqual(battle.createSkill(306).configSummonCounts,[3,2]);
    assert.equal(battle.createSkill(301).configDamageMultiplier,2);
    assert.equal(battle.createSkill(303).configSlowPercent,30);
});

test('召唤参数由独立表应用，非法目标、数组或半径明确报错', () => {
    const row=readConfig('summonUnits')[1];
    const battle=createSkillContext({summonUnits:{1:{...row,summonUnitIds:[101,152],summonCounts:[4,2],spawnRadius:75,cooldown:7}}});
    const skill=battle.createSkill(302);
    skill.triggerByTargetNode(battle.app.combatData.heroData.node,0);
    assert.deepEqual(battle.events.find(row=>row[0]==='summon').slice(2),[[101,152],[4,2],75,undefined]);
    assert.equal(skill.configCooldownSeconds,7);
    skill.cancelSkill();
    for(const fields of [{summonUnitIds:[999999]},{summonCounts:[1,2]},{summonCounts:[0]},{summonCounts:[1.5]},{summonUnitIds:[301]},{spawnRadius:-1}]){
        assert.throws(()=>createSkillContext({summonUnits:{1:{...row,...fields}}}).createSkill(302),/召唤/);
    }
});

test('编号和等级共同缓存，缺失、重复、非法激活方式及未映射字段明确报错', () => {
    const battle=createSkillContext();
    const first=battle.factory.getEnemySkillDefinition(302,'测试');
    assert.equal(battle.factory.getEnemySkillDefinition(302,'测试'),first);
    assert.throws(()=>battle.factory.getEnemySkillDefinition(302,'测试',2),/缺少技能等级配置/);
    assert.throws(()=>battle.factory.getEnemySkillDefinition(302,'测试',0),/等级非法/);
    const row=readConfig('summonUnits')[1];
    assert.throws(()=>createSkillContext({summonUnits:{a:row,b:row}}).createSkill(302),/等级配置重复/);
    const index=readConfig('enemySkillData');
    index[302].activationType='UNKNOWN';
    assert.throws(()=>createSkillContext({enemySkillData:index}).createSkill(302),/技能索引配置非法/);
    assert.throws(()=>createSkillContext({summonUnits:{1:{...row,unknownField:10}}}).createSkill(302),/未注册字段/);
});

test('独立减伤被动按来源合并、撤销和复用，不进入精英主动列表', async () => {
    const table=readConfig('damageResistance');
    table[2].reductionPercent=25;
    const battle=createSkillContext({damageResistance:table});
    const ranged=battle.createSkill(305);
    const melee=battle.createSkill(304,ranged.node);
    const stats=ranged.caster.unitStats;
    assert.equal(stats._rangedDamageMultiplier,0.75);
    assert.equal(stats._meleeDamageMultiplier,0.5);
    ranged.initUI();
    assert.equal(stats._rangedDamageMultiplier,0.75);
    melee.cancelSkill();
    assert.equal(stats._rangedDamageMultiplier,0.75);
    assert.equal(stats._meleeDamageMultiplier,1);
    ranged.onCasterDeath();
    assert.equal(stats._rangedDamageMultiplier,1);
    ranged.initUI();
    assert.equal(stats._rangedDamageMultiplier,0.75);
    assert.throws(()=>ranged.triggerByTargetNode({}),/被动技能不能主动/);
    /** 共用技能加载入口排除被动，所有AI使用同一组件列表。 */
    const Brain=extractClass('assets/script/game/entity/unit/enemyBrain.ts',['initializeSkills'],{
        app:battle.app,enemySkillFactory:battle.factory,
        getEnemySkillConfig:battle.load('assets/script/game/entity/unit/enemySkillConfig.ts').getEnemySkillConfig,
    });
    const brain=Object.assign(new Brain(),{_runtimeVersion:1,node:ranged.node,unitStats:stats,
        unitController:{unitData:{useSkill:[303,305]}}});
    await brain.initializeSkills(1);
    assert.deepEqual(brain._skills.map(skill=>skill.configSkillId),[303]);
});

test('混合召唤沿用普通强度，异步等待期间施法者消失则停止', async () => {
    const owner = { node: { worldPosition: { clone: () => ({ x:0,y:0,z:0 }) } }, unitStats: { isDead: false }, originalBaseMultiplier: 2 };
    const runtime = { unitId: 1, node: owner.node };
    let alive = true;
    const registry = { getUnitByNode: () => runtime, getUnit: () => alive ? runtime : undefined };
    const app = { dataConfig: { getTable: () => ({1:{globalMultiplier:2,normalWaveMultiplier:1}}) }, combatData: { mapId:1, unitRegistrySystem: registry } };
    /** 模拟动画事件帧，生成时机仍由正式召唤回调决定。 */
    const summonEffects = [];
    const SummonEffect = { async play(position, onSummon) { summonEffects.push({ position, onSummon }); } };
    const Spawn = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', ['spawnSummonedUnits'], { app, SummonEffect });
    const generated = [];
    const loaded = [];
    const spawn = Object.assign(new Spawn(), { _enemyMaxCount: 250, hasReachedEnemyMaxCount: () => false, ensureEnemyPoolLoaded: async id => loaded.push(id),
        spawnEnemyByInitData: async (id, position, multiplier, data) => { generated.push({ id,position,multiplier,data }); return {}; } });
    await spawn.spawnSummonedUnits(owner, [101,152], [4,2], 60);
    assert.equal(generated.length, 0);
    assert.equal(summonEffects.length, 6);
    for (const effect of summonEffects) await effect.onSummon();
    assert.deepEqual(generated.map(row => row.id), [101,101,101,101,152,152]);
    assert.deepEqual(loaded, [101,152]);
    for (const row of generated) {
        assert.ok(Math.abs(Math.hypot(row.position.x,row.position.y)-60)<1e-8);
        assert.equal(row.multiplier, 2);
        assert.equal(row.data.summonerUnitId, 1);
        assert.equal(row.data.dropPoolId, 0);
        assert.equal(row.data.excludeFromVictoryCondition, true);
    }
    let finishLoad;
    spawn.ensureEnemyPoolLoaded = () => new Promise(resolve => { finishLoad=resolve; });
    const pending = spawn.spawnSummonedUnits(owner, [152], [2], 40);
    alive = false;
    finishLoad();
    await pending;
    assert.equal(generated.length, 6);
    // 动画事件帧到来前施法者已消失，不允许生成旧召唤。
    await summonEffects[0].onSummon();
    assert.equal(generated.length, 6);
});
