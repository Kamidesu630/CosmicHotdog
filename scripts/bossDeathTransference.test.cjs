'use strict';
/** 测试入口与行为断言 */
const test = require('node:test');
const assert = require('node:assert/strict');
/** 加载正式工厂、技能、大脑与配置，仅隔离引擎边界 */
const { createSkillContext } = require('./enemySkillTestHelpers.cjs');

/** 清空对象池异步调用的微任务 */
async function flush() {
    for (let index = 0; index < 80; index++) await Promise.resolve();
}

/** 构建实际技能与首领大脑的隔离战斗 */
function createBattle(overrides = {}) {
    /** 正式模块运行上下文 */
    const battle = createSkillContext(overrides);
    /** 引擎节点及被动技能共用的单位初始化 */
    const node = new battle.Node();
    battle.createSkill(304, node);
    /** 施法单位及表现组件 */
    const caster = node.getComponent(battle.UnitController);
    const skeleton = { color: new battle.cc.Color(255, 255, 255, 255) };
    const light = { color: new battle.cc.Color(151, 0, 0, 180) };
    const states = new Map();
    /** 根节点动画边界，按正式技能采样时间记录透明度 */
    class Animation {
        play(name) {
            battle.events.push(['rootAnimation', name]);
            const state = { name, time: 0, duration: 1 / 6, speed: 1,
                sample() { skeleton.color.a = Math.round(255 * (name.includes('InAnim') ? 1 - this.time / this.duration : this.time / this.duration)); },
                stop() { battle.events.push(['stopAnimation', name]); },
            };
            states.set(name, state);
        }
        getState(name) { return states.get(name); }
    }
    battle.cc.Animation = Animation;
    battle.cc.sp = { Skeleton: class {} };
    node.addComponent(Animation);
    node.getChildByName = () => ({ getChildByName: () => ({ getComponent: () => light }) });
    caster.views.enemyAnim.getComponent = () => skeleton;
    caster.views.body = {};
    caster.unitBrain = { hasHatred: true };
    caster.unitAnimation.playIdleAnimation = () => battle.events.push(['spine', 'idle']);
    caster.unitMove.teleportToWorldPosition = position => { node.worldPosition.set(position); battle.events.push(['teleport', position.clone()]); };
    battle.app.loadResMgr = { async loadAsset() { return {}; } };
    battle.app.audioMgr = { playBossLaughClip: () => battle.events.push(['bossLaugh']) };
    battle.app.combatData.isBattleFlowActive = true;
    battle.app.combatData.joystickData = { joystickRawDir: new battle.cc.Vec3() };
    battle.app.objectPoolManager.registerConfig = () => {};
    battle.app.objectPoolManager.spawnAndInit = async (key, data, parent) => {
        if (key === 'bullet_2' || key === 'bullet_3') {
            /** 弹丸引擎边界，正式弹幕发射器负责填写伤害、速度及方向 */
            const bullet = { initBullet() {} };
            const bulletNode = { script: bullet };
            battle.events.push(['barrageBullet', bulletNode]);
            return bulletNode;
        }
        battle.events.push(['effectParent', parent]);
        return { active: false, setPosition() {}, getChildByName: () => ({ getComponent: () => ({
            resetSystem() { battle.events.push(['particleStart']); }, stopSystem() { battle.events.push(['particleStop']); },
        }) }) };
    };
    battle.app.objectPoolManager.getCachedScript = node => node.script;
    /** 正式索引与工厂创建的传送技能 */
    const skill = battle.createSkill(110, node);
    /** 环形弹幕组件提供当前技能等级，发射流程仍执行正式源码 */
    const radial = node.addComponent(battle.BaseEnemySkill);
    radial.configSkillId = 108;
    radial.configLevel = 3;
    /** 正式首领大脑，使用实际继承链和选技方法 */
    const { BossBrain } = battle.load('assets/script/game/entity/unit/bossBrain.ts');
    const brain = new BossBrain();
    Object.assign(brain, { node, unitController: caster, unitStats: caster.unitStats,
        _heroNode: battle.app.combatData.heroData.node, _skills: [skill], _runtimeVersion: 1 });
    return { ...battle, node, caster, skill, brain, skeleton, light };
}

test('白天首领异步准备传送资源时保持禁用，绑定施法者后才启用更新', async () => {
    /** 复用已有表现边界，但移除旧组件以模拟首个Boss新建传送技能。 */
    const battle = createBattle();
    battle.node.components = battle.node.components.filter(component => component !== battle.skill);
    battle.caster.unitBrain.hasHatred = false;
    /** Cocos新组件默认启用，异步准备会跨越引擎更新帧。 */
    const addComponent = battle.node.addComponent.bind(battle.node);
    battle.node.addComponent = Type => {
        const component = addComponent(Type);
        component.enabled = true;
        return component;
    };
    /** 特效资源返回前不执行initUI，施法者缓存应尚未绑定。 */
    let resolveResource;
    battle.app.loadResMgr.loadAsset = () => new Promise(resolve => { resolveResource = resolve; });
    const definition = battle.factory.getEnemySkillDefinition(110, '白天首领');
    const pending = battle.factory.buildEnemySkillRuntimeComponent(battle.node, definition, () => true);
    const skill = battle.node.getComponents(battle.BaseEnemySkill).find(component => component.configSkillId === 110);
    assert.equal(skill.caster, null);
    assert.doesNotThrow(() => { if (skill.enabled) skill.update(1 / 60); });
    assert.equal(skill.enabled, false);
    resolveResource({});
    assert.equal(await pending, skill);
    assert.equal(skill.caster, battle.caster);
    assert.equal(skill.enabled, true);
    skill.update(20);
    assert.equal(skill.isSkillReady(), true);
    battle.caster.unitBrain.hasHatred = true;
    skill.update(15);
    assert.equal(skill.isSkillReady(), true);
});

test('传送资源等待期间出生失效或加载失败时不启用未初始化组件', async () => {
    for (const failed of [false, true]) {
        /** 每种跨帧结束方式使用一枚全新传送组件。 */
        const battle = createBattle();
        battle.node.components = battle.node.components.filter(component => component !== battle.skill);
        /** 手工恢复引擎默认启用状态，验证初始化入口会主动关闭。 */
        const addComponent = battle.node.addComponent.bind(battle.node);
        battle.node.addComponent = Type => {
            const component = addComponent(Type);
            component.enabled = true;
            return component;
        };
        let finishResource, failResource;
        battle.app.loadResMgr.loadAsset = () => new Promise((resolve, reject) => { finishResource = resolve; failResource = reject; });
        const definition = battle.factory.getEnemySkillDefinition(110, '已回收首领');
        const pending = battle.factory.buildEnemySkillRuntimeComponent(battle.node, definition, () => false);
        const skill = battle.node.getComponents(battle.BaseEnemySkill).find(component => component.configSkillId === 110);
        if (failed) {
            const rejected = assert.rejects(pending, /传送资源失败/);
            failResource(new Error('传送资源失败'));
            await rejected;
        } else {
            finishResource({});
            assert.equal(await pending, null);
        }
        assert.equal(skill.enabled, false);
        assert.equal(skill.caster, null);
        assert.doesNotThrow(() => { if (skill.enabled) skill.update(1 / 60); });
    }
});

test('初始技能冷却已完成，复用时清零，施放后十五秒冷却仍受无仇恨、暂停和过场控制', () => {
    /** 正式技能及战斗状态 */
    const battle = createBattle();
    const { skill, caster, app } = battle;
    assert.equal(skill.isSkillReady(), true);
    skill.consumeCooldown();
    assert.equal(skill.isSkillReady(), false);
    skill.initUI();
    assert.equal(skill.isSkillReady(), true);
    skill.consumeCooldown();
    caster.unitBrain.hasHatred = false;
    skill.update(20);
    caster.unitBrain.hasHatred = true;
    app.combatData.isBattleTransitionPlaying = true;
    skill.update(20);
    app.combatData.isBattleTransitionPlaying = false;
    app.commonModel.gameStatus = false;
    skill.update(20);
    app.commonModel.gameStatus = true;
    skill.update(14.9);
    assert.equal(skill.isSkillReady(), false);
    skill.update(0.1);
    assert.equal(skill.isSkillReady(), true);
    assert.equal(skill.enabled, false);
});

test('前后摇各一点五秒保持待机，前摇结束读取玩家新位置，完成仅刷新其他技能', async () => {
    /** 实际技能流程及颜色快照 */
    const battle = createBattle();
    const { skill, brain, caster, app } = battle;
    const original = { ...battle.light.color };
    skill.update(15);
    /** 其他主技能使用真实基类冷却 */
    const other = new battle.BaseEnemySkill();
    other.configCooldownSeconds = 30;
    other.consumeCooldown();
    brain._skills.push(other);
    brain.castSkill(skill, app.combatData.heroData.node);
    await flush();
    assert.equal(caster.busy, true);
    skill.update(1.49);
    assert.equal(battle.events.some(row => row[0] === 'teleport'), false);
    app.combatData.heroData.node.worldPosition.set(3000, 2000, 0);
    app.combatData.joystickData.joystickRawDir.set(0.3, 0.4, 0);
    skill.update(0.02);
    await flush();
    assert.ok(battle.cc.Vec3.squaredDistance(battle.node.worldPosition, app.combatData.heroData.node.worldPosition) <= 200 * 200);
    assert.equal(battle.node.worldPosition.x, 3120);
    assert.equal(battle.node.worldPosition.y, 2160);
    assert.equal(app.combatData.joystickData.joystickRawDir.x, 0.3);
    assert.equal(app.combatData.joystickData.joystickRawDir.y, 0.4);
    assert.equal(other.isSkillReady(), false);
    assert.equal(caster.busy, true);
    skill.update(1.49);
    assert.equal(skill.isCasting, true);
    assert.equal(battle.events.filter(row => row[0] === 'barrageBullet').length, 0);
    skill.update(0.02);
    await flush();
    assert.equal(skill.isCasting, false);
    assert.equal(caster.busy, false);
    assert.equal(other.isSkillReady(), true);
    assert.equal(brain._skillCastIntervalRemaining, 0);
    assert.equal(brain._isSkillCastPending, false);
    /** 额外弹幕只发射当前等级的一轮，不等待独立技能冷却 */
    const { readConfig } = require('./phase0TestHelpers.cjs');
    const barrageRow = Object.values(readConfig('radialBarrage')).find(row => row.skillId === 108 && row.level === 2);
    assert.equal(battle.events.filter(row => row[0] === 'barrageBullet').length, barrageRow.projectileCount);
    assert.ok(battle.events.filter(row => row[0] === 'barrageBullet').every(row => row[1].script.attack === barrageRow.damage));
    assert.equal(skill.isSkillReady(), false);
    assert.equal(battle.events.filter(row => row[0] === 'recycle').length, 0);
    skill.update(1.9);
    assert.equal(battle.events.filter(row => row[0] === 'recycle').length, 0);
    skill.update(0.1);
    assert.equal(battle.events.filter(row => row[0] === 'recycle').length, 1);
    skill.update(1.5);
    assert.equal(battle.events.filter(row => row[0] === 'recycle').length, 2);
    skill.update(11.4);
    assert.equal(skill.isSkillReady(), false);
    skill.update(0.11);
    assert.equal(skill.isSkillReady(), true);
    assert.equal(battle.skeleton.color.a, 255);
    assert.deepEqual({ ...battle.light.color }, original);
    assert.deepEqual(battle.events.filter(row => row[0] === 'spine'), [['spine', 'idle'], ['spine', 'idle']]);
    assert.deepEqual(battle.events.filter(row => row[0] === 'rootAnimation').map(row => row[1]), ['deathTransferenceInAnim', 'deathTransferenceOutAnim']);
    assert.equal(battle.events.filter(row => row[0] === 'recycle' && row[1] === 'bossDeathTransference').length, 2);
    assert.equal(battle.events.filter(row => row[0] === 'bossLaugh').length, 1);
    assert.ok(battle.events.filter(row => row[0] === 'effectParent').every(row => row[1] === caster.views.body));
});

test('没有有效摇杆输入时沿用圆内随机落点，不使用历史移动方向', context => {
    /** 固定随机值使圆内落点可精确核对 */
    const battle = createBattle();
    context.mock.method(Math, 'random', () => 0.25);
    battle.app.combatData.heroData.node.worldPosition.set(300, 400, 0);
    battle.app.combatData.heroLastMoveDirection = new battle.cc.Vec3(-1, 0, 0);
    for (const strength of [0, 0.005]) {
        battle.app.combatData.joystickData.joystickRawDir.set(strength, 0, 0);
        battle.skill.transferToHero();
        assert.equal(battle.node.worldPosition.x, 300);
        assert.equal(battle.node.worldPosition.y, 500);
    }
});

test('距离两百至一千对应零至百分百线性概率，冷却期间不选', context => {
    /** 固定抽样值以验证各距离概率边界 */
    const battle = createBattle();
    const { brain, skill, app } = battle;
    skill.update(15);
    for (const [distance, probability] of [[0, 0], [199, 0], [200, 0], [400, 0.25], [600, 0.5], [800, 0.75], [1000, 1], [1200, 1]]) {
        assert.equal(skill.getSelectionProbability(distance * distance), probability);
    }
    context.mock.method(Math, 'random', () => 0.499);
    app.combatData.heroData.node.worldPosition.x = skill.configTriggerDistance;
    assert.equal(brain.selectReadySkill(0), null);
    app.combatData.heroData.node.worldPosition.x = (skill.configTriggerDistance + skill.configGuaranteedDistance) / 2;
    assert.equal(brain.selectReadySkill(0), skill);
    context.mock.method(Math, 'random', () => 0.5);
    assert.equal(brain.selectReadySkill(0), null);
    app.combatData.heroData.node.worldPosition.x = skill.configGuaranteedDistance;
    context.mock.method(Math, 'random', () => 0.99999);
    assert.equal(brain.selectReadySkill(0), skill);
    skill.consumeCooldown();
    assert.equal(brain.selectReadySkill(0), null);
});

test('修改距离与概率端点后使用新增长曲线，非法参数明确报错', context => {
    /** 使用正式分表结构修改距离及概率端点 */
    const { readConfig } = require('./phase0TestHelpers.cjs');
    const row = readConfig('deathTransference')[1];
    const battle = createBattle({ deathTransference: { 1: { ...row, triggerDistance: 400, guaranteedDistance: 800,
        triggerProbability: 20, maxTriggerProbability: 80 } } });
    battle.skill.update(15);
    context.mock.method(Math, 'random', () => 0.199);
    battle.app.combatData.heroData.node.worldPosition.x = 400;
    assert.equal(battle.brain.selectReadySkill(0), battle.skill);
    battle.app.combatData.heroData.node.worldPosition.x = 600;
    context.mock.method(Math, 'random', () => 0.499);
    assert.equal(battle.brain.selectReadySkill(0), battle.skill);
    context.mock.method(Math, 'random', () => 0.5);
    assert.equal(battle.brain.selectReadySkill(0), null);
    battle.app.combatData.heroData.node.worldPosition.x = 800;
    context.mock.method(Math, 'random', () => 0.799);
    assert.equal(battle.brain.selectReadySkill(0), battle.skill);
    context.mock.method(Math, 'random', () => 0.8);
    assert.equal(battle.brain.selectReadySkill(0), null);
    assert.equal(battle.skill.getSelectionProbability(399 * 399), 0);
    assert.equal(battle.skill.getSelectionProbability(1000 * 1000), 0.8);
    assert.throws(() => createBattle({ deathTransference: { 1: { ...row, triggerDistance: 800, guaranteedDistance: 400 } } }), /阈值配置非法/);
    for (const [triggerProbability, maxTriggerProbability] of [[-1, 100], [0, 101], [80, 20]]) {
        assert.throws(() => createBattle({ deathTransference: { 1: { ...row, triggerProbability, maxTriggerProbability } } }), /概率配置非法/);
    }
});

test('前摇及后摇死亡立即回收粒子、恢复颜色和行为锁，不刷新其他技能', async () => {
    for (const afterTeleport of [false, true]) {
        /** 每种死亡时机使用独立技能实例 */
        const battle = createBattle();
        const { skill } = battle;
        skill.update(15);
        const result = skill.triggerByTargetNode(battle.app.combatData.heroData.node);
        await flush();
        if (afterTeleport) { skill.update(1.5); await flush(); }
        skill.update(0.5);
        skill.onCasterDeath();
        assert.equal(await result, false);
        assert.equal(skill.isCasting, false);
        assert.equal(battle.caster.busy, false);
        assert.equal(battle.skeleton.color.a, 255);
        assert.equal(skill.enabled, false);
        assert.equal(battle.events.filter(row => row[0] === 'barrageBullet').length, 0);
        assert.equal(battle.events.filter(row => row[0] === 'teleport').length, afterTeleport ? 1 : 0);
    }
});

test('对象池迟到节点在取消后只回池，不播放动画或开始传送', async () => {
    /** 延迟资源回调模拟跨帧死亡和复用 */
    const battle = createBattle();
    const { skill, app } = battle;
    let resolveSpawn;
    app.objectPoolManager.spawnAndInit = () => new Promise(resolve => { resolveSpawn = resolve; });
    skill.update(15);
    const result = skill.triggerByTargetNode(app.combatData.heroData.node);
    skill.cancelSkill();
    resolveSpawn({});
    await flush();
    assert.equal(await result, false);
    assert.equal(battle.events.some(row => row[0] === 'rootAnimation'), false);
    assert.equal(battle.events.filter(row => row[0] === 'recycle').length, 1);
});
