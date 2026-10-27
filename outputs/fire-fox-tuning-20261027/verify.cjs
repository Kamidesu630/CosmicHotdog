'use strict';
/** 文件读取与独立断言 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
/** 正式方法提取器，只隔离引擎及空间查询边界 */
const { extractClass } = require('../../scripts/phase0TestHelpers.cjs');
/** 完整正式穿透弹加载器 */
const { createBullet, Vec3 } = require('./bullet-fixture.cjs');
/** 本次数值检查结果 */
const summary = { fire: [], bounce: [], checks: 0, enginePlaytest: false };
/** 当前配置，允许UTF-8带编码标记 */
const config = name => JSON.parse(fs.readFileSync(`assets/res/gameConfig/${name}.json`, 'utf8').replace(/^\uFEFF/, ''));
/** 近似数值检查 */
function near(actual, expected, message) {
    assert.ok(Math.abs(actual - expected) < 1e-7, `${message}: ${actual} / ${expected}`);
    summary.checks++;
}

/** 运行正式火圈创建、伤害查询与到期逻辑 */
function simulateFire(row, step, circles = 1, health = 100000, speed = 0) {
    /** 实际命中次数 */
    let hits = 0;
    /** 当前模拟时间 */
    let time = 0;
    /** 首次击杀时间 */
    let killedAt = null;
    /** 存续期内累计伤害 */
    let damage = 0;
    /** 只替换空间查询与效果应用的引擎边界 */
    const app = { combatData: {
        unitRegistrySystem: { findTargetsInRangeByWorldPosition: (_position, _camp, radius) => time * speed <= radius ? [{ node: {} }] : [] },
        battleEffectSystem: { applyEffectList: () => {
            hits++;
            damage += 34 * row.dotDamageByLevel[0] / 100;
            if (damage >= health && killedAt === null) killedAt = time;
        } },
    } };
    /** 创建和推进函数均来自当前火弓组件 */
    const Fire = extractClass('assets/script/game/battle/systems/battleSkillSystem/skill/fireBow.ts',
        ['createDotAreaAtWorldPosition', 'updateDotAreaRuntime', 'applyDotAreaDamage'], { Vec3, app }, true);
    /** 火圈运行实例，仅隔离资源表现 */
    const fire = new Fire();
    fire._dotAreaRuntimeList = [];
    fire.spawnDotAreaVisual = () => {};
    fire.buildDotAreaPoolKey = () => 'test-fire';
    fire.recycleDotArea = () => {};
    for (let circle = 0; circle < circles; circle++) {
        fire.createDotAreaAtWorldPosition({ campId: 1, skillId: 1007 }, [{}], {}, row.dotRadius, row.dotDuration[0], row.dotTickInterval, 1, new Vec3());
    }
    while (fire._dotAreaRuntimeList.length > 0) {
        time += step;
        fire.updateDotAreaRuntime(step);
        assert.ok(time < 10, '火圈按时回收');
    }
    return { hits, damage, killedAt };
}

/** 各等级在不同帧长下保持相同跳数，不漏算末帧或追加到期伤害 */
for (const row of Object.values(config('fireBow'))) {
    for (const step of [1 / 60, 1 / 20, 0.2, 0.5, 3]) {
        /** 当前帧长下的实际火圈结果 */
        const result = simulateFire(row, step);
        near(result.hits, row.level <= 3 ? 8 : 10, `等级${row.level}、步长${step}的有效跳数`);
        near(result.damage, 34 * row.dotDamageByLevel[0] / 100 * (row.level <= 3 ? 8 : 10), '单圈完整伤害');
    }
    /** 满级三圈同时覆盖的条件伤害，用于检查多箭叠圈上限 */
    const overlap = simulateFire(row, 1 / 60, row.waveCountByLevel[0]);
    summary.fire.push({ level: row.level, radius: row.dotRadius, duration: row.dotDuration[0],
        singleCircle: simulateFire(row, 1 / 60).damage, allCircles: overlap.damage });
}
/** 1级火圈独立击杀基础蜘蛛的静止与移动场景 */
for (const speed of [0, 85]) {
    /** 对55血基础蜘蛛的有效击杀时间 */
    const result = simulateFire(config('fireBow')[10071], 1 / 60, 1, 55, speed);
    assert.ok(result.killedAt !== null && result.killedAt < 0.85, '单圈可以击杀基础蜘蛛，无需依赖直击'); summary.checks++;
}

/** 不同屏幕比例、方向和反弹次数下按碰边结束，完全忽略飞行距离 */
for (const count of [0, 1, 3]) for (const width of [600, 1200]) {
    for (const direction of [new Vec3(1, 0), new Vec3(0, 1), new Vec3(1, 1), new Vec3(-1, 0.37)]) {
        /** 完整正式弹丸组件 */
        const state = createBullet(direction, true, count, width);
        state.bullet.flyDistance = 1;
        state.bullet.update(100);
        near(state.bullet._bounceCount, count, '反弹次数精确用尽，墙角只计一次');
        assert.equal(state.bullet._isWaitingFinishCheck, true); summary.checks++;
        /** 最后一次碰边位置 */
        const end = state.position.clone();
        state.bullet.update(100);
        near(Vec3.distance(end, state.position), 0, '次数耗尽后等待命中结算，不再飞行');
        state.bullet.processFrameTask(100);
        assert.equal(state.bullet._isEnding, true); summary.checks++;
        near(state.hits(), 1, '保留每个目标整次施放只受击一次');
        /** 整条折线路程，宽屏会自然变长，证明不再受2000总距离限制 */
        const traveled = state.segments.reduce((sum, [start, finish]) => sum + Vec3.distance(start, finish), 0);
        if (direction.x === 1 && direction.y === 0) {
            near(traveled, (width / 2 - 10) * (1 + count * 2), '路程由屏幕和反弹次数决定');
            summary.bounce.push({ count, width, traveled });
        }
        state.bullet.addListener();
        near(state.bullet.maxBounceCount, 0, '对象池复用重置反弹配置');
        near(state.bullet._bounceCount, 0, '对象池复用重置反弹进度');
    }
}
/** 提速与普通穿透弹回归 */
const fast = createBullet(new Vec3(1, 0));
fast.bullet.update(0.1);
near(fast.position.x, 75, '弹速750实际生效');
const normal = createBullet(new Vec3(1, 0), false);
normal.bullet.update(100);
near(normal.position.x, 2000, '普通贯穿弹继续按自身距离结束');
/** 分帧反弹与大步长结果一致 */
const stepped = createBullet(new Vec3(1, 0));
for (let frame = 0; frame < 200 && !stepped.bullet._isWaitingFinishCheck; frame++) stepped.bullet.update(1 / 60);
near(stepped.bullet._bounceCount, 3, '常规帧率反弹次数一致');
near(stepped.position.x, -290, '常规帧率在第四次碰边结束');
/** 正式技能发射方法接通配置，旧飞行距离可为零 */
const Pierce = extractClass('assets/script/game/battle/systems/battleSkillSystem/skill/pierceProjectile.ts', ['buildProjectileFlySpeed'], {}, true);
const pierce = new Pierce();
Object.assign(pierce, { configFlyDistance: 0, configBounceCount: config('foxRush')[1].bounceCount,
    configProjectileFlySpeed: config('foxRush')[1].projectileFlySpeed, configHitWidth: 100, shouldBounceAtVisibleBounds: () => true });
near(pierce.buildProjectileFlySpeed(), 750, '反射模式不再要求飞行距离');
for (const count of [-1, 0.5, NaN]) {
    pierce.configBounceCount = count;
    assert.throws(() => pierce.buildProjectileFlySpeed(), /反弹次数/); summary.checks++;
}
fs.writeFileSync('outputs/fire-fox-tuning-20261027/verification.json', JSON.stringify(summary, null, 2), 'utf8');
console.log(JSON.stringify(summary));
