/** 项目百分比统一使用百分点，五表示百分之五 */
export type PowerUnit = 'flat' | 'percentPoint';

/** 属性战力权重配置 */
export interface CombatPowerWeightRow {
    /** 属性键 */
    key: string;
    /** 每单位评分权重 */
    weight: number;
    /** 已归一化的计分单位 */
    unit: PowerUnit;
}

/** 战力结果，浮点贡献仅在总分处取整 */
export interface PowerResult {
    /** 属性贡献总和 */
    attributePower: number;
    /** 尚未反映在属性中的特殊效果补偿 */
    specialEffectPower: number;
    /** 最终整数战力 */
    totalPower: number;
    /** 各属性的浮点战力贡献 */
    breakdown: Record<string, number>;
}

/** 固定属性编号及单位，与属性表保持一致 */
const POWER_ATTRIBUTES: readonly [string, PowerUnit][] = [
    ['attack', 'flat'], ['armor', 'flat'], ['critRate', 'percentPoint'],
    ['critDamage', 'percentPoint'], ['maxHp', 'flat'], ['moveSpeed', 'flat'],
    ['skillRange', 'percentPoint'], ['duration', 'percentPoint'],
    ['cooldownReduce', 'percentPoint'], ['projectileCount', 'flat'],
    ['expGain', 'percentPoint'], ['pickupRange', 'flat'], ['skillCooldown', 'percentPoint'],
];

/** 启动时校验十三项权重并建立只读索引，配置错误直接暴露 */
export function buildCombatPowerWeights(table: Record<string, CombatPowerWeightRow>) {
    if (Object.keys(table).length !== POWER_ATTRIBUTES.length) {
        throw new Error('[CombatPowerCalculator] 必须配置十三项战力权重');
    }
    /** 按属性键缓存的权重 */
    const weights: Record<string, CombatPowerWeightRow> = Object.create(null);
    for (let index = 0; index < POWER_ATTRIBUTES.length; index++) {
        /** 约定属性键和单位 */
        const [key, unit] = POWER_ATTRIBUTES[index];
        /** 属性编号对应的配置 */
        const row = table[String(1001 + index)];
        if (row === undefined || row.key !== key || row.unit !== unit ||
            !Number.isFinite(row.weight) || row.weight < 0) {
            throw new Error(`[CombatPowerCalculator] 战力权重非法或缺失: id=${1001 + index}, key=${key}`);
        }
        weights[key] = Object.freeze({ ...row });
    }
    return Object.freeze(weights);
}

/** 纯评分函数，输入必须已统一单位；不修改输入 */
export function calculateCombatPower(
    attributes: Readonly<Record<string, number>>,
    weights: Readonly<Record<string, CombatPowerWeightRow>>,
    specialEffectPower = 0,
): PowerResult {
    if (!Number.isFinite(specialEffectPower)) {
        throw new Error('[CombatPowerCalculator] 特殊效果补偿必须为有限数值');
    }
    /** 属性贡献明细 */
    const breakdown: Record<string, number> = Object.create(null);
    /** 未取整的属性总战力 */
    let attributePower = 0;
    for (const key of Object.keys(attributes)) {
        /** 当前属性值 */
        const value = attributes[key];
        /** 已校验的属性权重 */
        const row = weights[key];
        if (row === undefined || !Number.isFinite(value)) {
            throw new Error(`[CombatPowerCalculator] 未知属性或属性值非法: key=${key}, value=${value}`);
        }
        breakdown[key] = value * row.weight;
        attributePower += breakdown[key];
    }
    /** 包含特殊补偿的浮点总分 */
    const total = attributePower + specialEffectPower;
    if (!Number.isFinite(total)) throw new Error('[CombatPowerCalculator] 战力计算溢出');
    return { attributePower, specialEffectPower, totalPower: Math.max(0, Math.round(total)), breakdown };
}

/** 养成展示统一放大十倍，保留原评分的统一取整口径。 */
export function scaleGrowthPower(result: PowerResult): PowerResult {
    /** 放大后的各属性贡献。 */
    const breakdown: Record<string, number> = Object.create(null);
    for (const key of Object.keys(result.breakdown)) breakdown[key] = result.breakdown[key] * 10;
    return { attributePower: result.attributePower * 10, specialEffectPower: result.specialEffectPower * 10,
        totalPower: result.totalPower * 10, breakdown };
}

/** 角色只展示局外养成贡献；裸装为零，初始一级白武为二百。 */
export function calculateHeroGrowthPower(current: PowerResult, base: PowerResult): PowerResult {
    /** 已扣除角色裸装基础的属性贡献。 */
    const breakdown: Record<string, number> = Object.create(null);
    for (const key of Object.keys(current.breakdown)) breakdown[key] = (current.breakdown[key] - base.breakdown[key]) * 10;
    return { attributePower: (current.attributePower - base.attributePower) * 10,
        specialEffectPower: current.specialEffectPower * 10,
        totalPower: Math.max(0, current.totalPower - base.totalPower) * 10, breakdown };
}
