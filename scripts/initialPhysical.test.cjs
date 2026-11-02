/** 测试入口与断言 */
const test = require('node:test');
const assert = require('node:assert/strict');
/** 提取正式初始化与存档读取方法 */
const { extractClass } = require('./phase0TestHelpers.cjs');
/** 存档版本及模块标识 */
const UserModel = { CACHE_VERSION: 1, CACHE_KEY: 'snapshot' };
const Model = extractClass('assets/script/model/userModel.ts', [
    'loadFromLocalCache', 'createDefaultCacheSnapshot', 'applyGameRules',
], { UserModel, LocalCacheModule: { USER: 'user' }, GAME_SAVE_EPOCH: 1 });

/** 建立最小存储环境，隔离与体力无关的进度字段 */
function createModel(snapshot, valid = true) {
    /** 本次保存的体力状态 */
    const saved = [];
    /** 待初始化用户 */
    const model = Object.assign(new Model(), {
        _physical: { physical: 120, maxPhysical: 120, time: 0 },
        isSnapshotStructValid: () => valid,
        applySettingCacheData() {}, applyIaaStatisticsCacheData() {},
        applyTutorialCacheData: () => false,
        applyProgressCacheData(progress) {
            this._physical.physical = progress.physical.physical;
            this._physical.time = progress.physical.time;
            return false;
        },
        saveSnapshotToLocalCache() {},
        saveToLocalCache() { saved.push({ ...this._physical }); },
    });
    model.loadFromLocalCache({ has: () => snapshot !== undefined,
        getObject: (module, key, defaults) => snapshot === undefined ? defaults : snapshot });
    return { model, saved };
}

test('新用户初始体力等于配置最大体力，重复应用规则不会补满', () => {
    for (const maximum of [120, 80]) {
        /** 无存档用户及其初始化结果 */
        const { model, saved } = createModel();
        model.applyGameRules({ maxStamina: maximum, defaultGold: 0 });
        assert.deepEqual(model._physical, { physical: maximum, maxPhysical: maximum, time: 0 });
        assert.equal(saved.length, 1);
        model._physical.physical -= 5;
        model.applyGameRules({ maxStamina: maximum, defaultGold: 0 });
        assert.equal(model._physical.physical, maximum - 5);
        assert.equal(saved.length, 1);
    }
});

test('正常已有存档仅更新体力上限，保留当前体力及恢复时间', () => {
    /** 已消耗体力的正常存档 */
    const { model, saved } = createModel({ version: 1, progress: { physical: { physical: 23, time: 123 } } });
    model.applyGameRules({ maxStamina: 120, defaultGold: 0 });
    assert.deepEqual(model._physical, { physical: 23, maxPhysical: 120, time: 123 });
    assert.equal(saved.length, 0);
});

test('新用户初始化前的默认快照使用满体力，消耗后重启保留余额', () => {
    /** 首次创建用户及默认满体力快照 */
    const { model } = createModel();
    assert.equal(model.createDefaultCacheSnapshot().progress.physical.physical, 120);
    model.applyGameRules({ maxStamina: 120, defaultGold: 0 });
    model._physical.physical -= 5;
    /** 重启时恢复此前保存的体力，不重新发放初始体力 */
    const restarted = createModel({ version: 1, progress: { physical: { ...model._physical } } });
    restarted.model.applyGameRules({ maxStamina: 120, defaultGold: 0 });
    assert.equal(restarted.model._physical.physical, 115);
    assert.equal(restarted.saved.length, 0);
});

test('版本不匹配或结构非法的存档重置后按最大体力初始化', () => {
    for (const [snapshot, valid] of [[{ version: 0 }, true], [{ version: 1 }, false]]) {
        /** 触发存档重置的用户 */
        const { model, saved } = createModel(snapshot, valid);
        model.applyGameRules({ maxStamina: 120, defaultGold: 0 });
        assert.deepEqual(model._physical, { physical: 120, maxPhysical: 120, time: 0 });
        assert.equal(saved.length, 1);
    }
});
