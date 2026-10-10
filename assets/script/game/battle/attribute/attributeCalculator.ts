import type { AttributeCalculation, AttributeKey, AttributeLayer, AttributeLayerTrace, AttributeModifier, AttributeQuery, AttributeRule } from './attributeTypes';

/** 使用代码点字典序，不依赖系统语言环境。 */
export function compareStableId(left: string, right: string) {
    return left < right ? -1 : left > right ? 1 : 0;
}

/** 同优先级按来源及实例编号稳定决议。 */
export function compareModifier(left: AttributeModifier, right: AttributeModifier) {
    return right.priority - left.priority || compareStableId(left.sourceId, right.sourceId)
        || compareStableId(left.modifierId, right.modifierId);
}

/** 堆叠组包含计算层，局外局内不会相互排斥。 */
export function modifierGroupKey(modifier: AttributeModifier) {
    return JSON.stringify([modifier.layer, modifier.stackGroup, modifier.scope.kind, modifier.scope.id, modifier.attributeKey]);
}

/** 匹配来源、对象、标签与条件。 */
function matchesQuery(modifier: AttributeModifier, query: AttributeQuery) {
    return query.scopes.some(scope => scope.kind === modifier.scope.kind && scope.id === modifier.scope.id)
        && modifier.requiredTags.every(tag => query.tags.includes(tag))
        && (modifier.condition === null || query.conditions.includes(modifier.condition));
}

/** 有效实例集决议；原始输入不修改。 */
export function selectActiveModifiers(modifiers: readonly AttributeModifier[], query: AttributeQuery) {
    /** 待决议的分组 */
    const groups = new Map<string, AttributeModifier[]>();
    for (const modifier of modifiers) {
        if (modifier.startsAt > query.now || !matchesQuery(modifier, query)) continue;
        /** 分组索引 */
        const key = modifierGroupKey(modifier);
        /** 当前组 */
        const group = groups.get(key);
        if (group === undefined) groups.set(key, [modifier]);
        else group.push(modifier);
    }
    /** 生效实例 */
    const active: AttributeModifier[] = [];
    for (const group of groups.values()) {
        /** 组规则 */
        const first = group[0];
        /** 刷新只保留同来源最新触发；旧实例不会在新实例到期后复活 */
        let candidates = group;
        if (first.stackPolicy === 'REFRESH') {
            /** 同来源最新触发索引 */
            const refreshed = new Map<string, AttributeModifier>();
            for (const modifier of group) {
                /** 已记录的触发 */
                const previous = refreshed.get(modifier.sourceId);
                if (previous === undefined || modifier.startsAt > previous.startsAt
                    || modifier.startsAt === previous.startsAt && compareModifier(modifier, previous) < 0) refreshed.set(modifier.sourceId, modifier);
            }
            candidates = Array.from(refreshed.values());
        }
        /** 共享计时以最近触发层的到期时间为准 */
        const latest = [...candidates].sort((left, right) => right.startsAt - left.startsAt || compareModifier(left, right))[0];
        candidates = candidates.filter(modifier => {
            /** 本次到期时间 */
            const expiresAt = first.stackPolicy === 'STACK' && first.timing === 'shared' ? latest.expiresAt : modifier.expiresAt;
            return expiresAt === null || expiresAt > query.now;
        });
        candidates.sort(compareModifier);
        if (first.stackPolicy === 'REPLACE') candidates = candidates.slice(0, 1);
        if (first.stackPolicy === 'MAX') {
            candidates.sort((left, right) => (first.maxDirection === 'higher' ? right.value - left.value : left.value - right.value) || compareModifier(left, right));
            candidates = candidates.slice(0, 1);
        }
        if (first.stackPolicy === 'STACK' && candidates.length > first.maxStacks) {
            candidates.sort((left, right) => {
                /** 永久层在到期比较中排在最后 */
                const leftExpiry = left.expiresAt === null ? Infinity : left.expiresAt;
                /** 右侧层到期时间 */
                const rightExpiry = right.expiresAt === null ? Infinity : right.expiresAt;
                return leftExpiry === rightExpiry ? compareModifier(left, right) : leftExpiry - rightExpiry;
            });
            candidates = candidates.slice(candidates.length - first.maxStacks);
        }
        active.push(...candidates);
    }
    return active.sort(compareModifier);
}

/** 单层完整计算，不提前做软阈值或硬钳制。 */
function calculateLayer(input: number, layer: AttributeLayer, active: readonly AttributeModifier[]): AttributeLayerTrace {
    /** 本层生效实例 */
    const modifiers = active.filter(modifier => modifier.layer === layer);
    /** 本层基础覆盖胜出者 */
    const baseOverride = modifiers.find(modifier => modifier.overrideStage === 'BASE');
    /** 本层结算前覆盖胜出者 */
    const preCapOverride = modifiers.find(modifier => modifier.overrideStage === 'PRE_CAP');
    /** 固定池 */
    let flat = 0;
    /** 百分比池 */
    let addPercent = 0;
    /** 独立乘区池，使用无原型对象避免组名污染 */
    const multiplierGroups: Record<string, number> = Object.create(null);
    for (const modifier of modifiers) {
        if (modifier.operation === 'FLAT') flat += modifier.value;
        if (modifier.operation === 'ADD_PERCENT') addPercent += modifier.value;
        if (modifier.operation === 'MULTIPLY') {
            /** 显式乘区 */
            const key = modifier.multiplierGroup as string;
            if (!Object.prototype.hasOwnProperty.call(multiplierGroups, key)) multiplierGroups[key] = 0;
            multiplierGroups[key] += modifier.value;
        }
    }
    /** 当前层数值 */
    let output = ((baseOverride === undefined ? input : baseOverride.value) + flat) * Math.max(0, 1 + addPercent / 100);
    for (const key of Object.keys(multiplierGroups).sort(compareStableId)) {
        /** 同组加算后的倍率 */
        const multiplier = 1 + multiplierGroups[key] / 100;
        output *= multiplier;
    }
    if (preCapOverride !== undefined) output = preCapOverride.value;
    return Object.freeze({ layer, input, activeIds: Object.freeze(modifiers.map(modifier => modifier.modifierId)),
        baseOverrideId: baseOverride === undefined ? null : baseOverride.modifierId,
        preCapOverrideId: preCapOverride === undefined ? null : preCapOverride.modifierId,
        flat, addPercent, multiplierGroups: Object.freeze(multiplierGroups), output });
}

/** 强制边界及最后取整，最终覆盖也不能绕过。 */
function hardClamp(value: number, rule: AttributeRule) {
    /** 已钳制数值 */
    let result = Math.max(rule.min, rule.max === null ? value : Math.min(rule.max, value));
    if (rule.rounding === 'floor') result = Math.floor(result);
    if (rule.rounding === 'round') result = Math.round(result);
    return Math.max(rule.min, rule.max === null ? result : Math.min(rule.max, result));
}

/** 双层末尾只做一次软阈值。 */
function applySoftCap(value: number, rule: AttributeRule) {
    /** 可选分段规则 */
    const cap = rule.softCap;
    if (cap === null) return value;
    /** 分段起点 */
    let start = cap.start;
    /** 分段累计输出 */
    let result = cap.start;
    /** 按配置曲线分段计算 */
    for (let index = 0; index < cap.segments.length; index++) {
        /** 当前曲线段 */
        const segment = cap.segments[index];
        if (value > start) result += (Math.min(value, segment.until === null ? value : segment.until) - start) * segment.slope;
        if (segment.until !== null) start = segment.until;
    }
    return value <= cap.start ? value : result;
}

/** 无引擎依赖的独立计算入口，提供完整来源轨迹。 */
export function calculateAttribute(key: AttributeKey, base: number, modifiers: readonly AttributeModifier[], query: AttributeQuery, rule: AttributeRule): AttributeCalculation {
    /** 属性生效集 */
    const active = selectActiveModifiers(modifiers, query).filter(modifier => modifier.attributeKey === key);
    /** 局外层结果 */
    const outGame = calculateLayer(base, 'outGame', active);
    /** 局内层以局外结果为输入 */
    const inGame = calculateLayer(outGame.output, 'inGame', active);
    /** 双层后的软阈值结果 */
    const afterSoftCap = applySoftCap(inGame.output, rule);
    /** 最终覆盖统一跨层决议 */
    const finalOverride = active.find(modifier => modifier.overrideStage === 'FINAL');
    /** 普通结果必须先经过合法边界 */
    const capped = hardClamp(afterSoftCap, rule);
    return Object.freeze({ value: hardClamp(finalOverride === undefined ? capped : finalOverride.value, rule),
        layers: Object.freeze([outGame, inGame]), beforeSoftCap: inGame.output, afterSoftCap,
        finalOverrideId: finalOverride === undefined ? null : finalOverride.modifierId });
}
