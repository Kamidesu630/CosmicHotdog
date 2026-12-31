'use strict';
/** 测试入口与断言 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
/** 正式源码读取与转译 */
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
/** 复用项目源码方法提取器，界面和掉落查询执行正式方法 */
const { extractClass, load: loadModule, readConfig } = require('./phase0TestHelpers.cjs');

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
    lengthSqr() { return this.x ** 2 + this.y ** 2 + this.z ** 2; }
    subtract(other) { return this.set(this.x - other.x, this.y - other.y, this.z - other.z); }
    multiplyScalar(factor) { return this.set(this.x * factor, this.y * factor, this.z * factor); }
    normalize() { return this.length() === 0 ? this : this.multiplyScalar(1 / this.length()); }
    clone() { return new Vec3(this.x, this.y, this.z); }
}

/** 为每个测试创建独立应用，避免相互污染 */
function createWorld(enemies = []) {
    /** 源码模块缓存 */
    const modules = new Map();
    /** 玩家坐标与属性 */
    const position = new Vec3();
    const stats = { speed: 100, size: 10, pickupRadius: 250 };
    /** 当前战斗依赖 */
    const app = { combatData: {
        heroData: { stats, node: { worldPosition: position, getWorldPosition(out) { out.set(position); } } },
        joystickData: { joystickDir: new Vec3(), joystickRawDir: new Vec3() },
        battleSkillSystem: { getAutoPlayKeepDistance: () => 150 },
        commonBattleHUD: { getAutoPlaySideQuestTarget: () => null },
        dropRegistrySystem: { findNearestExperience: () => null, tryPickupTargetLoot() {} },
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
            if (dependency === 'cc') return { Vec3, Vec2: Vec3, _decorator: { ccclass: () => type => type } };
            if (dependency === '../../../framework/base/baseWindow') return { BaseWindow: class {} };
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
    return { unitId: id, worldPosition: position, useWorldPositionCache: true, controller: { unitType: 'enemy' },
        move: { writeCurrentVelocity: out => out.set(0, 0, 0) },
        node: { worldPosition: position, activeInHierarchy: true,
            getWorldPosition(out = new Vec3()) { return out.set(this.worldPosition); } }, stats: { size: 10, isDead: false } };
}

/** 第一关两条平行街道中点之间的追击必须先绕行至路口。 */
function cityPilot() {
    /** 正式地图配置与路网生成器。 */
    const { CityRoadLayout, CITY_MAP_BUNDLE, CITY_TILE_SIZE } = loadModule('assets/script/game/battle/systems/mapGeneration/cityRoadLayout.ts');
    assert.equal(readConfig('mapData')[1].bundle, CITY_MAP_BUNDLE);
    /** 固定种子，路口与两侧街道共享同一套坐标。 */
    const roads = new CityRoadLayout(648);
    /** 同街坊对面的两个目标点。 */
    const junction = roads.junction(0, 0);
    const start = new Vec3(junction.x, junction.y + CITY_TILE_SIZE);
    const goal = new Vec3(start.x + 2 * CITY_TILE_SIZE, start.y);
    /** 保留正式碰撞检测、切向滑动和路网读取。 */
    const world = createWorld();
    const collision = new (world.load('playerCollisionSystem').PlayerCollisionSystem)();
    collision.setCityRoads(roads);
    world.app.combatData.playerCollisionSystem = collision;
    assert.equal(collision.isDirectPathClear(start, goal, 25), false);
    return { start, goal, collision, world };
}

test('第一关托管跨街坊绕行，手动接管不穿墙，松手后重新追向同一目标', () => {
    /** 从街道中段出发，直线方向被整片楼房遮挡。 */
    const { start, goal, collision, world } = cityPilot();
    const { app, position, stats, controller } = world;
    const quest = { node: {}, radius: 90 };
    app.combatData.commonBattleHUD.getAutoPlaySideQuestTarget = (_, out) => { out.set(goal); return quest; };
    position.set(start);
    stats.size = 25;
    stats.speed = 200;
    controller.setEnabled(true);
    controller.getDirection(0.1, stats);
    controller.setJoystickTouchActive(true);
    assert.equal(controller.isRunning, false);
    assert.equal(controller._navigation.active, false);
    assert.equal(app.userModel.isCastModeAuto, true);
    collision.resolveWorldMovement(start, goal, stats.size, position);
    assert.ok(position.x > start.x && position.x < start.x + 360);
    assert.ok(collision.isWorldPositionWalkable(position, stats.size));
    controller.setJoystickTouchActive(false);
    assert.equal(controller.isRunning, true);
    /** 每帧仅推进一段正常步长，逐帧校验落点。 */
    const desired = new Vec3();
    const next = new Vec3();
    for (let frame = 0; frame < 550 && Vec3.distance(position, goal) > quest.radius; frame++) {
        /** 本轮真实托管方向。 */
        const direction = controller.getDirection(0.1, stats);
        desired.set(position.x + direction.x * 20, position.y + direction.y * 20, 0);
        collision.resolveWorldMovement(position, desired, stats.size, next);
        assert.ok(collision.isWorldPositionWalkable(next, stats.size));
        position.set(next);
    }
    assert.ok(Vec3.distance(position, goal) <= quest.radius, JSON.stringify({ start, goal, position }));
});

test('第一关丧尸从平行街道绕过楼房，跨区后进入攻击距离', () => {
    /** 单独追击时不受其他敌人避让和控制效果影响。 */
    const { start, goal, collision, world } = cityPilot();
    const { app, position } = world;
    position.set(start);
    app.combatData.battleEffectSystem = { isUnitHardControlled: () => false, isUnitKnockedBack: () => false };
    app.combatData.unitRegistrySystem.updateUnitWorldPositionByRuntime = () => {};
    app.combatData.sorting2DSystem = { markSiblingOrderDirty() {} };
    /** 使用正式单位移动与路缘约束，只替换引擎和表现层。 */
    const Move = extractClass('assets/script/game/entity/unit/unitMove.ts', ['processMovement', 'applyWorldPosition'],
        { app, Vec3, MonsterNavigationMode: { DIRECT: 1, FLOW: 2 } });
    const move = Object.assign(new Move(), {
        node: { parent: null, worldPosition: position, getWorldPosition: out => out.set(position), setPosition: p => position.set(p) },
        unitStats: { size: 45, speed: 180, unitController: { campId: 2, isVisualCulled: false } },
        _attackRange: 55, _targetWorldPosition: goal, _worldPosition: new Vec3(), _cityWaypoint: new Vec3(),
        _cityRouteTarget: new Vec3(), _cityMovePosition: new Vec3(), _flowDirection: new Vec3(), _moveDirection: new Vec3(),
        _nextWorldPosition: new Vec3(), _currentVelocity: new Vec3(), changeNavigationMode(mode) { this._navigationMode = mode; },
        updateFacingByX() {},
    });
    for (let frame = 0; frame < 550 && Vec3.distance(position, goal) > move._attackRange; frame++) {
        move.processMovement(0.1);
        assert.ok(collision.isWorldPositionWalkable(position, move.unitStats.size));
    }
    assert.ok(Vec3.distance(position, goal) <= move._attackRange, JSON.stringify({ start, goal, position }));
});

test('教程及第二关继续使用旧地图障碍，托管绕开阻塞后恢复直行', () => {
    /** 旧关不应误绑定城市路网。 */
    const maps = readConfig('mapData');
    assert.equal(maps[0].bundle, 'map_1');
    assert.equal(maps[2].bundle, 'map_1');
    /** 旧地图中间的矩形障碍阻断直线，但上下均有绕行空间。 */
    const { load, app, stats, position, controller } = createWorld();
    const collision = new (load('playerCollisionSystem').PlayerCollisionSystem)();
    assert.equal(collision.cityRoads, null);
    app.combatData.playerCollisionSystem = collision;
    const goal = new Vec3(500, 0);
    const quest = { node: {}, radius: 50 };
    app.combatData.commonBattleHUD.getAutoPlaySideQuestTarget = (_, out) => { out.set(goal); return quest; };
    assert.ok(collision.isDirectPathClear(position, goal, stats.size));
    collision.registerObstacle('tree', [new Vec3(120, -70), new Vec3(190, -70), new Vec3(190, 70), new Vec3(120, 70)]);
    assert.equal(collision.isDirectPathClear(position, goal, stats.size), false);
    controller.setEnabled(true);
    /** 每步都使用原多边形碰撞结果。 */
    const desired = new Vec3();
    for (let frame = 0; frame < 100 && Vec3.distance(position, goal) > quest.radius; frame++) {
        /** 旧地图的局部导航方向。 */
        const direction = controller.getDirection(0.1, stats);
        desired.set(position.x + direction.x * 10, position.y + direction.y * 10, 0);
        collision.resolveWorldMovement(position, desired, stats.size, position);
        assert.ok(collision.isWorldPositionWalkable(position, stats.size));
    }
    assert.ok(Vec3.distance(position, goal) <= quest.radius, JSON.stringify(position));
});

test('非精英支线优先于精英、经验与普通追敌，目标完成后恢复原目标', () => {
    /** 左侧近处精英与右侧待转化士兵 */
    const elite = enemy(1, -350);
    elite.controller.unitType = 'elites';
    /** 完整托管环境与任务目标 */
    const world = createWorld([elite]);
    const quest = { node: {}, radius: 0 };
    world.app.combatData.commonBattleHUD.getAutoPlaySideQuestTarget = (position, out) => { out.set(600, 0, 0); return quest; };
    world.app.combatData.dropRegistrySystem.findNearestExperience = () => ({ worldPosition: new Vec3(-200, 0) });
    assert(world.controller.getDirection(0.1, world.stats).x > 0);
    assert.equal(world.controller._experienceTarget, null);
    world.app.combatData.commonBattleHUD.getAutoPlaySideQuestTarget = () => null;
    world.controller.suspend();
    assert(world.controller.getDirection(0.1, world.stats).x < 0);
});

test('占领圈内安全时停留，危险覆盖整圈时允许自动撤出', () => {
    /** 玩家已位于占领圈中心 */
    const world = createWorld();
    world.app.combatData.commonBattleHUD.getAutoPlaySideQuestTarget = (position, out) => { out.set(0, 0, 0); return { node: world, radius: 150 }; };
    assert.equal(world.controller.getDirection(0.1, world.stats).length(), 0);
    world.controller.sources.add({ collectAutoPlayDangers(zones) { zones.circle(0, 0, 300, 1); } });
    world.controller.suspend();
    /** 持续危险下执行真实预测和碰撞解算，允许越过占领边界 */
    for (let frame = 0; frame < 35; frame++) {
        const direction = world.controller.getDirection(0.1, world.stats);
        world.position.x += direction.x * world.stats.speed * 0.1;
        world.position.y += direction.y * world.stats.speed * 0.1;
    }
    assert(world.position.length() > 150);
});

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

test('开场无目标后追踪远处敌人，短绕行路点不会造成周期性停步', () => {
    for (const speed of [100, 200, 400]) {
        /** 开场无敌人的完整托管环境 */
        const world = createWorld();
        world.stats.speed = speed;
        world.controller.setEnabled(true);
        assert.equal(world.controller.getDirection(0.101, world.stats).length(), 0);
        world.enemies.push(enemy(1, 3000));
        /** 模拟长墙绕行中连续发布的四十八像素路点 */
        const navigation = world.controller._navigation;
        navigation.update = function () {
            if (!this.active || Vec3.distance(world.position, this.waypoint) <= 16) {
                this.waypoint.set(world.position.x + 48, 0, 0);
            }
            this.active = true;
        };
        for (let frame = 0; frame < 180; frame++) {
            /** 按六十帧推进真实决策间隔与玩家位移 */
            const direction = world.controller.getDirection(1 / 60, world.stats);
            if (world.controller._target === null) continue;
            assert(direction.x > 0.9, `速度 ${speed} 在第 ${frame} 帧不应停步或偏离直线路点`);
            world.position.x += direction.x * speed / 60;
            world.position.y += direction.y * speed / 60;
        }
        assert(world.position.x > speed * 2);
    }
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

/** 从正式预制体读取节点关系，保留同名子节点所属的开关状态。 */
function prefabViews(relative, names) {
    /** 界面序列化对象 */
    const objects = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../assets/res', relative), 'utf8'));
    for (const node of objects.filter(item => item.__type__ === 'cc.Node')) {
        node.active = node._active;
        node.getChildByName = name => node._children.map(ref => objects[ref.__id__]).find(child => child._name === name);
        node.getComponent = type => node._components.map(ref => objects[ref.__id__]).find(component => component.__type__ === type);
    }
    return Object.fromEntries(names.map(name => [name, objects.find(item => item.__type__ === 'cc.Node' && item._name === name)]));
}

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
    /** 按钮文字颜色 */
    class Color {
        constructor(r, g, b) { this.rgb = [r, g, b]; }
    }
    /** 按钮实际执行方法与两套独立图标 */
    const Battle = extractClass('assets/script/game/battle/ui/battleCommon/battleCommon.ts',
        ['toggleAutoAttack', 'toggleAutoSkill', 'refreshAutoAttackIcon'], { app, Label: 'cc.Label', Color, AppEventType: { MSG_UPDATE_CAST_MODE: 'cast' } }, true);
    /** 静态底板、图标和高亮层均由预制体提供 */
    const views = prefabViews('battle/battleCommon/prefab/window/battleCommonWindow.prefab', ['autoAttack', 'autoSkill']);
    const battle = Object.assign(new Battle(), { views });
    /** 校验原先异步加载的图标均已绑定至正确的切图 */
    function checkFrame(node, name) {
        /** 美术资源导入后的精灵标识 */
        const meta = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../assets/res/battle/battleCommon/img/hud', name + '.png.meta'), 'utf8'));
        assert.equal(node.getComponent('cc.Sprite')._spriteFrame.__uuid__, meta.subMetas.f9941.uuid);
    }
    for (const [button, icon] of [[views.autoAttack, 'speed'], [views.autoSkill, 'battle']]) {
        /** 默认底板与高亮底板共用一个功能图标 */
        const image = button.getChildByName('img');
        checkFrame(image, 'tile');
        checkFrame(image.getChildByName('icon'), icon);
        checkFrame(image.getChildByName('enabled'), 'tile_on');
        checkFrame(image.getChildByName('enabled').getChildByName('led'), 'status');
    }
    /** 每次切换都同时核对两组按钮 */
    function checkButtons(move, skill) {
        for (const [button, on] of [[views.autoAttack, move], [views.autoSkill, skill]]) {
            /** 指示灯属于高亮图层，随父节点一起显示和隐藏 */
            const image = button.getChildByName('img');
            const enabled = image.getChildByName('enabled');
            assert.equal(enabled.active, on);
            assert.equal(enabled.getChildByName('led').active, true);
            assert.deepEqual(image.getChildByName('txt').getComponent('cc.Label').color.rgb,
                on ? [255, 218, 72] : [255, 249, 230]);
        }
    }
    panel.syncManualSkillCastMode();
    battle.refreshAutoAttackIcon();
    assert.equal(world.controller.enabled, false);
    assert.deepEqual([...states.values()], [true, true]);
    checkButtons(false, true);
    /** 自动技能使用现有模式通知同步技能栏与图标 */
    let savedMode = true;
    Object.defineProperty(app.userModel, 'isCastModeAuto', {
        get() { return savedMode; },
        set(value) { savedMode = value; panel.onCastModeChanged(); battle.refreshAutoAttackIcon(); },
    });
    battle.toggleAutoAttack();
    assert.deepEqual([...states.values()], [true, true]);
    checkButtons(true, true);
    battle.toggleAutoSkill();
    assert.deepEqual([...states.values()], [false, false]);
    assert.equal(world.controller.enabled, true);
    checkButtons(true, false);
    battle.toggleAutoAttack();
    assert.equal(world.controller.enabled, false);
    assert.equal(app.userModel.isCastModeAuto, false);
    assert.deepEqual([...states.values()], [false, false]);
    checkButtons(false, false);
    battle.toggleAutoSkill();
    assert.equal(world.controller.enabled, false);
    checkButtons(false, true);
    assert.deepEqual([...states.values()], [true, true]);
    world.controller.setJoystickTouchActive(true);
    world.controller.reset();
    assert.equal(app.userModel.isCastModeAuto, true);
    // 刷新技能栏也只读取自动技能开关，教程仍保留手动施法教学。
    panel.syncManualSkillCastMode();
    assert.deepEqual([...states.values()], [true, true]);
    // 首关只通知主动技能栏，不改旧模式偏好。
    app.combatData.useCityRifle = true;
    app.combatData.cityAutoSupport = false;
    app.notification = { emit() { panel.onCastModeChanged(); battle.refreshAutoAttackIcon(); } };
    world.controller.setEnabled(true);
    for (const [move, support] of [[true, false], [true, true], [false, true], [false, false]]) {
        if (world.controller.enabled !== move) battle.toggleAutoAttack();
        if (app.combatData.cityAutoSupport !== support) battle.toggleAutoSkill();
        panel.syncManualSkillCastMode();
        battle.refreshAutoAttackIcon();
        checkButtons(move, support);
        assert.deepEqual([...states.values()], [support, support]);
        assert.equal(app.userModel.isCastModeAuto, true);
    }
    app.combatData.useCityRifle = false;
    app.combatData.mapId = 0;
    panel.syncManualSkillCastMode();
    assert.deepEqual([...states.values()], [false, false]);
});

test('设置页不重复提供自动技能开关，其他设置仍正常绑定', () => {
    /** 当前应用与正式设置初始化入口 */
    const world = createWorld();
    const app = world.app;
    const Setting = extractClass('assets/script/game/window/settingWindow.ts', ['initSetting', 'setButtonState', 'layoutControl'], { app }, true);
    /** 已绑定的按钮及固定设置容器 */
    const bound = new Map();
    const switches = ['musicBtn', 'soundBtn', 'joystickBtn', 'vibrationBtn'];
    const views = prefabViews('lobby/ui/settingWindow/prefab/window/settingWindow.prefab', [...switches, 'layoutBtn', 'castModeBtn']);
    const setting = Object.assign(new Setting(), { views, bindClickEvent(button, callback) {
        assert.ok(button);
        assert.equal(bound.has(button), false);
        bound.set(button, callback);
    } });
    app.userModel.isSkillLayoutOpen = true;
    setting.initSetting();
    assert.equal(views.castModeBtn.active, false);
    assert.equal(bound.size, 6);
    for (const name of switches) assert.ok(bound.has(views[name].getChildByName('btn')));
    /** 左右两种布局均只能点选另一侧 */
    const layout = views.layoutBtn.getChildByName('btn');
    const right = layout.getChildByName('open');
    const left = layout.getChildByName('close');
    assert.equal(right.active, true);
    assert.equal(bound.has(right.getChildByName('rightLabel')), false);
    bound.get(right.getChildByName('txt')).call(setting);
    assert.equal(app.userModel.isSkillLayoutOpen, false);
    assert.equal(right.active, false);
    assert.equal(left.active, true);
    assert.equal(bound.has(left.getChildByName('txt')), false);
    bound.get(left.getChildByName('rightLabel')).call(setting);
    assert.equal(app.userModel.isSkillLayoutOpen, true);
    assert.equal(right.active, true);
    assert.equal(left.active, false);
});

test('当前目标死亡后先收完该批掉落，期间不重新索敌或转向其他经验', () => {
    /** 已锁定目标与下一只反方向敌人 */
    const target = enemy(1, 500);
    const next = enemy(2, -600);
    const world = createWorld([target, next]);
    world.controller.setEnabled(true);
    assert(world.controller.getDirection(0.1, world.stats).x > 0.9);
    assert.equal(world.controller.beginTargetLoot(next.stats), null);
    /** 死亡回调同步创建批次，掉落落地前也保留真实落点 */
    const collection = world.controller.beginTargetLoot(target.stats);
    const first = { position: new Vec3(500, 0), isCollected: false, rewardId: 1 };
    const second = { position: new Vec3(550, 0), isCollected: false, rewardId: 2 };
    collection.entries.push(first, second);
    world.enemies.shift();
    world.app.combatData.dropRegistrySystem.findNearestExperience = () => { throw new Error('收取目标掉落时不应转向其他经验'); };
    /** 收取期间不允许提前查询下一只敌人 */
    const originalSearch = world.app.combatData.unitRegistrySystem.findNearestEnemyNodeByPosition;
    world.app.combatData.unitRegistrySystem.findNearestEnemyNodeByPosition = () => { throw new Error('收取未结束，不应重新索敌'); };
    assert(world.controller.getDirection(0.101, world.stats).x > 0.9);
    first.isCollected = true;
    assert(world.controller.getDirection(0.101, world.stats).x > 0.9);
    world.controller.setJoystickTouchActive(true);
    world.controller.setJoystickTouchActive(false);
    assert(world.controller.getDirection(0.101, world.stats).x > 0.9);
    second.isCollected = true;
    world.app.combatData.unitRegistrySystem.findNearestEnemyNodeByPosition = originalSearch;
    world.app.combatData.dropRegistrySystem.findNearestExperience = () => null;
    assert(world.controller.getDirection(0.101, world.stats).x < -0.9);
});

test('目标零掉落立即继续索敌，关闭托管丢弃旧收取批次且旧回调不影响新目标', () => {
    /** 当前目标与后续敌人 */
    const target = enemy(1, 500);
    const next = enemy(2, -600);
    const world = createWorld([target, next]);
    world.controller.setEnabled(true);
    world.controller.getDirection(0.1, world.stats);
    assert.equal(world.controller.beginTargetLoot(target.stats).entries.length, 0);
    world.enemies.shift();
    assert(world.controller.getDirection(0.101, world.stats).x < -0.9);
    /** 模拟旧节点回收后迟到的拾取回调 */
    const oldCollection = world.controller.beginTargetLoot(next.stats);
    oldCollection.entries.push({ position: new Vec3(-600, 0), isCollected: false, rewardId: 1 });
    world.controller.setEnabled(false);
    world.enemies.splice(0, 1, enemy(3, 500));
    world.controller.setEnabled(true);
    assert(world.controller.getDirection(0.101, world.stats).x > 0.9);
    oldCollection.entries[0].isCollected = true;
    assert(world.controller.getDirection(0.101, world.stats).x > 0.9);
});

test('收取目标掉落时仍优先规避即将命中的技能', () => {
    /** 当前目标在右，危险区覆盖追击路线 */
    const target = enemy(1, 500);
    const world = createWorld([target]);
    world.controller.setEnabled(true);
    world.controller.getDirection(0.1, world.stats);
    world.controller.beginTargetLoot(target.stats).entries.push({ position: new Vec3(500, 0), isCollected: false, rewardId: 1 });
    world.enemies.length = 0;
    world.controller.sources.add({ collectAutoPlayDangers(zones) { zones.circle(50, 0, 100, 0.2); } });
    assert(world.controller.getDirection(0.101, world.stats).x < -0.9);
});

test('目标掉落账本按正常拾取半径收取排队奖励，经验飞抵前保持未完成且不重复领取', () => {
    /** 发奖与经验飞行的引擎边界 */
    const applied = [];
    const arrivals = [];
    const app = { gameRulesConfig: { itemPickupRadius: 75 }, itemRuntimeData: {
        getItemRuntime: id => ({ itemId: id, itemType: id === 502 ? 'exp' : 'gold', key: 'gold' }),
    }, combatData: { mapId: 1, heroData: { node: {} }, battleItemSystem: { applyItemRuntime: item => applied.push(item.itemId) } },
    audioMgr: { playPickUpClip() {} }, taskSystem: { recordTaskProgressByAdd() {} }, notification: { emit() {} } };
    /** 正式账本、范围检查及完成入口 */
    const Registry = extractClass('assets/script/game/battle/systems/dropRegistrySystem.ts',
        ['trackTargetLoot', 'trackLogicalReward', 'claimLogicalReward', 'tryPickupTargetLoot', 'collectLogicalRewards', 'isExpDrop', 'rewardKey', 'finishDropPickup'],
        { app, Vec3, AppEventType: { HERO_PICKUP_ITEM_EVENT: 'pickup' } }, true);
    const registry = Object.assign(new Registry(), { _logicalRewards: new Map(), _nextLogicalRewardId: 1,
        _hudPickupRewardIds: new Set(), _dropMap: new Map(), _pendingSpawnDrops: new Set(), _activePickupCount: 1, tryFinishPickupAllDrops() {},
        startExpHudPickup(reward, position, ids) {
            for (const id of ids) this._hudPickupRewardIds.add(id);
            arrivals.push(() => { for (const id of ids) { this.claimLogicalReward(id); this._hudPickupRewardIds.delete(id); } });
        } });
    /** 所有表现尚未出池，账本已经同步登记 */
    const collection = { entries: [] };
    const coin = registry.trackTargetLoot(collection, new Vec3(100, 0));
    const exp = registry.trackTargetLoot(collection, new Vec3(150, 0));
    registry.trackLogicalReward({ itemId: 501, count: 1, experienceMultiplier: 1, source: 'monster', targetLoot: coin }, coin.position);
    registry.trackLogicalReward({ itemId: 502, count: 1, experienceMultiplier: 1, source: 'monster', targetLoot: exp }, exp.position);
    const unrelated = registry.trackLogicalReward({ itemId: 501, count: 1, experienceMultiplier: 1, source: 'monster' }, new Vec3());
    registry.tryPickupTargetLoot(coin, new Vec3(), 250);
    assert.equal(coin.isCollected, false);
    /** 已出池但未落地时先结束原出生流程，不重复从账本直接发奖 */
    let landed = 0;
    const pendingDrop = { logicalRewardId: coin.rewardId, finishPendingSpawn() { landed++; } };
    registry._pendingSpawnDrops.add(pendingDrop);
    registry.tryPickupTargetLoot(coin, new Vec3(30, 0), 250);
    assert.equal(landed, 1);
    assert.equal(coin.isCollected, false);
    assert.deepEqual(applied, []);
    registry._pendingSpawnDrops.delete(pendingDrop);
    registry.tryPickupTargetLoot(coin, new Vec3(30, 0), 250);
    registry.tryPickupTargetLoot(coin, new Vec3(30, 0), 250);
    assert.equal(coin.isCollected, true);
    assert.deepEqual(applied, [501]);
    assert.equal(registry._logicalRewards.has(unrelated), true);
    registry.tryPickupTargetLoot(exp, new Vec3(), 250);
    registry.tryPickupTargetLoot(exp, new Vec3(), 250);
    assert.equal(arrivals.length, 1);
    assert.equal(exp.isCollected, false);
    arrivals[0]();
    assert.equal(exp.isCollected, true);
    /** 装备和已有地面节点等待原拾取动画完成 */
    const equipment = registry.trackTargetLoot(collection, new Vec3());
    registry.finishDropPickup({ itemId: 601, isBossDrop: false, targetLoot: equipment });
    assert.equal(equipment.isCollected, true);
});

test('正式死亡掉落在对象池异步生成之前绑定同一目标批次与真实散落点', () => {
    /** 当前敌人及其真实死亡掉落方法 */
    const target = enemy(1, 500);
    const world = createWorld([target, enemy(2, -600)]);
    const app = world.app;
    const Stats = extractClass('assets/script/game/entity/unit/unitStats.ts', ['spawnDeathDrops'],
        { app, getDropItemPoolKey: () => 'dropItem' }, true);
    const stats = Object.assign(new Stats(), { size: 10, isDead: false, node: target.node,
        unitController: { campId: 2, unitType: 'enemy', unitData: { dropPoolId: 1 } },
        _dropSpawnWorldPosition: new Vec3(), _deathExperienceDropMultiplier: 1,
        buildDropResultList: () => [{ itemId: 501, count: 1 }, { itemId: 502, count: 3 }],
        readExperienceDropMultiplier: () => 1, isBossUnit: () => false, resolveDeathDropItemId: id => id,
        buildScatterWorldPosition: position => new Vec3(position.x + 50, position.y, 0),
    });
    target.stats = stats;
    /** 正式入队登记与引擎生成边界 */
    const Registry = extractClass('assets/script/game/battle/systems/dropRegistrySystem.ts', ['trackTargetLoot', 'trackLogicalReward'], {}, true);
    const registry = Object.assign(new Registry(), { _logicalRewards: new Map(), _nextLogicalRewardId: 1,
        findNearestExperience: () => null, tryPickupTargetLoot() {} });
    app.combatData.dropRegistrySystem = registry;
    app.combatData.worldRoot = { entityRoot: {} };
    app.itemRuntimeData = { getItemRuntime: id => ({ itemId: id, itemType: id === 502 ? 'exp' : 'gold' }) };
    /** 尚未生成任何实体时已经提供完整收取记录 */
    const spawned = [];
    app.objectPoolManager = { spawnAndInit(key, data) { spawned.push(data); return Promise.resolve({}); } };
    world.controller.setEnabled(true);
    world.controller.getDirection(0.1, world.stats);
    assert.equal(stats.spawnDeathDrops(), 2);
    assert.equal(spawned.length, 2);
    for (const data of spawned) {
        assert.equal(data.targetLoot.position.x, 550);
        assert.equal(data.targetLoot.rewardId, data.logicalRewardId);
        assert.equal(registry._logicalRewards.get(data.logicalRewardId).targetLoot, data.targetLoot);
    }
    world.enemies.shift();
    assert(world.controller.getDirection(0.101, world.stats).x > 0.9);
    for (const data of spawned) data.targetLoot.isCollected = true;
    assert(world.controller.getDirection(0.101, world.stats).x < -0.9);
});

test('装备异步生成失败显式抛错并撤销未生成的收取等待', async () => {
    /** 装备对象池失败边界及正式目标记录创建入口 */
    const Registry = extractClass('assets/script/game/battle/systems/dropRegistrySystem.ts', ['trackTargetLoot'], {}, true);
    const app = { combatData: { worldRoot: { entityRoot: {} }, dropRegistrySystem: new Registry() },
        objectPoolManager: { spawnAndInit: async () => { throw new Error('装备生成失败'); } } };
    const System = extractClass('assets/script/game/battle/systems/treasureBoxSystem.ts', ['spawnRewardDrop'],
        { app, Vec3, TREASURE_EQUIPMENT_DROP_POOL_KEY: 'equipment' }, true);
    const system = Object.assign(new System(), { _equipmentSpriteMap: new Map([[601, 'icon']]) });
    const collection = { entries: [] };
    await assert.rejects(system.spawnRewardDrop({ kind: 'equipment', equipmentId: 601 }, new Vec3(), 'monster', collection), /装备生成失败/);
    assert.equal(collection.entries.length, 0);
});

test('附近精英优先于更近的普通怪和经验，过近时后退保持安全距离', () => {
    /** 更近普通怪在左，接近的精英在右 */
    const normal = enemy(1, -100);
    const elite = enemy(2, 260);
    elite.controller.unitType = 'elites';
    const world = createWorld([normal, elite]);
    world.controller.setEnabled(true);
    world.app.combatData.dropRegistrySystem.findNearestExperience = () => { throw new Error('精英优先锁定时不应转向经验'); };
    assert(world.controller.getDirection(0.101, world.stats).x > 0.9);
    assert.equal(world.controller.beginTargetLoot(normal.stats), null);
    elite.worldPosition.x = 100;
    world.controller.suspend();
    assert(world.controller.getDirection(0.101, world.stats).x < -0.9);
    assert.notEqual(world.controller.beginTargetLoot(elite.stats), null);
});

test('精英或首领优先目标保持稳定，离开解除范围后才切换到另一只', () => {
    /** 先锁定右侧精英，随后更近的首领从左侧接近 */
    const elite = enemy(1, 260);
    elite.controller.unitType = 'elites';
    const world = createWorld([elite]);
    world.controller.setEnabled(true);
    world.controller.getDirection(0.101, world.stats);
    const boss = enemy(2, -200);
    boss.controller.unitType = 'boss';
    world.enemies.push(boss);
    world.controller.getDirection(0.101, world.stats);
    assert.equal(world.controller.beginTargetLoot(boss.stats), null);
    // 超过接管范围仍在解除范围内，保持原目标避免边界反复切换。
    elite.worldPosition.x = 350;
    world.controller.getDirection(0.101, world.stats);
    assert.equal(world.controller.beginTargetLoot(boss.stats), null);
    elite.worldPosition.x = 500;
    world.controller.getDirection(0.101, world.stats);
    assert.equal(world.controller.beginTargetLoot(elite.stats), null);
    assert.notEqual(world.controller.beginTargetLoot(boss.stats), null);
});

test('精英接近时暂停追逐掉落，离开后继续原批次，精英死亡奖励也不覆盖旧掉落', () => {
    /** 正在收取左侧普通怪的掉落 */
    const normal = enemy(1, -500);
    const world = createWorld([normal]);
    world.controller.setEnabled(true);
    world.controller.getDirection(0.101, world.stats);
    const collection = world.controller.beginTargetLoot(normal.stats);
    const oldEntry = { position: new Vec3(-550, 0), isCollected: false, rewardId: 1 };
    collection.entries.push(oldEntry);
    world.enemies.length = 0;
    assert(world.controller.getDirection(0.101, world.stats).x < -0.9);
    /** 精英靠近收取路线时优先向反方向拉开间隔 */
    const elite = enemy(2, -100);
    elite.controller.unitType = 'elites';
    world.enemies.push(elite);
    assert(world.controller.getDirection(0.101, world.stats).x > 0.9);
    assert.equal(oldEntry.isCollected, false);
    elite.worldPosition.x = -1000;
    assert(world.controller.getDirection(0.101, world.stats).x < -0.9);
    elite.worldPosition.x = -100;
    world.controller.getDirection(0.101, world.stats);
    /** 同一收取批次继续追加优先目标的新掉落 */
    const eliteLoot = world.controller.beginTargetLoot(elite.stats);
    assert.equal(eliteLoot, collection);
    eliteLoot.entries.push({ position: new Vec3(-100, 0), isCollected: false, rewardId: 2 });
    assert.equal(collection.entries[0], oldEntry);
    assert.equal(collection.entries.length, 2);
});

test('远处精英不抢占普通怪目标，优先目标死亡回收后不沿用旧出生身份', () => {
    /** 远处首领仍未进入接管范围 */
    const normal = enemy(1, 500);
    const boss = enemy(2, -700);
    boss.controller.unitType = 'boss';
    const world = createWorld([normal, boss]);
    world.controller.setEnabled(true);
    assert(world.controller.getDirection(0.101, world.stats).x > 0.9);
    assert.equal(world.controller.beginTargetLoot(boss.stats), null);
    boss.worldPosition.x = -100;
    assert(world.controller.getDirection(0.101, world.stats).x > 0.9);
    world.enemies.pop();
    const reused = enemy(3, -500);
    reused.node = boss.node;
    reused.node.worldPosition = reused.worldPosition;
    world.enemies.push(reused);
    world.controller.getDirection(0.101, world.stats);
    assert.equal(world.controller.beginTargetLoot(boss.stats), null);
});

test('真实危险技能规避高于精英距离控制，优先目标也支持无坐标缓存', () => {
    /** 精英位于右侧，技能危险区在左侧，逃生需要短暂偏离安全间距 */
    const elite = enemy(1, 100);
    elite.controller.unitType = 'elites';
    elite.worldPosition = null;
    elite.useWorldPositionCache = false;
    const world = createWorld([elite]);
    world.controller.setEnabled(true);
    world.controller.sources.add({ collectAutoPlayDangers(zones) { zones.circle(-50, 0, 100, 0.2); } });
    assert(world.controller.getDirection(0.101, world.stats).x > 0.9);
    assert.notEqual(world.controller.beginTargetLoot(elite.stats), null);
});

test('左右上三面受围时选择下方出口，敌群轻微变化不会来回横跳', () => {
    /** 三面敌人阻挡目标，后方保留可通行出口 */
    const left = enemy(1, -55, 0);
    const right = enemy(2, 55, 0);
    const upper = enemy(3, 0, 55);
    const world = createWorld([left, right, upper]);
    world.app.combatData.dropRegistrySystem.findNearestExperience = () => ({ worldPosition: new Vec3(0, 150) });
    world.controller.setEnabled(true);
    /** 连续推进真实位置，检查首次撤退与后续方向持续性 */
    let previous = new Vec3();
    for (let tick = 0; tick < 6; tick++) {
        left.worldPosition.y = tick % 2 === 0 ? 1 : -1;
        right.worldPosition.y = -left.worldPosition.y;
        const direction = world.controller.getDirection(0.101, world.stats);
        assert(direction.y < -0.7, '三面包围应向后方开口突围');
        if (tick > 0) assert(direction.x * previous.x + direction.y * previous.y > 0.5, '轻微变化不应反复掉头');
        previous.set(direction);
        world.position.x += direction.x * world.stats.speed * 0.101;
        world.position.y += direction.y * world.stats.speed * 0.101;
    }
    assert(world.position.y < -45);
});

test('短时间反复反向或持续受压停留会触发脱困，正常远处站立不触发', () => {
    /** 正式状态检测器与一侧近身压力 */
    const Escape = createWorld().load('autoPlayEscape').AutoPlayEscape;
    const escape = new Escape();
    const origin = new Vec3();
    const velocity = new Vec3();
    const proposed = [new Vec3(1, 0), new Vec3(-1, 0), new Vec3(1, 0)];
    for (let index = 0; index < proposed.length; index++) {
        escape.begin(origin, 100, 10, 0.1);
        escape.addEnemy(new Vec3(65, 0), 10, velocity);
        assert.equal(escape.shouldEscape(proposed[index].x, proposed[index].y), index === 2);
        escape.recordDirection(proposed[index]);
    }
    escape.reset();
    for (let tick = 0; tick < 8; tick++) {
        escape.begin(origin, 100, 10, 0.1);
        assert.equal(escape.shouldEscape(0, 0), false);
        escape.recordDirection(origin);
    }
    for (let tick = 0; tick < 4; tick++) {
        escape.begin(origin, 100, 10, 0.1);
        escape.addEnemy(new Vec3(65, 0), 10, velocity);
        assert.equal(escape.shouldEscape(0, 0), tick === 3);
        escape.recordDirection(origin);
    }
});

test('实际位移不足可识别顶墙，保持正常前进时不会误判为受困', () => {
    /** 同一方向持续输出，分别模拟未移动与真实前进 */
    const Escape = createWorld().load('autoPlayEscape').AutoPlayEscape;
    for (const moving of [false, true]) {
        const escape = new Escape();
        const position = new Vec3();
        const direction = new Vec3(-1, 0);
        let triggered = false;
        for (let tick = 0; tick < 7; tick++) {
            escape.begin(position, 100, 10, 0.101);
            escape.addEnemy(new Vec3(position.x + 65, 0), 10, new Vec3());
            triggered = escape.shouldEscape(-1, 0) || triggered;
            escape.recordDirection(direction);
            if (moving) position.x -= 10.1;
        }
        assert.equal(triggered, !moving);
    }
});

test('突围预测避开正在闭合的缺口，并可被新危险技能打断承诺方向', () => {
    /** 移动敌人会在前方拦截，当前距离并不能代表路线安全 */
    const world = createWorld();
    const escape = new (world.load('autoPlayEscape').AutoPlayEscape)();
    const zones = new (world.load('battleDangerZones').BattleDangerZones)();
    const collision = world.app.combatData.playerCollisionSystem;
    const options = [new Vec3(1, 0), new Vec3(0, -1), new Vec3(-1, 0), new Vec3(0, 1)];
    escape.begin(new Vec3(), 100, 10, 0.1);
    escape.addEnemy(new Vec3(100, 0), 10, new Vec3(-100, 0));
    escape.choose(options, collision, zones);
    assert(escape.direction.x < 0 || escape.direction.y !== 0, '不应冲向即将闭合的前方缺口');
    /** 固定三面包围，先选后方出口 */
    escape.reset();
    escape.begin(new Vec3(), 100, 10, 0.1);
    for (const point of [new Vec3(-55, 0), new Vec3(55, 0), new Vec3(0, 55)]) escape.addEnemy(point, 10, new Vec3());
    assert.equal(escape.shouldEscape(0, 0), true);
    escape.choose(options, collision, zones);
    assert.equal(escape.direction.y, -1);
    zones.circle(0, -80, 60, 0.2);
    escape.choose(options, collision, zones);
    assert.notEqual(escape.direction.y, -1, '新危险出现后不能机械保持原突围方向');
});

test('脱困路径不能穿墙，开阔环境不执行额外突围路径预测', () => {
    /** 下方有静态障碍，右侧仍可通行 */
    const world = createWorld();
    const escape = new (world.load('autoPlayEscape').AutoPlayEscape)();
    const zones = new (world.load('battleDangerZones').BattleDangerZones)();
    const collision = {
        isDirectPathClear(start, end) { return end.y >= -5; },
        resolveWorldMovement(start, end, radius, out) { out.set(end.x, Math.max(-5, end.y), 0); },
    };
    escape.begin(new Vec3(), 100, 10, 0.1);
    escape.choose([new Vec3(0, -1), new Vec3(1, 0)], collision, zones);
    assert.equal(escape.direction.x, 1);
    /** 无敌人时只执行原有十六方向的普通预测 */
    let queries = 0;
    world.app.combatData.playerCollisionSystem.isDirectPathClear = () => { queries++; return true; };
    world.controller.getDirection(0.101, world.stats);
    assert.equal(queries, 16);
});

test('突围保留原目标掉落批次，脱离敌群后继续收取，手动接管清理旧方向', () => {
    /** 先绑定一个目标的死亡掉落，再生成三面包围 */
    const target = enemy(1, 0, 500);
    const world = createWorld([target]);
    world.controller.setEnabled(true);
    world.controller.getDirection(0.101, world.stats);
    const batch = world.controller.beginTargetLoot(target.stats);
    const entry = { position: new Vec3(0, 150), rewardId: 1, isCollected: false };
    batch.entries.push(entry);
    world.enemies.splice(0, 1, enemy(2, -55), enemy(3, 55), enemy(4, 0, 55));
    assert(world.controller.getDirection(0.101, world.stats).y < -0.7);
    world.enemies.length = 0;
    for (let tick = 0; tick < 4; tick++) {
        const direction = world.controller.getDirection(0.101, world.stats);
        world.position.y += direction.y * 10.1;
    }
    assert(world.controller.getDirection(0.101, world.stats).y > 0.7);
    assert.equal(entry.isCollected, false);
    world.controller.setJoystickTouchActive(true);
    world.controller.setJoystickTouchActive(false);
    entry.isCollected = true;
    assert.equal(world.controller.getDirection(0.101, world.stats).length(), 0);
});

test('普通避让中左右评分只差少量收益时保持方向，避免每轮反向', () => {
    /** 水平通道前方有敌人，左右出口几乎对称 */
    const front = enemy(1, -0.2, 18);
    const world = createWorld([front]);
    world.app.combatData.dropRegistrySystem.findNearestExperience = () => ({ worldPosition: new Vec3(0, 100) });
    world.app.combatData.playerCollisionSystem = {
        isDirectPathClear(start, end) { return end.y === 0; },
        resolveWorldMovement(start, end, radius, out) { out.set(end.x, 0, 0); },
    };
    world.controller.setEnabled(true);
    assert(world.controller.getDirection(0.101, world.stats).x > 0.9);
    front.worldPosition.x = 0.2;
    assert(world.controller.getDirection(0.101, world.stats).x > 0.9, '微小评分反转不应立即反向');
});

test('六十帧调用时按真实累计时间识别受阻，不将决策间隔误当成单帧时间', () => {
    /** 角色输出移动但实际未推进，模拟贴墙或受推挤 */
    const world = createWorld([enemy(1, 65)]);
    world.controller.setEnabled(true);
    /** 脱困预测比普通十六方向多出的通路查询可作为执行边界 */
    let queries = 0;
    let firstEscapeTime = 0;
    world.app.combatData.playerCollisionSystem.isDirectPathClear = () => { queries++; return true; };
    for (let frame = 0; frame < 54; frame++) {
        queries = 0;
        world.controller.getDirection(1 / 60, world.stats);
        if (queries > 30 && firstEscapeTime === 0) firstEscapeTime = (frame + 1) / 60;
    }
    assert(firstEscapeTime >= 0.5 && firstEscapeTime <= 0.85, '约半秒的真实停滞应触发脱困');
});
