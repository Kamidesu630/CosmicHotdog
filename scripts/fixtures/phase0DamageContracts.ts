/** 历史公式测试保留旧版数值校验。 */
export function requireFinite(value: unknown, name: string) {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`[Phase0] ${name}必须是有限数值: ${value}`);
    return value;
}

/** Phase 0 仅声明施法进攻快照，不引用现有 HeroStats。 */
export interface CastContext {
    /** 本次施法唯一编号 */
    readonly castId: number;
    /** 技能编号 */
    readonly skillId: number;
    /** 锁定技能等级 */
    readonly skillLevel: number;
    /** 原始配置版本 */
    readonly configVersion: string;
    /** 属性快照版本 */
    readonly attackerStatsVersion: number;
    /** 唯一进攻采样策略 */
    readonly snapshotPolicy: 'onCast';
    /** 角色最终攻击 */
    readonly attack: number;
    /** 锁定暴击率，单位为百分点 */
    readonly critRatePct: number;
    /** 额外暴伤百分比 */
    readonly critBonusPct: number;
    /** 技能原始基础伤害 */
    readonly baseSkillDamage: number;
    /** 显式攻击继承系数 */
    readonly attackCoefficient: number;
    /** 已锁定的特殊转伤结果 */
    readonly specialDamage: number;
    /** 特殊转伤原始输入，用于追踪 */
    readonly specialInputs: Readonly<Record<string, number>>;
    /** 技能自身倍率 */
    readonly skillMultiplier: number;
    /** 武器增伤倍率 */
    readonly weaponDamageMultiplier: number;
    /** 技能增伤倍率 */
    readonly skillDamageMultiplier: number;
    /** 施法者条件增伤倍率 */
    readonly casterConditionalMultiplier: number;
    /** 是否允许本次命中暴击 */
    readonly allowCrit: boolean;
    /** 锁定技能几何与行为数值，允许 -1 哨兵 */
    readonly payload: Readonly<Record<string, number>>;
}

/** 每次命中重新读取目标数据，且不读取施法者组件。 */
export interface HitContext {
    /** 唯一施法快照 */
    readonly cast: CastContext;
    /** 当前施法内独立命中编号 */
    readonly hitId: number;
    /** 目标编号 */
    readonly targetId: string;
    /** 实时目标护甲 */
    readonly targetArmor: number;
    /** 实时目标易伤倍率 */
    readonly targetDamageTakenMultiplier: number;
    /** 当前目标生命 */
    readonly targetHp: number;
    /** 当前数值护盾 */
    readonly targetShield: number;
    /** 直玩模式等最低保留生命 */
    readonly minimumHp: number;
    /** 当前是否无敌 */
    readonly invincible: boolean;
    /** 当前是否有一次性阻挡器 */
    readonly hasBlocker: boolean;
    /** 实时目标状态，只用冻结数组，不使用可变 Set */
    readonly targetStates: readonly string[];
}

/** 非负整数编号必须显式提供。 */
function requireId(value: number, name: string) {
    if (!Number.isSafeInteger(value) || value < 0) throw new Error(`[Phase0] ${name}必须为非负整数`);
}

/** 数值对象深拷贝冻结，不能带组件或数组等可变对象。 */
function freezeNumbers(input: Readonly<Record<string, number>>) {
    /** 独立数值副本 */
    const result: Record<string, number> = Object.create(null);
    for (const key of Object.keys(input)) result[key] = requireFinite(input[key], `快照字段${key}`);
    return Object.freeze(result);
}

/** 建立施法快照，不预先计算完整最终伤害。 */
export function createCastContext(input: CastContext): CastContext {
    requireId(input.castId, '施法编号');
    requireId(input.attackerStatsVersion, '属性版本');
    if (!Number.isSafeInteger(input.skillId) || input.skillId < 1 || !Number.isSafeInteger(input.skillLevel) || input.skillLevel < 1
        || !input.configVersion || input.snapshotPolicy !== 'onCast') throw new Error('[Phase0] 技能身份或快照策略非法');
    for (const key of ['attack', 'critRatePct', 'critBonusPct', 'baseSkillDamage', 'attackCoefficient', 'specialDamage',
        'skillMultiplier', 'weaponDamageMultiplier', 'skillDamageMultiplier', 'casterConditionalMultiplier'] as const) {
        if (requireFinite(input[key], key) < 0) throw new Error(`[Phase0] 进攻快照字段不能为负: ${key}`);
    }
    if (input.critRatePct > 100 || typeof input.allowCrit !== 'boolean') throw new Error('[Phase0] 暴击契约非法');
    return Object.freeze({ castId: input.castId, skillId: input.skillId, skillLevel: input.skillLevel,
        configVersion: input.configVersion, attackerStatsVersion: input.attackerStatsVersion, snapshotPolicy: input.snapshotPolicy,
        attack: input.attack, critRatePct: input.critRatePct, critBonusPct: input.critBonusPct,
        baseSkillDamage: input.baseSkillDamage, attackCoefficient: input.attackCoefficient, specialDamage: input.specialDamage,
        skillMultiplier: input.skillMultiplier, weaponDamageMultiplier: input.weaponDamageMultiplier,
        skillDamageMultiplier: input.skillDamageMultiplier, casterConditionalMultiplier: input.casterConditionalMultiplier,
        allowCrit: input.allowCrit, specialInputs: freezeNumbers(input.specialInputs), payload: freezeNumbers(input.payload) });
}

/** 目标每次命中独立采样；既有施法快照不可替换。 */
export function createHitContext(input: HitContext): HitContext {
    requireId(input.hitId, '命中编号');
    if (!Object.isFrozen(input.cast) || !Object.isFrozen(input.cast.payload) || !Object.isFrozen(input.cast.specialInputs)
        || !input.targetId) throw new Error('[Phase0] 命中必须使用不可变施法快照和目标编号');
    for (const key of ['targetArmor', 'targetDamageTakenMultiplier', 'targetHp', 'targetShield', 'minimumHp'] as const) {
        if (requireFinite(input[key], key) < 0) throw new Error(`[Phase0] 目标快照字段不能为负: ${key}`);
    }
    if (input.minimumHp > input.targetHp || typeof input.invincible !== 'boolean' || typeof input.hasBlocker !== 'boolean') {
        throw new Error('[Phase0] 目标保护状态非法');
    }
    if (input.targetStates.some(state => typeof state !== 'string')) throw new Error('[Phase0] 目标状态必须为稳定标签');
    return Object.freeze({ cast: input.cast, hitId: input.hitId, targetId: input.targetId,
        targetArmor: input.targetArmor, targetDamageTakenMultiplier: input.targetDamageTakenMultiplier,
        targetHp: input.targetHp, targetShield: input.targetShield, minimumHp: input.minimumHp,
        invincible: input.invincible, hasBlocker: input.hasBlocker, targetStates: Object.freeze([...input.targetStates]) });
}
