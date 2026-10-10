'use strict';
/** 行为断言。 */
const assert = require('node:assert/strict');
/** 命名验收用例。 */
const { test } = require('node:test');
/** 正式源码提取与独立模块读取。 */
const { load, readConfig, extractClass, createLegacyStats, legacyConfig, legacyPreparedDamage, legacyHitDamage } = require('./phase0TestHelpers.cjs');
/** 不可变上下文工厂。 */
const { createCastContext, createHitContext } = load('scripts/fixtures/phase0DamageContracts.ts');
/** 独立伤害原型。 */
const { calculatePhase0Damage, calculateLegacyShieldConversion, advancePhase0Cooldown, Phase0DamageBatch } = load('scripts/fixtures/phase0DamageCalculator.ts');
/** 全26技能迁移表。 */
const { PHASE0_SKILL_MIGRATIONS } = require('./phase0TestHelpers.cjs');
/** 三项兼容参数均显式提供。 */
const policy = { jumpIndex: 0, damageDecay: 0, stunnedBaseBonusPct: 0 };

/** 完整施法输入样例。 */
function cast(changes = {}) {
    return createCastContext({ castId: 1, skillId: 1001, skillLevel: 1, configVersion: 'phase0-fixture', attackerStatsVersion: 0,
        snapshotPolicy: 'onCast', attack: 30, critRatePct: 0, critBonusPct: 150, baseSkillDamage: 100,
        attackCoefficient: 1, specialDamage: 0, specialInputs: {}, skillMultiplier: 1,
        weaponDamageMultiplier: 1, skillDamageMultiplier: 1.2, casterConditionalMultiplier: 1,
        allowCrit: true, payload: { waveCount: 1, radius: 75, tickInterval: 0.2 }, ...changes });
}

/** 实时目标样例。 */
function hit(context, changes = {}) {
    return createHitContext({ cast: context, hitId: 1, targetId: 'enemy1', targetArmor: 0, targetDamageTakenMultiplier: 1,
        targetHp: 10000, targetShield: 0, minimumHp: 0, invincible: false, hasBlocker: false, targetStates: [], ...changes });
}

test('V2一次156，对照当前源码双G223.2；不得重复构建同一hitId', () => {
    /** 旧正式计算方法及完整配置。 */
    const stats = createLegacyStats();
    /** 全基础技能策略。 */
    const config = { affectedAttrIdList: [1], affectedEntryIdList: [] };
    assert.equal(stats.buildSkillFinalDamage(config, 100), 156);
    assert.ok(Math.abs(stats.buildSkillFinalDamage(config, 156) - 223.2) < 1e-10);
    /** 独立施法批次。 */
    const context = cast();
    /** 防重复批次。 */
    const batch = new Phase0DamageBatch(context);
    /** 新原型结果。 */
    const result = batch.resolve(hit(context), policy, 0.5);
    assert.equal(result.preArmorDamage, 156);
    assert.equal(result.attackApplications, 1);
    assert.equal(result.skillBonusApplications, 1);
    assert.throws(() => batch.resolve(hit(context), policy, 0.5), /已结算/);
    batch.finish();
    assert.throws(() => batch.resolve(hit(context, { hitId: 2 }), policy, 0.5), /已结束/);
});

test('攻击系数显式为0时不继承；冰甲特殊转伤只加一次', () => {
    assert.equal(calculatePhase0Damage(hit(cast({ attackCoefficient: 0 })), policy, 0.5).rawDamage, 100);
    /** 冰甲转伤样例。 */
    const context = cast({ baseSkillDamage: 50, attack: 20, specialDamage: 100 * 0.3 + 200 * 0.15, skillDamageMultiplier: 1,
        specialInputs: { armor: 100, maxHp: 200 } });
    assert.equal(calculatePhase0Damage(hit(context), policy, 0.5).preArmorDamage, 130);
    assert.throws(() => cast({ attackCoefficient: undefined }), /有限/);
});

test('武器/技能/施法者条件乘区显式分开', () => {
    assert.equal(calculatePhase0Damage(hit(cast({ attack: 200, baseSkillDamage: 50, skillDamageMultiplier: 1.3,
        weaponDamageMultiplier: 1.2 })), policy, 0.5).preArmorDamage, 390);
});

test('进攻快照深冻结，飞行中Buff到期只影响下一次施法', () => {
    /** 施法者实时输入。 */
    const source = { attack: 200, specialInputs: { speed: 150 }, payload: { radius: 75, waveCount: -1 } };
    /** 锁定快照。 */
    const first = cast(source);
    source.attack = 100;
    source.specialInputs.speed = 300;
    source.payload.radius = 150;
    assert.equal(first.attack, 200);
    assert.equal(first.specialInputs.speed, 150);
    assert.equal(first.payload.radius, 75);
    assert.equal(first.payload.waveCount, -1);
    assert.throws(() => { first.payload.radius = 200; }, TypeError);
    assert.equal(calculatePhase0Damage(hit(first), policy, 0.5).preArmorDamage, 360);
    assert.equal(calculatePhase0Damage(hit(cast({ ...source, castId: 2 })), policy, 0.5).preArmorDamage, 240);
});

test('DOT十跳共享进攻快照，每跳目标护甲和暴击独立', () => {
    /** 固定进攻属性，50%暴击率。 */
    const context = cast({ critRatePct: 50, skillDamageMultiplier: 1 });
    /** 独立命中批次。 */
    const batch = new Phase0DamageBatch(context);
    for (let index = 0; index < 10; index++) {
        /** 目标实时护甲及独立随机样本。 */
        const result = batch.resolve(hit(context, { hitId: index, targetArmor: index % 2 === 0 ? 0 : 100 }), policy, index % 2 === 0 ? 0.2 : 0.8);
        assert.equal(result.mitigatedDamage, index % 2 === 0 ? 325 : 65);
    }
    assert.equal(batch.finish().length, 10);
});

test('无限技能每波重采样，已生成弹继续使用旧波快照', () => {
    /** 第一波属性。 */
    const first = cast({ skillId: 10001, payload: { waveCount: -1 }, attack: 100 });
    /** 后续波属性。 */
    const second = cast({ castId: 2, skillId: 10001, attackerStatsVersion: 1, payload: { waveCount: -1 }, attack: 200 });
    assert.equal(calculatePhase0Damage(hit(first), policy, 0.5).preArmorDamage, 240);
    assert.equal(calculatePhase0Damage(hit(second), policy, 0.5).preArmorDamage, 360);
    assert.equal(first.attackerStatsVersion, 0);
});

test('实时无敌/死亡不消耗护盾；数值护盾先于冰甲', () => {
    /** 入伤200的快照。 */
    const context = cast({ baseSkillDamage: 200, attackCoefficient: 0, skillDamageMultiplier: 1 });
    /** 护甲后100，护盾30。 */
    const result = calculatePhase0Damage(hit(context, { targetArmor: 100, targetShield: 30 }), policy, 0.5);
    assert.equal(result.mitigatedDamage, 100);
    assert.equal(result.shieldAbsorbed, 30);
    assert.equal(result.actualHpLost, 70);
    assert.equal(calculatePhase0Damage(hit(context, { invincible: true, targetShield: 30 }), policy, 0.5).shieldAbsorbed, 0);
    assert.equal(calculatePhase0Damage(hit(context, { targetHp: 0 }), policy, 0.5).actualHpLost, 0);
    assert.equal(calculatePhase0Damage(hit(context, { targetArmor: 100, targetShield: 100, hasBlocker: true }), policy, 0.5).consumeBlocker, false);
    /** 先穿数值护盾，再消耗冰甲。 */
    const blocked = calculatePhase0Damage(hit(context, { targetArmor: 100, targetShield: 30, hasBlocker: true }), policy, 0.5);
    assert.equal(blocked.shieldAbsorbed, 30);
    assert.equal(blocked.actualHpLost, 0);
    assert.equal(blocked.consumeBlocker, true);
});

test('过量伤害与直玩保护分别记录，首轮金钟罩保持旧口径', () => {
    /** 不继承攻击的100伤害。 */
    const context = cast({ attackCoefficient: 0, skillDamageMultiplier: 1 });
    /** 只剩10点HP。 */
    const overkill = calculatePhase0Damage(hit(context, { targetHp: 10 }), policy, 0.5);
    assert.equal(overkill.actualHpLost, 10);
    assert.equal(overkill.overkillDamage, 90);
    assert.equal(calculateLegacyShieldConversion([overkill], 0.5), 50);
    /** 直玩保护。 */
    const protectedHit = calculatePhase0Damage(hit(context, { targetHp: 100, minimumHp: 50 }), policy, 0.5);
    assert.equal(protectedHit.actualHpLost, 50);
    assert.equal(protectedHit.protectedDamage, 50);
    assert.equal(protectedHit.overkillDamage, 0);
    assert.equal(protectedHit.legacyReturnedDamage, 100);
});

test('连锁闪电保留仅基础衰减，调用当前源码跳跃方法复核', () => {
    /** 当前连锁方法。 */
    const Chain = extractClass('assets/script/game/battle/systems/battleSkillSystem/skill/chainLightning.ts', ['buildJumpEffectList']);
    /** 方法宿主。 */
    const chain = new Chain();
    chain._jumpEffectList = [];
    for (let index = 0; index < 4; index++) {
        /** 正式源码衰减结果。 */
        const effect = chain.buildJumpEffectList([{ effectId: 0, name: 'damage', effectKey: 'damage', value: 100, duration: 0 }], 0.2, index)[0];
        /** 独立计算结果。 */
        const result = calculatePhase0Damage(hit(cast({ skillDamageMultiplier: 1 })), { ...policy, damageDecay: 0.2, jumpIndex: index }, 0.5);
        assert.ok(Math.abs(result.rawDamage - (effect.value + 30)) < 1e-10);
    }
});

test('眩晕只放大原始基础x；第12次后才加状态，直接执行旧计数方法', () => {
    assert.equal(calculatePhase0Damage(hit(cast({ skillDamageMultiplier: 1 }), { targetStates: ['stun'] }),
        { ...policy, stunnedBaseBonusPct: 50 }, 0.5).rawDamage, 180);
    /** 当前方法的状态事件记录。 */
    const events = [];
    /** 显式单位与状态替身。 */
    const app = { combatData: { unitRegistrySystem: { getUnitByNode: () => ({ unitId: 1 }) },
        battleEffectSystem: { applyControlEffect: () => events.push('stun') } } };
    /** 提取当前命中计数方法。 */
    const Rabbit = extractClass('assets/script/game/battle/systems/battleSkillSystem/skill/rabbitGun.ts', ['tryApplyAdvancedStun'], { app });
    /** 计数宿主。 */
    const rabbit = new Rabbit();
    Object.assign(rabbit, { _advancedHitCountMap: new Map(), configStunHitCount: 12, configStunDuration: 2 });
    for (let index = 0; index < 11; index++) rabbit.tryApplyAdvancedStun({}, {});
    assert.equal(events.length, 0);
    rabbit.tryApplyAdvancedStun({}, {});
    assert.equal(events.length, 1);
    assert.equal(rabbit._advancedHitCountMap.get(1), 0);
});

test('冷却动态变更保留已完成进度，不受施法快照锁定', () => {
    /** 先完成四分之一。 */
    const first = advancePhase0Cooldown(0, 1, 10, 100, 1, 0, 0);
    assert.equal(first.total, 4);
    assert.equal(first.progress, 0.25);
    /** Buff到期后总冷却变为9秒。 */
    const second = advancePhase0Cooldown(first.progress, 1, 10, 0, 1, 0, 0);
    assert.equal(second.total, 9);
    assert.ok(Math.abs(second.progress - (0.25 + 1 / 9)) < 1e-10);
    assert.equal(advancePhase0Cooldown(0, 0, 0, 0, 0, 0, 0.2).progress, 1);
    assert.throws(() => advancePhase0Cooldown(0, 1, 10, -100, 0, 0, 0), /非法/);
});

test('负护甲、非有限参数、可变上下文直接拒绝', () => {
    assert.throws(() => hit(cast(), { targetArmor: -100 }), /不能为负/);
    assert.throws(() => cast({ payload: { x: Infinity } }), /有限/);
    assert.throws(() => hit(cast(), { cast: {} }), /不可变/);
    assert.throws(() => calculatePhase0Damage(hit(cast()), policy, 1), /暴击样本/);
});

test('迁移表覆盖全部26技能，策略冻结，且原始配置未改', () => {
    /** 实际注册表。 */
    const registrations = readConfig('skillData');
    assert.equal(PHASE0_SKILL_MIGRATIONS.length, 26);
    assert.deepEqual(PHASE0_SKILL_MIGRATIONS.map(row => row.skillId).sort((a, b) => a - b), Object.keys(registrations).map(Number).sort((a, b) => a - b));
    for (const row of PHASE0_SKILL_MIGRATIONS) {
        assert.equal(row.snapshotPolicy, 'onCast');
        assert.equal(row.targetPolicy, 'onHit');
        assert.equal(row.spawnPolicy, 'inheritCast');
        assert.equal(row.table, registrations[row.skillId].table);
        assert.ok(Object.isFrozen(row.inherit));
    }
});

for (const migration of PHASE0_SKILL_MIGRATIONS) {
    test(`当前源码基线 ${migration.skillId} ${migration.script}：各等级、攻击30%、Q20%、暴击`, () => {
        /** 当前技能配置。 */
        const row = readConfig(migration.table)[migration.skillId];
        if (migration.attackCoefficient === null) {
            assert.equal(migration.legacyTargetSettlements, 0);
            return;
        }
        for (let level = 1; level <= row.damage.length; level++) {
            for (const options of [{ _skillDamageAddPercent: 0 }, { _skillDamageAddPercent: 0, attackPercent: 30 },
                { _skillDamageAddPercent: 20 }, { _skillDamageAddPercent: 0, _baseCritRate: 100 }]) {
                /** 使用正式计算方法的受控属性。 */
                const stats = createLegacyStats(options);
                /** 技能真实预计算结果。 */
                const prepared = legacyPreparedDamage(migration, row, stats, false, level);
                /** 真正命中入口返回伤害。 */
                const damage = legacyHitDamage(legacyConfig(row, true), stats, prepared);
                assert.ok(Number.isFinite(damage) && damage >= 0);
                assert.equal(stats.calls, migration.legacyGBuilds);
                assert.equal(stats.attackAdds, migration.legacyAttackAdds);
                if (migration.script === 'fireBow') {
                    /** 火圈单独使用自己的配置伤害。 */
                    const dotStats = createLegacyStats(options);
                    assert.ok(Number.isFinite(legacyHitDamage(legacyConfig(row, true), dotStats, legacyPreparedDamage(migration, row, dotStats, true, level))));
                    assert.equal(dotStats.calls, 2);
                }
            }
        }
    });
}
