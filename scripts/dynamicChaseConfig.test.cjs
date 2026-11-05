'use strict';
/** 测试入口、断言及项目正式纯模块。 */
const test = require('node:test'), assert = require('node:assert/strict');
const { load, extractClass, readConfig } = require('./phase0TestHelpers.cjs');
const { GameRulesConfig } = load('assets/script/game/battle/config/gameRulesConfig.ts');
const { resolveWolfSpeed } = load('assets/script/game/battle/systems/spawn/monsterEcology.ts');

test('四个移动倍率由配置初始化，改表后重新读取会改变新生狼、飞龙和月升狼速度', async () => {
    /** 可变规则表与真实规则缓存。 */
    const table = readConfig('gameRules');
    const rules = new GameRulesConfig({ getTable: () => table });
    await rules.ensureInitialized();
    const app = { gameRulesConfig: rules, combatData: { heroData: { stats: { speed: 200, baseSpeed: 150 } } } };
    const Controller = extractClass('assets/script/game/entity/unit/unitController.ts', ['buildSpawnData'], { app, resolveWolfSpeed });
    const controller = new Controller();
    /** 三种实际出生请求，保留各自基础下限。 */
    const wolf = { unitType: 'enemy', runtimeCampId: 2, behaviorType: 'wolf', speed: 165 };
    const dragon = { unitType: 'enemy', runtimeCampId: 2, flying: true, speed: 175 };
    const moonrise = { ...wolf, isMoonriseWolf: true };
    const oldWolf = controller.buildSpawnData(wolf);
    assert.ok(Math.abs(oldWolf.speed - 220) < 1e-9);
    assert.ok(Math.abs(controller.buildSpawnData(dragon).speed - 220) < 1e-9);
    assert.equal(controller.buildSpawnData(moonrise).speed, 240);
    // 基础速度下限和两倍上限仍生效，月升狼继续使用独立倍率。
    app.combatData.heroData.stats.speed = 150;
    assert.equal(controller.buildSpawnData(wolf).speed, 165);
    assert.equal(controller.buildSpawnData(dragon).speed, 175);
    assert.equal(controller.buildSpawnData(moonrise).speed, 180);
    app.combatData.heroData.stats.speed = 500;
    assert.equal(controller.buildSpawnData(wolf).speed, 300);
    assert.equal(controller.buildSpawnData(dragon).speed, 300);
    assert.equal(controller.buildSpawnData(moonrise).speed, 600);
    app.combatData.heroData.stats.speed = 200;
    Object.assign(table[1], { wolfPlayerSpeedMultiplier: 1.4, dragonPlayerSpeedMultiplier: 1.6,
        moonriseWolfPlayerSpeedMultiplier: 1.7, chasePlayerBaseSpeedLimitMultiplier: 3 });
    await rules.reload();
    assert.equal(controller.buildSpawnData(wolf).speed, 280);
    assert.equal(controller.buildSpawnData(dragon).speed, 320);
    assert.equal(controller.buildSpawnData(moonrise).speed, 340);
    app.combatData.heroData.stats.speed = 500;
    assert.equal(controller.buildSpawnData(wolf).speed, 450);
    assert.equal(controller.buildSpawnData(dragon).speed, 450);
    assert.equal(controller.buildSpawnData(moonrise).speed, 850);
    assert.ok(Math.abs(oldWolf.speed - 220) < 1e-9);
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
