/** 测试入口和断言 */
const test = require('node:test');
const assert = require('node:assert/strict');
/** 提取正式业务方法，替换引擎边界 */
const { extractClass } = require('./phase0TestHelpers.cjs');
/** 最小战斗上下文 */
const app = { combatData: {}, commonModel: { gameStatus: true }, dataConfig: { getTable: () => ({ '1': { globalMultiplier: 3 } }) } };
/** 实际单位类型 */
const BattleUnitType = { HERO: 'hero', ENEMY: 'enemy', ALLY: 'ally', BUILDING: 'building' };
/** 正式GM入口、调度和死亡处理 */
const Sequence = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', [
    'spawnTargetRangeEnemyByGm', 'processGmEnemySequence', 'onGmSequenceEnemyDead', 'processFrameTask', 'processSingleWave',
], { app, BattleUnitType });

/** 创建可追踪生成和回收结果的测试战斗 */
function createSequence() {
    /** 当前场上单位和操作记录 */
    const units = [];
    const spawns = [];
    const recycled = [];
    const selected = [];
    /** 测试载体，怪物编号刻意打乱并包含非怪物配置 */
    const system = Object.assign(new Sequence(), {
        isReady: true, isValid: true, _isPaused: false, isProcessingSpawn: false,
        _gmEnemySequenceVersion: 0, _gmEnemyWaveIndex: 0, _gmEnemySpawnedCount: 0,
        _gmEnemyAliveNodes: new Set(), _targetRangeEnemySpawnTask: null, _targetRangeEnemyIdList: [],
        _unitAllData: { '301': { unitType: 'boss' }, '103': { unitType: 'enemy' }, '101': { unitType: 'enemy' },
            '201': { unitType: 'elites' }, '99': { unitType: 'enemy' }, '501': { unitType: 'ally' } },
        currentStageRuntime: { waveList: [1, 2] }, activeWaveStateList: [1],
        resetBossDeathSettlementState() {}, updateBossDeathSettlementDelay() {}, updateEnemyCountLog() {}, recycleDistantEnemies() {},
        ensureEnemyPoolLoaded: async () => {}, waitUntilGameResumed: async () => {},
        findSpawnWorldPosition(id) { selected.push(id); return { x: 1000, y: 2000, z: 0 }; },
        async spawnEnemyByInitData(id, position, multiplier, overrides) {
            /** 模拟正常初始化后登记的怪物 */
            const runtime = addUnit('enemy');
            spawns.push({ id, position, multiplier, overrides, node: runtime.node });
            return runtime.node;
        },
    });
    /** 添加单位，回收操作同步更新注册表 */
    function addUnit(unitType) {
        /** 单位唯一节点及控制器 */
        const node = {};
        const runtime = { node, unitType, controller: { unitStats: { isDead: false },
            recycle() { recycled.push(node); units.splice(units.indexOf(runtime), 1); },
            destroyBuilding() { this.recycle(); },
        } };
        units.push(runtime);
        return runtime;
    }
    app.combatData = { mapId: 1, heroData: { node: {} }, battleEffectSystem: { clearEffectsByUnitNode() {} },
        enemyAiScheduler: { setAiPaused(value) { assert.equal(value, false); } },
        unitRegistrySystem: { getAllUnits: () => [...units], getUnitByNode(node) {
            /** 模拟注册表对已经死亡或回收单位返回空记录 */
            const runtime = units.find(unit => unit.node === node);
            return runtime === undefined ? null : runtime;
        } },
    };
    /** 执行一次实际调度，并等待本次异步生成完成 */
    async function frame() {
        system.processFrameTask(0.016);
        await system._targetRangeEnemySpawnTask;
    }
    /** 死亡事件发生在注册表移除之前 */
    function kill(node) {
        system.onGmSequenceEnemyDead(node);
        units.splice(units.findIndex(unit => unit.node === node), 1);
    }
    return { system, units, spawns, recycled, selected, addUnit, frame, kill };
}

test('按钮清理玩家以外全部单位，停关卡刷怪并按配置编号升序测试', async () => {
    /** 当前测试战斗 */
    const ctx = createSequence();
    const hero = ctx.addUnit('hero');
    ctx.addUnit('enemy'); ctx.addUnit('ally'); ctx.addUnit('building');
    await ctx.system.spawnTargetRangeEnemyByGm();
    assert.deepEqual(ctx.units, [hero]);
    assert.equal(ctx.recycled.length, 3);
    assert.equal(ctx.system.isFinished, true);
    assert.equal(app.combatData.isTargetRangeActive, true);
    assert.deepEqual(ctx.system.activeWaveStateList, []);
    assert.deepEqual(ctx.system._targetRangeEnemyIdList, [101, 103, 201, 301]);
    await ctx.frame();
    assert.deepEqual(ctx.spawns.map(spawn => spawn.id), [101, 101]);
    assert.deepEqual(ctx.selected, [101, 101]);
    assert.equal(ctx.spawns[0].multiplier, 3);
    assert.equal(ctx.spawns[0].overrides.gmLockHp, undefined);
    assert.equal(ctx.spawns[0].overrides.skipBossDeathSettlement, true);
});

test('每波两只全部死亡才进入下一种，所有怪物测试完毕后停止', async () => {
    /** 当前测试战斗 */
    const ctx = createSequence();
    await ctx.system.spawnTargetRangeEnemyByGm();
    for (const id of [101, 103, 201, 301]) {
        await ctx.frame();
        /** 本波刚生成的两个目标 */
        const wave = ctx.spawns.slice(-2);
        assert.deepEqual(wave.map(spawn => spawn.id), [id, id]);
        /** 只击杀第一只或无关单位不会开始下一波 */
        const count = ctx.spawns.length;
        ctx.kill(wave[0].node);
        ctx.system.onGmSequenceEnemyDead({});
        await ctx.frame();
        assert.equal(ctx.spawns.length, count);
        ctx.kill(wave[1].node);
    }
    await ctx.frame(); await ctx.frame();
    assert.equal(ctx.spawns.length, 8);
});

test('外围选点暂时失败可继续重试，不少刷或多刷本波怪物', async () => {
    /** 第二个出生点失败，随后恢复正常 */
    const ctx = createSequence();
    await ctx.system.spawnTargetRangeEnemyByGm();
    /** 保留常规选点入口 */
    const select = ctx.system.findSpawnWorldPosition;
    ctx.system.findSpawnWorldPosition = function(id) {
        return ctx.spawns.length === 1 ? null : select.call(this, id);
    };
    await ctx.frame();
    assert.equal(ctx.spawns.length, 1);
    ctx.system.findSpawnWorldPosition = select;
    await ctx.frame();
    assert.deepEqual(ctx.spawns.map(spawn => spawn.id), [101, 101]);
});

test('重复点击重新从101开始，暂停期间不生成新单位', async () => {
    /** 当前测试战斗 */
    const ctx = createSequence();
    await ctx.system.spawnTargetRangeEnemyByGm(); await ctx.frame();
    ctx.system._isPaused = true;
    await ctx.frame();
    assert.equal(ctx.spawns.length, 2);
    ctx.system._isPaused = false;
    await ctx.system.spawnTargetRangeEnemyByGm(); await ctx.frame();
    assert.equal(ctx.recycled.length, 2);
    assert.deepEqual(ctx.spawns.map(spawn => spawn.id), [101, 101, 101, 101]);
});

test('旧关卡刷怪跨帧恢复时发现GM测试已开始，立即停止生成', async () => {
    /** 当前测试战斗 */
    const ctx = createSequence();
    ctx.system.elapsedBattleTime = 0;
    ctx.system.waitUntilGameResumed = async () => { ctx.system._isEnemyTargetRangeActive = true; };
    assert.equal(await ctx.system.processSingleWave({ enemyStateList: [{ spawnedCount: 0, nextSpawnTime: 0,
        enemySpawnRuntime: { enemyId: 101, count: 2 } }] }), false);
    assert.equal(ctx.spawns.length, 0);
});

test('异步取池期间重复点击，旧测试返回的单位回收后重新开始', async () => {
    /** 当前战斗和原始生成入口 */
    const ctx = createSequence();
    const spawn = ctx.system.spawnEnemyByInitData;
    /** 首次生成跨帧等待，后续生成直接完成 */
    let release;
    let waitOnce = true;
    ctx.system.spawnEnemyByInitData = async (...args) => {
        /** 已经完成初始化但尚未返回的单位节点 */
        const node = await spawn(...args);
        if (waitOnce) {
            waitOnce = false;
            await new Promise(resolve => { release = resolve; });
        }
        return node;
    };
    await ctx.system.spawnTargetRangeEnemyByGm();
    ctx.system.processFrameTask(0.016);
    await new Promise(resolve => setImmediate(resolve));
    /** 新点击使正在等待的旧测试失效 */
    const restart = ctx.system.spawnTargetRangeEnemyByGm();
    release();
    await restart;
    assert.equal(ctx.recycled.length, 1);
    await ctx.frame();
    assert.equal(ctx.system._gmEnemyAliveNodes.size, 2);
    assert.deepEqual(ctx.spawns.map(item => item.id), [101, 101, 101]);
});
