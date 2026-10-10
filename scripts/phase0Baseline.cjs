'use strict';
/** 原型模块与实际旧源码计算方法。 */
const { root, load, readConfig, createLegacyStats, legacyConfig, legacyPreparedDamage, legacyDamageEvent } = require('./phase0TestHelpers.cjs');
/** 来源文件与配置读取。 */
const fs = require('node:fs');
/** 路径拼接。 */
const path = require('node:path');
/** 冻结现有源码摘要。 */
const crypto = require('node:crypto');
/** 迁移策略表。 */
const { PHASE0_SKILL_MIGRATIONS } = require('./phase0TestHelpers.cjs');
/** 新伤害契约。 */
const { createCastContext, createHitContext } = load('scripts/fixtures/phase0DamageContracts.ts');
/** 新独立计算入口。 */
const { calculatePhase0Damage } = load('scripts/fixtures/phase0DamageCalculator.ts');

/** 可重复的各技能旧值及Phase0独立预期，不写线上配置。 */
function collectBaseline() {
    /** 受控测试场景，不表示项目真实英雄数值。 */
    const scenarios = [
        { name: '无Buff', skillPercent: 0, attackPercent: 0, critRate: 0 },
        { name: '攻击相对增加30%', skillPercent: 0, attackPercent: 30, critRate: 0 },
        { name: '技能增伤20%', skillPercent: 20, attackPercent: 0, critRate: 0 },
        { name: '必暴击且额外暴伤100%', skillPercent: 0, attackPercent: 0, critRate: 100 },
    ];
    /** 各技能所有伤害等级的对照记录。 */
    const samples = [];
    /** 完整配置快照。 */
    const configRows = {};
    /** 26个注册信息。 */
    const registrations = readConfig('skillData');
    for (const migration of PHASE0_SKILL_MIGRATIONS) {
        /** 原技能JSON配置，不作转换写回。 */
        const row = readConfig(migration.table)[migration.skillId];
        configRows[migration.skillId] = row;
        if (migration.attackCoefficient === null) continue;
        for (let level = 1; level <= row.damage.length; level++) {
            for (const scenario of scenarios) {
                for (const dot of migration.script === 'fireBow' ? [false, true] : [false]) {
                    /** 原始基础伤害，DOT与直击各自读取。 */
                    const values = dot ? row.dotDamageByLevel : row.damage;
                    /** 当前等级基础伤害。 */
                    const baseDamage = values[Math.min(level - 1, values.length - 1)];
                    /** 正式计算方法的受控输入。 */
                    const stats = createLegacyStats({ _skillDamageAddPercent: scenario.skillPercent, attackPercent: scenario.attackPercent, _baseCritRate: scenario.critRate });
                    /** 实际技能预计算效果。 */
                    const prepared = legacyPreparedDamage(migration, row, stats, dot, level);
                    /** 当前旧命中阶段与目标受击。 */
                    const legacy = legacyDamageEvent(legacyConfig(row, true), stats, prepared);
                    /** 特殊转伤固定输入，值与旧方法宿主一致。 */
                    const specialDamage = migration.script === 'iceArmor' ? 100 * 0.3 + 200 * 0.15
                        : migration.script === 'boomerang' ? 150 * 0.3 : migration.script === 'orbitalCannon' ? 100 * 0.1 : 0;
                    /** 新的独立施法快照，尚未接入战斗。 */
                    const cast = createCastContext({ castId: samples.length + 1, skillId: migration.skillId, skillLevel: level, configVersion: 'phase0-fixture',
                        attackerStatsVersion: 0, snapshotPolicy: 'onCast', attack: 30 * (1 + scenario.attackPercent / 100),
                        critRatePct: migration.inherit.includes('critRate') ? scenario.critRate : 0, critBonusPct: 100,
                        baseSkillDamage: baseDamage, attackCoefficient: migration.attackCoefficient, specialDamage, specialInputs: {},
                        skillMultiplier: 1, weaponDamageMultiplier: 1, skillDamageMultiplier: 1 + scenario.skillPercent / 100,
                        casterConditionalMultiplier: 1, allowCrit: migration.inherit.includes('critRate'), payload: {} });
                    /** 实时无护甲无护盾目标。 */
                    const hit = createHitContext({ cast, hitId: 0, targetId: 'baseline-target', targetArmor: 0, targetDamageTakenMultiplier: 1,
                        targetHp: 10000, targetShield: 0, minimumHp: 0, invincible: false, hasBlocker: false, targetStates: [] });
                    /** 独立原型结果。 */
                    const v2 = calculatePhase0Damage(hit, { jumpIndex: 0, damageDecay: 0, stunnedBaseBonusPct: 0 }, 0.5);
                    samples.push({ skillId: migration.skillId, level, kind: dot ? 'dot' : 'direct', scenario: scenario.name,
                        baseDamage, legacyPrepared: prepared, legacyDamage: legacy.returned, legacyActualHpLost: legacy.actualHpLost,
                        legacyGBuilds: stats.calls, legacyAttackAdds: stats.attackAdds, legacyTargetSettlements: legacy.settlements,
                        phase0Damage: v2.preArmorDamage, phase0AttackAdds: v2.attackApplications, phase0SkillBonusBuilds: v2.skillBonusApplications });
                }
            }
        }
    }
    /** 当前源码基线，包含继承父类与效果/目标结算入口。 */
    const sources = new Set(PHASE0_SKILL_MIGRATIONS.map(row => `assets/script/game/battle/systems/battleSkillSystem/skill/${row.script}.ts`));
    for (const file of ['assets/script/game/entity/common/battleAttributeStats.ts', 'assets/script/game/entity/hero/heroStats.ts',
        'assets/script/game/battle/systems/battleEffectSystem/battleEffect.ts', 'assets/script/game/weapon/base/bulletBase.ts',
        'assets/script/cfg/skillRuntimeData.ts', 'assets/script/game/battle/systems/battleSkillSystem/skill/baseSkillConfig.ts']) sources.add(file);
    /** 精确文件摘要，后续阶段切换时需明确更新该基线。 */
    const sourceHashes = {};
    /** 角色属性进入 Phase 1，Phase 0 继续校验迁移前原文；技能源码仍校验当前版本。 */
    const originalAttributeSources = require('./fixtures/phase0OriginalAttributeSources.json');
    for (const file of [...sources].sort()) sourceHashes[file] = crypto.createHash('sha256')
        .update(Object.hasOwn(originalAttributeSources, file) ? originalAttributeSources[file] : fs.readFileSync(path.resolve(root, file))).digest('hex');
    return { version: 'phase0-2026-10-09', registrations, configRows, sourceHashes, samples };
}

module.exports = { collectBaseline };
