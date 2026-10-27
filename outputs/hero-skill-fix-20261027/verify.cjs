'use strict';
/** 正式数值与技能加载环境，隔离资源表现边界 */
const { fs, path, root, scenario, skill, table, Vec3, assert } = require('../player-skill-audit-20261027/runtime.cjs');
/** 项目锁定的编译器 */
const ts = require('typescript');
/** 本次通过的回归断言数 */
let checks = 0;
/** 带上下文的数值近似断言 */
function near(actual, expected, message) {
    assert.ok(Math.abs(actual - expected) < 1e-8, `${message}: ${actual} / ${expected}`);
    checks++;
}

/** 执行真实金钟罩与伤害结算，覆盖过量伤害、空放和护盾替换 */
async function verifyShield() {
    /** 当前英雄与实际技能 */
    const battle = scenario(2);
    /** 金钟罩实例 */
    const instance = skill(battle, 105, table('goldenShield')[1]);
    /** 当前受击列表 */
    let targets = [];
    battle.hero.refreshDamageShieldUi = () => {};
    battle.hero.node.getComponent = () => ({ heroStatsScript: battle.hero });
    battle.app.combatData.unitRegistrySystem.findTargetsInRangeByWorldPosition = () => targets;
    instance.host.ensureEffectPoolRegistered = async () => {};
    instance.host.playExplosionEffect = () => {};
    instance.host.playInvincibleEffect = () => {};
    /** 保留真实属性与承伤公式的测试目标 */
    function target(health, locked = false) {
        /** 目标属性 */
        const stats = new battle.BattleAttributeStats();
        /** 单位节点 */
        const node = { name: '金钟罩回归目标', worldPosition: new Vec3(), isValid: true };
        stats.node = node;
        stats._baseMaxHealth = health;
        stats._currentHealth = health;
        stats.onCurrentHealthChanged = () => {};
        stats.onCurrentHealthZero = () => {};
        if (locked) stats.takeDamage = damage => damage;
        /** 注册的受击单位 */
        const unit = { node, stats, unitId: battle.units.size + 1, campId: 2 };
        battle.units.set(node, unit);
        return unit;
    }
    targets = [target(1)];
    await instance.host.cast(instance.source, { centerNode: battle.hero.node });
    near(battle.hero.damageShieldRemainValue, 0.5, '1血目标只转化0.5护盾');
    targets = [];
    await instance.host.cast(instance.source, { centerNode: battle.hero.node });
    near(battle.hero.damageShieldRemainValue, 0.5, '空放保留旧盾');
    targets = [target(1000)];
    await instance.host.cast(instance.source, { centerNode: battle.hero.node });
    near(battle.hero.damageShieldRemainValue, 20, '正常伤害生成较高护盾');
    targets = [target(1)];
    await instance.host.cast(instance.source, { centerNode: battle.hero.node });
    near(battle.hero.damageShieldRemainValue, 20, '低收益施放不削减旧盾');
    battle.hero.applyDamageShield(0, -1);
    targets = [target(1000, true)];
    await instance.host.cast(instance.source, { centerNode: battle.hero.node });
    near(battle.hero.damageShieldRemainValue, 0, '锁血未实际扣血不转盾');
    targets = [target(100), target(1)];
    targets[0].stats._baseArmor = 100;
    await instance.host.cast(instance.source, { centerNode: battle.hero.node });
    near(battle.hero.damageShieldRemainValue, 10.5, '多目标按护甲后的实际生命损失转盾');
}

/** 弹道与命中检测的引擎边界，执行完整正式穿透弹组件 */
function createBullet(direction, bounce = true) {
    /** 已结算的线段 */
    const segments = [];
    /** 同一敌人的命中次数 */
    let hits = 0;
    /** 仅隔离图形与调度基类 */
    class BulletBase {
        constructor() { this.views = { img: { active: false } }; this._isPaused = false; this.projectileVisualScale = 1; }
        registerProjectileFrameTask() {}
        unregisterProjectileFrameTask() {}
        _syncBulletAnimationPauseState() {}
        applyDamageToRuntime() { hits++; }
    }
    /** 战斗相机及其世界坐标 */
    const camera = { orthoHeight: 300, node: { getWorldPosition: out => out.set(0, 0, 0) } };
    /** 相机与命中查询的明确边界 */
    const app = { combatData: { heroData: { node: { getChildByName: () => ({ getComponent: () => camera }) } },
        unitRegistrySystem: { findTargetsInBulletSegment(start, end) {
            segments.push([start.clone(), end.clone()]);
            return [{ unitId: 1 }];
        } } }, objectPoolManager: { recycle() {} } };
    /** 最小引擎接口，不替换弹道与命中去重代码 */
    const cc = { Vec3, Camera: class {}, view: { getVisibleSize: () => ({ width: 600, height: 600 }) },
        _decorator: { ccclass: () => Type => Type } };
    /** 正式组件的完整转译结果 */
    const compiled = ts.transpileModule(fs.readFileSync(path.join(root, 'assets/script/game/weapon/bullet/piercingBullet.ts'), 'utf8'),
        { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, experimentalDecorators: true } }).outputText;
    /** 当前组件导出 */
    const exports = {};
    new Function('require', 'exports', compiled)(name => {
        if (name === 'cc') return cc;
        if (name === '../../../app') return { default: app };
        if (name === '../base/bulletBase') return { bulletBase: BulletBase };
        throw new Error(`未声明的测试依赖：${name}`);
    }, exports);
    /** 待验证的正式穿透弹 */
    const bullet = new exports.PiercingBullet();
    bullet.views.img = { active: false, scale: new Vec3(1, 1, 1), setScale() {} };
    /** 节点世界坐标 */
    const position = new Vec3();
    bullet.node = { getWorldPosition: out => out.set(position), setWorldPosition: value => position.set(value), setScale() {}, getComponent: () => null };
    bullet.flyDistance = 2000;
    bullet.flySpeed = 250;
    bullet.hitRadius = 10;
    bullet.bounceAtVisibleBounds = bounce;
    bullet.flipVisualOnBounce = true;
    bullet.playEndHitEffect = false;
    bullet.playHitEffectOnTarget = false;
    bullet.initBullet(direction, 1);
    return { bullet, position, segments, hits: () => hits, camera };
}

/** 横向、纵向、墙角、大步长、分帧命中、对象池重用及普通弹道回归 */
function verifyReflection() {
    for (const direction of [new Vec3(1, 0), new Vec3(-1, 0), new Vec3(0, 1), new Vec3(0, -1), new Vec3(1, 1), new Vec3(1, 0.37), new Vec3(-1, -0.37)]) {
        /** 一帧内跨越多个反射点的弹丸 */
        const state = createBullet(direction);
        state.bullet.update(20);
        state.bullet.processFrameTask(20);
        near(state.bullet._travelDistance, 0, '结束后回收并重置路程');
        assert.ok(state.segments.length >= 3, '大步长完整保留反射分段'); checks++;
        /** 实际轨迹总长度 */
        const distance = state.segments.reduce((sum, [start, end]) => sum + Vec3.distance(start, end), 0);
        near(distance, 2000, '总路程固定2000');
        for (const [start, end] of state.segments) {
            assert.ok(Math.abs(start.x) <= 290 + 1e-8 && Math.abs(start.y) <= 290 + 1e-8
                && Math.abs(end.x) <= 290 + 1e-8 && Math.abs(end.y) <= 290 + 1e-8, '碰撞圆始终在屏幕内');
        }
        checks++;
        near(state.hits(), 1, '反射后保持同一目标单次命中');
        for (const [start, end] of state.segments) {
            near(Math.abs((end.x - start.x) * direction.y), Math.abs((end.y - start.y) * direction.x), '反射保持入射角，线段不跨越转折点');
        }
        state.bullet.addListener();
        assert.equal(state.bullet.bounceAtVisibleBounds, false); checks++;
        assert.equal(state.bullet._bounceCamera, null); checks++;
    }
    /** 跨帧时只在实际转折处拆分，避免漏扫折线 */
    const stepped = createBullet(new Vec3(1, 0));
    for (let frame = 0; frame < 480; frame++) {
        stepped.bullet.update(1 / 60);
        if (frame % 7 === 0) stepped.bullet.processFrameTask(7 / 60);
    }
    stepped.bullet.processFrameTask(0);
    near(stepped.position.x, -260, '60帧推进与大步长终点一致');
    /** 关闭反射的普通贯穿弹 */
    const normal = createBullet(new Vec3(1, 0), false);
    normal.bullet.update(20);
    near(normal.position.x, 2000, '普通贯穿弹不受屏幕边缘影响');
    near(normal.bullet._travelDistance, 2000, '到达总路程后停止');
}

/** 用真实配置执行狐爷发射，确认反射开关、路程和取消区域均已接通 */
async function verifyFoxAndKilling() {
    /** 当前角色与技能配置 */
    const battle = scenario(2);
    /** 狐爷技能 */
    const fox = skill(battle, 107, table('foxRush')[1]);
    /** 出池弹丸配置记录 */
    const bullet = { initBullet() {}, setTargetData() {} };
    /** 出池表现节点 */
    const node = { active: false, setWorldPosition() {}, setScale() {} };
    battle.app.objectPoolManager = { spawnAndInit: async () => node, getCachedScript: () => bullet };
    battle.app.combatData.worldRoot = { bulletRoot: {} };
    battle.app.audioMgr.playHero2Skill2Clip = () => {};
    fox.host.ensureProjectilePoolRegistered = async () => {};
    fox.host.buildProjectileAnimationEventEffectConfig = () => null;
    await fox.host.cast(fox.source, { castDirection: new Vec3(1, 0), targetWorldPosition: new Vec3(1, 0) });
    near(bullet.flyDistance, 2000, '正式狐爷施放设置总路程');
    assert.equal(bullet.bounceAtVisibleBounds, true); checks++;
    assert.equal(typeof fox.host.applyZoneBuff, 'undefined'); checks++;
    /** 杀戮加速真实效果列表 */
    const killing = skill(battle, 103, table('killingSpree')[1]);
    /** 本次被动产生的增益 */
    const effects = killing.host.buildBuffEffectList();
    assert.deepEqual(effects.map(effect => effect.effectKey), ['addSkillCooldownPct']); checks++;
    near(effects[0].value, 300, '主动冷却加速保持300%');
    near(effects[0].duration, 2, '持续时间保持2秒');
    /** 应用增益前移速 */
    const speed = battle.hero.speed;
    battle.apply(effects, 'skill', 103);
    near(battle.hero.speed, speed, '杀戮加速不再改变移速');
    near(battle.hero.skillCooldownPercent, 300, '杀戮加速仍实际增加主动冷却速度');
}

(async () => {
    await verifyShield();
    verifyReflection();
    await verifyFoxAndKilling();
    console.log(JSON.stringify({ checksPassed: checks, enginePlaytest: false }));
})().catch(error => { console.error(error); process.exitCode = 1; });
