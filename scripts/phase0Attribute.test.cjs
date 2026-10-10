'use strict';
/** 行为断言与测试运行器。 */
const assert = require('node:assert/strict');
/** 命名验收用例。 */
const { test } = require('node:test');
/** 独立模块加载。 */
const { load } = require('./phase0TestHelpers.cjs');
/** 双层计算与缓存。 */
const { calculateAttribute } = load('assets/script/game/battle/attribute/attributeCalculator.ts');
/** 独立属性运行时。 */
const { AttributeRuntime } = load('assets/script/game/battle/attribute/attributeRuntime.ts');
/** 显式线性边界，不启用建议数值软上限。 */
const rule = { min: 0, max: null, softCap: null, rounding: 'none' };
/** 查询英雄1的属性。 */
const query = { now: 0, scopes: [{ kind: 'character', id: '1' }], tags: [], conditions: [] };

/** 完整构建测试输入，省略仅在测试工厂层使用。 */
function modifier(id, changes = {}) {
    return { modifierId: id, sourceId: id, sourceType: 'inGameEntry', attributeKey: 'attack', layer: 'inGame',
        operation: 'FLAT', value: 10, priority: 0, stackGroup: id, stackPolicy: 'ADD', maxStacks: 1,
        timing: 'independent', overflowPolicy: 'replaceEarliest', startsAt: 0, expiresAt: null,
        scope: { kind: 'character', id: '1' }, requiredTags: [], condition: null, multiplierGroup: null,
        overrideStage: null, finalOverrideReason: null, maxDirection: 'higher', ...changes };
}

/** 测试计算入口。 */
function calculate(base, modifiers, changes = {}, selectedRule = rule) {
    return calculateAttribute('attack', base, modifiers, { ...query, ...changes }, selectedRule);
}

test('局外204、局内304.2；两层百分比各自加算', () => {
    /** 局外及局内来源。 */
    const modifiers = [modifier('equip', { layer: 'outGame', value: 50, sourceType: 'equipment' }),
        modifier('progress', { layer: 'outGame', value: 20 }), modifier('outPct', { layer: 'outGame', operation: 'ADD_PERCENT', value: 20 }),
        modifier('inFlat', { value: 30 }), modifier('inPct', { operation: 'ADD_PERCENT', value: 30 })];
    /** 完整结果。 */
    const result = calculate(100, modifiers);
    assert.equal(result.layers[0].output, 204);
    assert.ok(Math.abs(result.value - 304.2) < 1e-10);
    assert.equal(calculate(100, [modifier('a', { operation: 'ADD_PERCENT', value: 10 }), modifier('b', { operation: 'ADD_PERCENT', value: 20 })]).value, 130);
});

test('同乘区加算、不同乘区乘算；局外局内独立', () => {
    /** 显式独立乘算实例。 */
    const inputs = [modifier('a', { operation: 'MULTIPLY', multiplierGroup: 'weapon', value: 10 }),
        modifier('b', { operation: 'MULTIPLY', multiplierGroup: 'weapon', value: 20 }),
        modifier('c', { operation: 'MULTIPLY', multiplierGroup: 'special', value: 50 }),
        modifier('d', { layer: 'outGame', operation: 'MULTIPLY', multiplierGroup: 'weapon', value: 20 })];
    assert.equal(calculate(100, inputs).value, 234);
});

test('同组局外局内互不覆盖；各层BASE与PRE_CAP独立', () => {
    /** 不同层同组覆盖。 */
    const inputs = [modifier('base', { layer: 'outGame', stackGroup: 'override', operation: 'OVERRIDE', overrideStage: 'BASE', value: 50 }),
        modifier('outFlat', { layer: 'outGame', value: 10 }),
        modifier('inBase', { stackGroup: 'override', operation: 'OVERRIDE', overrideStage: 'BASE', value: 80 }),
        modifier('inFlat', { value: 5 })];
    /** 局外输出与局内重新覆盖。 */
    const result = calculate(100, inputs);
    assert.equal(result.layers[0].output, 60);
    assert.equal(result.value, 85);
    assert.equal(calculate(100, [...inputs, modifier('pre', { operation: 'OVERRIDE', overrideStage: 'PRE_CAP', value: 200 })]).value, 200);
});

test('统一软阈值只执行一次；最终授权覆盖仍受硬边界保护', () => {
    /** 显式暴击软阈值样例。 */
    const critRule = { min: 0, max: 95, rounding: 'none', softCap: { start: 60, segments: [{ until: 120, slope: 0.5 }, { until: null, slope: 0.25 }] } };
    assert.equal(calculate(50, [modifier('out', { layer: 'outGame', value: 30 }), modifier('in', { value: 20 })], {}, critRule).value, 80);
    for (const [input, expected] of [[80, 70], [100, 80], [120, 90], [140, 95]]) assert.equal(calculate(input, [], {}, critRule).value, expected);
    assert.equal(calculate(20, [modifier('final', { operation: 'OVERRIDE', overrideStage: 'FINAL', value: 200,
        sourceType: 'conditional', finalOverrideReason: '测试控制授权' })], {}, critRule).value, 95);
});

test('REFRESH到期不复活旧实例；REPLACE到期后候选恢复', () => {
    /** 旧刷新和较新刷新。 */
    const old = modifier('old', { sourceId: 'buff', stackGroup: 'buff', stackPolicy: 'REFRESH', value: 10, expiresAt: 10 });
    /** 新刷新更短，不能让旧值复活。 */
    const recent = { ...old, modifierId: 'new', startsAt: 1, expiresAt: 2, value: 20 };
    assert.equal(calculate(0, [old, recent], { now: 1 }).value, 20);
    assert.equal(calculate(0, [old, recent], { now: 3 }).value, 0);
    /** 互斥候选可在胜出者到期后生效。 */
    const candidates = [modifier('low', { stackGroup: 'exclusive', stackPolicy: 'REPLACE', expiresAt: 10 }),
        modifier('high', { stackGroup: 'exclusive', stackPolicy: 'REPLACE', expiresAt: 2, priority: 10, value: 30 })];
    assert.equal(calculate(0, candidates).value, 30);
    assert.equal(calculate(0, candidates, { now: 2 }).value, 10);
});

test('MAX减益按lower比较；优先级并列按稳定ID选择', () => {
    /** 两个负值减益。 */
    const inputs = [modifier('a', { stackGroup: 'slow', stackPolicy: 'MAX', maxDirection: 'lower', value: -10 }),
        modifier('b', { stackGroup: 'slow', stackPolicy: 'MAX', maxDirection: 'lower', value: -50 })];
    assert.equal(calculate(100, inputs).value, 50);
    /** 同优先级覆盖。 */
    const overrides = [modifier('z', { operation: 'OVERRIDE', overrideStage: 'BASE', value: 300 }), modifier('a', { operation: 'OVERRIDE', overrideStage: 'BASE', value: 200 })];
    assert.equal(calculate(10, overrides).value, 200);
});

test('STACK独立到期、共享计时及永久替换', () => {
    /** 双层堆叠实例。 */
    const a = modifier('a', { stackGroup: 'stack', stackPolicy: 'STACK', maxStacks: 2, expiresAt: 2 });
    /** 后到期层。 */
    const b = { ...a, modifierId: 'b', sourceId: 'b', expiresAt: 4 };
    assert.equal(calculate(0, [a, b], { now: 2 }).value, 10);
    assert.equal(calculate(0, [{ ...a, timing: 'shared' }, { ...b, timing: 'shared', startsAt: 1 }], { now: 2 }).value, 20);
    assert.equal(calculate(0, [{ ...a, timing: 'shared' }, { ...b, timing: 'shared', startsAt: 1 }], { now: 4 }).value, 0);
    /** 生命周期原型。 */
    const runtime = new AttributeRuntime({ attack: 0 }, { attack: rule });
    runtime.replaceSource('a', [{ ...a, maxStacks: 1, expiresAt: 10 }]);
    runtime.advanceTime(1);
    runtime.replaceSource('b', [{ ...b, maxStacks: 1, startsAt: 1, expiresAt: 20 }]);
    runtime.advanceTime(20);
    assert.equal(runtime.getSnapshot(query).values.attack, 0);
});

test('原子升级不累计旧贡献；Buff移除恢复', () => {
    /** 独立属性运行时。 */
    const runtime = new AttributeRuntime({ attack: 100 }, { attack: rule });
    for (const value of [10, 20, 30]) runtime.replaceSource('entry', [modifier('entry', { operation: 'ADD_PERCENT', value })]);
    assert.equal(runtime.getSnapshot(query).values.attack, 130);
    assert.equal(runtime.statsVersion, 3);
    runtime.replaceSource('buff', [modifier('buff', { value: 10, expiresAt: 2 })]);
    assert.equal(runtime.getSnapshot(query).values.attack, 143);
    runtime.advanceTime(2);
    assert.equal(runtime.getSnapshot(query).values.attack, 130);
    runtime.removeSource('entry');
    assert.equal(runtime.getSnapshot(query).values.attack, 100);
});

test('刷新、共享STACK生命周期实际推进及撤销', () => {
    /** 刷新运行时。 */
    const runtime = new AttributeRuntime({ attack: 0 }, { attack: rule });
    runtime.replaceSource('buff', [modifier('old', { sourceId: 'buff', stackGroup: 'refresh', stackPolicy: 'REFRESH', expiresAt: 10 })]);
    runtime.advanceTime(1);
    runtime.replaceSource('buff', [modifier('new', { sourceId: 'buff', stackGroup: 'refresh', stackPolicy: 'REFRESH', startsAt: 1, expiresAt: 2, value: 20 })]);
    runtime.advanceTime(2);
    assert.equal(runtime.getSnapshot(query).values.attack, 0);
    runtime.replaceSource('a', [modifier('a', { stackGroup: 'shared', stackPolicy: 'STACK', maxStacks: 2, timing: 'shared', startsAt: 2, expiresAt: 3 })]);
    runtime.advanceTime(2.5);
    runtime.replaceSource('b', [modifier('b', { stackGroup: 'shared', stackPolicy: 'STACK', maxStacks: 2, timing: 'shared', startsAt: 2.5, expiresAt: 5 })]);
    runtime.advanceTime(3);
    assert.equal(runtime.getSnapshot(query).values.attack, 20);
    runtime.advanceTime(5);
    assert.equal(runtime.getSnapshot(query).values.attack, 0);
});

test('同来源STACK可新增不同实例；REFRESH同来源只保留最新触发', () => {
    /** 独立运行时。 */
    const runtime = new AttributeRuntime({ attack: 0 }, { attack: rule });
    runtime.addModifier(modifier('one', { sourceId: 'buff', stackGroup: 'stack', stackPolicy: 'STACK', maxStacks: 2, expiresAt: 5 }));
    runtime.advanceTime(1);
    runtime.addModifier(modifier('two', { sourceId: 'buff', stackGroup: 'stack', stackPolicy: 'STACK', maxStacks: 2, startsAt: 1, expiresAt: 6 }));
    assert.equal(runtime.getSnapshot(query).values.attack, 20);
    runtime.removeSource('buff');
    runtime.addModifier(modifier('first', { sourceId: 'refresh', stackGroup: 'refresh', stackPolicy: 'REFRESH', startsAt: 1, expiresAt: 6 }));
    runtime.advanceTime(2);
    runtime.addModifier(modifier('second', { sourceId: 'refresh', stackGroup: 'refresh', stackPolicy: 'REFRESH', startsAt: 2, expiresAt: 3, value: 30 }));
    assert.equal(runtime.getSnapshot(query).values.attack, 30);
    runtime.advanceTime(3);
    assert.equal(runtime.getSnapshot(query).values.attack, 0);
});

test('范围、技能标签与条件过滤', () => {
    /** 只匹配指定技能。 */
    const conditional = modifier('x', { scope: { kind: 'skill', id: '1001' }, requiredTags: ['weapon'], condition: 'moving' });
    assert.equal(calculate(0, [conditional]).value, 0);
    assert.equal(calculate(0, [conditional], { scopes: [{ kind: 'skill', id: '1001' }], tags: ['weapon'], conditions: ['moving'] }).value, 10);
});

test('100次插入乱序保持输出和完整轨迹完全一致', () => {
    /** 含百分比、独立乘区和互斥组的输入。 */
    const inputs = [modifier('a', { layer: 'outGame', value: 20 }), modifier('b', { operation: 'ADD_PERCENT', value: 30 }),
        modifier('c', { operation: 'MULTIPLY', multiplierGroup: 'x', value: 20 }),
        modifier('d', { stackGroup: 'replace', stackPolicy: 'REPLACE', value: 10 }), modifier('e', { stackGroup: 'replace', stackPolicy: 'REPLACE', priority: 2, value: 40 })];
    /** 固定预期与可复现伪随机状态。 */
    const expected = calculate(100, inputs);
    /** 伪随机种子。 */
    let seed = 13579;
    for (let index = 0; index < 100; index++) {
        /** 当前排列。 */
        const shuffled = [...inputs];
        for (let offset = shuffled.length - 1; offset > 0; offset--) {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            /** 交换下标。 */
            const target = seed % (offset + 1);
            [shuffled[offset], shuffled[target]] = [shuffled[target], shuffled[offset]];
        }
        assert.deepEqual(calculate(100, shuffled), expected);
    }
});

test('缓存命中不重算、返回不可变；只有变更事务/到期失效', () => {
    /** 独立运行时。 */
    const runtime = new AttributeRuntime({ attack: 100 }, { attack: rule });
    /** 首次快照。 */
    const first = runtime.getSnapshot(query);
    for (let index = 0; index < 10000; index++) assert.equal(runtime.getSnapshot(query), first);
    assert.equal(runtime.recomputationCount, 1);
    runtime.advanceTime(1);
    assert.equal(runtime.getSnapshot(query), first);
    assert.throws(() => { first.values.attack = 99; }, TypeError);
    runtime.replaceSource('a', [modifier('a', { startsAt: 1 })]);
    assert.equal(runtime.getSnapshot(query).statsVersion, 1);
    assert.equal(runtime.recomputationCount, 2);
    runtime.replaceSource('a', [modifier('a', { startsAt: 1 })]);
    assert.equal(runtime.statsVersion, 1);
});

test('取整与负减益合法', () => {
    assert.equal(calculate(1.9, [], {}, { ...rule, rounding: 'floor' }).value, 1);
    assert.equal(calculate(100, [modifier('slow', { operation: 'ADD_PERCENT', value: -150 })]).value, 0);
});

test('500组有限合法输入满足单调性与有限输出', () => {
    for (let index = 0; index < 500; index++) {
        /** 确定性基础与加成。 */
        const base = index * 0.73;
        /** 当前输入。 */
        const inputs = [modifier('flat', { value: index / 7 }), modifier('pct', { operation: 'ADD_PERCENT', value: index / 5 })];
        assert.ok(Number.isFinite(calculate(base, inputs).value));
        assert.ok(calculate(base, [...inputs, modifier('positive', { value: 1 })]).value >= calculate(base, inputs).value);
    }
});
