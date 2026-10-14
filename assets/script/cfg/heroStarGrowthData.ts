/** 单星进阶配置，各星加成逐级累计 */
export interface HeroStarGrowthRow {
    /** 成长组编号 */
    groupId: number;
    /** 目标星级 */
    star: number;
    /** 本次消耗碎片 */
    fragmentCost: number;
    /** 攻击百分比 */
    attackBonus: number;
    /** 生命百分比 */
    healthBonus: number;
    /** 护甲百分比 */
    armorBonus: number;
    /** 速度百分比 */
    speedBonus: number;
    /** 暴击率百分点 */
    critRateBonus: number;
    /** 暴击伤害百分点 */
    critDamageBonus: number;
    /** 自然恢复百分比 */
    hpRegenBonus: number;
    /** 成长说明 */
    description: string;
    /** 本星提升的技能编号，与其余三个数组按索引对应；无强化时不配置 */
    skillId?: number[];
    /** 对应技能的目标等级 */
    skillLevel?: number[];
    /** 对应技能的强化名称 */
    skillUpgradeName?: string[];
    /** 对应技能的强化描述 */
    skillUpgradeDesc?: string[];
}

/** 本次进阶获得的单项技能强化 */
export interface HeroStarSkillUpgrade {
    /** 技能编号 */
    skillId: number;
    /** 进阶后目标等级 */
    skillLevel: number;
    /** 强化名称 */
    name: string;
    /** 强化描述 */
    desc: string;
}

/** 固定最高星级 */
export const HERO_MAX_STAR = 5;

/** 成长字段与既有属性效果对应关系 */
export const HERO_STAR_ATTRIBUTES = [
    { field: 'attackBonus', key: 'attack', effectKey: 'addAttackPct', name: '攻击力', icon: 'attack', percent: false },
    { field: 'healthBonus', key: 'maxHp', effectKey: 'addMaxHpPct', name: '最大生命值', icon: 'maxHp', percent: false },
    { field: 'armorBonus', key: 'armor', effectKey: 'addArmorPct', name: '护甲', icon: 'armor', percent: false },
    { field: 'speedBonus', key: 'moveSpeed', effectKey: 'addMoveSpeedPct', name: '移动速度', icon: 'moveSpeed', percent: false },
    { field: 'critRateBonus', key: 'critRate', effectKey: 'addCritRate', name: '暴击率', icon: 'critRate', percent: true },
    { field: 'critDamageBonus', key: 'critDamage', effectKey: 'addCritDamage', name: '暴击伤害', icon: 'critDamage', percent: true },
    { field: 'hpRegenBonus', key: 'hpRegen', effectKey: 'addHealthRegenPct', name: '自然生命恢复', icon: 'healthRegen', percent: false },
] as const;

/** 读取明确配置的单星成长，缺失或非法配置直接报错 */
export function getHeroStarGrowth(table: Record<string, HeroStarGrowthRow>, groupId: number, star: number) {
    /** 对应成长行 */
    const row = Object.values(table).find(value => value.groupId === groupId && value.star === star);
    if (row === undefined || !Number.isSafeInteger(row.fragmentCost) || row.fragmentCost <= 0) {
        throw new Error(`[HeroStarGrowth] 成长配置缺失或碎片消耗非法: groupId=${groupId}, star=${star}`);
    }
    for (const attribute of HERO_STAR_ATTRIBUTES) {
        if (!Number.isFinite(row[attribute.field]) || row[attribute.field] < 0) {
            throw new Error(`[HeroStarGrowth] 成长数值非法: groupId=${groupId}, star=${star}, field=${attribute.field}`);
        }
    }
    return row;
}

/** 累计已取得的星级效果，供预览和战斗共用 */
export function getHeroStarEffects(table: Record<string, HeroStarGrowthRow>, groupId: number, star: number) {
    if (!Number.isInteger(star) || star < 0 || star > HERO_MAX_STAR) {
        throw new Error(`[HeroStarGrowth] 星级非法: star=${star}`);
    }
    /** 累计效果列表 */
    const effects = HERO_STAR_ATTRIBUTES.map(attribute => ({ key: attribute.effectKey, value: 0 }));
    for (let level = 1; level <= star; level++) {
        /** 当前星级配置 */
        const row = getHeroStarGrowth(table, groupId, level);
        for (let index = 0; index < HERO_STAR_ATTRIBUTES.length; index++) {
            effects[index].value += row[HERO_STAR_ATTRIBUTES[index].field];
        }
    }
    return effects.filter(effect => effect.value !== 0);
}

/** 解析单星技能强化，四个字段全部缺省表示本星没有技能变化 */
export function readHeroStarSkillUpgrades(row: HeroStarGrowthRow) {
    if (row.skillId === undefined && row.skillLevel === undefined &&
        row.skillUpgradeName === undefined && row.skillUpgradeDesc === undefined) {
        return [] as HeroStarSkillUpgrade[];
    }
    if (!Array.isArray(row.skillId) || !Array.isArray(row.skillLevel) ||
        !Array.isArray(row.skillUpgradeName) || !Array.isArray(row.skillUpgradeDesc) ||
        row.skillId.length !== row.skillLevel.length || row.skillId.length !== row.skillUpgradeName.length ||
        row.skillId.length !== row.skillUpgradeDesc.length) {
        throw new Error(`[HeroStarGrowth] 技能强化数组不完整或长度不一致: groupId=${row.groupId}, star=${row.star}`);
    }
    /** 本星已配置技能，防止同一技能重复强化 */
    const skillIds = new Set<number>();
    return row.skillId.map((skillId, index): HeroStarSkillUpgrade => {
        /** 本项目标等级 */
        const skillLevel = row.skillLevel[index];
        /** 本项强化名称 */
        const name = row.skillUpgradeName[index];
        /** 本项强化描述 */
        const desc = row.skillUpgradeDesc[index];
        if (!Number.isSafeInteger(skillId) || skillId <= 0 || skillIds.has(skillId) ||
            !Number.isSafeInteger(skillLevel) || skillLevel <= 1 ||
            typeof name !== 'string' || name.trim().length === 0 || typeof desc !== 'string' || desc.trim().length === 0) {
            throw new Error(`[HeroStarGrowth] 技能强化配置非法: groupId=${row.groupId}, star=${row.star}, index=${index}`);
        }
        skillIds.add(skillId);
        return { skillId, skillLevel, name, desc };
    });
}

/** 按已取得星级推导角色技能等级，没有新强化的星级保留原等级 */
export function getHeroStarSkillLevels(table: Record<string, HeroStarGrowthRow>, groupId: number, star: number, baseSkillIds: readonly number[]) {
    if (!Number.isInteger(star) || star < 0 || star > HERO_MAX_STAR) {
        throw new Error(`[HeroStarGrowth] 星级非法: star=${star}`);
    }
    /** 基础技能默认一级 */
    const levels = new Map(baseSkillIds.map(skillId => [skillId, 1]));
    for (let level = 1; level <= star; level++) {
        /** 当前星级的各项技能强化 */
        const upgrades = readHeroStarSkillUpgrades(getHeroStarGrowth(table, groupId, level));
        for (const upgrade of upgrades) {
            /** 此技能已经取得的等级 */
            const previousLevel = levels.get(upgrade.skillId);
            if (previousLevel === undefined || upgrade.skillLevel <= previousLevel) {
                throw new Error(`[HeroStarGrowth] 技能不属于该角色或目标等级未提升: groupId=${groupId}, star=${level}, skillId=${upgrade.skillId}`);
            }
            levels.set(upgrade.skillId, upgrade.skillLevel);
        }
    }
    return levels;
}

