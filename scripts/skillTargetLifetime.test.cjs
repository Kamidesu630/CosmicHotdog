'use strict';
/** 测试入口、断言与正式方法提取工具 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { extractClass: extractSourceClass } = require('./phase0TestHelpers.cjs');
/** 本次回归只执行当前源码，避免历史数值基线替换技能实现 */
const extractClass = (file, methods, dependencies = {}) => extractSourceClass(file, methods, dependencies, true);
/** 正式技能目录 */
const directory = 'assets/script/game/battle/systems/battleSkillSystem/skill/';

/** 仅提供几何缓存所需的向量接口 */
class Vec3 {
    constructor(x = 0, y = 0, z = 0) { Object.assign(this, { x, y, z }); }
    set(value) { Object.assign(this, value); return this; }
    normalize() { return this; }
    static subtract(out, left, right) { Object.assign(out, { x: left.x - right.x, y: left.y - right.y, z: left.z - right.z }); return out; }
}

/** 隔离注册表，节点复用会产生新的注册实例 */
function createWorld() {
    /** 当前注册的单位和伤害记录 */
    const units = new Map();
    const effects = [];
    /** 原敌人、施法者及本轮目标 */
    const node = { name: 'enemy', isValid: true };
    const caster = { name: 'hero', isValid: true, getWorldPosition() {} };
    const target = { unitId: 1, node, campId: 2, body: null, stats: { currentHp: 100, isDead: false } };
    units.set(node, target);
    units.set(caster, { node: caster, stats: {} });
    /** 明确的应用边界，只替换资源与场景接口 */
    const app = { combatData: { unitRegistrySystem: { getUnitByNode: node => units.has(node) ? units.get(node) : null },
        worldRoot: { bulletRoot: {} }, battleEffectSystem: { applyEffectList: (...args) => effects.push(args) } },
        audioMgr: { playRocketStormCastClip() {}, playChainLightningClip() {} } };
    /** 直接执行基类中的正式生命周期判断 */
    const Base = extractClass(directory + 'baseSkillConfig.ts', ['isSkillTargetActive'], { app });
    return { app, units, target, node, caster, effects, isSkillTargetActive: Base.prototype.isSkillTargetActive };
}

/** 列车及火箭的正式施放载体，保留跨帧顺序 */
function createProjectileHost(file, world, onPool = async () => {}, onProjectile = async () => {}) {
    /** 实际施放方法和几何、弹丸生成记录 */
    const Methods = extractClass(directory + file + '.ts', ['castWeaponSkill'], { app: world.app, Vec3 });
    const record = { geometry: 0, spawned: 0 };
    const host = Object.assign(new Methods(), {
        isSkillTargetActive: world.isSkillTargetActive,
        ensureProjectilePoolRegistered: onPool, readLevelNumberConfigValue: () => 2,
        getAttributeStats: () => ({}), buildHitLength: () => 10, buildHitWidth: () => 2,
        buildProjectileVisualScale: () => 1, buildEffectList: () => [], buildEffectContext: () => ({}),
        buildWaveCount: () => 2, buildProjectileCount: () => 1, buildWaveInterval: () => 0,
        waitForSeconds: async () => true,
        buildProjectileResult() {
            record.geometry++;
            assert.equal(world.units.get(world.node), world.target, '失效目标不能进入几何读取');
            return { spawnWorldPosition: new Vec3(), landingWorldPosition: new Vec3(), direction: new Vec3(1) };
        },
        spawnFallEffect: async (id, position, scale, callback) => { callback(); await onProjectile(); },
        spawnTrainProjectile() { record.spawned++; },
        spawnRocketBullet: async () => { record.spawned++; await onProjectile(); },
    });
    return { host, record, source: { skillId: file === 'trainCharge' ? 1003 : 1001, skillLevel: 5, casterNode: world.caster },
        result: { targetNode: world.node } };
}

for (const file of ['trainCharge', 'rocketStorm']) {
    test(`${file}：资源等待期间目标回收、死亡或同节点复用，跳过施放且下一轮仍能执行`, async () => {
        for (const situation of ['recycle', 'dead', 'reuse']) {
            /** 每个时序场景使用独立的原注册实例 */
            const world = createWorld();
            const { host, record, source, result } = createProjectileHost(file, world, async () => {
                if (situation === 'recycle') world.units.delete(world.node);
                if (situation === 'dead') world.target.stats.currentHp = 0;
                if (situation === 'reuse') world.units.set(world.node, { ...world.target, unitId: 2 });
            });
            await host.castWeaponSkill(source, result);
            assert.deepEqual(record, { geometry: 0, spawned: 0 });
            world.target.stats.currentHp = 100;
            world.units.set(world.node, world.target);
            host.ensureProjectilePoolRegistered = async () => {};
            await host.castWeaponSkill(source, result);
            assert.deepEqual(record, { geometry: 2, spawned: 2 });
        }
    });

    test(`${file}：第一发后目标回收，余下列车或波次不读取失效目标`, async () => {
        /** 第一发的资源等待触发敌人回收 */
        const world = createWorld();
        const { host, record, source, result } = createProjectileHost(file, world, async () => {}, async () => world.units.delete(world.node));
        await host.castWeaponSkill(source, result);
        assert.deepEqual(record, { geometry: 1, spawned: 1 });
    });
}

test('列车自动循环遇到回收目标后继续冷却和索敌，下一轮正常出车', async () => {
    /** 第一轮目标已回收，第二轮索敌恢复有效目标 */
    const world = createWorld();
    const { host, record, source, result } = createProjectileHost('trainCharge', world);
    const Loop = extractClass(directory + 'trainCharge.ts', ['runAutoCastLoop']);
    let cycles = 0;
    let cooldowns = 0;
    Object.assign(host, { isAutoCastLoopActive: () => cycles < 2,
        waitForGameRunning: async () => {
            cycles++;
            if (cycles === 1) world.units.delete(world.node);
            else world.units.set(world.node, world.target);
            return true;
        },
        buildAutoCastResult: () => result, cast: (skill, castResult) => host.castWeaponSkill(skill, castResult),
        buildCooldownDuration: () => 1, waitForDynamicCooldown: async () => { cooldowns++; return true; },
    });
    await Loop.prototype.runAutoCastLoop.call(host, source, 1);
    assert.equal(cycles, 2);
    assert.equal(cooldowns, 1);
    assert.equal(record.spawned, 2);
});

test('允许无目标施放的列车和火箭仍保持原有行为', async () => {
    for (const file of ['trainCharge', 'rocketStorm']) {
        /** 无目标施放不应误走原目标失效分支 */
        const world = createWorld();
        const { host, record, source } = createProjectileHost(file, world);
        host.isSkillTargetActive = () => { throw Error('无目标施放不应检查锁定目标'); };
        await host.castWeaponSkill(source, { targetNode: null });
        assert.equal(record.spawned, 2);
    }
});

test('连锁闪电：入场等待及闪电表现期间失效的目标不再结算伤害', async () => {
    for (const phase of ['cast', 'hit', 'reuse']) {
        /** 闪电持有原目标，但等待期间注册表发生变化 */
        const world = createWorld();
        const Methods = extractClass(directory + 'chainLightning.ts', ['castWeaponSkill'], { app: world.app });
        const host = Object.assign(new Methods(), {
            isSkillTargetActive: world.isSkillTargetActive,
            getAttributeStats: () => ({ buildSkillDamageEffect: () => ({}) }), readLevelNumberConfigValue: () => 1,
            buildJumpCount: () => 1, buildJumpRadius: () => 50, buildJumpInterval: () => 0,
            resolveFirstTargetNode: () => world.node, ensureCastLightPoolRegistered() {},
            playCastLightEffect: async () => { if (phase === 'cast') world.units.delete(world.node); },
            playLightningEffect: async () => {
                if (phase === 'hit') world.units.delete(world.node);
                if (phase === 'reuse') world.units.set(world.node, { ...world.target, unitId: 2 });
            },
            readCasterWorldPosition() {}, readUnitWorldPosition() {}, buildJumpEffectList: () => [],
            _previousTargetWorldPosition: new Vec3(), _currentTargetWorldPosition: new Vec3(),
        });
        await host.castWeaponSkill({ casterNode: world.caster, skillRuntimeConfig: {} }, { targetNode: world.node });
        assert.equal(world.effects.length, 0);
    }
});

test('连锁闪电：跳跃间隔内目标被同节点新单位替换，不误伤新单位', async () => {
    /** 第二跳持有独立注册身份 */
    const world = createWorld();
    const nextNode = { name: 'nextEnemy', isValid: true };
    const next = { ...world.target, unitId: 2, node: nextNode };
    world.units.set(nextNode, next);
    const Methods = extractClass(directory + 'chainLightning.ts', ['castWeaponSkill'], { app: world.app });
    const host = Object.assign(new Methods(), { isSkillTargetActive: world.isSkillTargetActive,
        getAttributeStats: () => ({ buildSkillDamageEffect: () => ({}) }), readLevelNumberConfigValue: () => 1,
        buildJumpCount: () => 2, buildJumpRadius: () => 50, buildJumpInterval: () => 0.1,
        resolveFirstTargetNode: () => world.node, ensureCastLightPoolRegistered() {},
        playCastLightEffect: async () => {}, playLightningEffect: async () => {},
        readCasterWorldPosition() {}, readUnitWorldPosition() {}, buildJumpEffectList: () => [],
        findNextJumpTarget: () => nextNode,
        waitForSeconds: async () => { world.units.set(nextNode, { ...next, unitId: 3 }); return true; },
        _previousTargetWorldPosition: new Vec3(), _currentTargetWorldPosition: new Vec3(),
    });
    await host.castWeaponSkill({ casterNode: world.caster, skillRuntimeConfig: {} }, { targetNode: world.node });
    assert.equal(world.effects.length, 1);
    assert.equal(world.effects[0][2], world.node);
});

test('回旋镖：前一枚生成期间后续候选被回收，跳过失效候选且计数正确', async () => {
    /** 两个待发射目标，第二个在第一枚出池时回收 */
    const world = createWorld();
    const next = { ...world.target, unitId: 2, node: {} };
    world.units.set(next.node, next);
    const Methods = extractClass(directory + 'boomerang.ts', ['tryLaunchBoomerangBatch'], { app: world.app });
    const host = Object.assign(new Methods(), { isSkillTargetActive: world.isSkillTargetActive,
        buildSearchRange: () => 100, readCasterWorldPosition() {}, findTargetRuntimeList: () => [world.target, next],
        spawnTargetBoomerang: async () => world.units.delete(next.node) });
    const cycle = { remainingLaunchCount: 2, activeBoomerangCount: 0, activeTargetUnitIdSet: new Set() };
    assert.equal(await host.tryLaunchBoomerangBatch({}, {}, [], {}, cycle), 1);
    assert.equal(cycle.remainingLaunchCount, 1);
    assert.equal(cycle.activeBoomerangCount, 1);
});

test('追踪导弹：出池期间目标失效，回收本发弹丸而不继续初始化', async () => {
    /** 模拟已取出的导弹节点和回收记录 */
    const world = createWorld();
    const bullet = {};
    const recycled = [];
    world.app.objectPoolManager = { spawnAndInit: async () => { world.units.delete(world.node); return bullet; },
        recycle: (...args) => recycled.push(args), getCachedScript() { throw Error('不应初始化失效目标弹丸'); } };
    const Methods = extractClass(directory + 'trackingRocketStorm.ts', ['spawnTrackingBullet'], { app: world.app });
    const host = Object.assign(new Methods(), { isSkillTargetActive: world.isSkillTargetActive, buildProjectilePoolKey: () => 'missile' });
    await host.spawnTrackingBullet({ skillId: 10001 }, [], {}, world.node, 0);
    assert.deepEqual(recycled, [['missile', bullet]]);
});

test('环绕剑：本次伤害击杀目标后，不再读取死者坐标施加击退', () => {
    /** 死亡已发生但注销尚未结束的目标 */
    const world = createWorld();
    world.target.stats.currentHp = 0;
    const Methods = extractClass(directory + 'orbitSword.ts', ['applySwordKnockback'], { app: world.app });
    const host = Object.assign(new Methods(), { isSkillTargetActive: world.isSkillTargetActive,
        readUnitWorldPosition() { throw Error('不应读取死者坐标'); } });
    host.applySwordKnockback(world.target);
});

test('导弹飞行中目标节点被复用时重新索敌，不把新单位当作原锁定对象', () => {
    /** 同一节点现在属于新注册单位 */
    const world = createWorld();
    world.units.set(world.node, { ...world.target, unitId: 2 });
    let searches = 0;
    world.app.combatData.unitRegistrySystem.findNearestEnemyNodeByPosition = () => { searches++; return null; };
    world.app.combatData.unitRegistrySystem.getUnitWorldPositionByNode = () => { throw Error('不应继续追踪复用节点'); };
    const Bullet = extractClass('assets/script/game/weapon/bullet/missileBullet.ts', ['_refreshTrackingTarget'], { app: world.app });
    const bullet = Object.assign(new Bullet(), { targetNode: world.node, _trackingTargetUnitId: 1, casterNode: world.caster });
    assert.equal(bullet._refreshTrackingTarget(), false);
    assert.equal(searches, 1);
});

test('回旋镖首击散射先记录落点，致命伤害回收目标后不会再读取目标坐标', () => {
    /** 命中回调与伤害回收的真实调用顺序 */
    const world = createWorld();
    const order = [];
    world.app.combatData.unitRegistrySystem.findTargetsInForwardRectByWorldPosition = () => [world.target];
    const Bullet = extractClass('assets/script/game/weapon/bullet/boomerangBullet.ts', ['_checkHit'], { app: world.app, Vec3 });
    const bullet = Object.assign(new Bullet(), { _frameHitLength: 1, _movementDirection: new Vec3(),
        _worldPosition: new Vec3(1), _previousWorldPosition: new Vec3(), _hasTriggeredFirstTargetHit: false,
        onFirstTargetHit: runtime => { assert.equal(world.units.get(runtime.node), runtime); order.push('snapshot'); },
        applyDamageToRuntime: runtime => { world.units.delete(runtime.node); order.push('damage'); }, playHitEffectAtCurrentPosition() {} });
    bullet._checkHit(new Set());
    assert.deepEqual(order, ['snapshot', 'damage']);
});

test('敌方连续地火：目标死亡、注销或同节点复用后停止追踪，不读取失效坐标', () => {
    for (const situation of ['dead', 'recycle', 'reuse']) {
        /** 现有目标与本次施放锁定的注册实例 */
        const world = createWorld();
        world.node.active = true;
        const Skill = extractClass('assets/script/game/battle/systems/battleSkillSystem/bossSkill/groundFire.ts',
            ['canReadLockedTargetWorldPosition'], { app: world.app });
        const skill = Object.assign(new Skill(), { _lockedTargetNode: world.node, _lockedTargetRuntime: world.target });
        if (situation === 'dead') world.target.stats.currentHp = 0;
        if (situation === 'recycle') world.units.delete(world.node);
        if (situation === 'reuse') world.units.set(world.node, { ...world.target, unitId: 2 });
        world.app.combatData.unitRegistrySystem.getUnitWorldPositionByNode = () => { throw Error('不应读取旧目标'); };
        assert.equal(skill.canReadLockedTargetWorldPosition(new Vec3()), false);
    }
});

test('目标生命周期判断保留结构错误，不通过捕获异常掩盖缺失属性', () => {
    /** 存活实例正常通过，结构损坏仍直接暴露 */
    const world = createWorld();
    assert.equal(world.isSkillTargetActive(world.target), true);
    assert.equal(world.isSkillTargetActive(null), false);
    assert.throws(() => world.isSkillTargetActive({ node: world.node }), TypeError);
});
