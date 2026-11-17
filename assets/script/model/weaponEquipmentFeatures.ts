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

/** 通用权重100，专属权重15，进化技能继承对应基础武器的特性 */
const FEATURE_RULES: readonly FeatureRule[] = [
    { key: 'cooldown', min: 10, max: 20, weight: 100, grade: 3, entry: 0, desc: '技能冷却缩短{value}%' },
    { key: 'damage', min: 15, max: 20, weight: 100, grade: 3, entry: 0, desc: '技能伤害提升{value}%' },
    { key: 'critDamage', min: 10, max: 20, weight: 100, grade: 3, entry: 0, desc: '技能暴击伤害提升{value}%' },
    { key: 'critRate', min: 5, max: 10, weight: 100, grade: 3, entry: 0, desc: '技能暴击率提升{value}%' },
    { key: 'runeCount', min: 1, max: 1, weight: 15, grade: 4, entry: 1006, desc: '弹道数量+{value}' },
    { key: 'runeScatter', min: 10, max: 10, weight: 15, grade: 5, entry: 1006, desc: '每颗主弹道有{value}%概率额外扩散2颗' },
    { key: 'missileCount', min: 10, max: 10, weight: 15, grade: 4, entry: 1001, desc: '飞弹数量+{value}%' },
    { key: 'missileBurst', min: 1, max: 1, weight: 15, grade: 5, entry: 1001, desc: '爆发式射击，一口气射出所有弹丸' },
    { key: 'lightningJump', min: 1, max: 1, weight: 15, grade: 4, entry: 1002, desc: '跳跃数量+{value}' },
    { key: 'lightningNoDecay', min: 1, max: 1, weight: 15, grade: 5, entry: 1002, desc: '雷法跳跃伤害无衰减' },
    { key: 'swordSpeed', min: 10, max: 10, weight: 15, grade: 4, entry: 1005, desc: '辟邪剑转速+{value}%' },
    { key: 'swordCount', min: 1, max: 1, weight: 15, grade: 5, entry: 1005, desc: '辟邪剑数+{value}' },
    { key: 'mirrorSpeed', min: 20, max: 20, weight: 15, grade: 4, entry: 1009, desc: '飞镜飞行速度+{value}%' },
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

/** 每个随机槽独立抽取，数值权重从低到高线性递减 */
export function rollWeaponFeatures(entry: number, grade: number, random: () => number): WeaponFeature[] {
    /** 当前品质可用池，只在获得时构建 */
    const pool = FEATURE_RULES.filter(rule => rule.grade <= grade && (rule.entry === 0 || rule.entry === entry));
    /** 当前池总权重 */
    const weight = pool.reduce((sum, rule) => sum + rule.weight, 0);
    /** 已锁定随机槽 */
    const features: WeaponFeature[] = [];
    for (let index = 2; index < grade; index++) {
        /** 种类权重游标 */
        let cursor = random() * weight;
        /** 当前选中的特性 */
        let selected = pool[0];
        for (const rule of pool) {
            cursor -= rule.weight;
            if (cursor < 0) { selected = rule; break; }
        }
        /** 整数区间长度 */
        const count = selected.max - selected.min + 1;
        /** 数值三角权重游标 */
        let valueCursor = random() * count * (count + 1) / 2;
        /** 本槽最终数值 */
        let value = selected.min;
        for (let offset = 0; offset < count; offset++) {
            valueCursor -= count - offset;
            if (valueCursor < 0) { value = selected.min + offset; break; }
        }
        features.push({ key: selected.key, value });
    }
    return features;
}

/** 为详情界面生成独立特性行，不重新抽取 */
export function describeWeaponFeatures(features: readonly WeaponFeature[]) {
    return features.map(feature => FEATURE_RULES.find(rule => rule.key === feature.key).desc.replace('{value}', String(feature.value)));
}
