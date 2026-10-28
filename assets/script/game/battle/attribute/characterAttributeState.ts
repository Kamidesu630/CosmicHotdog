import { AttributeRuntime, AttributeSnapshot } from './attributeRuntime';
import { calculateAttribute } from './attributeCalculator';
import { MAX_DAMAGE_REDUCTION_PERCENT } from '../damage/damageContracts';
import { ATTRIBUTE_KEYS, AttributeKey, AttributeLayer, AttributeModifier, AttributeRule, AttributeSource, ModifierOperation } from './attributeTypes';

/** 当前英雄配置及通用基础字段必须完整提供，禁止缺字段自动归零。 */
type CharacterBases = Pick<Record<AttributeKey, number>, 'attack' | 'critRate' | 'critDamage' | 'armor' | 'moveSpeed'
    | 'maxHp' | 'pickupRange' | 'hpRegen' | 'attackInterval' | 'attackRange' | 'skillRange'>;

/** 装备汇总必须提供全部六项属性，无装备时由装备系统明确返回零。 */
type EquipmentAttributes = Pick<Record<AttributeKey, number>, 'attack' | 'armor' | 'maxHp' | 'moveSpeed' | 'critRate' | 'critDamage'>;

/** 永久来源上下文，怪物不使用英雄的双层属性状态。 */
interface SourceContext {
    /** 来源唯一键 */
    id: string;
    /** 来源类别 */
    type: AttributeSource;
    /** 计算层 */
    layer: AttributeLayer;
}

/** 对接既有加属性接口；词条事务替换来源，临时效果沿用现有生命周期。 */
export class CharacterAttributeState {
    /** 统一计算与版本缓存 */
    public readonly runtime: AttributeRuntime;
    /** 来源内部的属性修正值，升级反向扣除后不会残留旧等级 */
    private readonly sources = new Map<string, Map<string, AttributeModifier>>();
    /** 来源事务栈，允许词条更新内嵌效果列表 */
    private readonly contexts: SourceContext[] = [];
    /** 本次事务修改过的来源 */
    private readonly dirtySources = new Set<string>();
    /** 最终边界，角色属性在完整结算后向下取整，时间量单独保留秒单位 */
    private readonly rules: Record<AttributeKey, AttributeRule>;
    /** 角色作用域，所有来源使用同一个查询对象 */
    private readonly query = { scopes: [{ kind: 'character' as const, id: 'hero' }], tags: [], conditions: [] };
    /** 最近版本的不可变角色属性 */
    private snapshot: AttributeSnapshot;
    /** 按继承组合缓存功能属性，属性变化后失效。 */
    private readonly skillModifierCache = new Map<string, { version: number; percent: number; flat: number }>();

    /** 功能属性跨层加算，局内词条仅按技能绑定编号继承。 */
    public getSkillModifiers(key: AttributeKey, inheritBase: boolean, entryIds: readonly number[], inheritAllEntries = false) {
        /** 此技能继承组合的缓存编号 */
        const cacheKey = `${key}:${inheritBase}:${entryIds.join(',')}:${inheritAllEntries}`;
        /** 已聚合的属性修正 */
        const cached = this.skillModifierCache.get(cacheKey);
        if (cached !== undefined && cached.version === this.runtime.statsVersion) return cached;
        /** 各层百分比总和 */
        let percent = 0;
        /** 固定值总和，仅供冷却减秒和数量使用 */
        let flat = 0;
        for (const [sourceId, source] of this.sources) {
            /** 局内词条编号，与局外升级编号分开过滤 */
            const entryId = sourceId.startsWith('entry:') ? Number(sourceId.slice(6)) : null;
            if (entryId === null ? !inheritBase : !inheritAllEntries && !entryIds.includes(entryId)) continue;
            for (const modifier of source.values()) {
                if (modifier.attributeKey !== key) continue;
                if (modifier.operation === 'ADD_PERCENT') percent += modifier.value;
                else if (modifier.operation === 'FLAT') flat += modifier.value;
            }
        }
        /** 本版本的明确聚合结果 */
        const result = Object.freeze({ version: this.runtime.statsVersion, percent, flat });
        this.skillModifierCache.set(cacheKey, result);
        return result;
    }

    constructor(bases: CharacterBases) {
        /** 每个属性的明确基础值，倍率属性使用百分数基数 */
        const completeBases = {} as Record<AttributeKey, number>;
        this.rules = {} as Record<AttributeKey, AttributeRule>;
        for (const key of ATTRIBUTE_KEYS) {
            // 尚无基础配置的修正量属性以零为计算基数，不代替必填英雄字段。
            completeBases[key] = 0;
            this.rules[key] = { min: key === 'maxHp' ? 10 : 0, max: null, softCap: null,
                rounding: key === 'attackInterval' || key === 'duration' || key === 'cooldownReduction' ? 'none' : 'floor' };
        }
        for (const key of ['attack', 'critRate', 'critDamage', 'armor', 'moveSpeed', 'maxHp', 'pickupRange',
            'hpRegen', 'attackInterval', 'attackRange', 'skillRange'] as const) {
            completeBases[key] = bases[key];
        }
        completeBases.cooldownSpeed = 100;
        this.rules.damageReduction = { min: 0, max: MAX_DAMAGE_REDUCTION_PERCENT, softCap: null, rounding: 'floor' };
        completeBases.activeCooldownSpeed = 100;
        completeBases.skillDamageBonus = 100;
        completeBases.weaponDamageBonus = 100;
        this.runtime = new AttributeRuntime(completeBases, this.rules);
        this.snapshot = this.runtime.getSnapshot(this.query);
    }

    /** 所有角色 getter 只检查版本，不重复序列化或遍历来源。 */
    public get(key: AttributeKey) {
        if (this.snapshot.statsVersion !== this.runtime.statsVersion) this.snapshot = this.runtime.getSnapshot(this.query);
        /** 自然回血保持换算前的每秒取整粒度，避免低值恢复因精度提高而成倍增强 */
        const value = this.snapshot.values[key] as number;
        return key === 'hpRegen' ? Math.floor(value / 10) * 10 : value;
    }

    /** 经验与金币以本次拾取数量作为基础值，保持固定值加成的量纲。 */
    public calculateGain(key: 'expGain' | 'goldGain', amount: number) {
        return this.calculate(key, amount, 'floor');
    }

    /** 按本次技能或效果的基础值读取双层修正，不改变角色基础配置。 */
    public calculate(key: AttributeKey, base: number, rounding = this.rules[key].rounding) {
        /** 此属性的有效修正实例 */
        const modifiers: AttributeModifier[] = [];
        for (const source of this.sources.values()) {
            for (const modifier of source.values()) if (modifier.attributeKey === key) modifiers.push(modifier);
        }
        return calculateAttribute(key, base, modifiers, { ...this.query, now: 0 },
            { ...this.rules[key], rounding }).value;
    }

    /** 显式记录效果来源；直接调用加属性接口归入局内运行时来源。 */
    public begin(sourceType: string, sourceId: number) {
        this.contexts.push({ id: `${sourceType}:${sourceId}`, type: sourceType === 'outGameUpgrade' ? 'outGameProgress'
            : sourceType === 'entry' ? 'inGameEntry' : 'conditional',
            layer: sourceType === 'outGameUpgrade' ? 'outGame' : 'inGame' });
    }

    /** 外层词条事务结束后才发布新属性，避免反扣旧等级时生命短暂归零。 */
    public end() {
        this.contexts.pop();
        if (this.contexts.length === 0) this.flush();
    }

    /** 记录当前来源的增量；负数撤销原来源，不创建额外兼容来源。 */
    public add(key: AttributeKey, operation: 'FLAT' | 'ADD_PERCENT', value: number) {
        /** 当前明确来源 */
        const context = this.contexts.length === 0 ? { id: 'runtime:0', type: 'conditional' as const, layer: 'inGame' as const }
            : this.contexts[this.contexts.length - 1];
        /** 来源修正表 */
        const source = this.getSource(context.id);
        /** 同一属性操作在该来源内合并 */
        const id = `${key}:${operation}`;
        /** 旧修正值 */
        const previous = source.get(id);
        /** 来源内累计数值 */
        const total = (previous === undefined ? 0 : previous.value) + value;
        if (total === 0) source.delete(id);
        else source.set(id, this.modifier(context, key, operation, total));
        this.dirtySources.add(context.id);
        if (this.contexts.length === 0) this.flush();
    }

    /** 装备作为局外固定值来源，与英雄配置基础值分开追踪。 */
    public setEquipment(values: EquipmentAttributes) {
        this.replaceValues({ id: 'equipment', type: 'equipment', layer: 'outGame' }, values, 'FLAT');
    }

    /** 当前临时效果已经由效果系统按实例叠加、到期及撤销；这里只替换计算投影。 */
    public setTimed(values: readonly { key: AttributeKey; operation: 'FLAT' | 'ADD_PERCENT'; value: number }[]) {
        /** 临时汇总的明确来源 */
        const context: SourceContext = { id: 'temporaryEffects', type: 'temporaryBuff', layer: 'inGame' };
        /** 完整的新来源 */
        const source = new Map<string, AttributeModifier>();
        for (const value of values) {
            if (value.value !== 0) source.set(`${value.key}:${value.operation}`, this.modifier(context, value.key, value.operation, value.value));
        }
        this.runtime.replaceSource(context.id, Array.from(source.values()));
        this.sources.set(context.id, source);
    }

    /** 替换装备等整组固定来源。 */
    private replaceValues(context: SourceContext, values: Partial<Record<AttributeKey, number>>, operation: ModifierOperation) {
        /** 来源修正表 */
        const source = new Map<string, AttributeModifier>();
        for (const key of Object.keys(values) as AttributeKey[]) {
            /** 配置中的明确数值 */
            const value = values[key] as number;
            if (value !== 0) source.set(`${key}:${operation}`, this.modifier(context, key, operation, value));
        }
        this.runtime.replaceSource(context.id, Array.from(source.values()));
        this.sources.set(context.id, source);
    }

    /** 按实际业务来源获取修正表。 */
    private getSource(id: string) {
        /** 已存在的来源修正表 */
        let source = this.sources.get(id);
        if (source === undefined) {
            source = new Map<string, AttributeModifier>();
            this.sources.set(id, source);
        }
        return source;
    }

    /** 发布事务内变化；只有随后首次读取才聚合计算。 */
    private flush() {
        for (const id of this.dirtySources) {
            /** 必须存在的待发布来源 */
            const source = this.sources.get(id) as Map<string, AttributeModifier>;
            this.runtime.replaceSource(id, Array.from(source.values()));
        }
        this.dirtySources.clear();
    }

    /** 构造独立计算器要求的完整契约，不使用隐式默认字段。 */
    private modifier(context: SourceContext, key: AttributeKey, operation: ModifierOperation, value: number): AttributeModifier {
        /** 属性操作的稳定实例编号 */
        const id = `${context.id}:${key}:${operation}`;
        return { modifierId: id, sourceId: context.id, sourceType: context.type, attributeKey: key, layer: context.layer,
            operation, value, priority: 0, stackGroup: id, stackPolicy: 'ADD', maxStacks: 1, timing: 'independent',
            overflowPolicy: 'reject', startsAt: 0, expiresAt: null, scope: this.query.scopes[0], requiredTags: [],
            condition: null, multiplierGroup: null, overrideStage: null, finalOverrideReason: null, maxDirection: 'higher' };
    }
}
