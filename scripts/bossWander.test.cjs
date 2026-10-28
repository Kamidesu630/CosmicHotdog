'use strict';
/** 测试入口与行为断言 */
const test = require('node:test');
const assert = require('node:assert/strict');
/** 复用正式模块加载器，仅隔离引擎接口 */
const { createSkillContext } = require('./enemySkillTestHelpers.cjs');

test('Boss 传送到贴近障碍的合法出生点后继续游荡，到达后再次选点', context => {
    /** 固定向左游荡，便于复现贴障碍落点 */
    context.mock.method(Math, 'random', () => 0.5);
    /** 白天战斗及引擎向量边界 */
    const battle = createSkillContext({ mapData: { 1: { daytime: true } } });
    battle.cc.Vec2 = class {
        constructor(x = 0, y = 0) { Object.assign(this, { x, y }); }
    };
    battle.cc.Vec3.prototype.set = function (x, y, z) {
        if (typeof x === 'object') Object.assign(this, x);
        else Object.assign(this, { x, y, z });
        return this;
    };
    /** 正式 Boss 与地图碰撞系统 */
    const { BossBrain } = battle.load('assets/script/game/entity/unit/bossBrain.ts');
    const { PlayerCollisionSystem } = battle.load('assets/script/game/battle/systems/playerCollisionSystem.ts');
    const { UnitStatus } = battle.load('assets/script/game/entity/unit/unitStatus.ts');
    /** 传送落点旁的真实矩形障碍 */
    const collision = new PlayerCollisionSystem();
    collision.registerObstacle('传送落点旁障碍', [
        new battle.cc.Vec2(1005, -100), new battle.cc.Vec2(1100, -100),
        new battle.cc.Vec2(1100, 100), new battle.cc.Vec2(1005, 100),
    ]);
    /** 合法出生点与远离障碍的游荡目标 */
    const landing = new battle.cc.Vec3(1000, 0, 0);
    const target = new battle.cc.Vec3(400, 0, 0);
    assert.equal(collision.isWorldPositionWalkable(landing, 0), true);
    assert.equal(collision.isDirectPathClear(landing, target, 37), false);
    /** 记录真实 AI 发出的传送、音效和移动请求 */
    const events = [];
    const brain = new BossBrain();
    brain.node = new battle.Node();
    brain.node.worldPosition.x = 7000;
    brain.unitStats = { attackInterval: 1, size: 37, isDead: false };
    /** 当前移动状态和控制器状态 */
    let moving = false;
    let status = UnitStatus.IDLE;
    brain.unitController = {
        unitData: { hatred: false }, isBusy: () => false, getCurrentStatus: () => status,
        setStatus(value) { status = value; moving = false; },
        moveToPosition(position) { status = UnitStatus.CHASE; moving = true; events.push(['move', position.clone()]); },
        unitMove: {
            setLocalFlowNavigationEnabled() {},
            get isMoving() { return moving; },
            teleportToWorldPosition(position) { moving = false; brain.node.worldPosition.set(position); events.push(['teleport']); },
        },
    };
    battle.app.combatData.playerCollisionSystem = collision;
    battle.app.combatData.battleFrameScheduler = { registerTask() {} };
    battle.app.combatData.battleEffectSystem.isUnitKnockedBack = () => false;
    battle.app.combatData.enemySpawnSystems = {
        getOuterCircleRadius(isBoss) { assert.equal(isBoss, true); return 2000; },
        findOuterCircleWalkableWorldPosition(radius) { assert.equal(radius, 2000); return landing; },
    };
    battle.app.audioMgr = { playBossLaughClip() { events.push(['laugh']); } };
    brain.initUI();
    brain.processFrameTask(0.1);
    assert.deepEqual(events.map(event => event[0]), ['teleport', 'laugh', 'move']);
    assert.equal(moving, true);
    assert.equal(events[2][1].x, target.x);
    brain.processFrameTask(0.5);
    assert.equal(events.length, 3);
    // 模拟到达后，后续决策应继续选点，且不重复传送和播放笑声。
    brain.node.worldPosition.set(events[2][1]);
    moving = false;
    brain.processFrameTask(0.5);
    assert.deepEqual(events.map(event => event[0]), ['teleport', 'laugh', 'move', 'move']);
    assert.equal(moving, true);
});
