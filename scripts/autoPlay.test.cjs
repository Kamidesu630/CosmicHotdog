'use strict';
/** 测试入口与断言 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
/** 正式源码读取与转译 */
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
/** 复用项目源码方法提取器，界面和掉落查询执行正式方法 */
const { extractClass } = require('./phase0TestHelpers.cjs');

/** 仅替换引擎向量，决策、危险区和导航均执行正式源码 */
class Vec3 {
    constructor(x = 0, y = 0, z = 0) { this.set(x, y, z); }
    set(x, y, z) {
        if (typeof x === 'object') { this.x = x.x; this.y = x.y; this.z = x.z; }
        else { this.x = x; this.y = y; this.z = z; }
        return this;
    }
    static squaredDistance(a, b) { return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2; }
    static distance(a, b) { return Math.sqrt(this.squaredDistance(a, b)); }
    length() { return Math.hypot(this.x, this.y, this.z); }
}

/** 为每个测试创建独立应用，避免相互污染 */
function createWorld(enemies = []) {
    /** 源码模块缓存 */
    const modules = new Map();
    /** 玩家坐标与属性 */
    const position = new Vec3();
    const stats = { speed: 100, size: 10 };
    /** 当前战斗依赖 */
    const app = { combatData: {
        heroData: { stats, node: { worldPosition: position, getWorldPosition(out) { out.set(position); } } },
        joystickData: { joystickDir: new Vec3(), joystickRawDir: new Vec3() },
        battleSkillSystem: { getAutoPlayKeepDistance: () => 150 },
        dropRegistrySystem: { findNearestExperience: () => null },
        playerCollisionSystem: { isDirectPathClear: () => true, resolveWorldMovement(start, end, radius, out) { out.set(end); } },
        mapPathfindingSystems: { isDirectPathClear: () => true },
    }, userModel: { isCastModeAuto: true } };
    /** 使用正式坐标读取方法，覆盖未启用缓存的正常注册状态 */
    const UnitPositions = extractClass('assets/script/game/battle/systems/unitRegistrySystem.ts', ['getUnitWorldPositionByNode'], {}, true);
    app.combatData.unitRegistrySystem = {
        getUnit: id => enemies.find(enemy => enemy.unitId === id),
        getUnitByNode: node => enemies.find(enemy => enemy.node === node),
        getUnitWorldPositionByNode: UnitPositions.prototype.getUnitWorldPositionByNode,
        findNearestEnemyNodeByPosition(center, camp, range) {
            /** 真正存活且处于范围内的候选 */
            const available = enemies.filter(enemy => !enemy.stats.isDead && Vec3.distance(center, this.getUnitWorldPositionByNode(enemy.node)) <= range);
            available.sort((a, b) => Vec3.squaredDistance(center, this.getUnitWorldPositionByNode(a.node))
                - Vec3.squaredDistance(center, this.getUnitWorldPositionByNode(b.node)));
            return available.length === 0 ? null : available[0].node;
        },
        getUnitsByType: () => enemies,
        getUnitsByTypeNearWorldPosition(center, range, type, out) {
            out.length = 0;
            for (const enemy of enemies) if (Vec3.distance(center, this.getUnitWorldPositionByNode(enemy.node)) <= range) out.push(enemy);
        },
    };
    /** 仅允许加载本次控制器的明确依赖 */
    function load(name) {
        if (modules.has(name)) return modules.get(name);
        /** 真实模块源码与转译结果 */
        const source = fs.readFileSync(path.join(__dirname, '../assets/script/game/battle/systems', name + '.ts'), 'utf8');
        const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
        /** 模块导出容器 */
        const module = { exports: {} };
        new Function('require', 'exports', 'module', compiled)(dependency => {
            if (dependency === 'cc') return { Vec3 };
            if (dependency === '../../../app') return { default: app };
            if (dependency === './unitRegistrySystem') return { BattleUnitType: { ENEMY: 'enemy' } };
            if (dependency.startsWith('./')) return load(dependency.slice(2));
            throw new Error('未声明的测试依赖：' + dependency);
        }, module.exports, module);
        modules.set(name, module.exports);
        return module.exports;
    }
    /** 正式托管实例 */
    const controller = new (load('battleAutoPlay').BattleAutoPlay)();
    app.combatData.autoPlay = controller;
    return { app, controller, position, stats, load, enemies };
}

/** 具有独立出生身份的敌人 */
function enemy(id, x, y = 0) {
    /** 敌人位置 */
    const position = new Vec3(x, y);
    return { unitId: id, worldPosition: position, useWorldPositionCache: true,
        node: { worldPosition: position, activeInHierarchy: true,
            getWorldPosition(out = new Vec3()) { return out.set(this.worldPosition); } }, stats: { size: 10, isDead: false } };
}

test('远处敌人未启用坐标缓存时，托管使用实时位置索敌且不访问空缓存', () => {
    /** 注册后尚未启用坐标缓存的远处敌人 */
    const target = enemy(1, 1800);
    target.worldPosition = null;
    target.useWorldPositionCache = false;
    /** 使用真实坐标访问方法执行完整托管决策 */
    const world = createWorld([target]);
    assert(world.controller.getDirection(0.1, world.stats).x > 0);
    assert.equal(target.worldPosition, null);
    target.node.worldPosition.set(-1800, 0, 0);
    world.controller.suspend();
    assert(world.controller.getDirection(0.1, world.stats).x < 0);
});

test('近身敌人未启用坐标缓存时，托管按实时位置建立避让区域', () => {
    /** 近身敌人的坐标只保存在节点，运行时缓存为空 */
    const target = enemy(1, 50);
    target.worldPosition = null;
    target.useWorldPositionCache = false;
    /** 近身避让同样不能直接读取运行时空缓存 */
    const world = createWorld([target]);
    assert(world.controller.getDirection(0.1, world.stats).x < 0);
    assert.equal(target.worldPosition, null);
});

test('已启用坐标缓存的敌人继续使用缓存位置，不改成强制读取节点位置', () => {
    /** 节点与缓存暂时不同，正式接口明确优先使用已启用的缓存 */
    const target = enemy(1, 1800);
    target.node.worldPosition = new Vec3(-1800, 0);
    /** 缓存分支仍按右侧目标生成追击方向 */
    const world = createWorld([target]);
    assert(world.controller.getDirection(0.1, world.stats).x > 0);
});

test('自动接近最近目标，到达间隔后停止，过近时后退', () => {
    /** 当前测试战斗 */
    const world = createWorld([enemy(1, 400), enemy(2, 200)]);
    world.controller.setEnabled(true);
    assert(world.controller.getDirection(0.1, world.stats).x > 0.9);
    world.position.x = 30;
    world.controller.suspend();
    assert.equal(Vec3.distance(world.controller.getDirection(0.1, world.stats), new Vec3()), 0);
    world.position.x = 180;
    world.controller.suspend();
    assert(world.controller.getDirection(0.1, world.stats).x < -0.9);
});

test('无敌人时停留，死亡或回收复用后重新选择目标', () => {
    /** 当前战斗与前后两次出生 */
    const first = enemy(1, 200);
    const second = enemy(2, -200);
    const world = createWorld([first]);
    world.controller.setEnabled(true);
    assert(world.controller.getDirection(0.1, world.stats).x > 0);
    world.enemies.splice(0, 1, second);
    world.controller.suspend();
    assert(world.controller.getDirection(0.1, world.stats).x < 0);
    second.stats.isDead = true;
    world.controller.suspend();
    assert.equal(Vec3.distance(world.controller.getDirection(0.1, world.stats), new Vec3()), 0);
});

test('无近处敌人时仍能寻找远处目标，决策间隔内不重复索敌', () => {
    /** 当前战斗 */
    const world = createWorld([enemy(1, 1800)]);
    /** 实际搜索次数 */
    let searches = 0;
    const original = world.app.combatData.unitRegistrySystem.findNearestEnemyNodeByPosition.bind(world.app.combatData.unitRegistrySystem);
    world.app.combatData.unitRegistrySystem.findNearestEnemyNodeByPosition = (...args) => { searches++; return original(...args); };
    assert(world.controller.getDirection(0.016, world.stats).x > 0);
    for (let index = 0; index < 5; index++) world.controller.getDirection(0.016, world.stats);
    assert.equal(searches, 1);
});

test('圆形、圆环、旋转矩形按真实几何评分，圆环中心保留安全区', () => {
    /** 正式危险区域缓冲 */
    const zones = new (createWorld().load('battleDangerZones').BattleDangerZones)();
    zones.circle(0, 0, 100, 1);
    assert(zones.score(60, 0, 100, 0, 10) > zones.score(60, 0, -100, 0, 10));
    zones.clear();
    zones.circle(0, 0, 300, 1, 100);
    assert.equal(zones.score(0, 0, 0, 0, 10), 0);
    assert(zones.score(120, 0, -100, 0, 10) > zones.score(120, 0, 100, 0, 10));
    zones.clear();
    zones.box(0, 0, 0, 1, 600, 40, 1);
    assert(zones.score(0, 0, 100, 0, 10) > zones.score(0, 0, 0, 100, 10));
});

test('移动弹幕使用相对运动检测，过期弹丸不会按无限射程预测', () => {
    /** 正式危险区域缓冲 */
    const zones = new (createWorld().load('battleDangerZones').BattleDangerZones)();
    zones.projectile(80, 0, 8, -200, 0, 1);
    assert(zones.score(0, 0, 0, 100, 10) > zones.score(0, 0, 0, 0, 10));
    zones.clear();
    zones.projectile(80, 0, 8, -200, 0, 0.1);
    assert.equal(zones.score(0, 0, 0, 0, 10), 0);
});

test('冲锋路线优先横向脱离，圆形预警优先离开圆心', () => {
    /** 冲锋中的战斗 */
    const world = createWorld([enemy(1, 300)]);
    world.controller.sources.add({ collectAutoPlayDangers(zones) { zones.box(0, 0, 1, 0, 800, 80, 1); } });
    /** 横向规避决策 */
    const direction = world.controller.getDirection(0.1, world.stats);
    assert(Math.abs(direction.y) > 0.9);
    world.controller.sources.clear();
    world.controller.sources.add({ collectAutoPlayDangers(zones) { zones.circle(50, 0, 100, 1); } });
    world.controller.suspend();
    assert(world.controller.getDirection(0.1, world.stats).x < -0.9);
});

test('局部导航绕过挡路矩形，不穿过障碍或沿用旧路点', () => {
    /** 正式导航与模拟墙体 */
    const world = createWorld();
    const navigation = new (world.load('autoPlayNavigation').AutoPlayNavigation)();
    const map = { isDirectPathClear(start, end) {
        for (let step = 0; step <= 24; step++) {
            /** 墙体线段采样 */
            const x = start.x + (end.x - start.x) * step / 24;
            const y = start.y + (end.y - start.y) * step / 24;
            if (x > 40 && x < 120 && Math.abs(y) < 100) return false;
        }
        return true;
    } };
    /** 真实推进路径，直到绕过障碍 */
    const position = new Vec3();
    for (let step = 0; step < 60 && position.x < 160; step++) {
        navigation.update(0.1, position, new Vec3(240, 0), 10, map);
        /** 本轮导航目标及位移 */
        const goal = navigation.active ? navigation.waypoint : new Vec3(240, 0);
        const distance = Vec3.distance(position, goal);
        const next = new Vec3(position.x + (goal.x - position.x) / distance * 10,
            position.y + (goal.y - position.y) / distance * 10);
        assert(map.isDirectPathClear(position, next));
        position.set(next);
    }
    assert(position.x >= 160);
    navigation.reset();
    assert.equal(navigation.active, false);
});

test('切换托管清除旧输入，暂停清除旧方向，退出清理危险区域', () => {
    /** 当前测试战斗 */
    const world = createWorld([enemy(1, 200)]);
    world.app.combatData.joystickData.joystickRawDir.set(-1, 0, 0);
    world.controller.setEnabled(true);
    assert.equal(world.app.userModel.isCastModeAuto, true);
    assert.equal(world.app.combatData.joystickData.joystickRawDir.x, 0);
    /** 暂停前持有的方向引用 */
    const direction = world.controller.getDirection(0.1, world.stats);
    world.controller.suspend();
    assert.equal(direction.x, 0);
    world.controller.sources.add({ collectAutoPlayDangers() {} });
    world.controller.reset();
    assert.equal(world.controller.enabled, false);
    assert.equal(world.controller.sources.size, 0);
});

test('托管间距读取角色初始经验拾取半径，不受局内拾取范围加成影响', () => {
    /** 配置初始半径与局内最终半径刻意不同，确认只使用初始值 */
    const stats = { heroData: { pickupRadius: 250 }, pickupRadius: 900 };
    const app = { combatData: { heroData: { stats } } };
    const System = extractClass('assets/script/game/battle/systems/battleSkillSystem/battleSkillSystem.ts', ['getAutoPlayKeepDistance'], { app }, true);
    assert.equal(new System().getAutoPlayKeepDistance(), 250);
    stats.heroData.pickupRadius = 300;
    assert.equal(new System().getAutoPlayKeepDistance(), 300);
});

test('经验搜索严格限制三百半径，只选择最近且尚未拾取的经验', () => {
    /** 正式物品类型与空间查询边界 */
    const app = { itemRuntimeData: { getItemRuntime: id => ({ itemType: id === 1 ? 'exp' : 'gold' }) } };
    const Registry = extractClass('assets/script/game/battle/systems/dropRegistrySystem.ts',
        ['findNearestExperience', 'isExpDrop'], { Vec3, app, BattleSpatialHashChannel: { DROP: 'drop' } }, true);
    /** 模拟已落地掉落，不生成表现节点 */
    const drop = (x, y, itemId = 1, isPicking = false, equipmentItemId = 0) =>
        ({ worldPosition: new Vec3(x, y), itemId, isPicking, dropItem: { equipmentItemId } });
    /** 查询候选包括范围边界、矩形边角、金币、装备与飞行中经验 */
    const boundary = drop(300, 0);
    const nearest = drop(80, 0);
    const candidates = [boundary, drop(240, 240), drop(10, 0, 2), drop(20, 0, 1, true), drop(30, 0, 1, false, 101), nearest];
    /** 正式查询器复用同一个候选缓冲 */
    const registry = Object.assign(new Registry(), { _autoPlayExperienceCandidates: [],
        _battleSpatialHashSystem: { queryWorldBounds(channel, minX, minY, maxX, maxY, out) {
            assert.deepEqual([channel, minX, minY, maxX, maxY], ['drop', -300, -300, 300, 300]);
            out.length = 0;
            out.push(...candidates);
        } } });
    assert.equal(registry.findNearestExperience(new Vec3(), 300), nearest);
    candidates.pop();
    assert.equal(registry.findNearestExperience(new Vec3(), 300), boundary);
    candidates.shift();
    assert.equal(registry.findNearestExperience(new Vec3(), 300), null);
});

test('附近经验优先于追敌，拾取后恢复追敌，无敌人时也能拾取', () => {
    /** 敌人在右、经验在左的战斗 */
    const world = createWorld([enemy(1, 300)]);
    /** 当前可拾取经验，领取后由正式查询返回空 */
    let experience = { worldPosition: new Vec3(-100, 0) };
    world.app.combatData.dropRegistrySystem.findNearestExperience = (position, radius) => {
        assert.equal(radius, 300);
        return experience;
    };
    world.controller.setEnabled(true);
    assert(world.controller.getDirection(0.1, world.stats).x < -0.9);
    experience = null;
    assert(world.controller.getDirection(0.101, world.stats).x > 0.9);
    experience = { worldPosition: new Vec3(-100, 0) };
    world.enemies.length = 0;
    world.controller.suspend();
    assert(world.controller.getDirection(0.1, world.stats).x < -0.9);
});

test('经验优先不会压过即将生效的危险区域规避', () => {
    /** 经验位于危险圆心一侧 */
    const world = createWorld();
    world.app.combatData.dropRegistrySystem.findNearestExperience = () => ({ worldPosition: new Vec3(-100, 0) });
    world.controller.sources.add({ collectAutoPlayDangers(zones) { zones.circle(-50, 0, 100, 0.2); } });
    world.controller.setEnabled(true);
    assert(world.controller.getDirection(0.1, world.stats).x > 0.9);
});

test('摇杆按下临时暂停，角色读取人工方向，松手后立即恢复且清除持续摇杆输入', () => {
    /** 当前战斗与人工输入依赖 */
    const world = createWorld([enemy(1, 300)]);
    const app = world.app;
    app.combatData.mapId = 1;
    app.combatData.heroWorldVelocity = new Vec3();
    app.commonModel = {};
    app.directPlayMgr = { isActive: false };
    app.userModel.isJoystickAuto = true;
    /** 正式摇杆触摸流程，界面表现使用引擎边界 */
    const Joystick = extractClass('assets/script/game/battle/ui/joystickFollow.ts',
        ['touchStart', 'touchEnd', 'clearJoystickInput'], { app, Vec3 }, true);
    const joystick = Object.assign(new Joystick(), {
        joystickMain: { active: false, setWorldPosition() {} }, resetJoystickVisual() {}, _hasDragged: false,
    });
    world.controller.setEnabled(true);
    world.controller.getDirection(0.1, world.stats);
    joystick.touchStart({ getUILocation: () => ({ x: 0, y: 0 }) });
    assert.equal(world.controller.enabled, true);
    assert.equal(world.controller.isRunning, false);
    assert.equal(app.userModel.isCastModeAuto, true);
    app.combatData.joystickData.joystickRawDir.set(-1, 0, 0);
    joystick._hasDragged = true;
    /** 正式角色入口应读取人工方向而非托管方向 */
    const Move = extractClass('assets/script/game/entity/hero/heroMove.ts', ['execute'], { app }, true);
    const move = Object.assign(new Move(), { heroStatsScript: world.stats, executeMove(deltaTime, direction) {
        assert.equal(direction, app.combatData.joystickData.joystickRawDir);
    } });
    move.execute(0.016);
    assert.equal(move._isMoving, true);
    joystick.touchEnd();
    assert.equal(world.controller.isRunning, true);
    assert.equal(app.combatData.joystickData.joystickRawDir.x, 0);
    assert(world.controller.getDirection(0.016, world.stats).x > 0.9);
    world.controller.setJoystickTouchActive(true);
    world.controller.setEnabled(false);
    joystick.touchEnd();
    assert.equal(world.controller.isRunning, false);
});

test('触摸取消、暂停和隐藏触摸层均释放人工接管，关闭托管时保留原自动摇杆规则', () => {
    /** 当前战斗与暂停原因 */
    const world = createWorld();
    const app = world.app;
    const BattlePauseReason = { SKILL_AIM: 'aim', REWARD: 'reward', SETTING: 'setting' };
    const Joystick = extractClass('assets/script/game/battle/ui/joystickFollow.ts',
        ['touchEnd', 'touchCancel', 'forceStopJoystick', 'clearJoystickInput', 'onGamePause', 'toggleTouchLayer'],
        { app, BattlePauseReason }, true);
    const joystick = Object.assign(new Joystick(), { resetJoystickVisual() {}, touchScreen: { active: true } });
    world.controller.setEnabled(true);
    for (const release of [() => joystick.touchCancel(), () => joystick.onGamePause(false, 'end'),
        () => joystick.onGamePause(false, BattlePauseReason.REWARD), () => joystick.toggleTouchLayer(false)]) {
        world.controller.setJoystickTouchActive(true);
        app.combatData.joystickData.joystickRawDir.set(1, 0, 0);
        release();
        assert.equal(world.controller.isRunning, true);
        assert.equal(app.combatData.joystickData.joystickRawDir.x, 0);
    }
    world.controller.setEnabled(false);
    app.userModel.isJoystickAuto = true;
    joystick._hasDragged = true;
    app.combatData.joystickData.joystickRawDir.set(1, 0, 0);
    joystick.touchEnd();
    assert.equal(app.combatData.joystickData.joystickRawDir.x, 1);
    world.controller.setJoystickTouchActive(true);
    world.controller.reset();
    world.controller.setEnabled(true);
    assert.equal(world.controller.isRunning, true);
});

test('自动技能默认开启，两个按钮分别控制技能和移动并独立刷新图标', () => {
    /** 正式托管、战斗按钮与技能栏同步方法 */
    const world = createWorld();
    const app = world.app;
    const Panel = extractClass('assets/script/game/battle/ui/battleCommon/skillPanel.ts',
        ['syncManualSkillCastMode', 'onCastModeChanged'], { app }, true);
    const panel = Object.assign(new Panel(), { _skillSlotRuntimeList: [
        { skillButton: { skillId: 101 } }, { skillButton: { skillId: 102 } },
    ] });
    /** 实际同步到技能系统的自动施法状态 */
    const states = new Map();
    app.combatData.mapId = 1;
    app.combatData.battleSkillSystem.setManualSkillAutoCastEnabled = (node, skillId, enabled) => states.set(skillId, enabled);
    /** 按钮实际执行方法与两套独立图标 */
    const Battle = extractClass('assets/script/game/battle/ui/battleCommon/battleCommon.ts',
        ['toggleAutoAttack', 'toggleAutoSkill', 'refreshAutoAttackIcon'], { app }, true);
    const battle = Object.assign(new Battle(), { _autoCastEnabledSpriteFrame: 'enabled', _autoCastDisabledSpriteFrame: 'disabled',
        _autoMoveEnabledSpriteFrame: 'move-enabled', _autoMoveDisabledSpriteFrame: 'move-disabled',
        _autoAttackIcon: { spriteFrame: '' }, _autoSkillIcon: { spriteFrame: '' } });
    panel.syncManualSkillCastMode();
    battle.refreshAutoAttackIcon();
    assert.equal(world.controller.enabled, false);
    assert.deepEqual([...states.values()], [true, true]);
    assert.equal(battle._autoAttackIcon.spriteFrame, 'move-disabled');
    assert.equal(battle._autoSkillIcon.spriteFrame, 'enabled');
    /** 自动技能使用现有模式通知同步技能栏与图标 */
    let savedMode = true;
    Object.defineProperty(app.userModel, 'isCastModeAuto', {
        get() { return savedMode; },
        set(value) { savedMode = value; panel.onCastModeChanged(); battle.refreshAutoAttackIcon(); },
    });
    battle.toggleAutoAttack();
    assert.deepEqual([...states.values()], [true, true]);
    assert.equal(battle._autoAttackIcon.spriteFrame, 'move-enabled');
    battle.toggleAutoSkill();
    assert.deepEqual([...states.values()], [false, false]);
    assert.equal(world.controller.enabled, true);
    assert.equal(battle._autoAttackIcon.spriteFrame, 'move-enabled');
    assert.equal(battle._autoSkillIcon.spriteFrame, 'disabled');
    battle.toggleAutoAttack();
    assert.equal(world.controller.enabled, false);
    assert.equal(app.userModel.isCastModeAuto, false);
    assert.deepEqual([...states.values()], [false, false]);
    assert.equal(battle._autoAttackIcon.spriteFrame, 'move-disabled');
    battle.toggleAutoSkill();
    assert.equal(world.controller.enabled, false);
    assert.equal(battle._autoSkillIcon.spriteFrame, 'enabled');
    assert.deepEqual([...states.values()], [true, true]);
    world.controller.setJoystickTouchActive(true);
    world.controller.reset();
    assert.equal(app.userModel.isCastModeAuto, true);
    // 刷新技能栏也只读取自动技能开关，教程仍保留手动施法教学。
    panel.syncManualSkillCastMode();
    assert.deepEqual([...states.values()], [true, true]);
    app.combatData.mapId = 0;
    panel.syncManualSkillCastMode();
    assert.deepEqual([...states.values()], [false, false]);
});

test('设置页不重复提供自动技能开关，其他设置仍正常绑定', () => {
    /** 当前应用与正式设置初始化入口 */
    const world = createWorld();
    const app = world.app;
    const Setting = extractClass('assets/script/game/window/settingWindow.ts', ['initSetting'], { app }, true);
    /** 已绑定的按钮及固定设置容器 */
    const bound = [];
    const views = { castModeBtn: { active: true, getChildByName() { throw new Error('不应绑定独立自动施法开关'); } } };
    for (const name of ['musicBtn', 'soundBtn', 'joystickBtn', 'vibrationBtn', 'layoutBtn']) {
        views[name] = { getChildByName: () => name };
    }
    const setting = Object.assign(new Setting(), { views, setButtonState() {}, bindClickEvent: button => bound.push(button) });
    setting.initSetting();
    assert.equal(views.castModeBtn.active, false);
    assert.deepEqual(bound, ['musicBtn', 'soundBtn', 'joystickBtn', 'vibrationBtn', 'layoutBtn']);
});
