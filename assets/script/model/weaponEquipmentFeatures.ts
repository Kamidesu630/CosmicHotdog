/** 武器随机特性键，数值按百分点或固定数量保存 */
export type WeaponFeatureKey = 'cooldown' | 'damage' | 'critDamage' | 'critRate'
    | 'runeCount' | 'runeScatter' | 'missileCount' | 'missileBurst' | 'lightningJump'
    | 'lightningNoDecay' | 'swordSpeed' | 'swordCount' | 'mirrorSpeed' | 'mirrorRange';

/** 获得装备时锁定的单条随机特性 */
export interface WeaponFeature {
    /** 特性执行键 */
    key: WeaponFeatureKey;
    /** 固定数量或整数百分点 */
    value: number;
}

/** 随机池条目 */
interface FeatureRule {
    /** 执行键 */
    key: WeaponFeatureKey;
    /** 最小数值 */
    min: number;
    /** 最大数值 */
    max: number;
    /** 种类抽取权重 */
    weight: number;
    /** 最低品质 */
    grade: number;
    /** 专属基础词条，零表示通用 */
    entry: number;
    /** 展示说明 */
    desc: string;
}

/** 基础武器词条对应的技能名，随机特性统一标明实际作用范围 */
const WEAPON_SKILL_NAMES: Readonly<Record<number, string>> = {
    1001: '咒灵力',
    1002: '五雷法',
    1005: '辟邪剑',
    1006: '符箓',
    1009: '八卦飞镜',
};

/** 通用权重100，专属权重15，进化技能继承对应基础武器的特性 */
const FEATURE_RULES: readonly FeatureRule[] = [
    { key: 'cooldown', min: 10, max: 20, weight: 100, grade: 3, entry: 0, desc: '技能冷却缩短{value}%' },
    { key: 'damage', min: 15, max: 20, weight: 100, grade: 3, entry: 0, desc: '技能伤害提升{value}%' },
    { key: 'critDamage', min: 10, max: 20, weight: 100, grade: 3, entry: 0, desc: '技能暴击伤害提升{value}%' },
    { key: 'critRate', min: 5, max: 10, weight: 100, grade: 3, entry: 0, desc: '技能暴击率提升{value}%' },
    { key: 'runeCount', min: 1, max: 1, weight: 15, grade: 4, entry: 1006, desc: '弹道数量+{value}' },
    { key: 'runeScatter', min: 10, max: 10, weight: 15, grade: 5, entry: 1006, desc: '每颗主弹道有{value}%概率额外扩散2颗' },
    { key: 'missileCount', min: 10, max: 10, weight: 15, grade: 4, entry: 1001, desc: '飞弹数量+{value}%' },
    { key: 'missileBurst', min: 1, max: 1, weight: 15, grade: 5, entry: 1001, desc: '攻击改为爆发式，一口气射出所有弹丸' },
    { key: 'lightningJump', min: 1, max: 1, weight: 15, grade: 4, entry: 1002, desc: '跳跃数量+{value}' },
    { key: 'lightningNoDecay', min: 1, max: 1, weight: 15, grade: 5, entry: 1002, desc: '跳跃伤害无衰减' },
    { key: 'swordSpeed', min: 10, max: 10, weight: 15, grade: 4, entry: 1005, desc: '转速+{value}%' },
    { key: 'swordCount', min: 1, max: 1, weight: 15, grade: 5, entry: 1005, desc: '数量+{value}' },
    { key: 'mirrorSpeed', min: 20, max: 20, weight: 15, grade: 4, entry: 1009, desc: '飞行速度+{value}%' },
    { key: 'mirrorRange', min: 20, max: 20, weight: 15, grade: 5, entry: 1009, desc: '攻击距离提升{value}%' },
];

/** 校验外部存档特性，非法键、数值和品质直接报错 */
export function validateWeaponFeatures(features: readonly WeaponFeature[], entry: number, grade?: number) {
    if (!Array.isArray(features) || (entry === 0 && features.length > 0)
        || (grade !== undefined && features.length !== Math.max(0, grade - 2)) || features.length > 3) {
        throw new Error('[武器特性] 随机槽数量非法');
    }
    for (const feature of features) {
        /** 对应特性规则 */
        const rule = feature === null ? undefined : FEATURE_RULES.find(value => value.key === feature.key);
        if (rule === undefined || !Number.isInteger(feature.value) || feature.value < rule.min || feature.value > rule.max
            || (rule.entry !== 0 && rule.entry !== entry) || (grade !== undefined && grade < rule.grade)) {
            throw new Error('[武器特性] 特性键、数值或所属武器非法');
        }
    }
}

/** 数值权重从低到高线性递减，整数区间只在生成武器时抽取 */
function rollFeatureValue(min: number, max: number, random: () => number) {
    /** 整数区间长度 */
    const count = max - min + 1;
    /** 数值三角权重游标 */
    let cursor = random() * count * (count + 1) / 2;
    for (let offset = 0; offset < count; offset++) {
        cursor -= count - offset;
        if (cursor < 0) return min + offset;
    }
    throw new Error('[武器特性] 数值权重抽取失败');
}

/** 第二槽伤害加成：绿20，蓝20至25，紫20至30，橙20至35 */
export function rollWeaponDamageBonus(grade: number, random: () => number) {
    return grade <= 2 ? 20 : rollFeatureValue(20, 20 + (grade - 2) * 5, random);
}

/** 校验已锁定的第二槽伤害加成，旧实例缺省时仍沿用原配置20 */
export function validateWeaponDamageBonus(value: number, grade: number) {
    if (!Number.isInteger(value) || grade < 2 || value < 20 || value > 20 + (grade - 2) * 5) {
        throw new Error('[武器特性] 第二槽伤害加成非法');
    }
}

/** 随机槽按权重不放回抽取，伤害提升由第二槽提供 */
export function rollWeaponFeatures(entry: number, grade: number, random: () => number, includeAllExclusive = false): WeaponFeature[] {
    /** 保留伤害规则用于读取旧存档，新随机池不再加入伤害提升 */
    const pool = FEATURE_RULES.filter(rule => rule.key !== 'damage' && rule.grade <= grade && (rule.entry === 0 || rule.entry === entry));
    /** 已锁定随机槽 */
    const features: WeaponFeature[] = [];
    if (includeAllExclusive) {
        for (let index = pool.length - 1; index >= 0; index--) {
            /** GM 指定保留的本品类专属特性，抽取后移出候选池 */
            const rule = pool[index];
            if (rule.entry === entry) {
                features.unshift({ key: rule.key, value: rollFeatureValue(rule.min, rule.max, random) });
                pool.splice(index, 1);
            }
        }
    }
    /** 剩余候选池总权重 */
    let weight = pool.reduce((sum, rule) => sum + rule.weight, 0);
    for (let index = 2 + features.length; index < grade; index++) {
        /** 种类权重游标 */
        let cursor = random() * weight;
        /** 本槽选中的候选下标 */
        let selectedIndex = -1;
        for (let poolIndex = 0; poolIndex < pool.length; poolIndex++) {
            cursor -= pool[poolIndex].weight;
            if (cursor < 0) { selectedIndex = poolIndex; break; }
        }
        if (selectedIndex < 0) throw new Error('[武器特性] 种类权重抽取失败');
        /** 抽中后移除候选，后续槽位不能重复 */
        const selected = pool.splice(selectedIndex, 1)[0];
        weight -= selected.weight;
        /** 本槽最终整数值 */
        const value = rollFeatureValue(selected.min, selected.max, random);
        features.push({ key: selected.key, value });
    }
    return features;
}

/** 为详情界面生成独立特性行，不重新抽取 */
export function describeWeaponFeatures(features: readonly WeaponFeature[], entry: number) {
    /** 当前装备关联的具体技能名称 */
    const name = WEAPON_SKILL_NAMES[entry];
    if (name === undefined) throw new Error(`[武器特性] 未配置技能名称: entry=${entry}`);
    return features.map(feature => `<color=#FF9900>${name}</color>`
        + FEATURE_RULES.find(rule => rule.key === feature.key).desc.replace('{value}', String(feature.value)));
}
