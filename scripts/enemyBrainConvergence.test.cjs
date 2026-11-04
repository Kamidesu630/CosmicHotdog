'use strict';
/** 测试入口、断言与完整正式模块加载器 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createSkillContext } = require('./enemySkillTestHelpers.cjs');
const { extractClass } = require('./phase0TestHelpers.cjs');
const fs = require('node:fs');
const ts = require('typescript');

/** 仅替换场景、导航、调度器和技能效果边界，完整执行三种AI继承链。 */
function createBrain(name = 'EnemyBrain', hatred = true) {
    /** 独立战斗与引擎节点 */
    const battle = createSkillContext();
    /** 正式AI与状态枚举 */
    const { EnemyBrain } = battle.load('assets/script/game/entity/unit/enemyBrain.ts');
    const { EliteBrain } = battle.load('assets/script/game/entity/unit/eliteBrain.ts');
    const { BossBrain } = battle.load('assets/script/game/entity/unit/bossBrain.ts');
    const { UnitStatus } = battle.load('assets/script/game/entity/unit/unitStatus.ts');
    /** 分帧任务注册记录 */
    const registrations = new Map();
    /** 导航、普通战斗和技能调用记录 */
    const events = [];
    /** 当前普通攻击忙碌状态 */
    let busy = false;
    /** 当前硬控状态 */
    let controlled = false;
    /** 当前单位状态 */
    let status = UnitStatus.IDLE;
    /** 施法者与非玩家攻击目标 */
    const node = new battle.Node();
    const other = new battle.Node();
    other.worldPosition.x = 150;
    battle.app.combatData.heroData.node.worldPosition.x = 100;
    battle.app.combatData.heroData.node.active = true;
    /** 受击坐标与近敌查询的边界 */
    const registry = battle.app.combatData.unitRegistrySystem;
    registry.findNearestEnemyNode = () => other;
    registry.getUnitByNode = target => ({ node: target, campId: 1, hitAreaNode: target, body: target });
    registry.getUnitWorldPositionByNode = (target, out) => target.getWorldPosition(out);
    battle.app.combatData.enemyAiScheduler = {
        registerEnemyBrain: brain => registrations.set(brain, 'enemy_ai'),
        unregisterEnemyBrain: brain => registrations.delete(brain),
    };
    battle.app.combatData.battleFrameScheduler = {
        registerTask: (category, brain) => registrations.set(brain, category),
        unregisterTask: (category, brain) => { assert.equal(registrations.get(brain), category); registrations.delete(brain); },
    };
    battle.app.combatData.commonBattleHUD = { startBossBattleByHatred: () => events.push(['hatred']) };
    battle.app.combatData.battleEffectSystem.isUnitHardControlled = () => controlled;
    /** 完整AI实例 */
    const Type = { EnemyBrain, EliteBrain, BossBrain }[name];
    const brain = new Type();
    brain.node = node;
    brain.unitStats = { attackInterval: 1, attackRange: 50, chaseRange: 1000, isDead: false };
    brain.unitController = {
        unitData: { hatred, useHeroFallback: true, unitType: name === 'BossBrain' ? 'boss' : name === 'EliteBrain' ? 'elites' : 'enemy' },
        getCurrentStatus: () => status,
        isBusy: () => busy,
        setStatus: value => { status = value; events.push(['status', value]); },
        forceStunIdleState: () => events.push(['stun']),
        unitMove: { setLocalFlowNavigationEnabled: value => events.push(['flow', value]),
            setPlayerFlowTargetActive() {}, processStationarySeparation: () => events.push(['separation']),
            faceTarget: position => events.push(['face', position.x]) },
    };
    brain.initUI();
    /** 仅隔离具体施法效果，选择策略和异步收尾使用真实代码。 */
    function skill(id, range = 300, ready = true) {
        return { configSkillId: id, configSearchRange: range, isCasting: false, isSkillReady: () => ready,
            triggerByTargetNode: async target => { events.push(['skill', id, target]); return true; } };
    }
    return { battle, brain, registrations, events, other, UnitStatus, skill,
        setBusy: value => { busy = value; }, setControlled: value => { controlled = value; } };
}

test('无技能普通怪直接追击与普攻，普通、精英、首领只注册自身调度类别', () => {
    for (const [name, category] of [['EnemyBrain', 'enemy_ai'], ['EliteBrain', 'elite_ai'], ['BossBrain', 'boss_ai']]) {
        /** 同一基础战斗流程执行三种真实策略 */
        const context = createBrain(name);
        assert.equal(context.brain._skillsReady, true);
        assert.equal(context.registrations.size, 1);
        assert.equal(context.registrations.get(context.brain), category);
        assert.deepEqual(context.events[0], ['flow', name === 'EnemyBrain']);
        context.brain.processFrameTask(0.1);
        assert.deepEqual(context.events.at(-1), ['status', context.UnitStatus.CHASE]);
        context.other.worldPosition.x = 10;
        context.brain.processFrameTask(1);
        assert.deepEqual(context.events.at(-1), ['status', context.UnitStatus.ATTACK]);
        context.brain.onRecycle();
        assert.equal(context.registrations.size, 0);
    }
});

test('普通怪按顺序对玩家施法，精英随机对当前目标施法并保留额外间隔', async () => {
    /** 两个技能都可用时，普通怪必选配置靠前的技能 */
    const normal = createBrain();
    normal.brain._skills = [normal.skill(303), normal.skill(302)];
    normal.brain.processFrameTask(0.1);
    assert.deepEqual(normal.events.at(-1), ['skill', 303, normal.battle.app.combatData.heroData.node]);
    await Promise.resolve();
    normal.brain.processFrameTask(0.1);
    assert.equal(normal.events.filter(row => row[0] === 'skill').length, 2);
    /** 只有一个就绪技能时，精英确定选中且使用不同于玩家的当前攻击目标 */
    const elite = createBrain('EliteBrain');
    elite.brain._skills = [elite.skill(303, 50), elite.skill(302)];
    elite.brain.processFrameTask(0.1);
    assert.deepEqual(elite.events.at(-1), ['skill', 302, elite.other]);
    await Promise.resolve();
    assert.ok(elite.brain._skillCastIntervalRemaining >= 3 && elite.brain._skillCastIntervalRemaining < 6);
    elite.brain.processFrameTask(0.1);
    assert.equal(elite.events.filter(row => row[0] === 'skill').length, 1);
    assert.deepEqual(elite.events.at(-1), ['status', elite.UnitStatus.CHASE]);
});

test('硬控统一禁止普通怪、精英和首领起手，忙碌期间普攻计时保留差异', async () => {
    for (const name of ['EnemyBrain', 'EliteBrain', 'BossBrain']) {
        /** 忙碌状态下普通计时不推进，精英仍推进 */
        const context = createBrain(name);
        context.setBusy(true);
        context.brain.processFrameTask(0.5);
        assert.equal(context.brain._attackTimer, name === 'EnemyBrain' ? 1 : 1.5);
        context.setBusy(false);
        context.setControlled(true);
        context.brain._skills = [context.skill(303)];
        context.brain.processFrameTask(0.1);
        assert.equal(context.events.filter(row => row[0] === 'skill').length, 0);
        await Promise.resolve();
    }
});

test('精英和首领施法被打断后不增加随机间隔，控制解除即可重新选技', async () => {
    for (const name of ['EliteBrain', 'BossBrain']) {
        /** 保留真实选技和异步收尾，只隔离技能结果。 */
        const context = createBrain(name);
        const skill = context.skill(303);
        skill.triggerByTargetNode = async () => false;
        context.brain._skills = [skill];
        context.brain.processFrameTask(0.1);
        assert.equal(context.brain._isSkillCastPending, true);
        await Promise.resolve();
        assert.equal(context.brain._isSkillCastPending, false);
        assert.equal(context.brain._skillCastIntervalRemaining, 0);
        context.setControlled(true);
        context.brain.processFrameTask(0.1);
        assert.equal(context.brain._isSkillCastPending, false);
        context.setControlled(false);
        context.brain.processFrameTask(0.1);
        assert.equal(context.brain._isSkillCastPending, true);
        await Promise.resolve();
    }
});

test('未激活首领等待玩家攻击，过场冻结决策，回收后旧施法结果不写入新出生', async () => {
    /** 完整首领继承链保留仇恨和过场限制 */
    const context = createBrain('BossBrain', false);
    assert.equal(context.registrations.size, 0);
    context.brain.activateHatredByPlayerAttack(context.other);
    assert.equal(context.registrations.size, 0);
    context.brain.activateHatredByPlayerAttack(context.battle.app.combatData.heroData.node);
    assert.equal(context.registrations.get(context.brain), 'boss_ai');
    context.battle.app.combatData.isBattleTransitionPlaying = true;
    context.brain.processFrameTask(10);
    assert.equal(context.brain._attackTimer, 1);
    context.battle.app.combatData.isBattleTransitionPlaying = false;
    /** 延迟完成的旧技能 */
    let finish;
    context.brain._skills = [{ ...context.skill(303), triggerByTargetNode: () => new Promise(resolve => { finish = resolve; }) }];
    context.brain.processFrameTask(0.1);
    context.brain.onRecycle();
    context.brain.initUI();
    finish(true);
    await Promise.resolve();
    assert.equal(context.brain._skillCastIntervalRemaining, 0);
    assert.equal(context.brain._isSkillCastPending, false);
});

test('普通脑选择不误取精英或首领派生类，未注册的脑配置明确报错', () => {
    /** 从正式声明读取映射，避免测试自行复制映射关系 */
    const source = fs.readFileSync('assets/script/game/entity/unit/unitController.ts', 'utf8');
    const ast = ts.createSourceFile('unitController.ts', source, ts.ScriptTarget.Latest, true);
    /** 正式大脑映射表达式 */
    let initializer;
    function visit(node) {
        if (ts.isVariableDeclaration(node) && node.name.getText(ast) === 'UNIT_BRAIN_MAP') initializer = node.initializer.getText(ast);
        ts.forEachChild(node, visit);
    }
    visit(ast);
    /** 使用实际继承链模拟同一节点上已有派生脑组件的情况 */
    const context = createBrain();
    const { EnemyBrain } = context.battle.load('assets/script/game/entity/unit/enemyBrain.ts');
    const { EliteBrain } = context.battle.load('assets/script/game/entity/unit/eliteBrain.ts');
    const { BossBrain } = context.battle.load('assets/script/game/entity/unit/bossBrain.ts');
    const mapping = new Function('EnemyBrain', 'EliteBrain', 'BossBrain', 'NeutralBrain', 'SummonBrain', 'return ' + initializer)(EnemyBrain, EliteBrain, BossBrain, class {}, class {});
    /** 执行控制器正式组件解析，普通配置复用同一个普通脑 */
    const Controller = extractClass('assets/script/game/entity/unit/unitController.ts', ['_resolveUnitBrainComponent'], { UNIT_BRAIN_MAP: mapping });
    const node = new context.battle.Node();
    const elite = node.addComponent(EliteBrain);
    const controller = Object.assign(new Controller(), { node, unitData: { name: '配置校验' }, _unitBrainComponentMap: new Map(), readBrainType: () => 'enemy' });
    const normal = controller._resolveUnitBrainComponent();
    assert.equal(normal.constructor, EnemyBrain);
    assert.notEqual(normal, elite);
    assert.equal(controller._resolveUnitBrainComponent(), normal);
    assert.equal(node.components.length, 2);
    controller.readBrainType = () => 'unknown';
    assert.throws(() => controller._resolveUnitBrainComponent(), /未注册的单位大脑类型/);
});
