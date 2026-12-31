'use strict';
/** 原生测试与断言 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
/** 只隔离存储和界面，执行正式教程恢复入口 */
const { extractClass } = require('./phase0TestHelpers.cjs');
/** 正式存档读取及共用迁移逻辑 */
const Model = extractClass('assets/script/model/userModel.ts', [
    'loadFromLocalCache', 'applyCloudCacheSnapshot', 'validateCloudCacheSnapshot', 'cloneConsumableCounts',
    'checkTrainingSync', 'trainingWriteBlocked',
    'applyTutorialCacheData', 'hasCompletedTutorial', 'isFirstGameEntry',
], { GAME_SAVE_EPOCH: 1, LocalCacheModule: { USER: 'user' }, UserModel: { CACHE_KEY: 'snapshot', CACHE_VERSION: 1 } });

/** 有效存档的最小教程与关卡数据 */
function snapshot(overrides = {}) {
    return { saveEpoch: 1, version: 1, hasCompletedFirstGameEntry: false, hasCompletedTutorial: false,
        hasClosedTutorialHelp: false, hasReportedTutorialStart: false, setting: {}, iaaStatistics: {},
        progress: { level: 1, clearedMapIdList: [], mapHighestUnlockedLevelRecord: {}, gold: 2580 }, ...overrides };
}

/** 注入本地或云端数据，保留正式恢复入口的先后顺序和保存行为 */
function restore(data, cloud = false) {
    /** 迁移写回记录 */
    const saved = [];
    const model = Object.assign(new Model(), {
        _level: 1, _clearedMapIdSet: new Set(), _mapHighestUnlockedLevelMap: new Map(),
        createDefaultCacheSnapshot: () => snapshot(), isSnapshotStructValid: () => true,
        applySettingCacheData() {}, applyIaaStatisticsCacheData() {}, emitCloudCacheAppliedEvents() {},
        applyProgressCacheData(progress) {
            this._level = progress.level;
            this._clearedMapIdSet = new Set(progress.clearedMapIdList);
            this._mapHighestUnlockedLevelMap = new Map(Object.entries(progress.mapHighestUnlockedLevelRecord));
            this.progress = progress;
            return false;
        },
        buildCacheSnapshot() { return { ...data, hasCompletedTutorial: this._hasCompletedTutorial,
            hasCompletedFirstGameEntry: !this._isFirstGameEntry, progress: this.progress }; },
        saveSnapshotToLocalCache: value => saved.push(value),
    });
    if (cloud) model.applyCloudCacheSnapshot(data);
    else model.loadFromLocalCache({ has: () => true, getObject: () => data });
    return { model, saved };
}

test('本地与云端历史账号的正式进度覆盖旧教程false，保留金币及关卡记录并写回迁移', () => {
    for (const cloud of [false, true]) {
        for (const progress of [
            { level: 20, clearedMapIdList: [], mapHighestUnlockedLevelRecord: {} },
            { level: 1, clearedMapIdList: [1], mapHighestUnlockedLevelRecord: {} },
            { level: 1, clearedMapIdList: [], mapHighestUnlockedLevelRecord: { forest: 21 } },
        ]) {
            /** 保留教程false的历史进度 */
            const data = snapshot({ progress: { ...progress, gold: 2580 } });
            const { model, saved } = restore(data, cloud);
            assert.equal(model.hasCompletedTutorial, true);
            assert.equal(model.isFirstGameEntry, false);
            assert.equal(saved.length, 1);
            assert.equal(saved[0].hasCompletedTutorial, true);
            assert.deepEqual(saved[0].progress, data.progress);
            assert.equal(restore(saved[0]).saved.length, 0);
        }
    }
});

test('旧首局已进入的账号恢复已完成状态，新账号保留首次进入标记供启动入口处理', () => {
    for (const cloud of [false, true]) {
        /** 已完成旧版首局进入流程的账号 */
        const legacy = restore(snapshot({ hasCompletedFirstGameEntry: true }), cloud).model;
        assert.equal(legacy.hasCompletedTutorial, true);
        assert.equal(legacy.isFirstGameEntry, false);
        /** 本版本尚未完成教程的新玩家 */
        const beginner = restore(snapshot(), cloud).model;
        assert.equal(beginner.hasCompletedTutorial, false);
        assert.equal(beginner.isFirstGameEntry, true);
        /** 缺少教程字段的更早期存档继续沿用已完成规则 */
        const older = snapshot();
        delete older.hasCompletedTutorial;
        assert.equal(restore(older, cloud).model.hasCompletedTutorial, true);
    }
});
