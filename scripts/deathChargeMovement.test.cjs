/** 标准测试入口。 */
const test = require('node:test');
/** 行为断言。 */
const assert = require('node:assert/strict');
/** 源码读取。 */
const fs = require('node:fs');
/** 项目锁定的 TypeScript 编译器。 */
const ts = require('typescript');

/** 引擎向量边界，数学行为与测试需要的接口一致。 */
class Vector {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z = 0) {
        if (typeof x === 'object') { this.x = x.x; this.y = x.y; this.z = x.z; }
        else { this.x = x; this.y = y; this.z = z; }
        return this;
    }
    lengthSqr() { return this.x * this.x + this.y * this.y + this.z * this.z; }
    length() { return Math.sqrt(this.lengthSqr()); }
    normalize() {
        /** 当前向量长度。 */
        const length = this.length();
        this.x /= length; this.y /= length; this.z /= length;
        return this;
    }
}
/** 引擎组件基类边界。 */
class BaseWindow {}
/** 技能动画与生命周期的引擎边界。 */
class BaseEnemySkill extends BaseWindow {
    /** 运动测试隔离附加弹幕，完整行为由Boss升级测试覆盖。 */
    emitExtraBarrage() {}
    /** 控制免疫的引擎边界。 */
    get caster() { return { setDebuffImmunity() {} }; }
    update() {}
    shouldPauseSkillUpdate() { return false; }
    updateTriggeredStateLock() {}
    shouldFinalizePendingTriggeredFinish() { return false; }
    requestTriggeredStateLockedFinish() { return false; }
    resetTriggeredFinishState() {}
    playTriggeredStageAnimation() {}
    startTriggeredStateLock() {}
    stopUnitMove() {}
    unlockSkillState() { this.unlocked = true; }
    consumeCooldownOnCompleted(completed) { this.cooldownConsumed = completed; }
}
/** 受控战斗上下文。 */
const app = { combatData: {}, audioMgr: { playBossDeathChargeCastClip() {} } };
/** 转译完整正式类，保留字段初始化和全部碰撞算法，只替换引擎依赖。 */
function loadClass(path, name) {
    /** 正式源码编译结果。 */
    const compiled = ts.transpileModule(fs.readFileSync(path, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    /** 当前模块导出容器。 */
    const exports = {};
    new Function('require', 'exports', compiled)(dependency => {
        if (dependency === 'cc') return { _decorator: { ccclass: () => value => value }, Vec2: Vector, Vec3: Vector };
        if (dependency.endsWith('/baseWindow')) return { BaseWindow };
        if (dependency.endsWith('/baseEnemySkill')) return { BaseEnemySkill };
        if (dependency.endsWith('/app')) return { default: app };
        throw new Error(`未隔离的引擎依赖：${dependency}`);
    }, exports);
    return exports[name];
}
/** 当前地图的正式多边形碰撞系统。 */
const Collision = loadClass('assets/script/game/battle/systems/playerCollisionSystem.ts', 'PlayerCollisionSystem');
/** 正式死亡冲撞脚本。 */
const DeathCharge = loadClass('assets/script/game/battle/systems/battleSkillSystem/bossSkill/deathCharge.ts', 'DeathCharge');
/** 旧地图边界的正式实现，用于复现远离原点时的坐标跳变。 */
const PathfindingGrid = loadClass('assets/script/game/battle/systems/pathfindingSystems/pathfindingGrid.ts', 'PathfindingGrid');

/** 创建真实技能及真实碰撞系统，隔离场景与伤害表现。 */
function createCharge() {
    /** 当前施法者世界坐标。 */
    const position = new Vector();
    /** 本次命中伤害记录。 */
    const hits = [];
    /** 实际扫描过的单步距离。 */
    const segments = [];
    /** 已注册施法单位。 */
    const runtime = { stats: { size: 15 }, campId: 2 };
    /** 当前技能实例。 */
    const charge = new DeathCharge();
    charge.node = { active: true, parent: null, setWorldPosition: value => position.set(value) };
    runtime.node = charge.node;
    charge.configChargeDistance = 600;
    charge.configChargeDuration = 0.5;
    charge.configChargeWidth = 200;
    charge._isCasting = true;
    charge._isCharging = true;
    charge._lockedDirection.set(1, 0, 0);
    /** 地图初始化仍保留的单地块寻路范围，不代表动态世界边界。 */
    const grid = new PathfindingGrid();
    grid.initialize(2048, 2048);
    app.combatData = {
        playerCollisionSystem: new Collision(),
        mapPathfindingSystems: grid,
        unitRegistrySystem: {
            getUnitByNode: () => runtime,
            getUnitWorldPositionByNode: (_node, out) => out.set(position),
            updateUnitWorldPositionByNode() {},
            findTargetsInForwardRectByWorldPosition: (_start, _camp, _direction, distance) => {
                segments.push(distance);
                return [{ unitId: 1, node: {} }];
            },
        },
        sorting2DSystem: { markSiblingOrderDirty() {} },
        battleEffectSystem: { setUnitSuperArmor() {}, applyEffectList: (...args) => hits.push(args) },
    };
    return { charge, position, hits, segments, collision: app.combatData.playerCollisionSystem };
}

test('冲锋在当前地图开放区域正常移动，沿途同一目标只受伤一次，完成后解除状态锁', () => {
    /** 真实冲锋与碰撞上下文。 */
    const { charge, position, hits, segments } = createCharge();
    charge.updateCharge(0.5);
    assert.ok(Math.abs(position.x - 600) < 0.001);
    assert.equal(hits.length, 1);
    assert.ok(segments.every(distance => distance <= 15.001));
    assert.equal(charge.isCasting, false);
    assert.equal(charge.unlocked, true);
    assert.equal(charge.cooldownConsumed, true);
});

test('单帧高速冲锋不会穿过薄墙，撞墙后仍正常结束', () => {
    /** 带薄墙的真实冲锋场景。 */
    const { charge, position, collision } = createCharge();
    collision.registerObstacle('wall', [new Vector(100,-1000),new Vector(102,-1000),new Vector(102,1000),new Vector(100,1000)]);
    charge.updateCharge(0.5);
    assert.ok(position.x > 80 && position.x < 86, `实际冲锋终点：${position.x}`);
    assert.equal(charge.isCasting, false);
    assert.equal(charge.unlocked, true);
    assert.equal(collision.isWorldPositionWalkable(position, 15), true);
});

test('斜向冲锋贴墙时保留切向位移，碰撞检测和伤害均使用实际路径', () => {
    /** 带长墙的斜向冲锋场景。 */
    const { charge, position, collision, hits } = createCharge();
    collision.registerObstacle('wall', [new Vector(100,-1000),new Vector(102,-1000),new Vector(102,1000),new Vector(100,1000)]);
    charge._lockedDirection.set(1,1,0).normalize();
    charge.updateCharge(0.5);
    assert.ok(position.x < 86);
    assert.ok(position.y > 400, `沿墙位移不足：${position.y}`);
    assert.equal(collision.isWorldPositionWalkable(position, 15), true);
    assert.equal(hits.length, 1);
});

test('零前摇配置也进入冲锋，不会永久停留在原地施法', () => {
    /** 零前摇冲锋场景。 */
    const { charge, position } = createCharge();
    charge._isCharging = false;
    charge._reactionRemaining = 0;
    charge.update(1 / 60);
    assert.equal(charge._isCharging, true);
    charge.update(1 / 60);
    assert.ok(position.x > 0);
});

test('精英在远离原点的动态地块蓄力结束后沿指定方向冲锋，不被拉回旧地图边界', () => {
    /** 同时覆盖正负坐标和不同冲锋方向。 */
    for (const direction of [1, -1]) {
        /** 使用真实单地块边界与碰撞系统的技能场景。 */
        const { charge, position } = createCharge();
        position.set(direction * 8192, -6144, 0);
        charge.requireUnitRuntime().stats.size = 28;
        charge.configChargeDistance = 450;
        charge.configChargeDuration = 0.6;
        charge.configChargeWidth = 100;
        charge._lockedDirection.set(direction, 0, 0);
        charge._isCharging = false;
        charge._reactionRemaining = 0;
        charge.update(1 / 60);
        charge.update(1 / 60);
        assert.ok(Math.abs(position.x - direction * 8204.5) < 0.001, `首帧冲锋横坐标异常：${position.x}`);
        assert.equal(position.y, -6144);
        charge.update(0.6);
        assert.ok(Math.abs(position.x - direction * 8642) < 0.001);
        assert.equal(position.y, -6144);
        assert.equal(charge.isCasting, false);
    }
});
