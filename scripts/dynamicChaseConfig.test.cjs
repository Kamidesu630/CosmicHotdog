'use strict';
/** 测试入口、断言及项目正式纯模块。 */
const test = require('node:test'), assert = require('node:assert/strict');
const { load, extractClass, readConfig } = require('./phase0TestHelpers.cjs');
const { GameRulesConfig } = load('assets/script/game/battle/config/gameRulesConfig.ts');
const { resolveWolfSpeed } = load('assets/script/game/battle/systems/spawn/monsterEcology.ts');

test('狼与飞龙保留原追速，自爆怪按玩家九成移速计算并沿用上限', async () => {
    /** 可变规则表与真实规则缓存。 */
    const table = readConfig('gameRules');
    const rules = new GameRulesConfig({ getTable: () => table });
    await rules.ensureInitialized();
    const app = { gameRulesConfig: rules, combatData: { heroData: { stats: { speed: 200, baseSpeed: 150 } },
        enemySpawnSystems: { getSpawnScaling: () => ({ health: 1, attack: 1, armor: 1, speed: 1, experience: 1 }) } } };
    const Controller = extractClass('assets/script/game/entity/unit/unitController.ts', ['buildSpawnData'], { app, resolveWolfSpeed });
    const controller = new Controller();
    /** 提取真实方法的测试类不执行组件字段初始化，显式补入自爆怪私有参数。 */
    controller._selfDestructPlayerSpeedMultiplier = 0.9;
    /** 普通狼与飞龙共用追速算法，月升狼沿用独立倍率。 */
    const wolf = { unitType: 'enemy', runtimeCampId: 2, behaviorType: 'wolf', speed: 165 };
    const dragon = { unitType: 'enemy', runtimeCampId: 2, flying: true, speed: 175 };
    const moonrise = { ...wolf, isMoonriseWolf: true };
    /** 自爆怪正式出生编号，保留原配置值用于验证出生后被动态追速替换。 */
    const selfDestruct = { ...readConfig('unitData')[152], runtimeCampId: 2, battleEnemyId: 152 };
    const oldWolf = controller.buildSpawnData(wolf);
    const oldSelfDestruct = controller.buildSpawnData(selfDestruct);
    assert.equal(oldWolf.speed, 150);
    assert.equal(controller.buildSpawnData(dragon).speed, 150);
    assert.equal(oldSelfDestruct.speed, 180);
    assert.equal(controller.buildSpawnData(moonrise).speed, 170);
    // 普通狼和飞龙均不保留配置基础下限，常规两倍上限仍生效。
    app.combatData.heroData.stats.speed = 150;
    assert.equal(controller.buildSpawnData(wolf).speed, 112.5);
    assert.equal(controller.buildSpawnData(dragon).speed, 112.5);
    assert.equal(controller.buildSpawnData(selfDestruct).speed, 135);
    assert.equal(controller.buildSpawnData(moonrise).speed, 127.5);
    app.combatData.heroData.stats.speed = 500;
    assert.equal(controller.buildSpawnData(wolf).speed, 300);
    assert.equal(controller.buildSpawnData(dragon).speed, 300);
    assert.equal(controller.buildSpawnData(selfDestruct).speed, 300);
    assert.equal(controller.buildSpawnData(moonrise).speed, 425);
    app.combatData.heroData.stats.speed = 200;
    Object.assign(table[1], { wolfPlayerSpeedMultiplier: 1.4, dragonPlayerSpeedMultiplier: 1.6,
        moonriseWolfPlayerSpeedMultiplier: 1.7, chasePlayerBaseSpeedLimitMultiplier: 3 });
    await rules.reload();
    assert.equal(controller.buildSpawnData(wolf).speed, 280);
    assert.equal(controller.buildSpawnData(dragon).speed, 280);
    assert.equal(controller.buildSpawnData(selfDestruct).speed, 180);
    assert.equal(controller.buildSpawnData(moonrise).speed, 340);
    app.combatData.heroData.stats.speed = 500;
    assert.equal(controller.buildSpawnData(wolf).speed, 450);
    assert.equal(controller.buildSpawnData(dragon).speed, 450);
    assert.equal(controller.buildSpawnData(moonrise).speed, 850);
    assert.equal(oldWolf.speed, 150);
    assert.equal(oldSelfDestruct.speed, 180);
    assert.equal(selfDestruct.speed, 95);
    assert.equal(wolf.speed, 165);
});

test('动态移动倍率缺失或非法明确报错，不回退到固定倍率', async () => {
    for (const field of ['wolfPlayerSpeedMultiplier', 'dragonPlayerSpeedMultiplier',
        'moonriseWolfPlayerSpeedMultiplier', 'chasePlayerBaseSpeedLimitMultiplier']) {
        for (const value of [undefined, null, 0, -1, NaN, Infinity, '1.25']) {
            /** 每个非法输入使用独立启动实例，避免旧缓存掩盖错误。 */
            const table = readConfig('gameRules');
            table[1][field] = value;
            const rules = new GameRulesConfig({ getTable: () => table });
            await assert.rejects(rules.ensureInitialized(), new RegExp(`移动倍率非法: field=${field}`));
        }
    }
});
