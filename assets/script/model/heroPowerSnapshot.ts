/** 局外加成评分所需的效果数据 */
export interface HeroPowerEffect {
    /** 已解析的效果执行键 */
    key: string;
    /** 购买等级对应的累计效果值 */
    value: number;
}

/** 基础属性，与战斗初始化使用同一角色配置 */
export interface HeroPowerBase {
    /** 基础攻击 */
    attack: number;
    /** 基础护甲 */
    armor: number;
    /** 基础生命 */
    maxHp: number;
    /** 内部移动速度 */
    moveSpeed: number;
    /** 基础暴击率，单位百分点 */
    critRate: number;
    /** 默认额外暴伤，不参与评分 */
    critDamage: number;
    /** 内部拾取半径 */
    pickupRange: number;
}

/** 局外效果与属性对应关系，固定值和百分比值分别累计 */
const EFFECT_ATTRIBUTES: Readonly<Record<string, string>> = {
    addAttack: 'attack', addArmor: 'armor', addMaxHp: 'maxHp', addMoveSpeed: 'moveSpeed',
    addCritRate: 'critRate', addCritDamage: 'critDamage', addPickupRange: 'pickupRange',
    addSkillRange: 'skillRange', addDuration: 'duration', addCooldownReduce: 'cooldownReduce',
    addProjectileCount: 'projectileCount', addExpGain: 'expGain', addSkillCooldown: 'skillCooldown',
};

/** 倒计时速度换算实际冷却缩短百分点，百分之一百速度对应缩短百分之五十 */
export function cooldownSpeedToReduction(speedPercent: number) {
    if (!Number.isFinite(speedPercent) || speedPercent <= -100) {
        throw new Error(`[HeroPowerSnapshot] 冷却速度必须为大于负一百的有限数值: value=${speedPercent}`);
    }
    return 100 * speedPercent / (100 + speedPercent);
}

/** 生成局外角色属性评分快照，不读取或修改战斗状态 */
export function buildHeroPowerSnapshot(
    base: HeroPowerBase,
    equipment: Readonly<Record<string, number>>,
    effects: readonly HeroPowerEffect[],
) {
    /** 固定增量累计值 */
    const flat = { attack: 0, armor: 0, maxHp: 0, moveSpeed: 0, critRate: 0, critDamage: 0,
        skillRange: 0, duration: 0, cooldownReduce: 0, projectileCount: 0, expGain: 0, pickupRange: 0, skillCooldown: 0 };
    /** 百分比累计值 */
    const percent = { ...flat };
    for (const effect of effects) {
        if (!Number.isFinite(effect.value)) throw new Error(`[HeroPowerSnapshot] 局外效果数值非法: key=${effect.key}`);
        /** 金币和自然恢复尚无 V1 权重，不作为特殊补偿重复计分 */
        if (effect.key === 'addGoldGain' || effect.key === 'addGoldGainPct' ||
            effect.key === 'addHealthRegen' || effect.key === 'addHealthRegenPct') continue;
        /** 是否为百分比加成 */
        const isPercent = effect.key.endsWith('Pct');
        /** 去掉百分比后缀后的属性映射键 */
        const effectKey = isPercent ? effect.key.slice(0, -3) : effect.key;
        /** 效果对应的属性 */
        const key = EFFECT_ATTRIBUTES[effectKey];
        if (key === undefined) throw new Error(`[HeroPowerSnapshot] 未支持的局外效果: key=${effect.key}`);
        if (isPercent) percent[key] += effect.value;
        else flat[key] += effect.value;
    }
    /** 完整最终属性，生命和攻击供原界面使用 */
    const attributes = { ...flat };
    for (const key of Object.keys(base)) {
        if (!Number.isFinite(base[key])) throw new Error(`[HeroPowerSnapshot] 角色基础属性非法: key=${key}`);
        /** 当前属性的装备固定增量，拾取范围目前没有装备入口 */
        const equipmentValue = key === 'pickupRange' ? 0 : equipment[key];
        if (!Number.isFinite(equipmentValue)) throw new Error(`[HeroPowerSnapshot] 装备属性快照非法: key=${key}`);
        attributes[key] = (base[key] + equipmentValue + flat[key]) * (100 + percent[key]) / 100;
    }
    /** 技能范围、持续时间及固定冷却缩减依赖技能基准，不能当作百分比评分 */
    for (const key of ['skillRange', 'duration', 'cooldownReduce', 'skillCooldown', 'expGain']) {
        if (flat[key] !== 0) throw new Error(`[HeroPowerSnapshot] 固定技能属性缺少评分基准: key=${key}, value=${flat[key]}`);
    }
    attributes.skillRange = percent.skillRange;
    attributes.duration = percent.duration;
    if (percent.projectileCount !== 0) throw new Error('[HeroPowerSnapshot] 弹道数量百分比缺少技能基础数量');
    attributes.expGain = percent.expGain;
    attributes.projectileCount = Math.floor(flat.projectileCount);
    attributes.cooldownReduce = cooldownSpeedToReduction(percent.cooldownReduce);
    /** 主动倒计时速度仅评分在通用冷却缩减后的额外收益，避免重复贡献 */
    attributes.skillCooldown = (100 - attributes.cooldownReduce) * cooldownSpeedToReduction(percent.skillCooldown) / 100;
    // 所有加成汇总完成后统一向下取整，评分与角色预览读取相同整数结果。
    for (const key of Object.keys(attributes)) attributes[key] = Math.floor(attributes[key]);
    return {
        health: attributes.maxHp,
        attack: attributes.attack,
        powerAttributes: {
            ...attributes,
            critRate: Math.min(100, Math.max(0, attributes.critRate)),
            critDamage: attributes.critDamage - Math.floor(base.critDamage),
        },
    };
}
