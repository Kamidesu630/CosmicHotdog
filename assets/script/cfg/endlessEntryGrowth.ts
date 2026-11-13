import type { EntryRuntime, EntryLevelRuntime } from './entryRuntimeData';
import type { BattleSkillRuntimeConfig } from '../game/battle/systems/battleSkillSystem/skill/baseSkillConfig';

/** 普通词条沿最后一级增量继续成长，冷却缩减采用递减收益。 */
export function buildEndlessEntryLevel(runtime: EntryRuntime, level: number): EntryLevelRuntime {
    if (!Number.isSafeInteger(level) || level <= runtime.maxLevel || runtime.isInstant) {
        throw new Error(`[EndlessEntryGrowth] 属性突破等级非法: entryId=${runtime.entryId}, level=${level}`);
    }
    /** 原满级与前一级配置，单级词条按原一级数值继续累加。 */
    const last = runtime.levelList[runtime.levelList.length - 1];
    const previous = runtime.levelList.length > 1 ? runtime.levelList[runtime.levelList.length - 2].effectValue : 0;
    /** 突破等级与每级增量。 */
    const extra = level - runtime.maxLevel, step = last.effectValue - previous;
    /** 冷却保持低于百分之百，其余词条保留固定增量。 */
    const value = runtime.key === 'cooldownReduce'
        ? 100 - (100 - last.effectValue) / (1 + extra * step / (100 - last.effectValue))
        : last.effectValue + extra * step;
    return { ...last, level, effectValue: value, effectList: last.effectList.map(effect => ({ ...effect, value })) };
}

/** 武器突破后每级说明，每五级只在本次触发时显示额外效果。 */
export function buildEndlessWeaponDescription(skillId: number, extra: number) {
    /** 突破第五、十、十五级才触发附加成长。 */
    const milestone = extra % 5 === 0;
    switch (skillId) {
        case 1001: return '飞弹数量增加原满级数量的10%' + (milestone ? '，射击速度再提升原满级的20%' : '');
        case 1002: return '伤害增加原满级伤害的10%' + (milestone ? '，跳跃次数+1' : '');
        case 1003: return '提升10%冷却效率，持续缩短冷却' + (milestone ? '，冲击距离增加原满级的10%' : '');
        case 1005: return '转速增加原满级转速的10%';
        case 1006: return '主弹数量+1，提升5%射击效率以缩短弹间隔';
        case 1007: return '火圈持续时间增加原满级的10%';
        case 1008: return '击退距离与伤害各增加原满级的5%';
        case 1009: return '伤害增加原满级伤害的5%' + (milestone ? '，飞弹数量+1' : '');
        case 1010: return '提升10%冷却效率，持续缩短冷却';
        case 1011: return '伤害增加原满级伤害的10%' + (milestone ? '，射弹数量+1' : '');
        default: throw new Error(`[EndlessEntryGrowth] 未配置武器突破规则: skillId=${skillId}`);
    }
}

/** 直接从原满级配置推导，等级再高也不逐级建表、不改写原配置。 */
export function buildEndlessWeaponSkill(base: BattleSkillRuntimeConfig, level: number, maxLevel: number): BattleSkillRuntimeConfig {
    if (!Number.isSafeInteger(level) || level <= maxLevel) throw new Error(`[EndlessEntryGrowth] 武器突破等级非法: ${level}`);
    /** 突破等级及已完成的五级节点数。 */
    const extra = level - maxLevel, milestones = Math.floor(extra / 5);
    /** 浅拷贝后仅替换成长字段的数组。 */
    const config: BattleSkillRuntimeConfig = { ...base, level };
    /** 读取原满级配置的数值；固定字段缺失直接暴露错误。 */
    const number = (field: string) => {
        /** 原配置可能为单值或等级数组，原满级取末项。 */
        const raw = base[field];
        const value = Array.isArray(raw) ? raw[raw.length - 1] : raw;
        if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`[EndlessEntryGrowth] 成长字段非法: skill=${base.skillId}, field=${field}`);
        return value;
    };
    /** 等级数组仅保留本级数值，现有技能读取器自动使用该值。 */
    const scale = (field: string, ratio: number) => { config[field] = [number(field) * ratio]; };
    switch (base.skillId) {
        case 1001:
            config.waveCountByLevel = [Math.floor(number('waveCountByLevel') * (1 + 0.1 * extra) + 0.000001)];
            config.waveInterval = Math.max(0.01, number('waveInterval') / (1 + 0.2 * milestones));
            break;
        case 1002:
            scale('damageByLevel', 1 + 0.1 * extra);
            config.jumpCountByLevel = [number('jumpCountByLevel') + milestones];
            break;
        case 1003:
            config.cooldownByLevel = [Math.max(0.2, number('cooldownByLevel') / (1 + 0.1 * extra))];
            scale('hitLength', 1 + 0.1 * milestones);
            break;
        case 1005: scale('rotateSpeedByLevel', 1 + 0.1 * extra); break;
        case 1006:
            config.waveCountByLevel = [number('waveCountByLevel') + extra];
            config.waveInterval = Math.max(0.01, number('waveInterval') / (1 + 0.05 * extra));
            config.projectileInterval = Math.max(0.01, number('projectileInterval') / (1 + 0.05 * extra));
            break;
        case 1007: scale('dotDuration', 1 + 0.1 * extra); break;
        case 1008:
            scale('damageByLevel', 1 + 0.05 * extra);
            config.burstKnockbackDistance = number('burstKnockbackDistance') * (1 + 0.05 * extra);
            break;
        case 1009:
            scale('damageByLevel', 1 + 0.05 * extra);
            config.projectileCountByLevel = [number('projectileCountByLevel') + milestones];
            break;
        case 1010: config.cooldownByLevel = [Math.max(0.2, number('cooldownByLevel') / (1 + 0.1 * extra))]; break;
        case 1011:
            scale('damageByLevel', 1 + 0.1 * extra);
            config.projectileCountByLevel = [number('projectileCountByLevel') + milestones];
            break;
        default: throw new Error(`[EndlessEntryGrowth] 未配置武器突破规则: skillId=${base.skillId}`);
    }
    config.desc = buildEndlessWeaponDescription(base.skillId, extra);
    // 组件施放读取原表字段，描述读取别名；两者必须使用同一份突破数值。
    config.damage = config.damageByLevel;
    config.cooldown = config.cooldownByLevel;
    return config;
}
