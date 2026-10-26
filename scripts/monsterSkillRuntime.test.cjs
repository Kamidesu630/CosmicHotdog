'use strict';
/** 测试入口、断言和真实模块执行工具 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { extractClass } = require('./phase0TestHelpers.cjs');
const { createSkillContext } = require('./enemySkillTestHelpers.cjs');

test('单位统一装配被动，回收统一取消主动和被动，不依赖特殊怪大脑', async () => {
    /** 实际技能组件与单位装配方法 */
    const battle = createSkillContext();
    const active = battle.createSkill(303);
    const Controller = extractClass('assets/script/game/entity/unit/unitController.ts',
        ['initializePassiveSkills', 'cancelEnemySkills'], { enemySkillFactory: battle.factory, BaseEnemySkill: battle.BaseEnemySkill });
    const controller = Object.assign(new Controller(), { node: active.node, unitData: { useSkill: [303, 304, 305] } });
    controller.initializePassiveSkills();
    assert.equal(active.caster.unitStats._meleeDamageMultiplier, 0.5);
    assert.equal(active.caster.unitStats._rangedDamageMultiplier, 0.5);
    const result = active.triggerByTargetNode(battle.app.combatData.heroData.node, 3);
    controller.cancelEnemySkills();
    assert.equal(await result, false);
    assert.equal(active.caster.unitStats._meleeDamageMultiplier, 1);
    assert.equal(active.caster.unitStats._rangedDamageMultiplier, 1);
    assert.equal(active.caster.busy, false);
    controller.initializePassiveSkills();
    assert.equal(active.caster.unitStats._meleeDamageMultiplier, 0.5);
    assert.equal(active.node.getComponents(battle.BaseEnemySkill).length, 3);
});

test('普通技能脑使用同一工厂，允许多个主动技能且忽略被动', async () => {
    /** 保留实际工厂创建、技能初始化与普通脑初始化流程 */
    const battle = createSkillContext();
    const active = battle.createSkill(303);
    const Brain = extractClass('assets/script/game/entity/unit/enemyBrain.ts', ['initializeSkills'], {
        app: battle.app, enemySkillFactory: battle.factory,
        getEnemySkillConfig: battle.load('assets/script/game/entity/unit/enemySkillConfig.ts').getEnemySkillConfig,
    });
    const brain = Object.assign(new Brain(), { _runtimeVersion: 1, node: active.node, unitStats: active.caster.unitStats,
        unitController: { unitData: { useSkill: [303, 304, 302] } } });
    await brain.initializeSkills(1);
    assert.equal(brain._skillsReady, true);
    assert.deepEqual(brain._skills.map(skill => skill.configSkillId), [303, 302]);
    assert.equal(brain._skills[0], active);
});

test('技能资源准备迟于单位回收时不再初始化，也不污染下一次复用', async () => {
    /** 模拟资源准备真正跨帧，而非只替换技能初始化返回值 */
    const battle = createSkillContext();
    const active = battle.createSkill(303);
    let finishPrepare;
    let initialized = 0;
    let current = true;
    active.prepareEnemySkillResources = () => new Promise(resolve => { finishPrepare = resolve; });
    active.initUI = () => { initialized++; };
    const definition = battle.factory.getEnemySkillDefinition(303, '测试');
    const pending = battle.factory.buildEnemySkillRuntimeComponent(active.node, definition, () => current);
    current = false;
    finishPrepare();
    assert.equal(await pending, null);
    assert.equal(initialized, 0);
    active.prepareEnemySkillResources = async () => {};
    assert.equal(await battle.factory.buildEnemySkillRuntimeComponent(active.node, definition, () => true), active);
    assert.equal(initialized, 1);
});

test('施法取消后迟到的预警请求失败不取消下一次施法，异常明确记录', async () => {
    /** 捕获旧请求失败，当前请求仍正常保持读条 */
    const battle = createSkillContext();
    const active = battle.createSkill(303);
    let rejectOld;
    let resolveNew;
    let requestCount = 0;
    battle.app.objectPoolManager.spawnAndInit = () => ++requestCount === 1
        ? new Promise((resolve, reject) => { rejectOld = reject; }) : new Promise(resolve => { resolveNew = resolve; });
    const old = active.triggerByTargetNode(battle.app.combatData.heroData.node, 3);
    active.cancelSkill();
    assert.equal(await old, false);
    const current = active.triggerByTargetNode(battle.app.combatData.heroData.node, 3);
    const originalError = console.error;
    const errors = [];
    console.error = (...args) => errors.push(args);
    try {
        rejectOld(new Error('旧请求失败'));
        await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
        assert.equal(active.isCasting, true);
        assert.equal(errors.length, 1);
    } finally { console.error = originalError; }
    resolveNew({ active: false });
    await Promise.resolve();
    active.cancelSkill();
    assert.equal(await current, false);
});
