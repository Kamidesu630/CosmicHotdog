'use strict';
/** 测试入口、断言和正式源码执行器。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { extractClass } = require('./phase0TestHelpers.cjs');
const { createSkillContext } = require('./enemySkillTestHelpers.cjs');

/** 组合真实控制效果、技能取消和单位抗性方法，只替换场景边界。 */
function createBattle(deferred = false) {
    /** 完整圆形技能继承链与引擎接口。 */
    const battle = createSkillContext({}, deferred);
    /** 正在测试的钟声技能。 */
    const skill = battle.createSkill(303);
    /** 场景所属单位组件类型。 */
    const UnitController = battle.UnitController;
    /** 实际单位上的抗性读取及主动技能取消入口。 */
    const Controller = extractClass('assets/script/game/entity/unit/unitController.ts', [
        'getDebuffResistance', 'setDebuffImmunity', 'interruptEnemySkills',
    ], { BaseEnemySkill: battle.BaseEnemySkill });
    Object.assign(UnitController.prototype, {
        getDebuffResistance: Controller.prototype.getDebuffResistance,
        setDebuffImmunity: Controller.prototype.setDebuffImmunity,
        interruptEnemySkills: Controller.prototype.interruptEnemySkills,
    });
    /** 当前施法者。 */
    const caster = skill.caster;
    caster._debuffResistance = { slow: 0, stun: 0, freeze: 0 };
    caster._debuffImmunitySources = new Set();
    caster.forceStunIdleState = () => battle.events.push(['idle']);
    /** 当前注册单位。 */
    const runtime = { unitId: 1, node: skill.node, controller: caster };
    battle.app.combatData.unitRegistrySystem.getUnitByNode = () => runtime;
    battle.app.combatData.unitRegistrySystem.getUnit = () => runtime;
    battle.app.combatData.battleStatusVfxSystem = {
        applyControlStatusVfx: (...args) => battle.events.push(['vfx', ...args]),
        removeControlStatusVfx: (...args) => battle.events.push(['vfxRemove', ...args]),
    };
    /** 直接执行正式状态入栈、来源计数及查询逻辑。 */
    const Control = extractClass('assets/script/game/battle/systems/battleEffectSystem/battleEffectSystem.ts', [
        'applyControlEffect', 'applyPersistentControlEffect', 'findControlEffectIndex',
        'addStunSourceCount', 'addFreezeSourceCount', 'isUnitHardControlled',
        'update', 'removeControlEffectAt', 'removeStunSourceCount', 'removeFreezeSourceCount',
    ], { app: battle.app, UnitController });
    /** 控制系统的初始运行时容器。 */
    const control = Object.assign(new Control(), {
        _controlEffectList: [], _stunSourceCountMap: new Map(), _freezeSourceCountMap: new Map(),
        _timedEffectList: [], _knockbackEffectList: [], _damageOverTimeList: [],
        updateDamageOverTime() {}, updateKnockbackEffects() {},
        ensureTargetNode: () => runtime, isUnitIdSuperArmored: () => false,
        refreshTimedEffectModifiers: () => battle.events.push(['slowRefresh']),
    });
    battle.app.combatData.battleEffectSystem = control;
    return { ...battle, skill, caster, control };
}

test('对应抗性缩短控制时间，同来源刷新不重复计数，永久减速保留来源移除语义', () => {
    /** 三种控制分别使用不同抗性。 */
    const battle = createBattle();
    battle.caster._debuffResistance = { slow: 25, stun: 50, freeze: 75 };
    for (const [effectKey, expected] of [['slow', 6], ['stun', 4], ['freeze', 2]]) {
        for (let hit = 0; hit < 2; hit++) {
            battle.control.applyControlEffect(effectKey, 30, 8, { sourceType: 'skill', sourceId: 1 }, battle.skill.node);
        }
        assert.equal(battle.control._controlEffectList.find(effect => effect.effectKey === effectKey).remainingDuration, expected);
    }
    assert.equal(battle.control._controlEffectList.length, 3);
    assert.equal(battle.control._stunSourceCountMap.get(1), 1);
    assert.equal(battle.control._freezeSourceCountMap.get(1), 1);
    battle.control.applyPersistentControlEffect('slow', 30, { sourceType: 'skill', sourceId: 2 }, battle.skill.node);
    assert.equal(battle.control._controlEffectList.at(-1).remainingDuration, Infinity);
});

test('100%抗性完全免疫，不创建状态或特效，不中断正在施法的单位', async () => {
    /** 免疫命中不能对正在运行的技能造成副作用。 */
    const battle = createBattle();
    battle.caster._debuffResistance = { slow: 100, stun: 100, freeze: 100 };
    const result = battle.skill.triggerByTargetNode(battle.app.combatData.heroData.node, 3);
    for (const effectKey of ['slow', 'stun', 'freeze']) {
        battle.control.applyControlEffect(effectKey, 30, 5, { sourceType: 'skill', sourceId: 1 }, battle.skill.node);
    }
    assert.equal(battle.control._controlEffectList.length, 0);
    assert.equal(battle.events.filter(event => event[0] === 'vfx').length, 0);
    assert.equal(battle.skill.isCasting, true);
    battle.skill.cancelSkill();
    assert.equal(await result, false);
});

test('冻结和眩晕立即中断读条，迟到预警回收，受控时忽略冷却也不能施法，被动减伤保留', async () => {
    for (const effectKey of ['stun', 'freeze']) {
        /** 每种硬控独立执行真实技能取消与异步预警回收。 */
        const battle = createBattle(true);
        const passive = battle.createSkill(304, battle.skill.node);
        const result = battle.skill.triggerByTargetNode(battle.app.combatData.heroData.node, 3);
        battle.control.applyControlEffect(effectKey, 0, 5, { sourceType: 'skill', sourceId: 1 }, battle.skill.node);
        assert.equal(await result, false);
        assert.equal(battle.skill.isCasting, false);
        assert.equal(battle.caster.busy, false);
        assert.equal(passive._isApplied, true);
        assert.equal(battle.skill.isSkillReady(), false);
        assert.equal(await battle.skill.triggerByTargetNode(battle.app.combatData.heroData.node, 0, true), false);
        battle.pending[0]({ active: false });
        await Promise.resolve();
        assert.equal(battle.progress.length, 0);
        assert.equal(battle.events.filter(event => event[0] === 'recycle').length, 1);
        assert.equal(battle.events.filter(event => event[0] === 'attack').length, 0);
        battle.app.combatData.battleTimeSystem.deltaSeconds = 5;
        battle.control.update(5);
        assert.equal(battle.control._controlEffectList.length, 0);
        assert.equal(battle.events.filter(event => event[0] === 'vfxRemove').length, 1);
        assert.equal(battle.skill.isSkillReady(), true);
    }
});

test('基类施法入口在硬控期间拒绝忽略冷却的直接调用', () => {
    /** 非圆形技能共用的基类准入判断。 */
    const battle = createBattle();
    battle.control._stunSourceCountMap.set(1, 1);
    assert.equal(battle.BaseEnemySkill.prototype.canStartSkill.call(battle.skill, true), false);
    assert.equal(battle.BaseEnemySkill.prototype.canStartSkill.call(battle.skill, false), false);
});

test('关卡难度叠加独立基础抗性、达到100%封顶，对象池复用重算且非法输入直接报错', () => {
    /** 可调整难度的实际配置边界。 */
    const row = { controlDifficultyMultiplier: 1 };
    const app = { combatData: { mapId: 1 }, dataConfig: { getTable: () => ({ 1: row }) } };
    const UnitController = { DEBUFF_RESISTANCE_PER_DIFFICULTY: 10 };
    const Controller = extractClass('assets/script/game/entity/unit/unitController.ts', [
        'initializeDebuffResistance', 'getDebuffResistance',
    ], { app, UnitController });
    const caster = Object.assign(new Controller(), { _campId: 2, unitData: {}, _debuffResistance: {}, _debuffImmunitySources: new Set() });
    caster.initializeDebuffResistance();
    assert.deepEqual(caster._debuffResistance, { slow: 0, stun: 0, freeze: 0 });
    row.controlDifficultyMultiplier = 3;
    caster.unitData = { slowResistancePct: 10, stunResistancePct: 30, freezeResistancePct: 90 };
    caster.initializeDebuffResistance();
    assert.deepEqual(caster._debuffResistance, { slow: 30, stun: 50, freeze: 100 });
    caster._campId = 1;
    caster.initializeDebuffResistance();
    assert.deepEqual(caster._debuffResistance, { slow: 10, stun: 30, freeze: 90 });
    caster._campId = 2;
    caster.unitData = {};
    row.controlDifficultyMultiplier = 11;
    caster.initializeDebuffResistance();
    assert.deepEqual(caster._debuffResistance, { slow: 100, stun: 100, freeze: 100 });
    for (const invalid of [-1, 101, NaN, Infinity, '50', null]) {
        caster.unitData = { stunResistancePct: invalid };
        assert.throws(() => caster.initializeDebuffResistance(), /控制抗性必须/);
    }
    caster.unitData = {};
    for (const invalid of [0, -1, NaN, Infinity, undefined]) {
        row.controlDifficultyMultiplier = invalid;
        assert.throws(() => caster.initializeDebuffResistance(), /难度倍率非法/);
    }
});

test('圆形技能在触发动作期间被打断也撤销冷却，成功完成仍保留冷却', async () => {
    /** 零读条技能先执行效果，再在动作结束前施加硬控。 */
    const battle = createBattle();
    const result = battle.skill.triggerByTargetNode(battle.app.combatData.heroData.node, 0);
    assert.ok(battle.skill._cooldownUntil > 0);
    battle.control.applyControlEffect('stun', 0, 2, { sourceType: 'skill', sourceId: 1 }, battle.skill.node);
    assert.equal(await result, false);
    assert.equal(battle.skill._cooldownUntil, 0);
    battle.app.combatData.battleTimeSystem.deltaSeconds = 2;
    battle.control.update(2);
    assert.equal(battle.skill.isSkillReady(), true);
    /** 控制结束后立即重新施法，正常完成仍产生冷却。 */
    const completed = battle.skill.triggerByTargetNode(battle.app.combatData.heroData.node, 0);
    battle.skill.update(0.5);
    assert.equal(await completed, true);
    assert.equal(battle.skill.isSkillReady(), false);
});

test('冲锋仅位移阶段获得100%控制抗性，收尾、取消和死亡均撤销且保留基础抗性', () => {
    for (const ending of ['finish', 'cancel', 'death']) {
        /** 每条退出路径使用真实冲锋状态切换及控制命中入口。 */
        const battle = createBattle();
        const Charge = extractClass('assets/script/game/battle/systems/battleSkillSystem/bossSkill/deathCharge.ts', [
            'isCasting', 'updateReaction', 'requestFinishSkill', 'finalizeSkill', 'cancelSkill',
        ], { app: battle.app });
        Object.setPrototypeOf(Charge.prototype, battle.BaseEnemySkill.prototype);
        /** 冲锋资源与位移边界，阶段切换和免疫均执行正式代码。 */
        const charge = Object.assign(new Charge(), {
            node: battle.skill.node, _unitController: battle.caster,
            _isCasting: true, _isCharging: false, _reactionRemaining: 1,
            _hitUnitIdSet: new Set(), _finishResolver: null, _cooldownRemaining: 0,
            _isSkillStateLocked: false, configCooldownSeconds: 5,
            enableTriggeredAnimationName: true, triggeredAnimationDuration: 0.5, configExtraBarrageId: 0,
            refreshReactionIndicatorPosition() {}, refreshReactionIndicatorProgress() {}, hideIndicator() {},
        });
        battle.skill.node.components.push(charge);
        battle.app.audioMgr = { playBossDeathChargeCastClip() {} };
        battle.caster._debuffResistance = { slow: 10, stun: 20, freeze: 30 };
        assert.equal(battle.caster.getDebuffResistance('freeze'), 30);
        charge.updateReaction(1);
        assert.equal(charge._isCharging, true);
        for (const effectKey of ['slow', 'stun', 'freeze']) {
            assert.equal(battle.caster.getDebuffResistance(effectKey), 100);
            battle.control.applyControlEffect(effectKey, 30, 2, { sourceType: 'skill', sourceId: 1 }, charge.node);
        }
        assert.equal(charge.isCasting, true);
        assert.equal(battle.control._controlEffectList.length, 0);
        if (ending === 'finish') {
            charge.requestFinishSkill(true);
            assert.equal(charge._isCharging, false);
            assert.equal(charge.isCasting, true);
        } else if (ending === 'death') charge.onCasterDeath();
        else charge.cancelSkill();
        assert.deepEqual(['slow', 'stun', 'freeze'].map(key => battle.caster.getDebuffResistance(key)), [10, 20, 30]);
        battle.control.applyControlEffect('freeze', 0, 2, { sourceType: 'skill', sourceId: 1 }, charge.node);
        assert.equal(battle.control._controlEffectList.length, 1);
        assert.equal(charge.isCasting, false);
        assert.equal(charge._cooldownRemaining, 0);
    }
});

