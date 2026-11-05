/** 关卡宝箱开始投放各品质的关卡；不限制商店购买及系统赠品。 */
export const EQUIPMENT_GRADE_UNLOCKS = [1, 1, 51, 111, 151] as const;

/** 按本次掉落所属关卡确定宝箱最高投放品质。 */
export function getUnlockedEquipmentGrade(stage: number) {
    if (!Number.isSafeInteger(stage) || stage < 1) throw new Error(`[BalanceProgression] 关卡编号非法: ${stage}`);
    /** 本关宝箱允许投放的最高品质。 */
    let grade = 0;
    for (let index = 0; index < EQUIPMENT_GRADE_UNLOCKS.length; index++) {
        if (stage >= EQUIPMENT_GRADE_UNLOCKS[index]) grade = index + 1;
    }
    return grade;
}

/** 精英及 Boss 固定勾玉数量，不受玩家战力或重刷次数影响。 */
export function getEnemyJadeReward(stage: number, boss: boolean) {
    if (!Number.isSafeInteger(stage) || stage < 1) throw new Error(`[BalanceProgression] 关卡编号非法: ${stage}`);
    return Math.ceil(stage / 10) * 5 + (boss ? 5 : 0);
}
