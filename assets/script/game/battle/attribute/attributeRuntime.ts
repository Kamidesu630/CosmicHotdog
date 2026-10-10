import { calculateAttribute, compareModifier, compareStableId, modifierGroupKey } from './attributeCalculator';
import type { AttributeCalculation, AttributeKey, AttributeModifier, AttributeQuery, AttributeRule } from './attributeTypes';

/** 对外只提供数值与版本，不暴露可变组件。 */
export interface AttributeSnapshot {
    /** 已完成事务的属性版本 */
    readonly statsVersion: number;
    /** 不可变最终属性 */
    readonly values: Readonly<Partial<Record<AttributeKey, number>>>;
    /** 不可变来源轨迹 */
    readonly traces: Readonly<Partial<Record<AttributeKey, AttributeCalculation>>>;
}

/** 生命周期由变更驱动，查询缓存命中时不遍历 Modifier。 */
export class AttributeRuntime {
    /** 角色基础配置 */
    private readonly bases: Readonly<Partial<Record<AttributeKey, number>>>;
    /** 属性规则配置 */
    private readonly rules: Readonly<Partial<Record<AttributeKey, AttributeRule>>>;
    /** 当前有效及互斥候选实例 */
    private modifiers: readonly AttributeModifier[] = Object.freeze([]);
    /** 已完成事务版本 */
    private version = 0;
    /** 单调递增战斗时间 */
    private now = 0;
    /** 按查询作用域缓存结果 */
    private readonly cache = new Map<string, AttributeSnapshot>();
    /** 最近一次缓存失效前累计重算次数，用于性能验收 */
    private calculationCount = 0;

    constructor(bases: Partial<Record<AttributeKey, number>>, rules: Partial<Record<AttributeKey, AttributeRule>>) {
        /** 基础键集合 */
        const keys = Object.keys(bases) as AttributeKey[];
        /** 规则的独立不可变副本 */
        const clonedRules: Partial<Record<AttributeKey, AttributeRule>> = {};
        for (const key of keys) {
            /** 属性规则 */
            const rule = rules[key] as AttributeRule;
            clonedRules[key] = Object.freeze({ ...rule, softCap: rule.softCap === null ? null : Object.freeze({
                start: rule.softCap.start, segments: Object.freeze(rule.softCap.segments.map(segment => Object.freeze({ ...segment }))),
            }) });
        }
        this.bases = Object.freeze({ ...bases });
        this.rules = Object.freeze(clonedRules);
    }

    /** 当前版本由来源事务及过期变更推进。 */
    public get statsVersion() { return this.version; }

    /** 只读性能计数，不在战斗中输出日志。 */
    public get recomputationCount() { return this.calculationCount; }

    /** 原子替换一组来源，适用于词条升级与装备更换。 */
    public replaceSource(sourceId: string, incoming: readonly AttributeModifier[]) {
        /** 冻结新实例 */
        const replacement = incoming.map(modifier => {
            return Object.freeze({ ...modifier, scope: Object.freeze({ ...modifier.scope }),
                requiredTags: Object.freeze([...modifier.requiredTags]) });
        });
        /** 候选事务，不写入旧状态 */
        const candidate = [...this.modifiers.filter(modifier => modifier.sourceId !== sourceId), ...replacement];
        /** 组级生命周期索引 */
        const groups = new Map<string, AttributeModifier[]>();
        for (const modifier of candidate) {
            /** 堆叠组 */
            const key = modifierGroupKey(modifier);
            /** 已收集实例 */
            const group = groups.get(key);
            if (group === undefined) groups.set(key, [modifier]);
            else group.push(modifier);
        }
        /** 整理叠加及刷新结果后提交 */
        const normalized: AttributeModifier[] = [];
        for (let group of groups.values()) {
            /** 堆叠规则基准 */
            const first = group[0];
            if (first.stackPolicy === 'REFRESH') {
                /** 同来源最新刷新 */
                const refreshed = new Map<string, AttributeModifier>();
                for (const modifier of group) {
                    /** 旧刷新实例 */
                    const previous = refreshed.get(modifier.sourceId);
                    if (previous === undefined || modifier.startsAt > previous.startsAt
                        || modifier.startsAt === previous.startsAt && compareModifier(modifier, previous) < 0) refreshed.set(modifier.sourceId, modifier);
                }
                group = Array.from(refreshed.values());
            }
            if (first.stackPolicy === 'STACK') {
                if (first.timing === 'shared') {
                    /** 本组最近触发的计时边界 */
                    const latest = [...group].sort((left, right) => right.startsAt - left.startsAt || compareModifier(left, right))[0];
                    group = group.map(modifier => Object.freeze({ ...modifier, expiresAt: latest.expiresAt }));
                }
                if (group.length > first.maxStacks) {
                    group.sort((left, right) => {
                        /** 左层到期时间 */
                        const leftExpiry = left.expiresAt === null ? Infinity : left.expiresAt;
                        /** 右层到期时间 */
                        const rightExpiry = right.expiresAt === null ? Infinity : right.expiresAt;
                        return leftExpiry === rightExpiry ? compareModifier(left, right) : leftExpiry - rightExpiry;
                    });
                    // 被超限替换的层永久移除，不能在其他层到期后重新生效。
                    group = group.slice(group.length - first.maxStacks);
                }
            }
            normalized.push(...group);
        }
        normalized.sort(compareModifier);
        if (JSON.stringify(normalized) === JSON.stringify(this.modifiers)) return;
        this.modifiers = Object.freeze(normalized);
        this.version++;
        this.cache.clear();
    }

    /** 撤销来源也是一次原子事务。 */
    public removeSource(sourceId: string) { this.replaceSource(sourceId, []); }

    /** 临时Buff触发添加单实例；整组词条升级仍使用replaceSource。 */
    public addModifier(modifier: AttributeModifier) {
        /** 同来源已经存续的其他实例，不把STACK误当成整组替换 */
        const existing = this.modifiers.filter(item => item.sourceId === modifier.sourceId && item.modifierId !== modifier.modifierId);
        this.replaceSource(modifier.sourceId, [...existing, modifier]);
    }

    /** 时间由战斗调度器驱动；未发生到期时不使快照失效。 */
    public advanceTime(now: number) {
        this.now = now;
        /** 仍然存续的实例 */
        const remaining = this.modifiers.filter(modifier => modifier.expiresAt === null || modifier.expiresAt > now);
        if (remaining.length === this.modifiers.length) return;
        this.modifiers = Object.freeze(remaining);
        this.version++;
        this.cache.clear();
    }

    /** 查询环境变化使用独立缓存；时间以 advanceTime 为唯一入口。 */
    public getSnapshot(query: Omit<AttributeQuery, 'now'>): AttributeSnapshot {
        /** 查询缓存索引，排列顺序不影响缓存命中 */
        const cacheKey = JSON.stringify([query.scopes.map(scope => [scope.kind, scope.id]).sort((left, right) => compareStableId(JSON.stringify(left), JSON.stringify(right))),
            [...query.tags].sort(compareStableId), [...query.conditions].sort(compareStableId)]);
        /** 已计算快照 */
        const cached = this.cache.get(cacheKey);
        if (cached !== undefined) return cached;
        /** 本次属性数值 */
        const values: Partial<Record<AttributeKey, number>> = {};
        /** 本次轨迹 */
        const traces: Partial<Record<AttributeKey, AttributeCalculation>> = {};
        for (const key of Object.keys(this.bases) as AttributeKey[]) {
            /** 当前属性规则 */
            const rule = this.rules[key] as AttributeRule;
            /** 单属性结果 */
            const result = calculateAttribute(key, this.bases[key] as number, this.modifiers, { ...query, now: this.now }, rule);
            values[key] = result.value;
            traces[key] = result;
        }
        this.calculationCount++;
        /** 完整不可变快照 */
        const snapshot = Object.freeze({ statsVersion: this.version, values: Object.freeze(values), traces: Object.freeze(traces) });
        // 条件组合可能不断变化，独立原型缓存最多保留128个查询。
        if (this.cache.size >= 128) {
            /** 最早缓存项 */
            const firstKey = this.cache.keys().next().value as string;
            this.cache.delete(firstKey);
        }
        this.cache.set(cacheKey, snapshot);
        return snapshot;
    }
}
