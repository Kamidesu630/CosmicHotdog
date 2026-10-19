/** 战斗入口使用的施法进攻快照；命中不再读取施法者属性。 */
export interface SkillDamageSnapshot {
    /** 锁定的角色最终攻击力 */
    readonly attack: number;
    /** 锁定的特殊属性转伤 */
    readonly specialDamage: number;
    /** 各来源直接加算的技能增伤百分比 */
    readonly bonusPercent: number;
    /** 锁定的暴击率百分比 */
    readonly critRate: number;
    /** 锁定的额外暴击伤害百分比 */
    readonly critDamage: number;
    /** 本次施法锁定的范围倍率，后续波次不重读属性。 */
    readonly rangeScale: number;
}

/** 独立免伤上限，护甲减伤另行计算。 */
export const MAX_DAMAGE_REDUCTION_PERCENT = 80;

/** 技能系数以百分数配置，普通增伤与命中时的条件增伤同池加算。 */
export function calculateSkillSnapshotDamage(snapshot: SkillDamageSnapshot, damagePercent: number, targetBonusPercent: number) {
    /** 本次技能攻击伤害 */
    const attackDamage = snapshot.attack * damagePercent / 100;
    return (attackDamage + snapshot.specialDamage) * Math.max(0, 1 + (snapshot.bonusPercent + targetBonusPercent) / 100);
}
