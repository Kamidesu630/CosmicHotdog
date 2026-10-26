'use strict';
/** 自动化测试与数值断言 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
/** 使用项目锁定的编译器加载正式脚本 */
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');

/** 仅替代引擎向量，避让和分离逻辑均执行正式实现 */
class Vec3 {
    constructor(x = 0, y = 0, z = 0) { Object.assign(this, { x, y, z }); }
    set(x, y, z) {
        if (typeof x === 'object') Object.assign(this, { x: x.x, y: x.y, z: x.z });
        else Object.assign(this, { x, y, z });
        return this;
    }
    lengthSqr() { return this.x * this.x + this.y * this.y + this.z * this.z; }
    length() { return Math.sqrt(this.lengthSqr()); }
    multiplyScalar(scale) { this.x *= scale; this.y *= scale; this.z *= scale; return this; }
}

/** 界面依赖不参与本次运动测试 */
class BaseWindow { constructor() { this.views = {}; } }

/** 加载正式脚本，只替换引擎与当前测试世界 */
function load(relativePath, app) {
    /** 转译后的正式模块 */
    const compiled = ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '..', relativePath), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    /** 当前模块导出容器 */
    const container = { exports: {} };
    new Function('require', 'exports', 'module', compiled)(name => {
        if (name === 'cc') return { Vec3, _decorator: { ccclass: () => value => value } };
        if (name.endsWith('/app')) return { default: app };
        if (name.endsWith('/baseWindow')) return { BaseWindow };
        if (name.endsWith('/localFlowFieldTypes')) return { MonsterNavigationMode: { DIRECT: 0 } };
        if (name.endsWith('/baseEnemySkill')) return { BaseEnemySkill: class {} };
        if (name === './enemySkillFactory') return { enemySkillFactory: {} };
        if (name === './enemySkillConfig') return {};
        if (name === './unitBrainBase') return { UnitBrainBase: BaseWindow };
        if (name === './unitStatus') return { UnitStatus: { IDLE: 0, CHASE: 1, ATTACK: 2, DIE: 3 } };
        throw new Error(`避让测试出现未声明依赖：${name}`);
    }, container.exports, container);
    return container.exports;
}

/** 建立可记录空间索引同步的近场测试世界 */
function createWorld() {
    /** 本轮测试单位 */
    const units = [];
    /** 障碍和控制状态可由各测试独立设置 */
    const combatData = {
        battleEffectSystem: { isUnitKnockedBack: () => false, isUnitHardControlled: () => false },
        battleVisualCullingSystem: { isWorldPositionInsideRvoRange: () => true },
        playerCollisionSystem: { isDirectPathClear: () => true },
        sorting2DSystem: { markSiblingOrderDirty() {} },
        unitRegistrySystem: {
            getRvoNeighborsNearWorldPosition(center, radius, type, result) {
                result.length = 0;
                result.push(...units);
                return result;
            },
            updateUnitWorldPositionByRuntime(runtime, position) { runtime.worldPosition.set(position); },
        },
    };
    /** 正式脚本依赖的应用入口 */
    const app = { combatData, commonModel: { gameStatus: true } };
    /** 当前世界独立的正式移动类 */
    const { UnitMove } = load('assets/script/game/entity/unit/unitMove.ts', app);
    return {
        app,
        add(x, y) {
            /** 当前实例及其注册缓存 */
            const move = new UnitMove();
            const position = new Vec3(x, y, 0);
            const runtime = {
                unitId: units.length + 1, unitType: 'enemy', worldPosition: position,
                useWorldPositionCache: true, stats: { size: 10 }, move,
                node: { active: true, getWorldPosition(out) { return out.set(position); },
                    parent: null, setPosition(value) { position.set(value); } },
            };
            move.node = runtime.node;
            move.unitStats = { size: 10, speed: 100 };
            move.bindUnitRuntime(runtime);
            move.setLocalFlowNavigationEnabled(true);
            move.setPlayerFlowTargetActive(true);
            units.push(runtime);
            return move;
        },
    };
}

test('两个攻击中完全重叠的怪物逐步分离，位移受限且不登记主动移动', () => {
    /** 完全重叠的两名攻击者 */
    const world = createWorld();
    const first = world.add(0, 0);
    const second = world.add(0, 0);
    first.processStationarySeparation(10);
    assert.ok(first._unitRuntime.worldPosition.length() <= 5.000001);
    for (let step = 0; step < 60; step++) {
        first.processStationarySeparation(0.1);
        second.processStationarySeparation(0.1);
    }
    /** 分离后的实际间距 */
    const dx = first._unitRuntime.worldPosition.x - second._unitRuntime.worldPosition.x;
    const dy = first._unitRuntime.worldPosition.y - second._unitRuntime.worldPosition.y;
    assert.ok(Math.hypot(dx, dy) >= 24.99);
    assert.equal(first.isMoving, false);
    assert.equal(second.isMoving, false);
    assert.equal(first._currentVelocity.lengthSqr(), 0);
});

test('静止分离不穿墙，也不干扰击退、追击或离开玩家目标后的单位', () => {
    /** 每种限制分别使用新的重叠场景 */
    for (const mode of ['wall', 'knockback', 'moving', 'target', 'offscreen', 'navigation']) {
        /** 当前限制场景 */
        const world = createWorld();
        const move = world.add(0, 0);
        world.add(1, 0);
        if (mode === 'wall') world.app.combatData.playerCollisionSystem.isDirectPathClear = () => false;
        if (mode === 'knockback') world.app.combatData.battleEffectSystem.isUnitKnockedBack = () => true;
        if (mode === 'moving') move._isMoving = true;
        if (mode === 'target') move.setPlayerFlowTargetActive(false);
        if (mode === 'offscreen') world.app.combatData.battleVisualCullingSystem.isWorldPositionInsideRvoRange = () => false;
        if (mode === 'navigation') move.setLocalFlowNavigationEnabled(false);
        move.processStationarySeparation(0.1);
        assert.equal(move._unitRuntime.worldPosition.lengthSqr(), 0, mode);
    }
});

test('已分离的攻击者保持原位，密集场景最多处理十二个近邻', () => {
    /** 无重叠时不产生位移 */
    const world = createWorld();
    const move = world.add(0, 0);
    world.add(30, 0);
    move.processStationarySeparation(0.1);
    assert.equal(move._unitRuntime.worldPosition.lengthSqr(), 0);
    for (let index = 0; index < 30; index++) world.add(1, 0);
    move.processStationarySeparation(0.1);
    assert.equal(move._rvoNeighborRuntimeList.length, 12);
});

test('追击单位对静止攻击者承担完整避让，移动邻居仍使用互惠中心', () => {
    /** 追击者和前方攻击者 */
    const world = createWorld();
    const move = world.add(0, 0);
    const neighbor = world.add(50, 0);
    move._currentVelocity.set(100, 0, 0);
    move._rvoNeighborRuntimeList.push(neighbor._unitRuntime);
    move.prepareRvoNeighborData(move._unitRuntime, 10);
    assert.equal(move._rvoNeighborReciprocalXList[0], 0);
    assert.equal(move.hasRvoCollisionRisk(100, 0), true);
    move.solveRvoVelocity(new Vec3(100, 0, 0), 100);
    assert.equal(move.hasRvoCollisionRisk(move._cachedRvoVelocity.x, move._cachedRvoVelocity.y), false);
    neighbor._isMoving = true;
    neighbor._currentVelocity.set(20, 0, 0);
    move.prepareRvoNeighborData(move._unitRuntime, 10);
    assert.equal(move._rvoNeighborReciprocalXList[0], 60);
});

test('十二名完全重叠的攻击者能持续散开，收敛后不会继续漂移', () => {
    /** 初始位于同一点的密集攻击者 */
    const world = createWorld();
    const moves = Array.from({ length: 12 }, () => world.add(0, 0));
    for (let step = 0; step < 300; step++) {
        for (const move of moves) move.processStationarySeparation(0.1);
    }
    /** 所有成对单位的最小间距 */
    let minDistance = Infinity;
    for (let first = 0; first < moves.length; first++) {
        for (let second = first + 1; second < moves.length; second++) {
            /** 当前待比较的两名单位坐标 */
            const a = moves[first]._unitRuntime.worldPosition;
            const b = moves[second]._unitRuntime.worldPosition;
            minDistance = Math.min(minDistance, Math.hypot(a.x - b.x, a.y - b.y));
        }
    }
    assert.ok(minDistance >= 24.9, `最小间距：${minDistance}`);
    /** 收敛前后的坐标快照 */
    const positions = moves.map(move => ({ ...move._unitRuntime.worldPosition }));
    for (let step = 0; step < 10; step++) {
        for (const move of moves) move.processStationarySeparation(0.1);
    }
    for (let index = 0; index < moves.length; index++) {
        /** 收敛后的单位坐标 */
        const position = moves[index]._unitRuntime.worldPosition;
        assert.ok(Math.hypot(position.x - positions[index].x, position.y - positions[index].y) < 0.1);
    }
});

test('攻击忙碌期间仍执行静止分离，死亡、硬控和暂停期间跳过', () => {
    /** 使用正式普通怪大脑验证分离发生在忙碌判断之前 */
    const world = createWorld();
    const { EnemyBrain } = load('assets/script/game/entity/unit/enemyBrain.ts', world.app);
    const brain = new EnemyBrain();
    /** 分离调用次数 */
    let calls = 0;
    /** 本轮单位状态 */
    let status = 2;
    brain.node = { activeInHierarchy: true };
    brain.unitStats = { isDead: false };
    brain.unitController = {
        getCurrentStatus: () => status, isBusy: () => true,
        forceStunIdleState() {}, unitMove: { processStationarySeparation() { calls++; } },
    };
    brain.processFrameTask(0.1);
    assert.equal(calls, 1);
    status = 3;
    brain.processFrameTask(0.1);
    status = 2;
    world.app.combatData.battleEffectSystem.isUnitHardControlled = () => true;
    brain.processFrameTask(0.1);
    world.app.commonModel.gameStatus = false;
    brain.processFrameTask(0.1);
    assert.equal(calls, 1);
});
