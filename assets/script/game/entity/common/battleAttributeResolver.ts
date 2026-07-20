/** 属性效果取值提供器 */
export interface BattleAttributeEntryValueProvider {
    /** 读取指定词条当前效果值 */
    getEntryEffectValue(entryId: number, effectKey: string): number;
    /** 读取指定局外等效词条当前效果值 */
    getOutGameEntryEffectValue(entryId: number, effectKey: string): number;
    /** 读取指定词条当前等级主数值 */
    getEntryLevelValue(entryId: number): number;
    /** 读取指定局外等效词条当前等级主数值 */
    getOutGameEntryLevelValue(entryId: number): number;
}

/** 冷却缩减百分比上限 */
const MAX_COOLDOWN_REDUCE_PERCENT = 99;

/** 战斗属性结算器 */
export class BattleAttributeResolver {
    /** 按百分比计算浮点型最终值 */
    public static applyPercentBonus(baseValue: number, addValue: number, addPercent: number) {
        return (baseValue + addValue) * (100 + addPercent) / 100;
    }

    /** 按百分比计算整型最终值 */
    public static applyIntegerPercentBonus(baseValue: number, addValue: number, addPercent: number) {
        return Math.floor((baseValue + addValue) * (100 + addPercent) / 100);
    }

    /** 解析基础池叠加型技能数值 */
    public static resolveSkillBasePoolValue(
        provider: BattleAttributeEntryValueProvider,
        targetValue: number,
        basePoolValue: number,
        entryId: number,
        addEffectKey: string,
        addPercentEffectKey: string,
        isAffectedByEntry: boolean,
    ) {
        /** 局外固定加成 */
        const outGameAddValue = provider.getOutGameEntryEffectValue(entryId, addEffectKey);
        /** 局外百分比加成 */
        const outGameAddPercent = provider.getOutGameEntryEffectValue(entryId, addPercentEffectKey);
        /** 基础池 */
        const basePool = this.applyPercentBonus(basePoolValue, outGameAddValue, outGameAddPercent);
        if (!isAffectedByEntry) {
            return targetValue + basePool;
        }

        /** 局内词条固定加成 */
        const entryAddValue = provider.getEntryEffectValue(entryId, addEffectKey);
        /** 局内词条百分比加成 */
        const entryAddPercent = provider.getEntryEffectValue(entryId, addPercentEffectKey);
        return targetValue + this.applyPercentBonus(basePool, entryAddValue, entryAddPercent);
    }

    /** 解析目标值百分比修正型技能数值 */
    public static resolveSkillPercentScaleValue(
        provider: BattleAttributeEntryValueProvider,
        targetValue: number,
        entryId: number,
        addEffectKey: string,
        addPercentEffectKey: string,
        isAffectedByEntry: boolean,
    ) {
        /** 固定加成值 */
        const addValue = isAffectedByEntry
            ? provider.getEntryEffectValue(entryId, addEffectKey) + provider.getOutGameEntryEffectValue(entryId, addEffectKey)
            : provider.getOutGameEntryEffectValue(entryId, addEffectKey);
        /** 百分比加成值 */
        const addPercent = isAffectedByEntry
            ? provider.getEntryEffectValue(entryId, addPercentEffectKey) + provider.getOutGameEntryEffectValue(entryId, addPercentEffectKey)
            : provider.getOutGameEntryEffectValue(entryId, addPercentEffectKey);
        return this.applyPercentBonus(targetValue, addValue, addPercent);
    }

    /** 解析冷却缩减型技能数值 */
    public static resolveSkillCooldownScaleValue(
        provider: BattleAttributeEntryValueProvider,
        targetValue: number,
        entryId: number,
        isAffectedByEntry: boolean,
    ) {
        /** 固定缩减值 */
        const reduceValue = isAffectedByEntry
            ? provider.getEntryEffectValue(entryId, 'addCooldownReduce') + provider.getOutGameEntryEffectValue(entryId, 'addCooldownReduce')
            : provider.getOutGameEntryEffectValue(entryId, 'addCooldownReduce');
        /** 百分比缩减值 */
        const reducePercent = isAffectedByEntry
            ? provider.getEntryEffectValue(entryId, 'addCooldownReducePct') + provider.getOutGameEntryEffectValue(entryId, 'addCooldownReducePct')
            : provider.getOutGameEntryEffectValue(entryId, 'addCooldownReducePct');
        /** 当前最终冷却时间 */
        const finalCooldown = targetValue
            - reduceValue
            - targetValue * reducePercent / 100;
        /** 最小冷却时间，保证冷却缩减最高为 99% */
        const minimumCooldown = targetValue * (100 - MAX_COOLDOWN_REDUCE_PERCENT) / 100;
        return Math.max(minimumCooldown, finalCooldown);
    }

    /** 解析数量叠加型技能数值 */
    public static resolveSkillFlatCountValue(
        provider: BattleAttributeEntryValueProvider,
        targetValue: number,
        entryId: number,
        isAffectedByEntry: boolean,
    ) {
        /** 数量固定加成值 */
        const addValue = isAffectedByEntry
            ? provider.getEntryLevelValue(entryId) + provider.getOutGameEntryLevelValue(entryId)
            : provider.getOutGameEntryLevelValue(entryId);
        if (addValue <= 0) {
            return targetValue;
        }
        return targetValue + Math.floor(addValue);
    }
}
