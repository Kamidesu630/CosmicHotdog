'use strict';
/** 测试入口、断言及正式代码提取工具。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { extractClass, readConfig } = require('./phase0TestHelpers.cjs');
/** 本轮火箭风暴的正式技能路径。 */
const file = 'assets/script/game/battle/systems/battleSkillSystem/skill/rocketStorm.ts';
/** 构造真实注册身份判断和施放循环，只替换引擎及资源边界。 */
function createHost(level = 1) {
    /** 本级配置、施法者与两个存活敌人。 */
    const config = Object.values(readConfig('rocketStorm')).find(row => row.skillId === 1001 && row.level === level);
    const caster = { name: 'hero' };
    const first = { unitId: 1, node: { name: 'first' }, stats: { currentHp: 100, isDead: false } };
    const second = { unitId: 2, node: { name: 'second' }, stats: { currentHp: 100, isDead: false } };
    const units = new Map([[caster, { stats: { readWeaponEquipmentEffect: () => 0 } }], [first.node, first], [second.node, second]]);
    const app = { combatData: { unitRegistrySystem: { getUnitByNode: node => units.has(node) ? units.get(node) : null } },
        audioMgr: { playRocketStormCastClip() {} } };
    /** 真实目标生命周期检查。 */
    const Base = extractClass('assets/script/game/battle/systems/battleSkillSystem/skill/baseSkillConfig.ts', ['isSkillTargetActive'], { app }, true);
    const Methods = extractClass(file, ['castWeaponSkill', 'runAutoCastLoop'], { app }, true);
    /** 发射记录、索敌次数和循环顺序。 */
    const shots = [];
    const order = [];
    const host = Object.assign(new Methods(), {
        configWaveCountByLevel: config.waveCountByLevel, configProjectileCount: config.projectileCount,
        isSkillTargetActive: Base.prototype.isSkillTargetActive,
        ensureProjectilePoolRegistered: async () => {}, getAttributeStats: stats => stats,
        readLevelNumberConfigValue: values => values[0], buildWaveCount: count => count,
        buildProjectileCount: (_source, _stats, count) => count, buildWaveInterval: () => config.waveInterval,
        buildEffectList: () => [], buildEffectContext: () => ({}), waitForSeconds: async () => true,
        searches: 0,
        buildAutoCastResult() {
            this.searches++;
            /** 正常索敌服务只返回存活且仍注册的目标。 */
            const target = [first, second].find(unit => this.isSkillTargetActive(unit));
            return { targetNode: target === undefined ? null : target.node };
        },
        buildProjectileResult(_source, result, projectile, wave) {
            if (result.targetNode !== null) assert.ok(this.isSkillTargetActive(units.get(result.targetNode)));
            return { projectile, wave };
        },
        async spawnRocketBullet(_source, result, geometry) {
            shots.push({ target: result.targetNode, ...geometry });
            order.push('shot');
        },
    });
    return { host, first, second, units, shots, order, config,
        source: { skillId: 1001, skillLevel: level, casterNode: caster }, result: { targetNode: first.node } };
}

test('火箭各等级在目标死亡、注销或节点复用后转移剩余波次，未失效时不重复索敌', async () => {
    for (let level = 1; level <= 5; level++) {
        for (const situation of ['dead', 'recycle', 'reuse']) {
            /** 每个异步场景独立执行本级全部真实配置波次。 */
            const world = createHost(level);
            const spawn = world.host.spawnRocketBullet;
            world.host.spawnRocketBullet = async function(...args) {
                await spawn.apply(this, args);
                if (world.shots.length !== 1) return;
                if (situation === 'dead') world.first.stats.currentHp = 0;
                if (situation === 'recycle') world.units.delete(world.first.node);
                if (situation === 'reuse') world.units.set(world.first.node, { ...world.first, unitId: 3 });
            };
            await world.host.castWeaponSkill(world.source, world.result);
            assert.equal(world.shots.length, world.config.projectileCount * world.config.waveCountByLevel[0]);
            assert.equal(world.shots[0].target, world.first.node);
            assert.ok(world.shots.slice(1).every(shot => shot.target === world.second.node));
            assert.equal(world.host.searches, 1);
        }
    }
});

test('资源等待期间失效的目标重新索敌，同波多发之间失效也继续发射', async () => {
    /** 模拟资源等待后死亡，同时验证同一波内不丢失发射数量。 */
    const world = createHost();
    world.host.configProjectileCount = 2;
    world.host.ensureProjectilePoolRegistered = async () => { world.first.stats.currentHp = 0; };
    await world.host.castWeaponSkill(world.source, world.result);
    assert.equal(world.shots.length, world.config.waveCountByLevel[0] * 2);
    assert.ok(world.shots.every(shot => shot.target === world.second.node));
    assert.equal(world.host.searches, 1);
    /** 第一波的第一发出池后失效，第二发必须立刻更换目标。 */
    const sameWave = createHost();
    sameWave.host.configProjectileCount = 2;
    const spawn = sameWave.host.spawnRocketBullet;
    sameWave.host.spawnRocketBullet = async function(...args) {
        await spawn.apply(this, args);
        if (sameWave.shots.length === 1) sameWave.first.stats.isDead = true;
    };
    await sameWave.host.castWeaponSkill(sameWave.source, sameWave.result);
    assert.equal(sameWave.shots[1].wave, 0);
    assert.equal(sameWave.shots[1].target, sameWave.second.node);
    assert.equal(sameWave.shots.length, sameWave.config.waveCountByLevel[0] * 2);
});

test('暂无目标时完成空场轰炸，后续波次出现敌人时立即恢复锁定', async () => {
    /** 前两波为空场，第二次波次等待后刷出可用敌人。 */
    const world = createHost();
    world.first.stats.currentHp = 0;
    world.second.stats.currentHp = 0;
    let waits = 0;
    world.host.waitForSeconds = async () => { if (++waits === 2) world.second.stats.currentHp = 100; return true; };
    await world.host.castWeaponSkill(world.source, { targetNode: null });
    assert.equal(world.shots.length, world.config.waveCountByLevel[0]);
    assert.ok(world.shots.slice(0, 2).every(shot => shot.target === null));
    assert.ok(world.shots.slice(2).every(shot => shot.target === world.second.node));
});

test('全部波次发射完成后才进入冷却，等待被取消时停止剩余波次', async () => {
    /** 执行正式自动循环，让冷却边界终止下一轮。 */
    const world = createHost(5);
    world.host.isAutoCastLoopActive = () => true;
    world.host.waitForGameRunning = async () => true;
    world.host.cast = source => world.host.castWeaponSkill(source, world.result);
    world.host.buildCooldownDuration = () => world.config.cooldown[0];
    world.host.waitForDynamicCooldown = async (_source, duration) => {
        assert.equal(world.shots.length, world.config.waveCountByLevel[0]);
        assert.equal(duration, world.config.cooldown[0]);
        world.order.push('cooldown');
        return false;
    };
    await world.host.runAutoCastLoop(world.source, 1);
    assert.equal(world.order.at(-1), 'cooldown');
    /** 战斗结束取消波次等待，不强行补射。 */
    const cancelled = createHost();
    cancelled.host.waitForSeconds = async () => false;
    await cancelled.host.castWeaponSkill(cancelled.source, cancelled.result);
    assert.equal(cancelled.shots.length, 1);
});

test('火箭生成时设置专属转向速度，导弹按角速度约束转弯且出池恢复默认值', async () => {
    /** 读取火箭专属角速度，并执行真实弹丸生成方法核对传参。 */
    const source = fs.readFileSync(file, 'utf8');
    const speed = Number(source.match(/const ROCKET_PROJECTILE_TURN_SPEED = (\d+)/)[1]);
    assert.ok(speed > 720 && speed <= 1080);
    /** 为转向数学提供必要向量接口。 */
    class Vec3 {
        constructor(x = 0, y = 0) { this.set(x, y); }
        set(x, y) { if (typeof x === 'object') { this.x = x.x; this.y = x.y; } else { this.x = x; this.y = y; } return this; }
        lengthSqr() { return this.x * this.x + this.y * this.y; }
        normalize() { const length = Math.hypot(this.x, this.y); this.x /= length; this.y /= length; return this; }
        static subtract(out, left, right) { return out.set(left.x - right.x, left.y - right.y); }
    }
    /** 默认速度和专属速度在同一转向角、同一帧长下比较。 */
    const Missile = extractClass('assets/script/game/weapon/bullet/missileBullet.ts', ['_turnTowardsTarget', 'addListener'],
        { Vec3, DEGREE_TO_RADIAN: Math.PI / 180, RADIAN_TO_DEGREE: 180 / Math.PI }, true);
    for (const turnSpeed of [720, speed]) {
        const bullet = Object.assign(new Missile(), { turnSpeed, _worldPosition: new Vec3(), _targetDirection: new Vec3(),
            _direction: new Vec3(1, 0), targetWorldPosition: new Vec3(0, 100), node: { getWorldPosition: out => out.set(0, 0) } });
        bullet._turnTowardsTarget(1 / 60);
        assert.ok(Math.abs(bullet.node.angle - turnSpeed / 60) < 1e-8);
    }
    /** 复用弹丸时执行正式初始化，其他技能恢复720度默认值。 */
    const pooled = Object.assign(new Missile(), { turnSpeed: speed, targetWorldPosition: new Vec3(), isInit: true,
        views: { img: { active: true } }, node: { setScale() {} }, _syncBulletAnimationPauseState() {} });
    pooled.addListener();
    assert.equal(pooled.turnSpeed, 720);
    /** 执行真实火箭生成入口，确认专属速度实际写入弹丸。 */
    const bullet = { setTargetData() {}, initBullet() {} };
    const node = { setWorldPosition() {}, angle: 0 };
    const app = { objectPoolManager: { spawnAndInit: async () => node }, combatData: { worldRoot: { bulletRoot: {} } } };
    const Rocket = extractClass(file, ['spawnRocketBullet'], { app, ROCKET_PROJECTILE_TURN_SPEED: speed,
        ROCKET_PROJECTILE_HIT_RADIUS: 20 }, true);
    const rocket = Object.assign(new Rocket(), { configSearchRange: 700, configExplosionRadiusByLevel: [25],
        buildProjectilePoolKey: () => 'bullet', buildHitEffectPoolKey: () => 'hit', getBulletScript: () => bullet,
        buildSpawnRotationDirection: direction => direction, readDamageRangeScale: () => 1,
        readLevelNumberConfigValue: values => values[0], buildProjectileFlySpeed: () => 900, buildSpawnRadius: () => 150,
        buildProjectileVisualScale: () => 1, buildExplosionEffectScale: () => 1 });
    await rocket.spawnRocketBullet({ skillId: 1001, skillLevel: 1, casterNode: {} }, { targetNode: null },
        { direction: new Vec3(1, 0), spawnWorldPosition: new Vec3(), landingWorldPosition: new Vec3() }, [], {});
    assert.equal(bullet.turnSpeed, speed);
});
