/** 测试入口和行为断言 */
const test = require('node:test');
const assert = require('node:assert/strict');
/** 提取正式掉落与配置解析方法 */
const { extractClass, readConfig } = require('./phase0TestHelpers.cjs');

/** 使用可控随机数验证正式掉落算法 */
function roll(weights, samples, counts = weights.map(() => 1)) {
    /** 本次独立判定的随机数序列 */
    const randomValues = samples.slice();
    /** 当前掉落池条目 */
    const entryList = weights.map((weight, index) => ({ itemId: 501 + index, weight, count: counts[index] }));
    /** 正式死亡掉落方法实例 */
    const Stats = extractClass('assets/script/game/entity/unit/unitStats.ts', ['buildDropResultList'], {
        app: { itemRuntimeData: { getDropPoolRuntime: () => ({ entryList }) } },
        Math: { random: () => {
            assert.ok(randomValues.length > 0, '不应多抽随机数');
            return randomValues.shift();
        } },
    });
    /** 掉落算法输出 */
    const stats = Object.assign(new Stats(), { isBossUnit: () => false, unitController: { unitType: 'enemy' } });
    const result = stats.buildDropResultList(1);
    assert.equal(randomValues.length, 0);
    return result;
}

test('金币100必掉，经验50独立判定，命中后按count生成', () => {
    assert.deepEqual(roll([100, 50], [0.49], [2, 3]), [
        { itemId: 501, count: 2 }, { itemId: 502, count: 3 },
    ]);
    assert.deepEqual(roll([100, 50], [0.5]), [{ itemId: 501, count: 1 }]);
});

test('概率合计不限制掉落项数，两个50可以同时命中或都不命中', () => {
    assert.deepEqual(roll([50, 50], [0.1, 0.2]), [{ itemId: 501, count: 1 }, { itemId: 502, count: 1 }]);
    assert.deepEqual(roll([50, 50], [0.5, 0.99]), []);
    assert.deepEqual(roll([50, 50, 50], [0.1, 0.2, 0.3]), [
        { itemId: 501, count: 1 }, { itemId: 502, count: 1 }, { itemId: 503, count: 1 },
    ]);
});

test('零不掉落，百分之百必掉，两种固定概率不消耗随机数', () => {
    assert.deepEqual(roll([0, 100], []), [{ itemId: 502, count: 1 }]);
    assert.deepEqual(roll([0], []), []);
    assert.deepEqual(roll([100, 100], []), [{ itemId: 501, count: 1 }, { itemId: 502, count: 1 }]);
});

test('配置允许零到一百概率，拒绝越界及非整数，不修改现有必掉数量', () => {
    /** 正式配置解析方法实例 */
    const Items = extractClass('assets/script/cfg/itemRuntimeData.ts', [
        'buildDropPoolRuntimeMap', 'readRequiredNumberListField', 'parseRequiredNumber',
        'parseConfigKeyId', 'ensureListLengthMatch',
    ]);
    /** 正式配置解析器 */
    const items = new Items();
    /** 最小物品配置依赖 */
    const itemMap = new Map([[501, {}], [502, {}]]);
    /** 掉落池测试配置 */
    const row = { itemId: [501, 502], weight: [100, 0], count: [5, 10] };
    assert.deepEqual(items.buildDropPoolRuntimeMap({ '1': row }, itemMap).get(1).entryList.map(entry => entry.count), [5, 10]);
    for (const weight of [-1, 101, 50.5, NaN]) {
        assert.throws(() => items.buildDropPoolRuntimeMap({ '1': { ...row, weight: [100, weight] } }, itemMap));
    }
});

test('当前完整掉落配置通过正式加载器，v2普通怪只产经验', () => {
    /** 正式掉落配置解析类 */
    const Items = extractClass('assets/script/cfg/itemRuntimeData.ts', [
        'buildDropPoolRuntimeMap', 'readRequiredNumberListField', 'parseRequiredNumber',
        'parseConfigKeyId', 'ensureListLengthMatch',
    ]);
    /** 当前全部可掉落物品引用 */
    const itemMap = new Map(Object.keys({ ...readConfig('dropItemData'), ...readConfig('consumableData') })
        .map(id => [Number(id), {}]));
    /** 使用正式方法构建的全部掉落池 */
    const pools = new Items().buildDropPoolRuntimeMap(readConfig('dropPoolItemData'), itemMap);
    assert.equal(pools.size, Object.keys(readConfig('dropPoolItemData')).length);
    assert.deepEqual(pools.get(101).entryList.map(entry => entry.itemId), [502]);
});

test('精英和Boss金币逐枚生成，保持各关卡奖励总量与其他掉落数量', () => {
    /** 本次验证的关卡编号 */
    let stage = 1;
    /** 正式奖励数量计算方法 */
    const getEnemyJadeReward = require('typescript').transpileModule(
        require('node:fs').readFileSync('assets/script/model/balanceProgression.ts', 'utf8'),
        { compilerOptions: { module: require('typescript').ModuleKind.CommonJS } }
    ).outputText;
    /** 执行正式奖励规则的模块容器 */
    const rewardModule = { exports: {} };
    new Function('exports', getEnemyJadeReward)(rewardModule.exports);
    /** 包含金币和经验的掉落配置 */
    const entryList = [{ itemId: 501, weight: 100, count: 999 }, { itemId: 502, weight: 100, count: 100 }];
    /** 执行正式死亡掉落方法 */
    const Stats = extractClass('assets/script/game/entity/unit/unitStats.ts', ['buildDropResultList'], {
        app: { itemRuntimeData: { getDropPoolRuntime: () => ({ entryList }) }, combatData: { get mapId() { return stage; } } },
        getEnemyJadeReward: rewardModule.exports.getEnemyJadeReward,
    });
    for (const unitType of ['elites', 'boss']) {
        /** 当前待验证的怪物 */
        const stats = Object.assign(new Stats(), { isBossUnit: () => unitType === 'boss', unitController: { unitType } });
        for (stage of [1, 10, 11, 100, 200]) {
            /** 本次掉落结果 */
            const result = stats.buildDropResultList(1);
            /** 按原规则计算的金币总量 */
            const expected = Math.ceil(stage / 10) * 5 + (unitType === 'boss' ? 5 : 0);
            assert.equal(result.filter(item => item.itemId === 501).length, expected);
            assert.ok(result.filter(item => item.itemId === 501).every(item => item.count === 1));
            assert.deepEqual(result.filter(item => item.itemId !== 501), [{ itemId: 502, count: 100 }]);
        }
    }
});