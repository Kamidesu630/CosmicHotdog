import { calculateSkillSnapshotDamage } from '../../damage/damageContracts';
import type { SkillDamageSnapshot } from '../../damage/damageContracts';
import { _decorator, Node } from 'cc';
import app from '../../../../app';
import { AppEventType } from '../../../../appEventType';
import { EffectRuntime } from '../../../../cfg/effectRuntimeData';
import { BattleAttributeStats } from '../../../entity/common/battleAttributeStats';
import { HeroStats } from '../../../entity/hero/heroStats';

const { ccclass } = _decorator;

/** 效果执行来源上下文 */
export interface EffectApplyContext {
    /** 同类奖励的聚合件数，未提供时保持单件调用。 */
    itemCount?: number;
    sourceType: string;
    sourceId: number;
    casterNode: Node;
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
    public applyAddGold(effectRuntime: EffectRuntime, targetNode: Node, context?: EffectApplyContext) {
        const heroStats = this.getHeroStats(targetNode);
        /** 先按单件计算收益，再合计本批勾玉。 */
        const finalGold = heroStats.calculateGoldGain(effectRuntime.value) * (context === undefined || context.itemCount === undefined ? 1 : context.itemCount);
        app.combatData.addBattleGoldGain(finalGold);
        app.notification.emit(AppEventType.GAME_UPDATE_GOLD);
    }

    /** 执行加经验效果 */
    public applyAddExp(effectRuntime: EffectRuntime, targetNode: Node, context: EffectApplyContext) {
        const heroStats = this.getHeroStats(targetNode);
        const experienceMultiplier = context.itemExperienceMultiplier === undefined
            ? 1
            : context.itemExperienceMultiplier;
        heroStats.updateExperience(effectRuntime.value * experienceMultiplier, context.itemCount === undefined ? 1 : context.itemCount);
    }

    /** 暂存体力，胜利后发放到局外 */
    public applyAddPhysical(effectRuntime: EffectRuntime) {
        app.combatData.addBattleBackpackItem(505, effectRuntime.value);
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
        /** 目标实时属性 */
        const attributeStats = this.getAttributeStats(targetNode);
        /** 非技能伤害仍按原绝对值结算 */
        const damageValue = effectRuntime.value;
        /** 目标眩晕状态在命中时采样，进攻属性保持施法值 */
        const stunnedBonus = context.damageBonusWhenTargetStunnedPct !== undefined
            && app.combatData.battleEffectSystem.isUnitStunned(targetNode) ? context.damageBonusWhenTargetStunnedPct : 0;
        /** 技能普通增伤与彩词条、套装条件在命中时合并，只应用一次 */
        const targetBonus = context.sourceType === 'skill'
            ? stunnedBonus + attributeStats.getIncomingDamageBonusPercent(context.casterNode) : 0;
        /** 唯一技能进攻结算，不重读施法者属性或技能等级 */
        const damageResult = this.buildDamageResult(damageValue, context, effectRuntime.skillDamageSnapshot, targetBonus);
        /** 护甲、护盾、阻挡与生命仍由现有受击入口独立结算 */
        /** 技能索引显式标记伤害类型；非技能来源统一为远程。 */
        const damageType = context.sourceType === 'skill'
            ? app.dataConfig.getTable<Record<string, { damageType: 'MELEE' | 'RANGED' }>>('skillData')[String(context.sourceId)].damageType
            : 'RANGED';
        if (damageType !== 'MELEE' && damageType !== 'RANGED') throw new Error('[BattleEffect] 技能缺少有效伤害类型: ' + context.sourceId);
        /** 点燃保留击杀归属，但和套装次生伤害一样不再触发直接命中加成。 */
        const finalDamage = attributeStats.takeDamage(damageResult.damage, context.casterNode, damageResult.isCritical,
            context.sourceId, context.sourceType === 'cityRifleBurn', context.sourceType === 'skill', damageType);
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

    /** 构建本次效果伤害结果 */
    private buildDamageResult(damagePercent: number, context: EffectApplyContext, snapshot: SkillDamageSnapshot | undefined, targetBonus: number) {
        if (context.sourceType !== 'skill') return { damage: damagePercent, isCritical: false };
        if (snapshot === undefined) throw new Error('[技能伤害] 技能效果缺少施法快照: ' + context.sourceId);
        /** 每个命中独立暴击采样 */
        const isCritical = snapshot.critRate > 0 && Math.random() * 100 < snapshot.critRate;
        /** 攻击系数及技能增伤只计算一次 */
        const normalDamage = calculateSkillSnapshotDamage(snapshot, damagePercent, targetBonus);
        return { damage: normalDamage * (isCritical ? 1 + snapshot.critDamage / 100 : 1), isCritical };
    }

    /** 永久及局外技能增伤进入相同来源属性池。 */
    public applySkillDamagePercent(effectRuntime: EffectRuntime, targetNode: Node) {
        this.getAttributeStats(targetNode).addSkillDamagePercent(effectRuntime.value);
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

    /** 增加独立免伤百分点，不改变护甲 */
    public applyDamageReduction(effectRuntime: EffectRuntime, targetNode: Node) {
        this.getAttributeStats(targetNode).addDamageReduction(effectRuntime.value);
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

    /** 执行每秒固定自然生命回复效果 */
    public applyHealthRegen(effectRuntime: EffectRuntime, targetNode: Node) {
        this.getHeroStats(targetNode).addNaturalHpRegen(effectRuntime.value);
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
