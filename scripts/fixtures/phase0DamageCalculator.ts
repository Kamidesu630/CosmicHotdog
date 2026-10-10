import { requireFinite } from './phase0DamageContracts';
import type { CastContext, HitContext } from './phase0DamageContracts';

/** 首轮三项特殊机制固定保持旧口径，不提供默默切换的默认值。 */
export interface Phase0HitPolicy {
    /** 连锁跳跃序号，从0开始 */
    readonly jumpIndex: number;
    /** 原基础伤害衰减比例，0.2 表示保留80% */
    readonly damageDecay: number;
    /** 目标已眩晕时只加成技能原始伤害的百分比 */
    readonly stunnedBaseBonusPct: number;
}

/** 独立模拟结果不写入单位、不触发事件、不替换战斗入口。 */
export interface Phase0DamageResult {
    /** 唯一事件标识 */
    readonly eventId: string;
    /** 属性快照版本 */
    readonly statsVersion: number;
    /** 本次原始伤害及转伤 */
    readonly rawDamage: number;
    /** 护甲前伤害 */
    readonly preArmorDamage: number;
    /** 护甲后伤害 */
    readonly mitigatedDamage: number;
    /** 数值护盾实际吸收量 */
    readonly shieldAbsorbed: number;
    /** 实际生命损失 */
    readonly actualHpLost: number;
    /** 过量伤害，不含直玩保护挡掉的部分 */
    readonly overkillDamage: number;
    /** 直玩等保护挡下的损失 */
    readonly protectedDamage: number;
    /** 首轮金钟罩兼容使用的旧返回口径 */
    readonly legacyReturnedDamage: number;
    /** 独立命中是否暴击 */
    readonly wasCritical: boolean;
    /** 是否由一次性阻挡器阻挡 */
    readonly blocked: boolean;
    /** 是否应消耗阻挡器 */
    readonly consumeBlocker: boolean;
    /** 是否击杀 */
    readonly killed: boolean;
    /** 本事件攻击继承次数 */
    readonly attackApplications: number;
    /** 本事件技能增伤构建次数 */
    readonly skillBonusApplications: number;
}

/** 纯函数只接受快照与显式随机样本，不读取全局战斗状态。 */
export function calculatePhase0Damage(hit: HitContext, policy: Phase0HitPolicy, randomSample: number): Phase0DamageResult {
    if (!Object.isFrozen(hit) || !Object.isFrozen(hit.cast)) throw new Error('[Phase0] 伤害输入必须为不可变上下文');
    if (!Number.isSafeInteger(policy.jumpIndex) || policy.jumpIndex < 0
        || !Number.isFinite(policy.damageDecay) || policy.damageDecay < 0
        || !Number.isFinite(policy.stunnedBaseBonusPct) || policy.stunnedBaseBonusPct < 0) throw new Error('[Phase0] 兼容伤害策略非法');
    if (!Number.isFinite(randomSample) || randomSample < 0 || randomSample >= 1) throw new Error('[Phase0] 暴击样本必须在[0,1)');
    /** 本次进攻快照 */
    const cast = hit.cast;
    /** 旧连锁只衰减技能配置基础伤害 */
    let baseDamage = cast.baseSkillDamage * Math.pow(Math.max(0, 1 - policy.damageDecay), policy.jumpIndex);
    if (hit.targetStates.includes('stun')) baseDamage *= 1 + policy.stunnedBaseBonusPct / 100;
    /** 特殊转伤与攻击都只加一次 */
    const rawDamage = requireFinite(baseDamage + cast.attack * cast.attackCoefficient + cast.specialDamage, '原始伤害');
    /** 每次命中用锁定暴击数值独立随机 */
    const wasCritical = cast.allowCrit && randomSample * 100 < cast.critRatePct;
    /** 所有施法者乘区均来自锁定快照 */
    const preArmorDamage = requireFinite(rawDamage * cast.skillMultiplier * cast.weaponDamageMultiplier
        * cast.skillDamageMultiplier * cast.casterConditionalMultiplier * hit.targetDamageTakenMultiplier
        * (wasCritical ? 1 + cast.critBonusPct / 100 : 1), '护甲前伤害');
    /** 死亡及无敌不给护盾和冰甲造成消耗 */
    const canTakeDamage = hit.targetHp > 0 && !hit.invincible;
    /** 目标实时护甲 */
    const mitigatedDamage = canTakeDamage ? requireFinite(preArmorDamage * 100 / (hit.targetArmor + 100), '护甲后伤害') : 0;
    /** 数值护盾先于冰甲 */
    const shieldAbsorbed = Math.min(hit.targetShield, mitigatedDamage);
    /** 穿盾余伤 */
    const remaining = mitigatedDamage - shieldAbsorbed;
    /** 冰甲只在余伤为正时消耗 */
    const blocked = hit.hasBlocker && remaining > 0;
    /** 可进入扣血的伤害 */
    const hpDamage = blocked ? 0 : remaining;
    /** 按生命和直玩最低生命截断 */
    const actualHpLost = Math.min(hpDamage, hit.targetHp - hit.minimumHp);
    /** 真正超过剩余生命的部分 */
    const overkillDamage = Math.max(0, hpDamage - hit.targetHp);
    return Object.freeze({ eventId: `${cast.castId}:${hit.hitId}`, statsVersion: cast.attackerStatsVersion,
        rawDamage, preArmorDamage, mitigatedDamage, shieldAbsorbed, actualHpLost, overkillDamage,
        protectedDamage: hpDamage - actualHpLost - overkillDamage,
        legacyReturnedDamage: hpDamage, wasCritical, blocked, consumeBlocker: blocked,
        killed: hit.targetHp > 0 && hit.targetHp - actualHpLost <= 0,
        attackApplications: cast.attackCoefficient > 0 ? 1 : 0, skillBonusApplications: 1 });
}

/** 金钟罩首轮只使用旧返回口径，不拿实际扣血替代。 */
export function calculateLegacyShieldConversion(results: readonly Phase0DamageResult[], ratio: number) {
    if (requireFinite(ratio, '转盾比例') < 0) throw new Error('[Phase0] 转盾比例不能为负');
    /** 同一事件不得重复计入转盾 */
    const events = new Set<string>();
    /** 旧口径伤害总和 */
    let total = 0;
    for (const result of results) {
        if (events.has(result.eventId)) throw new Error(`[Phase0] 转盾事件重复: ${result.eventId}`);
        events.add(result.eventId);
        total += result.legacyReturnedDamage;
    }
    return requireFinite(total * ratio, '转盾结果');
}

/** 单次施法的开发态追踪批次，显式阻止同一命中二次结算。 */
export class Phase0DamageBatch {
    /** 已结算命中与完整结果 */
    private readonly results = new Map<number, Phase0DamageResult>();
    /** 批次关闭后禁止继续结算 */
    private closed = false;

    /** 不可变的同次施法快照 */
    constructor(private readonly cast: CastContext) {
        if (!Object.isFrozen(cast)) throw new Error('[Phase0] 批次必须绑定不可变施法快照');
    }

    /** 合法多段使用独立 hitId，重复编号显式报错。 */
    public resolve(hit: HitContext, policy: Phase0HitPolicy, randomSample: number) {
        if (this.closed || hit.cast !== this.cast) throw new Error('[Phase0] 施法批次已结束或快照不一致');
        if (this.results.has(hit.hitId)) throw new Error(`[Phase0] 命中已结算: ${this.cast.castId}:${hit.hitId}`);
        /** 本事件完整结果 */
        const result = calculatePhase0Damage(hit, policy, randomSample);
        this.results.set(hit.hitId, result);
        return result;
    }

    /** 返回冻结追踪列表，同时关闭本次施法。 */
    public finish() {
        this.closed = true;
        return Object.freeze(Array.from(this.results.values()));
    }
}

/** 动态冷却只累加已完成进度，不属于进攻快照。 */
export function advancePhase0Cooldown(progress: number, dt: number, baseCooldown: number, speedPercent: number, flatSeconds: number, activeSpeedPercent: number, minCooldown: number) {
    for (const [name, value] of Object.entries({ progress, dt, baseCooldown, speedPercent, flatSeconds, activeSpeedPercent, minCooldown })) requireFinite(value, name);
    if (progress < 0 || progress > 1 || dt < 0 || baseCooldown < 0 || minCooldown < 0
        || speedPercent <= -100 || activeSpeedPercent <= -100) throw new Error('[Phase0] 动态冷却参数非法');
    /** 当前冷却总秒数，0冷却哨兵直接完成 */
    const total = baseCooldown === 0 ? 0 : Math.max(minCooldown, baseCooldown / (1 + speedPercent / 100) - flatSeconds);
    requireFinite(total, '冷却总秒数');
    /** 保留旧进度，并应用当前倒计时速度 */
    const nextProgress = total === 0 ? 1 : Math.min(1, requireFinite(progress + dt * (1 + activeSpeedPercent / 100) / total, '冷却进度'));
    return Object.freeze({ progress: nextProgress, total, remaining: total * (1 - nextProgress) });
}
