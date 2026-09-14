import { _decorator, Node } from 'cc';
import app from '../../../../app';
import { AppEventType } from '../../../../appEventType';
import { EffectRuntime } from '../../../../cfg/effectRuntimeData';
import { BattleAttributeStats } from '../../../entity/common/battleAttributeStats';
import { HeroStats } from '../../../entity/hero/heroStats';

const { ccclass } = _decorator;

/** 效果执行来源上下文 */
export interface EffectApplyContext {
    sourceType: string;
    sourceId: number;
    casterNode: Node;
    damageValueOverride?: unknown;
    itemExperienceMultiplier?: number;
    /** 是否由生命回复道具拾取触发 */
    isHealItemPickup?: boolean;
    /** 对眩晕目标的额外伤害百分比 */
    damageBonusWhenTargetStunnedPct?: number;
}

@ccclass('BattleEffect')
export class BattleEffect {
    /** 获取目标英雄属性脚本 */
    private getHeroStats(targetNode: Node) {
        const unitRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (!unitRuntime) {
            throw new Error(`[BattleEffect] 目标节点未注册到单位系统: node=${targetNode.name}`);
        }
        if (!(unitRuntime.stats instanceof HeroStats)) {
            throw new Error(`[BattleEffect] 目标节点数值脚本不是 HeroStats: node=${targetNode.name}`);
        }
        return unitRuntime.stats as HeroStats;
    }

    /** 获取目标通用属性脚本 */
    private getAttributeStats(targetNode: Node) {
        const unitRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (!unitRuntime) {
            throw new Error(`[BattleEffect] 目标节点未注册到单位系统: node=${targetNode.name}`);
        }
        if (!(unitRuntime.stats instanceof BattleAttributeStats)) {
            throw new Error(`[BattleEffect] 目标节点数值脚本不支持属性效果: node=${targetNode.name}`);
        }
        return unitRuntime.stats as BattleAttributeStats;
    }

    //==================================全局通用类效果=================================================
    /** 执行加金币效果 */
    public applyAddGold(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        const finalGold = heroStats.calculateGoldGain(effectRuntime.value);
        app.combatData.addBattleGoldGain(finalGold);
        app.notification.emit(AppEventType.GAME_UPDATE_GOLD);
    }

    /** 执行加经验效果 */
    public applyAddExp(effectRuntime: EffectRuntime, targetNode: Node, context: EffectApplyContext) {
        const heroStats = this.getHeroStats(targetNode);
        const experienceMultiplier = context.itemExperienceMultiplier === undefined
            ? 1
            : context.itemExperienceMultiplier;
        heroStats.updateExperience(effectRuntime.value * experienceMultiplier);
    }

    /** 执行增加局外体力效果 */
    public applyAddPhysical(effectRuntime: EffectRuntime) {
        app.userModel.addPhysical(effectRuntime.value, '关卡获得');
    }

    /** 执行回血效果 */
    public applyAreaHeal(effectRuntime: EffectRuntime, targetNode: Node, context: EffectApplyContext) {
        if (context.isHealItemPickup) {
            this.getHeroStats(targetNode).healByHealItemPickup(effectRuntime.value);
            return;
        }
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.heal(effectRuntime.value);
    }

    /** 执行按最大生命百分比回血效果 */
    public applyHealPercent(effectRuntime: EffectRuntime, targetNode: Node, context: EffectApplyContext) {
        if (context.isHealItemPickup) {
            const heroStats = this.getHeroStats(targetNode);
            const healAmount = heroStats.maxHealth * effectRuntime.value / 100;
            heroStats.healByHealItemPickup(healAmount);
            return;
        }
        const attributeStats = this.getAttributeStats(targetNode);
        const healAmount = attributeStats.maxHealth * effectRuntime.value / 100;
        attributeStats.heal(healAmount);
    }

    /** 执行直接伤害效果 */
    public applyDamage(effectRuntime: EffectRuntime, targetNode: Node, context: EffectApplyContext) {
        const attributeStats = this.getAttributeStats(targetNode);
        let baseDamage = this.resolveDamageBaseValue(effectRuntime.value, context);
        /** 对眩晕目标的额外伤害百分比 */
        const damageBonusWhenTargetStunnedPct = context.damageBonusWhenTargetStunnedPct;
        if (damageBonusWhenTargetStunnedPct !== undefined && damageBonusWhenTargetStunnedPct !== 0) {
            if (app.combatData.battleEffectSystem.isUnitStunned(targetNode)) {
                baseDamage = baseDamage * (100 + damageBonusWhenTargetStunnedPct) / 100;
            }
        }
        const damageResult = this.buildDamageResult(baseDamage, context);
        const finalDamage = attributeStats.takeDamage(damageResult.damage, context.casterNode, damageResult.isCritical, context.sourceId);
        if (damageResult.isCritical && finalDamage > 0 && context.casterNode === app.combatData.heroData.node) {
            app.taskSystem.recordTaskProgressByAdd('criticalHit', 'all', 1);
        }
        this.reportSkillDamageStatistic(context, finalDamage);
        return finalDamage;
    }

    /** 上报技能伤害统计 */
    private reportSkillDamageStatistic(context: EffectApplyContext, finalDamage: number) {
        if (context.sourceType !== 'skill') {
            return;
        }
        if (app.combatData.commonBattleHUD === null) {
            return;
        }
        app.combatData.commonBattleHUD.reportTargetRangeSkillDamage(context.sourceId, finalDamage);
    }

    /** 解析本次效果最终基础伤害 */
    private resolveDamageBaseValue(defaultDamageValue: number, context: EffectApplyContext) {
        const overrideValue = context.damageValueOverride;
        if (overrideValue === undefined || overrideValue === null || overrideValue === '') {
            return defaultDamageValue;
        }
        if (typeof overrideValue === 'number') {
            return overrideValue;
        }
        if (Array.isArray(overrideValue)) {
            if (context.sourceType !== 'skill') {
                throw new Error(`[BattleEffect] 非技能来源的 damageValueOverride 不允许使用数组: sourceType=${context.sourceType}, sourceId=${context.sourceId}`);
            }
            if (overrideValue.length <= 0) {
                throw new Error(`[BattleEffect] 技能伤害数组不能为空: sourceId=${context.sourceId}`);
            }

            const skillLevel = app.combatData.battleSkillSystem.getSkillLevel(context.casterNode, context.sourceId);
            const levelIndex = Math.max(0, (skillLevel | 0) - 1);
            if (levelIndex < overrideValue.length) {
                return this.parseDamageNumber(overrideValue[levelIndex], context);
            }
            return this.parseDamageNumber(overrideValue[overrideValue.length - 1], context);
        }
        return this.parseDamageNumber(overrideValue, context);
    }

    /** 解析单个伤害数值 */
    private parseDamageNumber(rawValue: unknown, context: EffectApplyContext) {
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[BattleEffect] 伤害数值非法: sourceType=${context.sourceType}, sourceId=${context.sourceId}, value=${rawValue}`);
        }
        return numberValue;
    }

    /** 构建本次效果伤害结果 */
    private buildDamageResult(baseDamage: number, context: EffectApplyContext) {
        if (context.sourceType !== 'skill') {
            return {
                damage: baseDamage,
                isCritical: false,
            };
        }

        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(context.casterNode);
        if (!casterRuntime) {
            throw new Error(`[BattleEffect] 技能施法者未注册到单位系统: sourceId=${context.sourceId}, node=${context.casterNode.name}`);
        }
        if (!(casterRuntime.stats instanceof BattleAttributeStats)) {
            throw new Error(`[BattleEffect] 技能施法者数值脚本不支持暴击计算: sourceId=${context.sourceId}, node=${context.casterNode.name}`);
        }

        const casterStats = casterRuntime.stats as BattleAttributeStats;
        /** 技能运行时配置 */
        const skillRuntimeConfig = app.skillRuntimeData.getSkillRuntimeConfig(context.sourceId);
        /** 当前技能最终暴击率 */
        const skillCritRate = casterStats.buildSkillCritRate(skillRuntimeConfig);
        if (skillCritRate <= 0) {
            return {
                damage: casterStats.buildSkillFinalDamage(skillRuntimeConfig, baseDamage),
                isCritical: false,
            };
        }

        const isCritical = Math.random() * 100 < skillCritRate;
        if (!isCritical) {
            return {
                damage: casterStats.buildSkillFinalDamage(skillRuntimeConfig, baseDamage),
                isCritical: false,
            };
        }

        /** 未暴击时的技能最终伤害 */
        const normalSkillDamage = casterStats.buildSkillFinalDamage(skillRuntimeConfig, baseDamage);
        /** 暴击后的技能最终伤害 */
        const criticalDamage = normalSkillDamage * (100 + casterStats.buildSkillCritDamage(skillRuntimeConfig)) / 100;
        return {
            damage: criticalDamage,
            isCritical: true,
        };
    }

    //==================================直接数值提升类效果=================================================
    /** 执行攻击力提升效果 */
    public applyAttack(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addAttack(effectRuntime.value);
    }

    /** 执行暴击率提升效果 */
    public applyCritRate(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addCritRate(effectRuntime.value);
    }

    /** 执行暴击伤害提升效果 */
    public applyCritDamage(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addCritDamage(effectRuntime.value);
    }

    /** 执行最大生命值提升效果 */
    public applyMaxHp(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addMaxHealth(effectRuntime.value);
    }

    /** 执行护甲提升效果 */
    public applyArmor(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addArmor(effectRuntime.value);
    }

    /** 执行移动速度提升效果 */
    public applyMoveSpeed(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addSpeed(effectRuntime.value);
    }

    /** 执行攻击速度提升效果 */
    public applyAttackSpeed(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addAttackInterval(-effectRuntime.value);
    }

    /** 执行攻击范围提升效果 */
    public applyAttackRange(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addAttackRange(effectRuntime.value);
    }

    /** 执行技能范围提升效果 */
    public applySkillRange(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addSkillRange(effectRuntime.value);
    }

    /** 执行持续时间提升效果 */
    public applyDuration(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addDuration(effectRuntime.value);
    }

    /** 执行冷却缩减提升效果 */
    public applyCooldownReduce(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addCoolDownReduce(effectRuntime.value);
    }

    /** 执行飞弹数量提升效果 */
    public applyProjectileCount(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addBulletNum(effectRuntime.value);
    }

    /** 执行飞弹速度提升效果 */
    public applyProjectileSpeed(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addProjectileSpeed(effectRuntime.value);
    }

    /** 执行经验获取提升效果 */
    public applyExpGain(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addExperience(effectRuntime.value);
    }

    /** 执行拾取范围提升效果 */
    public applyPickupRange(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addPickupRadius(effectRuntime.value);
    }

    //==================================数值提升百分比类效果=================================================
    /** 执行攻击力提升百分比效果 */
    public applyAttackPercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addAttackPercent(effectRuntime.value);
    }

    /** 执行暴击率提升百分比效果 */
    public applyCritRatePercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addCritRatePercent(effectRuntime.value);
    }

    /** 执行暴击伤害提升百分比效果 */
    public applyCritDamagePercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addCritDamagePercent(effectRuntime.value);
    }

    /** 执行最大生命值提升百分比效果 */
    public applyMaxHpPercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addMaxHealthPercent(effectRuntime.value);
    }

    /** 执行护甲提升百分比效果 */
    public applyArmorPercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addArmorPercent(effectRuntime.value);
    }

    /** 执行移动速度提升百分比效果 */
    public applyMoveSpeedPercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addSpeedPercent(effectRuntime.value);
    }

    /** 执行攻击速度提升百分比效果 */
    public applyAttackSpeedPercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addAttackIntervalPercent(-effectRuntime.value);
    }

    /** 执行攻击范围提升百分比效果 */
    public applyAttackRangePercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addAttackRangePercent(effectRuntime.value);
    }

    /** 执行技能范围提升百分比效果 */
    public applySkillRangePercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addSkillRangePercent(effectRuntime.value);
    }

    /** 执行持续时间提升百分比效果 */
    public applyDurationPercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addDurationPercent(effectRuntime.value);
    }

    /** 执行冷却缩减提升百分比效果 */
    public applyCooldownReducePercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addCoolDownReducePercent(effectRuntime.value);
    }

    /** 执行主动技能冷却提升百分比效果 */
    public applySkillCooldownPercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addSkillCooldownPercent(effectRuntime.value);
    }

    /** 执行飞弹数量提升百分比效果 */
    public applyProjectileCountPercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addBulletNumPercent(effectRuntime.value);
    }

    /** 执行飞弹速度提升百分比效果 */
    public applyProjectileSpeedPercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addProjectileSpeedPercent(effectRuntime.value);
    }

    /** 执行经验获取提升百分比效果 */
    public applyExpGainPercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addExperiencePercent(effectRuntime.value);
    }

    /** 执行金币获取提升百分比效果 */
    public applyGoldGainPercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addGoldPercent(effectRuntime.value);
    }

    /** 执行自然生命回复提升百分比效果 */
    public applyHealthRegenPercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addNaturalHpRegenPercent(effectRuntime.value);
    }

    /** 执行拾取范围提升百分比效果 */
    public applyPickupRangePercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const attributeStats = this.getAttributeStats(targetNode);
        attributeStats.addPickupRadiusPercent(effectRuntime.value);
    }
}
