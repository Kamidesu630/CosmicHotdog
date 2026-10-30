'use strict';
/** 数值验算入口、断言及正式技能方法提取工具。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readConfig, extractClass } = require('./phase0TestHelpers.cjs');
/** 普通武器同等级配置，明确排除进化行。 */
function row(table, level) {
    return Object.values(readConfig(table)).find(value => value.skillId < 10000 && value.level === level);
}
/** 符箓连续主弹的理论输出；分母包含波次等待，不包含弹丸飞行延迟。 */
function runeOutput(level, scatter = false) {
    /** 同等级符箓的完整配置和主弹波次数。 */
    const config = row('runeStrike', level);
    const waves = config.waveCountByLevel[0];
    return config.damage[0] * (waves * config.projectileCount + (scatter ? config.scatterCountByLevel[0] : 0))
        / (config.cooldown[0] + (waves - 1) * config.waveInterval);
}

test('符箓一级持续输出基准计入连续发射的波次等待', () => {
    /** 一级原始基准为85%攻击、三波、2.5秒冷却和两段0.1秒等待。 */
    assert.ok(Math.abs(runeOutput(1) - 255 / 2.7) < 1e-9);
});

test('五雷法实际逐跳方法在全部等级末目标保留20%，整链输出低于符箓主弹', () => {
    /** 执行正式逐跳方法，不另写伤害衰减实现。 */
    const Chain = extractClass('assets/script/game/battle/systems/battleSkillSystem/skill/chainLightning.ts', ['buildJumpEffectList']);
    const chain = Object.assign(new Chain(), { _jumpEffectList: [] });
    for (let level = 1; level <= 5; level++) {
        /** 一次完整连锁的基准效果与逐跳实际结果。 */
        const config = row('chainLightning', level);
        const effect = { effectKey: 'damage', value: config.damage[0] };
        const values = Array.from({ length: config.jumpCountByLevel[0] }, (_, index) =>
            chain.buildJumpEffectList([effect], config.damageDecayByLevel[0], index)[0].value);
        assert.ok(Math.abs(values.at(-1) / values[0] - 0.2) < 1e-8);
        for (let index = 1; index < values.length; index++) assert.ok(values[index] < values[index - 1]);
        /** 全链命中不同目标的总输出仍低于符箓主弹单目标全命中的基准。 */
        const output = values.reduce((sum, value) => sum + value, 0)
            / (config.cooldown[0] + (values.length - 1) * config.jumpInterval);
        assert.ok(output <= runeOutput(level), `五雷法${level}级：${output}`);
    }
    assert.ok(row('chainLightning', 2).damage[0] > row('chainLightning', 1).damage[0]);
});

test('飞镜计入全部弹丸往返命中，咒灵力计入全部爆炸，单目标预算低于符箓', () => {
    for (let level = 1; level <= 5; level++) {
        /** 飞镜按所有弹丸往返均命中同一目标的保守上界计算。 */
        const mirror = row('boomerang', level);
        const mirrorOutput = mirror.damage[0] * mirror.projectileCountByLevel[0] * 2 / mirror.cooldown[0];
        assert.ok(mirror.damage[0] < row('runeStrike', level).damage[0]);
        assert.ok(mirrorOutput < runeOutput(level));
        /** 咒灵力按三个爆炸完整重叠于同一目标计算。 */
        const rocket = row('rocketStorm', level);
        const rocketOutput = rocket.damage[0] * rocket.projectileCount * rocket.waveCountByLevel[0]
            / (rocket.cooldown[0] + (rocket.waveCountByLevel[0] - 1) * rocket.waveInterval);
        assert.ok(rocketOutput <= runeOutput(level) * 0.9);
    }
});

test('火弓执行正式火圈更新，满额驻留与三圈重叠时输出仍低于符箓主弹', () => {
    /** 使用正式火圈计时器，检查正常帧和长帧下都没有丢失伤害。 */
    const Fire = extractClass('assets/script/game/battle/systems/battleSkillSystem/skill/fireBow.ts', ['updateDotAreaRuntime']);
    for (let level = 1; level <= 5; level++) {
        /** 同级火弓的直接伤害与火圈参数。 */
        const config = row('fireBow', level);
        for (const delta of [1 / 60, 0.37]) {
            /** 火圈创建时先命中一次，后续各次由正式计时器推进。 */
            let ticks = 1;
            const fire = Object.assign(new Fire(), { _dotAreaRuntimeList: [{ remainingDuration: config.dotDuration[0],
                tickRemaining: config.dotTickInterval, tickInterval: config.dotTickInterval }],
            applyDotAreaDamage() { ticks++; }, recycleDotArea() {} });
            while (fire._dotAreaRuntimeList.length > 0) fire.updateDotAreaRuntime(delta);
            assert.equal(ticks, Math.round(config.dotDuration[0] / config.dotTickInterval));
            /** 所有箭命中且目标吃满所有火圈，作为持续驻留上界。 */
            const waves = config.waveCountByLevel[0];
            const output = (config.damage[0] + ticks * config.dotDamageByLevel[0]) * waves * config.projectileCount
                / (config.cooldown[0] + (waves - 1) * config.waveInterval);
            assert.ok(output <= runeOutput(level), `火弓${level}级：${output}`);
        }
    }
});

test('炎炎焰全弹重叠并维持点燃，单目标上界不超过符箓含散射预算的115%', () => {
    for (let level = 1; level <= 5; level++) {
        /** 同源点燃刷新而不叠加，按持续每秒跳伤计算上界。 */
        const config = row('shotgunPierce', level);
        const waves = config.projectileCountByLevel[0];
        const output = config.damage[0] * waves * config.projectileCountPerWave
            / (config.cooldown[0] + (waves - 1) * config.waveInterval)
            + config.burnDamageByLevel[0] / config.burnTickInterval;
        assert.ok(output <= runeOutput(level, true) * 1.15, `炎炎焰${level}级：${output}`);
    }
});
