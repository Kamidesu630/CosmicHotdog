import { _decorator, Node } from 'cc';
import app from '../../../../app';
import { EffectRuntime } from '../../../../cfg/effectRuntimeData';
import { HeroStats } from '../../../entity/hero/heroStats';

const { ccclass } = _decorator;

/** 效果执行来源上下文 */
export interface EffectApplyContext {
    sourceType: string;
    sourceId: number;
    casterNode: Node;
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

    //==================================全局通用类效果=================================================
    /** 执行加金币效果 */
    public applyAddGold(effectRuntime: EffectRuntime) {
        app.userModel.gold = app.userModel.gold + effectRuntime.value;
    }

    /** 执行加经验效果 */
    public applyAddExp(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.updateExperience(effectRuntime.value);
    }

    /** 执行回血效果 */
    public applyAreaHeal(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.heal(effectRuntime.value);
    }

    /** 执行直接伤害效果 */
    public applyDamage(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.takeDamage(effectRuntime.value);
    }

    //==================================直接数值提升类效果=================================================
    /** 执行攻击力提升效果 */
    public applyAttack(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addAttack(effectRuntime.value);
    }

    /** 执行暴击率提升效果 */
    public applyCritRate(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addCritRate(effectRuntime.value);
    }

    /** 执行暴击伤害提升效果 */
    public applyCritDamage(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addCritDamage(effectRuntime.value);
    }

    /** 执行最大生命值提升效果 */
    public applyMaxHp(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addMaxHealth(effectRuntime.value);
    }

    /** 执行护甲提升效果 */
    public applyArmor(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addArmor(effectRuntime.value);
    }

    /** 执行移动速度提升效果 */
    public applyMoveSpeed(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addSpeed(effectRuntime.value);
    }

    /** 执行攻击速度提升效果 */
    public applyAttackSpeed(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addAttackInterval(-effectRuntime.value);
    }

    /** 执行攻击范围提升效果 */
    public applyAttackRange(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addAttackRange(effectRuntime.value);
    }

    /** 执行技能范围提升效果 */
    public applySkillRange(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addSkillRange(effectRuntime.value);
    }

    /** 执行持续时间提升效果 */
    public applyDuration(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addDuration(effectRuntime.value);
    }

    /** 执行冷却缩减提升效果 */
    public applyCooldownReduce(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addCoolDownReduce(effectRuntime.value);
    }

    /** 执行飞弹数量提升效果 */
    public applyProjectileCount(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addBulletNum(effectRuntime.value);
    }

    /** 执行飞弹速度提升效果 */
    public applyProjectileSpeed(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addProjectileSpeed(effectRuntime.value);
    }

    /** 执行经验获取提升效果 */
    public applyExpGain(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addExperience(effectRuntime.value);
    }

    /** 执行拾取范围提升效果 */
    public applyPickupRange(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addPickupRadius(effectRuntime.value);
    }

    //==================================数值提升百分比类效果=================================================
    /** 执行攻击力提升百分比效果 */
    public applyAttackPercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addAttackPercent(effectRuntime.value);
    }

    /** 执行暴击率提升百分比效果 */
    public applyCritRatePercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addCritRatePercent(effectRuntime.value);
    }

    /** 执行暴击伤害提升百分比效果 */
    public applyCritDamagePercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addCritDamagePercent(effectRuntime.value);
    }

    /** 执行最大生命值提升百分比效果 */
    public applyMaxHpPercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addMaxHealthPercent(effectRuntime.value);
    }

    /** 执行护甲提升百分比效果 */
    public applyArmorPercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addArmorPercent(effectRuntime.value);
    }

    /** 执行移动速度提升百分比效果 */
    public applyMoveSpeedPercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addSpeedPercent(effectRuntime.value);
    }

    /** 执行攻击速度提升百分比效果 */
    public applyAttackSpeedPercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addAttackIntervalPercent(-effectRuntime.value);
    }

    /** 执行攻击范围提升百分比效果 */
    public applyAttackRangePercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addAttackRangePercent(effectRuntime.value);
    }

    /** 执行技能范围提升百分比效果 */
    public applySkillRangePercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addSkillRangePercent(effectRuntime.value);
    }

    /** 执行持续时间提升百分比效果 */
    public applyDurationPercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addDurationPercent(effectRuntime.value);
    }

    /** 执行冷却缩减提升百分比效果 */
    public applyCooldownReducePercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addCoolDownReducePercent(effectRuntime.value);
    }

    /** 执行飞弹数量提升百分比效果 */
    public applyProjectileCountPercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addBulletNumPercent(effectRuntime.value);
    }

    /** 执行飞弹速度提升百分比效果 */
    public applyProjectileSpeedPercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addProjectileSpeedPercent(effectRuntime.value);
    }

    /** 执行经验获取提升百分比效果 */
    public applyExpGainPercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addExperiencePercent(effectRuntime.value);
    }

    /** 执行拾取范围提升百分比效果 */
    public applyPickupRangePercent(effectRuntime: EffectRuntime, targetNode: Node) {
        const heroStats = this.getHeroStats(targetNode);
        heroStats.addPickupRadiusPercent(effectRuntime.value);
    }
}
