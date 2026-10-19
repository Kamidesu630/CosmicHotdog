/** 统一属性键，攻击范围与固定冷却缩减保留独立量纲。 */
export type AttributeKey = 'attack' | 'maxHp' | 'armor' | 'moveSpeed' | 'critRate' | 'critDamage'
    | 'attackInterval' | 'skillRange' | 'duration' | 'cooldownSpeed' | 'activeCooldownSpeed'
    | 'projectileCount' | 'pickupRange' | 'hpRegen' | 'expGain' | 'goldGain' | 'projectileSpeed'
    | 'weaponDamageBonus' | 'skillDamageBonus' | 'attackRange' | 'cooldownReduction' | 'damageReduction';

/** 配置加载时也校验稳定键，不能只依赖编译期类型。 */
export const ATTRIBUTE_KEYS: readonly AttributeKey[] = Object.freeze(['attack', 'maxHp', 'armor', 'moveSpeed', 'critRate', 'critDamage',
    'attackInterval', 'skillRange', 'duration', 'cooldownSpeed', 'activeCooldownSpeed', 'projectileCount', 'pickupRange',
    'hpRegen', 'expGain', 'goldGain', 'projectileSpeed', 'weaponDamageBonus', 'skillDamageBonus', 'attackRange', 'cooldownReduction', 'damageReduction']);

/** 属性来源只负责追踪，计算层必须显式指定。 */
export type AttributeSource = 'heroBase' | 'equipment' | 'outGameProgress' | 'heroPassive'
    | 'inGameEntry' | 'temporaryBuff' | 'conditional';

/** 两个计算层使用相同流水线。 */
export type AttributeLayer = 'outGame' | 'inGame';

/** 数值操作与实例堆叠相互独立。 */
export type ModifierOperation = 'FLAT' | 'ADD_PERCENT' | 'MULTIPLY' | 'OVERRIDE';

/** 实例的互斥及计时规则。 */
export type ModifierStackPolicy = 'ADD' | 'REFRESH' | 'REPLACE' | 'MAX' | 'STACK';

/** 显式作用对象，角色作用域可供其技能查询使用。 */
export interface AttributeScope {
    /** 对象类型 */
    readonly kind: 'character' | 'weapon' | 'skill' | 'target';
    /** 对象稳定编号 */
    readonly id: string;
}

/** 一个不可变修正实例，百分比使用 30 表示 30%。 */
export interface AttributeModifier {
    /** 实例唯一编号 */
    readonly modifierId: string;
    /** 可整组替换的来源编号 */
    readonly sourceId: string;
    /** 来源类别 */
    readonly sourceType: AttributeSource;
    /** 属性键 */
    readonly attributeKey: AttributeKey;
    /** 局外或局内层 */
    readonly layer: AttributeLayer;
    /** 数值操作 */
    readonly operation: ModifierOperation;
    /** 有限数值 */
    readonly value: number;
    /** 互斥优先级，较高者先胜出 */
    readonly priority: number;
    /** 堆叠组编号 */
    readonly stackGroup: string;
    /** 堆叠策略 */
    readonly stackPolicy: ModifierStackPolicy;
    /** 同组层数上限 */
    readonly maxStacks: number;
    /** 独立或共享到期时间 */
    readonly timing: 'independent' | 'shared';
    /** 超限拒绝或替换最早到期层 */
    readonly overflowPolicy: 'reject' | 'replaceEarliest';
    /** 生效战斗时间 */
    readonly startsAt: number;
    /** 到期战斗时间，null 表示永久 */
    readonly expiresAt: number | null;
    /** 作用对象 */
    readonly scope: AttributeScope;
    /** 所需技能标签 */
    readonly requiredTags: readonly string[];
    /** 所需条件标签，null 表示无条件 */
    readonly condition: string | null;
    /** 独立乘区编号，仅 MULTIPLY 必填 */
    readonly multiplierGroup: string | null;
    /** 覆盖阶段，仅 OVERRIDE 必填 */
    readonly overrideStage: 'BASE' | 'PRE_CAP' | 'FINAL' | null;
    /** 最终覆盖授权说明，非最终覆盖使用 null */
    readonly finalOverrideReason: string | null;
    /** MAX 的效果比较方向 */
    readonly maxDirection: 'higher' | 'lower';
}

/** 确定性的属性查询环境，不持有游戏组件。 */
export interface AttributeQuery {
    /** 当前战斗时间 */
    readonly now: number;
    /** 当前可匹配的对象 */
    readonly scopes: readonly AttributeScope[];
    /** 当前技能标签 */
    readonly tags: readonly string[];
    /** 当前已满足的条件 */
    readonly conditions: readonly string[];
}

/** 分段软阈值配置，最后一段可持续到无穷。 */
export interface AttributeSoftCap {
    /** 全额收益终点 */
    readonly start: number;
    /** 后续区间，null 终点表示末段无限延伸 */
    readonly segments: readonly { readonly until: number | null; readonly slope: number }[];
}

/** 只由调用方选择边界，Phase 0 不启用主方案建议的平衡参数。 */
export interface AttributeRule {
    /** 强制下限 */
    readonly min: number;
    /** 强制上限，null 表示无上限 */
    readonly max: number | null;
    /** 软阈值，null 表示线性 */
    readonly softCap: AttributeSoftCap | null;
    /** 最后取整方式 */
    readonly rounding: 'none' | 'floor' | 'round';
}

/** 单层计算轨迹。 */
export interface AttributeLayerTrace {
    /** 层编号 */
    readonly layer: AttributeLayer;
    /** 上一层输入 */
    readonly input: number;
    /** 生效实例编号 */
    readonly activeIds: readonly string[];
    /** 基础覆盖来源 */
    readonly baseOverrideId: string | null;
    /** 结算前覆盖来源 */
    readonly preCapOverrideId: string | null;
    /** 固定池 */
    readonly flat: number;
    /** 百分比池 */
    readonly addPercent: number;
    /** 独立乘区百分比 */
    readonly multiplierGroups: Readonly<Record<string, number>>;
    /** 层输出，尚未执行软阈值 */
    readonly output: number;
}

/** 完整属性结果及可定位轨迹。 */
export interface AttributeCalculation {
    /** 最终属性 */
    readonly value: number;
    /** 双层轨迹 */
    readonly layers: readonly AttributeLayerTrace[];
    /** 软阈值前值 */
    readonly beforeSoftCap: number;
    /** 软阈值后值 */
    readonly afterSoftCap: number;
    /** 最终特权覆盖实例 */
    readonly finalOverrideId: string | null;
}
