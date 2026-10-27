/** 装备品质解锁关卡，与宝箱、商店共用；特殊系统赠品不受限制。 */
export const EQUIPMENT_GRADE_UNLOCKS = [5, 5, 51, 111, 151] as const;

/** 已通关关卡后的下一关是当前可挑战进度。 */
export function getUnlockedEquipmentGrade(stage: number) {
    if (!Number.isSafeInteger(stage) || stage < 1) throw new Error(`[BalanceProgression] 关卡编号非法: ${stage}`);
    /** 当前允许随机投放的最高品质。 */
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
