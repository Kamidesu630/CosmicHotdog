'use strict';
/** 自动化测试与数值断言 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
/** 使用项目锁定的编译器加载正式脚本 */
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');
/** 正式玩家中心求解器 */
const { RadialCrowdSolver } = require('./combatPowerTestHelpers.cjs').loadSource('assets/script/game/battle/systems/radialCrowdSolver.ts');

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
    add(other) { this.x += other.x; this.y += other.y; this.z += other.z; return this; }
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
        unitMovementSystem: { elapsedSeconds: 0 },
        sorting2DSystem: { markSiblingOrderDirty() {} },
        unitRegistrySystem: {
            updateUnitWorldPositionByRuntime(runtime, position) { runtime.worldPosition.set(position); },
        },
    };
    /** 正式脚本依赖的应用入口 */
    const app = { combatData, commonModel: { gameStatus: true } };
    /** 当前世界独立的正式移动类 */
    const { UnitMove } = load('assets/script/game/entity/unit/unitMove.ts', app);
    return {
        app,
        /** 每轮重新读取位置并执行正式圈层求解，然后发布双方结果 */
        solve() {
            /** 本轮位置与速度快照 */
            const agents = units.map(runtime => {
                /** 当前单位快照 */
                const agent = { runtime };
                runtime.move.writeRadialCrowdAgent(agent);
                return agent;
            });
            /** 当前圈层求解器 */
            const solver = new RadialCrowdSolver();
            solver.begin(agents, 0, 0);
            while (!solver.isComplete) solver.process(4096);
            for (const agent of agents) agent.runtime.move.acceptRadialCrowdResult(agent);
        },
        add(x, y, data = {}) {
            /** 当前实例及其注册缓存 */
            const move = new UnitMove();
            const position = new Vec3(x, y, 0);
            const runtime = {
                unitId: units.length + 1, unitType: 'enemy', worldPosition: position,
                useWorldPositionCache: true, stats: { size: 10 }, move,
                node: { active: true, activeInHierarchy: true, getWorldPosition(out) { return out.set(position); },
                    parent: null, setPosition(value) { position.set(value); } },
            };
            move.node = runtime.node;
            move.unitStats = { size: 10, speed: 100, isDead: false, unitController: { unitType: 'enemy', campId: 2, unitData: data, isEnemySkillBehaviorLocked: false } };
            move.bindUnitRuntime(runtime);
            move.setLocalFlowNavigationEnabled(data.flying !== true);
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
    world.solve();
    first.processStationarySeparation(10);
    assert.ok(first._unitRuntime.worldPosition.length() <= 5.000001);
    for (let step = 0; step < 60; step++) {
        world.solve();
        first.processStationarySeparation(0.1);
        second.processStationarySeparation(0.1);
    }
    /** 分离后的实际间距 */
    const dx = first._unitRuntime.worldPosition.x - second._unitRuntime.worldPosition.x;
    const dy = first._unitRuntime.worldPosition.y - second._unitRuntime.worldPosition.y;
    assert.ok(Math.hypot(dx, dy) >= 29.99);
    assert.equal(first.isMoving, false);
    assert.equal(second.isMoving, false);
    assert.equal(first._currentVelocity.lengthSqr(), 0);
});

test('飞龙不依赖地面流场即可避让，同类分离而异类不会阻挡狼和飞龙', () => {
    /** 三类单位互相重叠，只有同类加入后才允许产生分离。 */
    const world = createWorld();
    const normal = world.add(100, 0);
    const wolf = world.add(100, 0, { behaviorType: 'wolf' });
    const dragon = world.add(100, 0, { flying: true });
    for (const [move, group] of [[normal, 0], [wolf, 1], [dragon, 2]]) {
        /** 真实快照写入必须包含飞龙，不能通过跳过飞龙伪造组间无阻挡。 */
        const snapshot = {};
        assert.equal(move.writeRadialCrowdAgent(snapshot), true);
        assert.equal(snapshot.group, group);
    }
    assert.equal(dragon._localFlowNavigationEnabled, false);
    world.solve();
    for (const move of [normal, wolf, dragon]) assert.equal(move._crowdCorrection.lengthSqr(), 0);
    world.add(100, 0, { behaviorType: 'wolf' });
    world.add(100, 0, { flying: true });
    world.solve();
    assert.equal(normal._crowdCorrection.lengthSqr(), 0);
    assert(wolf._crowdCorrection.lengthSqr() > 0);
    assert(dragon._crowdCorrection.lengthSqr() > 0);
    world.app.combatData.playerCollisionSystem.isDirectPathClear = () => false;
    wolf.processStationarySeparation(.1);
    dragon.processStationarySeparation(.1);
    assert.equal(wolf._unitRuntime.worldPosition.x, 100);
    assert.equal(wolf._unitRuntime.worldPosition.y, 0);
    assert(Math.hypot(dragon._unitRuntime.worldPosition.x - 100, dragon._unitRuntime.worldPosition.y) > 0);
});

test('飞龙主动移动应用本组修正，不启用地面流场或地面障碍检查', () => {
    /** 飞龙直接追击玩家，地面障碍模拟为完全阻塞。 */
    const world = createWorld();
    const move = world.add(100, 0, { flying: true });
    move._isMoving = true;
    move._targetWorldPosition.set(0, 0, 0);
    move.acceptRadialCrowdResult({ correctionX: 0, correctionY: 30 });
    /** 美术朝向不参与本次移动验证。 */
    move.updateFacingByX = () => {};
    /** 飞龙不应查询地面直通或流场。 */
    let wallQueries = 0;
    world.app.combatData.playerCollisionSystem.isDirectPathClear = () => { wallQueries++; return false; };
    move.processMovement(.1);
    assert.equal(move._localFlowNavigationEnabled, false);
    assert.equal(wallQueries, 0);
    assert(move._unitRuntime.worldPosition.x < 100);
    assert(move._unitRuntime.worldPosition.y > 0);
    assert(move._currentVelocity.length() <= 100.000001);
});

test('对象池复用重新缓存避让分组，召唤物、飞龙与狼身份不会泄漏到普通单位', () => {
    /** 同一移动组件依次绑定狼、飞龙、友军召唤物和普通敌人。 */
    const world = createWorld();
    const move = world.add(100, 0, { behaviorType: 'wolf' });
    for (const [data, group, campId] of [[{ behaviorType: 'wolf' }, 1, 2], [{ flying: true }, 2, 2],
        [{ brainTypeOverride: 'summon' }, 3, 1], [{}, 0, 2]]) {
        move.unitStats.unitController.unitData = data;
        move.unitStats.unitController.campId = campId;
        move.bindUnitRuntime(move._unitRuntime);
        const snapshot = {};
        assert.equal(move.writeRadialCrowdAgent(snapshot), true);
        assert.equal(snapshot.group, group);
    }
});

test('统一避让收集入口跳过Boss，不写入快照且不参与普通怪与精英的邻居配对', () => {
    /** 执行正式快照收集方法 */
    const { extractClass } = require('./phase0TestHelpers.cjs');
    /** 记录实际进入快照写入的单位 */
    const written = [];
    /** 所有怪物仍共用敌方注册桶，业务类型由控制器区分 */
    const enemies = ['enemy', 'boss', 'elites'].map((unitType, index) => ({
        unitId: index + 1,
        controller: { unitType },
        move: { writeRadialCrowdAgent(agent) {
            if (unitType === 'boss') throw new Error('Boss不应进入避让快照写入');
            written.push(unitType);
            Object.assign(agent, { id:index + 1, x:index * 5, y:0, radius:15, speed:100,
                mobility:1, preferredX:0, preferredY:0 });
            return true;
        } },
    }));
    /** 求解器所需的当前战斗入口 */
    const app = { combatData: { unitRegistrySystem: { getUnitsByType: type => type === 'enemy' ? enemies : [] },
        heroData: { node: { getWorldPosition: out => out.set(0, 0, 0) } } } };
    /** 正式调度器与实际圈层求解器 */
    const Movement = extractClass('assets/script/game/battle/systems/unitMovementSystem.ts', ['beginRadialCrowd'],
        { app, BattleUnitType: { ENEMY:'enemy', ALLY:'ally' } });
    const movement = Object.assign(new Movement(), { _crowdAgents:[], _crowdAgentPool:[],
        _crowdHeroPosition:new Vec3(), _crowdSolver:new RadialCrowdSolver() });
    movement.beginRadialCrowd();
    assert.deepEqual(written, ['enemy', 'elites']);
    assert.equal(movement._crowdAgentPool.length, 2);
    assert.deepEqual(movement._crowdAgents.map(agent=>agent.id), [1,3]);
    while (!movement._crowdSolver.isComplete) movement._crowdSolver.process(4096);
    assert.equal(movement._crowdSolver.pairCount, 1);
});

test('静止分离不穿墙，也不干扰击退、追击和离屏单位', () => {
    /** 每种限制分别使用新的重叠场景 */
    for (const mode of ['wall', 'knockback', 'moving', 'offscreen', 'navigation']) {
        /** 当前限制场景 */
        const world = createWorld();
        const move = world.add(0, 0);
        world.add(1, 0);
        world.solve();
        if (mode === 'wall') world.app.combatData.playerCollisionSystem.isDirectPathClear = () => false;
        if (mode === 'knockback') world.app.combatData.battleEffectSystem.isUnitKnockedBack = () => true;
        if (mode === 'moving') move._isMoving = true;
        if (mode === 'offscreen') world.app.combatData.battleVisualCullingSystem.isWorldPositionInsideRvoRange = () => false;
        if (mode === 'navigation') move.setLocalFlowNavigationEnabled(false);
        move.processStationarySeparation(0.1);
        assert.equal(move._unitRuntime.worldPosition.lengthSqr(), 0, mode);
    }
});

test('已分离的攻击者保持原位，无需重复进行局部邻居查询', () => {
    /** 无重叠时不产生位移 */
    const world = createWorld();
    const move = world.add(0, 0);
    world.add(30, 0);
    world.solve();
    move.processStationarySeparation(0.1);
    assert.equal(move._unitRuntime.worldPosition.lengthSqr(), 0);
});

test('十二名完全重叠的攻击者能持续散开，收敛后不会继续漂移', () => {
    /** 初始位于同一点的密集攻击者 */
    const world = createWorld();
    const moves = Array.from({ length: 12 }, () => world.add(0, 0));
    for (let step = 0; step < 300; step++) {
        world.solve();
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
    assert.ok(minDistance >= 29.9, `最小间距：${minDistance}`);
    /** 收敛前后的坐标快照 */
    const positions = moves.map(move => ({ ...move._unitRuntime.worldPosition }));
    for (let step = 0; step < 10; step++) {
        world.solve();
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


test('怪物追击骷髅兵等非玩家目标时保留避让权重并应用侧向分离', () => {
    /** 两只追击同一个非玩家目标的普通怪。 */
    const world = createWorld();
    const moves = [world.add(100, -10), world.add(100, 10)];
    for (const move of moves) {
        move.setPlayerFlowTargetActive(false);
        move._isMoving = true;
        move._targetWorldPosition.set(0, 0, 0);
        move.updateFacingByX = () => {};
        /** 非玩家追击不应被标记成不可推动的障碍。 */
        const snapshot = {};
        assert.equal(move.writeRadialCrowdAgent(snapshot), true);
        assert.equal(snapshot.mobility, 1);
    }
    world.solve();
    for (const move of moves) move.processMovement(0.1);
    assert.ok(moves[0]._unitRuntime.worldPosition.y < -10);
    assert.ok(moves[1]._unitRuntime.worldPosition.y > 10);
    for (const move of moves) {
        assert.equal(move._playerFlowTargetActive, false);
        assert.ok(move._currentVelocity.lengthSqr() <= move.unitStats.speed ** 2 + 0.000001);
    }
});

test('攻击骷髅兵的重叠怪物停止追击后仍能分开，不依赖玩家目标标记', () => {
    /** 模拟十二只已进入攻击范围且目标不是玩家的怪物。 */
    const world = createWorld();
    const moves = Array.from({ length: 12 }, () => world.add(0, 0));
    for (const move of moves) move.setPlayerFlowTargetActive(false);
    for (let step = 0; step < 300; step++) {
        world.solve();
        for (const move of moves) move.processStationarySeparation(0.1);
    }
    for (let first = 0; first < moves.length; first++) {
        for (let second = first + 1; second < moves.length; second++) {
            /** 攻击状态下仍保持与玩家目标相同的代理间距。 */
            const left = moves[first]._unitRuntime.worldPosition;
            const right = moves[second]._unitRuntime.worldPosition;
            assert.ok(Math.hypot(left.x - right.x, left.y - right.y) >= 29.9);
        }
    }
});
