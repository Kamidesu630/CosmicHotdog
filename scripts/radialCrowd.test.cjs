/** 自动化测试入口 */
const { test } = require('node:test');
/** 数值与状态断言 */
const assert = require('node:assert/strict');
/** 加载正式求解器，测试不复制求解公式 */
const { loadSource } = require('./combatPowerTestHelpers.cjs');
/** 不依赖引擎的正式避让求解器 */
const { RadialCrowdSolver } = loadSource('assets/script/game/battle/systems/radialCrowdSolver.ts');
/** 本地锁定的编译器 */
const ts = require('typescript');
/** 正式脚本读取 */
const fs = require('node:fs');
/** 项目路径解析 */
const path = require('node:path');

/** 仅替代引擎坐标容器，避让与生命周期方法执行正式源码 */
class TestVector {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z) {
        if (typeof x === 'object') { this.x = x.x; this.y = x.y; this.z = x.z; }
        else { this.x = x; this.y = y; this.z = z; }
        return this;
    }
    add(other) { this.x += other.x; this.y += other.y; this.z += other.z; return this; }
    multiplyScalar(scale) { this.x *= scale; this.y *= scale; this.z *= scale; return this; }
    lengthSqr() { return this.x * this.x + this.y * this.y + this.z * this.z; }
}

/** 加载真实移动脚本，只替换此测试用到的引擎和应用边界 */
function loadMovement(relativePath, app) {
    /** 当前模块导出 */
    const container = { exports: {} };
    /** 正式源码转译结果 */
    const compiled = ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '..', relativePath), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    new Function('require', 'exports', 'module', compiled)(name => {
        if (name === 'cc') return { _decorator: { ccclass: () => value => value }, Component: class {}, Vec3: TestVector };
        if (name.endsWith('/app')) return { default: app };
        if (name.endsWith('/baseWindow')) return { BaseWindow: class { views = {}; } };
        if (name.endsWith('/unitRegistrySystem')) return { BattleUnitType: { ENEMY: 'enemy', ALLY: 'ally' } };
        if (name.endsWith('/radialCrowdSolver')) return { RadialCrowdSolver };
        if (name.endsWith('/localFlowFieldTypes')) return { MonsterNavigationMode: { DIRECT: 0 } };
        throw new Error(`未声明的移动测试依赖: ${name}`);
    }, container.exports, container);
    return container.exports;
}

/** 构造保留正式移动调度和出生身份检查的最小战斗 */
function movementBattle() {
    /** 当前战斗登记表 */
    const units = new Map();
    /** 测试场景应用边界 */
    const app = { commonModel: { gameStatus: true }, combatData: {
        isSunriseVictoryPending: false,
        heroData: { node: { getWorldPosition(out) { return out.set(0, 0, 0); } } },
        unitRegistrySystem: { getUnitsByType: type => [...units.values()].filter(runtime => runtime.controller.campId === (type === 'ally' ? 1 : 2)), getUnit: id => units.get(id) },
        battleVisualCullingSystem: { isWorldPositionInsideRvoRange: () => true },
        battleEffectSystem: { isUnitHardControlled: () => false, isUnitKnockedBack: () => false },
        playerCollisionSystem: { isDirectPathClear: () => true },
    } };
    /** 正式移动与调度类 */
    const { UnitMove } = loadMovement('assets/script/game/entity/unit/unitMove.ts', app);
    const { UnitMovementSystem } = loadMovement('assets/script/game/battle/systems/unitMovementSystem.ts', app);
    /** 当前调度器 */
    const system = new UnitMovementSystem();
    app.combatData.unitMovementSystem = system;
    /** 创建并登记真实移动组件 */
    function add(id, x, y, summon = false) {
        /** 当前怪物的正式移动组件 */
        const move = new UnitMove();
        move.node = { activeInHierarchy: true, getWorldPosition: out => out.set(x, y, 0) };
        move.unitStats = { size: 15, speed: 100, isDead: false,
            unitController: { unitType: 'enemy', campId: summon ? 1 : 2,
                unitData: summon ? { brainTypeOverride: 'summon' } : {}, isEnemySkillBehaviorLocked: false } };
        move._localFlowNavigationEnabled = !summon;
        /** 当前出生身份 */
        const runtime = { unitId: id, move, controller: move.unitStats.unitController };
        move.bindUnitRuntime(runtime);
        units.set(id, runtime);
        return move;
    }
    return { app, units, system, add };
}

/** 创建固定初始状态的怪物快照 */
function agent(id, x, y, overrides = {}) {
    return { id, group: 0, x, y, radius: 22.5, speed: 100, mobility: 1,
        preferredX: 0, preferredY: 0, distanceSq: 0, ring: 0,
        correctionX: 0, correctionY: 0, velocityX: 0, velocityY: 0, ...overrides };
}

/** 按给定分帧预算完成一轮，并验证每帧不超额 */
function solve(agents, budget = 4096, heroX = 0, heroY = 0) {
    /** 当前正式求解器 */
    const solver = new RadialCrowdSolver();
    solver.begin(agents, heroX, heroY);
    /** 本轮使用的帧数 */
    let frames = 0;
    while (!solver.isComplete) {
        assert.ok(solver.process(budget) <= budget);
        assert.ok(++frames < 100000, '一轮必须能够向外完成，不能在内圈反复重启');
    }
    assert.equal(solver.readyCount, agents.length);
    return { solver, frames };
}

test('十三只密集怪每对只处理一次，单步分帧与一次算完的结果一致', () => {
    /** 相互重叠的十三只怪，输入顺序故意打乱 */
    const agents = Array.from({ length: 13 }, (_, index) => agent(index + 1,
        Math.cos(index * Math.PI / 6) * (index === 12 ? 0 : 25),
        Math.sin(index * Math.PI / 6) * (index === 12 ? 0 : 25))).reverse();
    /** 不同预算使用相同输入快照 */
    const other = agents.map(value => ({ ...value }));
    /** 每帧仅允许一个操作的真实执行结果 */
    const { solver } = solve(agents, 1);
    solve(other);
    assert.equal(solver.pairCount, 13 * 12 / 2);
    assert.deepEqual(agents, other);
});

test('狼、飞龙和普通单位的空间格隔离，仅同组配对且分帧结果保持一致', () => {
    /** 三类单位位于相同位置，组间完全重叠也不产生跨组配对。 */
    const agents = [0, 1, 2].flatMap(group => [
        agent(group * 2 + 1, 100, -10, { group }),
        agent(group * 2 + 2, 100, 10, { group }),
    ]);
    const { solver } = solve(agents, 1);
    assert.equal(solver.pairCount, 3);
    for (const group of [0, 1, 2]) {
        /** 单独求解的同组结果应与混合人群中完全相同。 */
        const alone = [agent(group * 2 + 1, 100, -10, { group }), agent(group * 2 + 2, 100, 10, { group })];
        solve(alone);
        for (const expected of alone) {
            const actual = agents.find(value => value.id === expected.id);
            assert.equal(actual.correctionX, expected.correctionX);
            assert.equal(actual.correctionY, expected.correctionY);
            assert(Math.abs(actual.correctionY) > 0);
        }
    }
});

test('跨圈只让外圈避开内圈，完成的内圈不会被后面的计算改写', () => {
    /** 玩家附近内圈单位与贴近它的外圈单位 */
    const agents = [agent(1, 50, 0), agent(2, 75, 0)];
    /** 当前分帧求解器 */
    const solver = new RadialCrowdSolver();
    solver.begin(agents, 0, 0);
    while (solver.readyCount === 0) solver.process(1);
    assert.equal(solver.readyCount, 1);
    /** 已发布内圈结果 */
    const innerResult = { ...agents[0] };
    while (!solver.isComplete) solver.process(1);
    assert.deepEqual(agents[0], innerResult);
    assert.equal(agents[0].correctionX, 0);
    assert.ok(agents[1].correctionX > 0);
});

test('同圈双方同时发布并分担分离，静止单位只允许低速修正', () => {
    /** 同圈对称且轻微重叠的静止单位 */
    const agents = [agent(1, 100, -10, { mobility: 0.2 }), agent(2, 100, 10, { mobility: 0.2 })];
    /** 当前分帧求解器 */
    const solver = new RadialCrowdSolver();
    solver.begin(agents, 0, 0);
    while (!solver.isComplete) {
        solver.process(1);
        assert.ok(solver.readyCount === 0 || solver.readyCount === 2);
    }
    assert.ok(agents[0].correctionY < 0);
    assert.ok(agents[1].correctionY > 0);
    assert.equal(agents[0].correctionY, -agents[1].correctionY);
    for (const value of agents) assert.ok(Math.hypot(value.correctionX, value.correctionY) <= 20.000001);
});

test('完全重叠仍能有限分离，硬控或施法单位不被推动', () => {
    /** 同位置且一方不可推动的两个单位 */
    const agents = [agent(1, 100, 0, { mobility: 0 }), agent(2, 100, 0)];
    solve(agents);
    assert.equal(agents[0].correctionX, 0);
    assert.equal(agents[0].correctionY, 0);
    assert.ok(Math.hypot(agents[1].correctionX, agents[1].correctionY) > 0);
    assert.ok(Math.hypot(agents[1].velocityX, agents[1].velocityY) <= 100.000001);
});

test('后排在尚未重叠时提前减速并向侧面分流，不会把前排推向玩家', () => {
    /** 已停止的前排与迎面接近它的后排 */
    const agents = [agent(1, 50, 0, { mobility: 0 }), agent(2, 110, 0, { preferredX: -100 })];
    solve(agents);
    assert.equal(agents[0].velocityX, 0);
    assert.ok(agents[1].velocityX > -100);
    assert.ok(Math.abs(agents[1].velocityY) > 0);
    assert.ok(Math.hypot(agents[1].velocityX, agents[1].velocityY) <= 100.000001);
});

test('远离或正在相互远离的单位不产生额外推力，改变玩家位置会重排内外圈', () => {
    /** 不会碰撞的两只单位 */
    const agents = [agent(1, 50, 0), agent(2, 150, 0, { preferredX: 100 })];
    solve(agents);
    assert.equal(agents[1].correctionX, 0);
    /** 玩家移动到另一边后，同一组怪的内外关系应该反转 */
    const shifted = [agent(1, 50, 0), agent(2, 150, 0)];
    solve(shifted, 8, 200, 0);
    assert.deepEqual(shifted.map(value => value.id), [2, 1]);
});

test('三百四十只密集怪按预算向外完成，结果无无穷值且不超移速', () => {
    /** 高密度多圈怪群 */
    const agents = Array.from({ length: 340 }, (_, index) => {
        /** 当前单位距离玩家的半径 */
        const radius = 50 + Math.floor(index / 34) * 12;
        /** 当前单位在圈内的方向 */
        const angle = index % 34 / 34 * Math.PI * 2;
        return agent(index + 1, Math.cos(angle) * radius, Math.sin(angle) * radius,
            { preferredX: -Math.cos(angle) * 100, preferredY: -Math.sin(angle) * 100 });
    });
    /** 本轮实际使用的分帧数量 */
    const { solver, frames } = solve(agents);
    assert.ok(frames > 1);
    assert.ok(solver.pairCount <= 340 * 339 / 2);
    for (const value of agents) {
        assert.ok(Number.isFinite(value.velocityX) && Number.isFinite(value.velocityY));
        assert.ok(Math.hypot(value.velocityX, value.velocityY) <= 100.000001);
    }
});

test('跨帧回收后复用同一组件，旧出生结果不会污染新单位', () => {
    /** 使用真实调度器的战斗 */
    const battle = movementBattle();
    battle.add(1, 100, -10);
    /** 即将回收复用的组件 */
    const reused = battle.add(2, 100, 10);
    battle.system._crowdOperationBudget = 1;
    battle.system.update(0.1);
    assert.equal(battle.system._crowdAgents.length, 2);
    battle.units.delete(2);
    /** 对象池复用后的新出生登记 */
    const newRuntime = { unitId: 99, move: reused, controller: reused.unitStats.unitController };
    reused.bindUnitRuntime(newRuntime);
    battle.units.set(99, newRuntime);
    /** 限制测试循环次数，避免错误实现无限执行 */
    let frames = 0;
    while (!battle.system._crowdSolver.isComplete) {
        battle.system.update(0);
        assert.ok(++frames < 1000);
    }
    assert.equal(reused._crowdCorrection.lengthSqr(), 0);
    assert.ok(battle.units.get(1).move._crowdCorrection.lengthSqr() > 0);
});

test('避让撞向窄路侧壁时沿原导航方向通过，离开侧壁后继续避让', () => {
    /** 使用正式移动组件及避让结果 */
    const battle = movementBattle();
    /** 正沿横向通道移动的地面怪物 */
    const move = battle.add(1, 100, 0);
    move._worldPosition.set(100, 0, 0);
    move.acceptRadialCrowdResult({ correctionX: 0, correctionY: 30 });
    /** 记录两次障碍检查，侧壁阻止偏航但允许沿通道前进 */
    const checks = [];
    battle.app.combatData.playerCollisionSystem.isDirectPathClear = (start, end, radius) => {
        checks.push({ x: end.x, y: end.y, radius });
        return end.y === 0;
    };
    /** 本步原导航速度 */
    const velocity = new TestVector(-100, 0, 0);
    move.applyRadialCrowdVelocity(velocity, 1 / 60);
    assert.equal(velocity.x, -100);
    assert.equal(velocity.y, 0);
    assert.equal(checks.length, 2);
    assert.ok(checks[0].y > 0);
    assert.equal(checks[1].y, 0);
    assert.ok(checks.every(check => check.radius === move.unitStats.size));
    /** 离开窄路后正常叠加原避让修正 */
    let openPathChecks = 0;
    battle.app.combatData.playerCollisionSystem.isDirectPathClear = () => { openPathChecks++; return true; };
    velocity.set(-100, 0, 0);
    move.applyRadialCrowdVelocity(velocity, 1 / 60);
    assert.ok(velocity.y > 0);
    assert.ok(velocity.lengthSqr() <= move.unitStats.speed * move.unitStats.speed + 1e-7);
    assert.equal(openPathChecks, 1);
});

test('地图阻塞会阻止修正和原导航速度穿墙，硬控和过期结果不改变原移动速度', () => {
    /** 使用真实移动方法的战斗 */
    const battle = movementBattle();
    /** 本次参与避让的移动组件 */
    const move = battle.add(1, 100, 0);
    move._worldPosition.set(100, 0, 0);
    move.acceptRadialCrowdResult({ correctionX: 0, correctionY: 30 });
    battle.app.combatData.playerCollisionSystem.isDirectPathClear = () => false;
    /** 被地图障碍阻挡的速度 */
    const blocked = new TestVector(-100, 0, 0);
    move.applyRadialCrowdVelocity(blocked, 1 / 60);
    assert.equal(blocked.lengthSqr(), 0);
    battle.app.combatData.battleEffectSystem.isUnitHardControlled = () => true;
    /** 强控期间不接受旧避让修正 */
    const controlled = new TestVector(-100, 0, 0);
    move.applyRadialCrowdVelocity(controlled, 1 / 60);
    assert.equal(controlled.y, 0);
    battle.app.combatData.battleEffectSystem.isUnitHardControlled = () => false;
    move.unitStats.unitController.isEnemySkillBehaviorLocked = true;
    /** 主动技能锁定期间同样不能应用普通避让修正 */
    const skillLocked = new TestVector(-100, 0, 0);
    move.applyRadialCrowdVelocity(skillLocked, 1 / 60);
    assert.equal(skillLocked.y, 0);
    move.unitStats.unitController.isEnemySkillBehaviorLocked = false;
    battle.system._elapsedSeconds += 1;
    /** 已超过有效期的结果不再控制当前方向 */
    const expired = new TestVector(-100, 0, 0);
    move.applyRadialCrowdVelocity(expired, 1 / 60);
    assert.equal(expired.y, 0);
});

test('完全重叠的召唤物待机后逐渐分开，复用既有空间分桶且不与敌群互推', () => {
    /** 四只友军与同位置的普通敌人 */
    const battle = movementBattle();
    const positions = [];
    const summons = [];
    for (let index = 0; index < 4; index++) {
        /** 模拟实际节点坐标，位移和分离仍由正式移动组件计算 */
        const position = new TestVector(100, 0, 0);
        const move = battle.add(index + 1, 100, 0, true);
        move.node.getWorldPosition = out => out.set(position);
        move.applyWorldPosition = next => position.set(next);
        positions.push(position);
        summons.push(move);
    }
    const enemy = battle.add(10, 100, 0);
    for (let frame = 0; frame < 300; frame++) {
        battle.system.update(1 / 60);
        for (const move of summons) move.processStationarySeparation(1 / 60);
    }
    assert.equal(enemy._crowdCorrection.lengthSqr(), 0);
    assert.equal(battle.system._crowdAgents.filter(agent => agent.group === 3).length, 4);
    for (let first = 0; first < positions.length; first++) {
        for (let second = first + 1; second < positions.length; second++) {
            assert(Math.hypot(positions[first].x - positions[second].x, positions[first].y - positions[second].y) >= 43);
        }
    }
});

test('召唤物跟随或追敌时应用分流，移动速度受限且无需启用玩家流场', () => {
    /** 使用真实移动入口推进两只靠近的召唤物 */
    const battle = movementBattle();
    const moves = [battle.add(1, 100, -10, true), battle.add(2, 100, 10, true)];
    const positions = [new TestVector(100, -10, 0), new TestVector(100, 10, 0)];
    for (let index = 0; index < moves.length; index++) {
        /** 仅替换场景写坐标与左右翻转，保留全部移动速度和地图检查 */
        const move = moves[index];
        move.node.getWorldPosition = out => out.set(positions[index]);
        move.applyWorldPosition = next => positions[index].set(next);
        move.updateFacingByX = () => {};
        move._isMoving = true;
        move._flowDirection.set(-1, 0, 0);
        move._targetWorldPosition.set(0, 0, 0);
        move._attackRange = 10;
    }
    battle.system.update(0.1);
    for (const move of moves) {
        assert.equal(move._localFlowNavigationEnabled, false);
        assert.equal(move._playerFlowTargetActive, false);
        move.processMovement(0.1);
        assert(move._currentVelocity.lengthSqr() <= move.unitStats.speed ** 2 + 1e-7);
    }
    assert(positions[0].y < -10);
    assert(positions[1].y > 10);
});

test('召唤物离屏和敌群退散时仍保持间距，硬控、击退及障碍禁止额外位移', () => {
    /** 离屏的两只召唤物和一只退散敌人 */
    const battle = movementBattle();
    const first = battle.add(1, 100, -10, true);
    battle.add(2, 100, 10, true);
    battle.add(3, 100, 0);
    battle.app.combatData.isEnemyRetreating = true;
    battle.app.combatData.battleVisualCullingSystem.isWorldPositionInsideRvoRange = () => false;
    battle.system.update(0.1);
    assert.equal(battle.system._crowdAgents.length, 2);
    assert(first._crowdCorrection.lengthSqr() > 0);
    /** 已算好的修正在受控状态和碰撞阻塞时不能改变节点 */
    let writes = 0;
    first.applyWorldPosition = () => writes++;
    battle.app.combatData.battleEffectSystem.isUnitHardControlled = () => true;
    first.processStationarySeparation(0.1);
    battle.app.combatData.battleEffectSystem.isUnitHardControlled = () => false;
    battle.app.combatData.battleEffectSystem.isUnitKnockedBack = () => true;
    first.processStationarySeparation(0.1);
    battle.app.combatData.battleEffectSystem.isUnitKnockedBack = () => false;
    battle.app.combatData.playerCollisionSystem.isDirectPathClear = () => false;
    first.processStationarySeparation(0.1);
    assert.equal(writes, 0);
});

test('高速召唤物不扩大敌群邻居扫描，混合求解操作数等于两个独立分组之和', () => {
    /** 完成真实求解并累计空间格与配对操作数 */
    function work(agents) {
        const solver = new RadialCrowdSolver();
        solver.begin(agents, 0, 0);
        let operations = 0;
        while (!solver.isComplete) operations += solver.process(4096);
        return { operations, agents };
    }
    /** 普通敌群与移速显著更高的一只召唤物 */
    const enemies = Array.from({ length: 24 }, (_, index) => agent(index + 1, 50 + index % 6 * 30, Math.floor(index / 6) * 30));
    const summon = agent(100, 80, 0, { group: 3, speed: 2000 });
    const enemyWork = work(enemies.map(value => ({ ...value })));
    const summonWork = work([{ ...summon }]);
    const mixedWork = work([...enemies.map(value => ({ ...value })), { ...summon }]);
    assert.equal(mixedWork.operations, enemyWork.operations + summonWork.operations);
    assert.deepEqual(mixedWork.agents.filter(value => value.group === 0), enemyWork.agents);
});
