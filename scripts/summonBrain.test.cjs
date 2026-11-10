'use strict';
/** 行为测试与断言工具 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
/** 正式源码读取与转译工具 */
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

/** 简化引擎边界，决策和控制器均执行正式源码。 */
function createBattle() {
    /** 测试坐标，支持正式源码使用的复用操作 */
    class Vec3 {
        constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
        set(value) { this.x = value.x; this.y = value.y; this.z = value.z; return this; }
        static squaredDistance(a, b) { return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2; }
    }
    /** 测试节点 */
    class Node {
        constructor(x = 0, y = 0) { this.worldPosition = new Vec3(x, y); this.activeInHierarchy = true; }
        getWorldPosition(out) { return out.set(this.worldPosition); }
    }
    /** 仅替换界面基类的引擎初始化 */
    class BaseWindow { constructor() { this.views = {}; } initUI() {} }
    /** 单位状态取正式枚举 */
    const { UnitStatus } = load('unitStatus');
    /** 玩家与当前在场单位 */
    const hero = new Node();
    const units = new Map();
    /** 可观察的移动、动画与选敌调用 */
    const moves = [];
    const animations = [];
    let queries = 0;
    let hardControlled = false;
    /** 命中时访问单位索引的次数 */
    let attackLookups = 0;
    /** 待机分离入口调用次数，用于验证攻击和暂停状态 */
    let separationUpdates = 0;
    /** 游戏上下文 */
    const app = { commonModel: { gameStatus: true }, combatData: {
        heroData: { node: hero },
        battleTimeSystem: { elapsedSeconds: 0 },
        battleEffectSystem: { isUnitHardControlled: () => hardControlled },
        unitRegistrySystem: {
            getUnitByNode(node) {
                assert.notEqual(node, null, '空攻击目标不得传入固定单位索引接口');
                attackLookups++;
                for (const unit of units.values()) if (unit.node === node) return unit;
                return null;
            },
            hasUnit: id => units.has(id),
            getUnitWorldPositionByNode: (node, out) => node.getWorldPosition(out),
            findTargetsInRangeByWorldPosition(position, camp, radius) {
                queries++;
                return [...units.values()].filter(unit => unit.campId !== camp
                    && Vec3.squaredDistance(position, unit.node.worldPosition) <= radius * radius);
            },
        },
    } };
    /** 每个测试隔离模块上下文 */
    function load(name) {
        /** 正式脚本转译结果 */
        const compiled = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../assets/script/game/entity/unit', name + '.ts'), 'utf8'), {
            compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, experimentalDecorators: true },
        }).outputText;
        /** 当前模块导出 */
        const result = { exports: {} };
        new Function('require', 'exports', 'module', compiled)(request => {
            if (request === 'cc') return { Vec3, Node, _decorator: { ccclass: () => Type => Type } };
            if (request.endsWith('/app')) return { default: app };
            if (request.endsWith('/baseWindow')) return { BaseWindow };
            if (request === './unitStatus') return { UnitStatus };
            if (request === './unitBrainBase') return { UnitBrainBase: BaseWindow };
            // 控制器未调用的组件仅替换类声明，不替换被测方法。
            return new Proxy({}, { get: () => class {} });
        }, result.exports, result);
        return result.exports;
    }
    /** 正式控制器与召唤物决策 */
    const { UnitController } = load('unitController');
    const { SummonBrain } = load('summonBrain');
    const { UnitMeleeAttack } = load('unitMeleeAttack');
    const controller = new UnitController();
    const brain = new SummonBrain();
    const node = new Node();
    /** 当前单位数值 */
    const stats = { isDead: false, attack: 25, attackRange: 50, chaseRange: 500, attackInterval: 1, currentHp: 40, maxHealth: 100,
        heal(amount) { this.currentHp = Math.min(this.maxHealth, this.currentHp + amount); } };
    controller.unitData = { naturalHpRegen: 10 };
    controller.unitStats = stats;
    controller.unitBrain = brain;
    controller.unitAttack = Object.assign(new UnitMeleeAttack(), { unitController: controller, unitBrain: brain, unitStats: stats, node });
    controller.unitMove = {
        setLocalFlowNavigationEnabled() {}, stop() { moves.push('stop'); }, faceTarget() {},
        processStationarySeparation() { separationUpdates++; },
        moveToAttackRange(position, range) { moves.push({ x: position.x, y: position.y, range }); },
    };
    controller.unitAnimation = {
        playRunAnimation() { animations.push('run'); }, playIdleAnimation() { animations.push('idle'); },
        playAttackAnimation() { animations.push('attack'); }, cancelAttackAnimation() { animations.push('cancel'); },
    };
    controller._campId = 1;
    controller.setStatus(UnitStatus.IDLE);
    brain.node = node;
    brain.unitStats = stats;
    brain.unitController = controller;
    brain.initUI();
    /** 添加具有独立出生编号的候选目标 */
    function enemy(x, y = 0, campId = 2) {
        /** 新出生的单位 */
        const unit = { unitId: units.size + 1, node: new Node(x, y), campId,
            stats: { isDead: false, damage: 0, takeDamage(amount) { this.damage += amount; } }, body: null };
        units.set(unit.unitId, unit);
        return unit;
    }
    return { brain, controller, node, hero, stats, units, moves, animations, app, UnitStatus, enemy,
        get attackLookups() { return attackLookups; },
        get separationUpdates() { return separationUpdates; },
        get queries() { return queries; }, setHardControlled(value) { hardControlled = value; } };
}

test('骷髅兵按战斗整秒继承回血，硬控不停回血，暂停死亡及重新初始化不补算旧时间', () => {
    /** 使用完整召唤物更新入口推进战斗时钟 */
    const battle = createBattle();
    battle.app.combatData.battleTimeSystem.elapsedSeconds = 0.99;
    battle.brain.update(0.1);
    assert.equal(battle.stats.currentHp, 40);
    battle.app.combatData.battleTimeSystem.elapsedSeconds = 1;
    battle.setHardControlled(true);
    battle.brain.update(0.1);
    assert.equal(battle.stats.currentHp, 50);
    battle.brain.update(0.1);
    assert.equal(battle.stats.currentHp, 50);
    battle.app.commonModel.gameStatus = false;
    battle.brain.update(10);
    assert.equal(battle.stats.currentHp, 50);
    battle.app.commonModel.gameStatus = true;
    battle.app.combatData.battleTimeSystem.elapsedSeconds = 4;
    battle.brain.update(0.1);
    assert.equal(battle.stats.currentHp, 80);
    battle.app.combatData.battleTimeSystem.elapsedSeconds = 10;
    battle.brain.update(0.1);
    assert.equal(battle.stats.currentHp, 100);
    battle.stats.isDead = true;
    battle.stats.currentHp = 0;
    battle.app.combatData.battleTimeSystem.elapsedSeconds = 20;
    battle.brain.update(0.1);
    assert.equal(battle.stats.currentHp, 0);
    battle.stats.isDead = false;
    battle.stats.currentHp = 40;
    battle.brain.initUI();
    battle.brain.update(0.1);
    assert.equal(battle.stats.currentHp, 40);
});

test('骷髅起手后目标死亡、回收或越界，动画命中时取消攻击并解除锁，不查询空节点', () => {
    for (const reason of ['dead', 'recycled', 'outOfRange']) {
        /** 正式召唤决策和近战组件串联，命中前不再推进一次AI更新 */
        const battle = createBattle();
        const target = battle.enemy(30);
        battle.brain.update(0.016);
        assert.equal(battle.controller.isBusy(), true);
        if (reason === 'dead') target.stats.isDead = true;
        if (reason === 'recycled') battle.units.delete(target.unitId);
        if (reason === 'outOfRange') battle.hero.worldPosition.x = 1000;
        assert.equal(battle.brain.attackTarget, null);
        battle.controller.executeAttack();
        assert.equal(battle.attackLookups, 0);
        assert.equal(target.stats.damage, 0);
        assert.equal(battle.controller.isBusy(), false);
        assert.equal(battle.controller.getCurrentStatus(), battle.UnitStatus.IDLE);
        assert(battle.animations.includes('cancel'));
    }
});

test('近战命中正常结算一次伤害，缓存目标在注销后解除攻击锁而不结算', () => {
    /** 正常命中执行真实近战入口 */
    const battle = createBattle();
    const target = battle.enemy(30);
    battle.brain.update(0.016);
    battle.controller.executeAttack();
    assert.equal(target.stats.damage, 25);
    assert.equal(battle.attackLookups, 1);
    /** 模拟普通脑仍保留已注销节点，区别于召唤脑主动返回空目标 */
    battle.units.delete(target.unitId);
    Object.defineProperty(battle.brain, 'attackTarget', { value: target.node });
    battle.controller.executeAttack();
    assert.equal(target.stats.damage, 25);
    assert.equal(battle.controller.isBusy(), false);
    assert.equal(battle.controller.getCurrentStatus(), battle.UnitStatus.IDLE);
});

test('召唤物攻击忙碌时仍应用待机分离，暂停、硬控和死亡时不分离', () => {
    /** 骷髅进入攻击动画后继续保持单位间距 */
    const battle = createBattle();
    battle.enemy(30);
    battle.brain.update(0.016);
    assert.equal(battle.controller.isBusy(), true);
    battle.brain.update(0.016);
    assert.equal(battle.separationUpdates, 2);
    battle.app.commonModel.gameStatus = false;
    battle.brain.update(0.016);
    battle.app.commonModel.gameStatus = true;
    battle.setHardControlled(true);
    battle.brain.update(0.016);
    battle.setHardControlled(false);
    battle.stats.isDead = true;
    battle.brain.update(0.016);
    assert.equal(battle.separationUpdates, 2);
});

test('召唤后攻击附近敌人，攻击冷却期间不重复起手', () => {
    /** 当前测试战斗与攻击目标 */
    const battle = createBattle();
    const target = battle.enemy(30);
    battle.brain.update(0.016);
    assert.equal(battle.brain.attackTarget, target.node);
    assert.equal(battle.controller.getCurrentStatus(), battle.UnitStatus.ATTACK);
    battle.brain.update(0.016);
    assert.equal(battle.animations.filter(value => value === 'attack').length, 1);
});

test('只选择玩家700范围内的敌人，排除更近的越界敌人和中立单位', () => {
    /** 当前测试战斗 */
    const battle = createBattle();
    battle.node.worldPosition.x = 690;
    battle.enemy(701);
    battle.enemy(689, 0, 3);
    /** 可选的范围边界敌人 */
    const target = battle.enemy(700);
    battle.brain.update(0.016);
    assert.equal(battle.brain.attackTarget, target.node);
});

test('玩家移动导致越界时，命中前目标立即失效并取消攻击返回玩家', () => {
    /** 当前测试战斗 */
    const battle = createBattle();
    battle.enemy(30);
    battle.brain.update(0.016);
    battle.hero.worldPosition.x = 701;
    assert.equal(battle.brain.attackTarget, null);
    battle.brain.update(0.016);
    assert.ok(battle.animations.includes('cancel'));
    assert.equal(battle.controller.isBusy(), false);
    assert.deepEqual(battle.moves.at(-1), { x: 701, y: 0, range: 100 });
});

test('越界返回锁定到玩家100距离内，进入700范围后不会提前重新攻击', () => {
    /** 当前测试战斗与附近敌人 */
    const battle = createBattle();
    battle.node.worldPosition.x = 701;
    const target = battle.enemy(590);
    battle.brain.update(0.016);
    battle.node.worldPosition.x = 600;
    battle.brain.update(0.3);
    assert.equal(battle.brain.attackTarget, null);
    assert.equal(battle.queries, 0);
    battle.node.worldPosition.x = 100;
    target.node.worldPosition.x = 120;
    battle.brain.update(0.016);
    assert.equal(battle.brain.attackTarget, target.node);
    assert.equal(battle.controller.getCurrentStatus(), battle.UnitStatus.ATTACK);
});

test('无敌人时150外跟随，到100以内停止，不在停止边界反复起步', () => {
    /** 当前测试战斗 */
    const battle = createBattle();
    battle.node.worldPosition.x = 151;
    battle.brain.update(0.016);
    assert.deepEqual(battle.moves.at(-1), { x: 0, y: 0, range: 100 });
    battle.node.worldPosition.x = 120;
    battle.brain.update(0.016);
    assert.equal(battle.controller.getCurrentStatus(), battle.UnitStatus.CHASE);
    battle.node.worldPosition.x = 100;
    battle.brain.update(0.016);
    assert.equal(battle.controller.getCurrentStatus(), battle.UnitStatus.IDLE);
    battle.node.worldPosition.x = 120;
    battle.brain.update(0.016);
    assert.equal(battle.controller.getCurrentStatus(), battle.UnitStatus.IDLE);
});

test('敌人移出玩家范围时取消追击，动画命中不再读取旧目标', () => {
    /** 当前测试战斗与移动目标 */
    const battle = createBattle();
    battle.node.worldPosition.x = 500;
    const target = battle.enemy(600);
    battle.brain.update(0.016);
    assert.deepEqual(battle.moves.at(-1), { x: 600, y: 0, range: 50 });
    target.node.worldPosition.x = 701;
    assert.equal(battle.brain.attackTarget, null);
    battle.brain.update(0.016);
    assert.deepEqual(battle.moves.at(-1), { x: 0, y: 0, range: 100 });
});

test('目标死亡或回收后不沿用旧生命周期，重新选取存活敌人', () => {
    /** 当前测试战斗和两个目标 */
    const battle = createBattle();
    const first = battle.enemy(30);
    const second = battle.enemy(40);
    battle.brain.update(0.016);
    first.stats.isDead = true;
    assert.equal(battle.brain.attackTarget, null);
    battle.brain.update(0.016);
    assert.equal(battle.brain.attackTarget, second.node);
    battle.units.delete(second.unitId);
    assert.equal(battle.brain.attackTarget, null);
    battle.brain.update(0.016);
    assert.equal(battle.brain.attackTarget, null);
});

test('选敌查询按0.3秒节流，暂停与死亡不执行决策', () => {
    /** 当前测试战斗 */
    const battle = createBattle();
    battle.brain.update(0.01);
    for (let index = 0; index < 10; index++) battle.brain.update(0.01);
    assert.equal(battle.queries, 1);
    battle.brain.update(0.3);
    assert.equal(battle.queries, 2);
    battle.app.commonModel.gameStatus = false;
    battle.brain.update(1);
    battle.app.commonModel.gameStatus = true;
    battle.stats.isDead = true;
    battle.brain.update(1);
    assert.equal(battle.queries, 2);
});

test('硬控中不启动跟随或攻击，对象池重新出生清除返回状态并恢复AI', () => {
    /** 当前测试战斗 */
    const battle = createBattle();
    battle.node.worldPosition.x = 701;
    battle.setHardControlled(true);
    battle.brain.update(0.016);
    assert.equal(battle.controller.getCurrentStatus(), battle.UnitStatus.IDLE);
    battle.setHardControlled(false);
    battle.brain.update(0.016);
    battle.brain.onRecycle();
    assert.equal(battle.brain.enabled, false);
    battle.node.worldPosition.x = 0;
    battle.controller.forceAiIdleState();
    battle.brain.initUI();
    /** 重新出生后的附近目标 */
    const target = battle.enemy(30);
    battle.brain.update(0.016);
    assert.equal(battle.brain.enabled, true);
    assert.equal(battle.brain.attackTarget, target.node);
    assert.equal(battle.controller.getCurrentStatus(), battle.UnitStatus.ATTACK);
});
