'use strict';
/** 普通感染者沿用 110 的战斗身份，仅隔离外观与对象池。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { extractClass, readConfig } = require('./phase0TestHelpers.cjs');

test('首关新局和续局共用感染者池，旧档、教程、其他关和无尽仍取原池', async () => {
    /** 冻结全局表，禁止本局替换写回公共配置。 */
    const units = Object.freeze(readConfig('unitData'));
    Object.freeze(units[110]);
    /** 本轮场景及对象池访问记录。 */
    const pools = new Map(), returns = [], feedback = [];
    /** 测试用战斗类型与死亡状态。 */
    const BattleMode = { NORMAL: 1, ENDLESS: 2 };
    const UnitStatus = { IDLE: 1, DIE: 2 };
    /** 仅配置敌人 110，避免引入无关事件和波次调度。 */
    class EnemySpawnData {
        initUI() {}
        getCurrentStageRuntime() { return { enemyMaxCount: 100 }; }
        getCurrentStageEnemyIdList() { return [110]; }
        getCurrentStageWarmupCountByEnemyId() { return new Map([[110, 20]]); }
    }
    /** 使用正式预热和出池代码，模拟场景节点与对象池存储。 */
    const app = {
        combatData: { worldRoot: {}, playerCollisionSystem: {}, unitRegistrySystem: { unregisterUnitByNode() {} },
            heroData: { node: { getChildByName: () => ({ getComponent() {} }) } } },
        heroDataSystem: { getHeroPower: () => ({ totalPower: 1 }) }, userModel: {},
        dataConfig: { getTable: name => name === 'unitData' ? units : readConfig(name) },
        objectPoolManager: {
            registerConfigByPath(key, ...args) { pools.set(key, args); },
            hasConfig: key => pools.has(key),
            spawnAndInit(key, data) {
                assert.equal(data.key, key);
                assert.equal(pools.get(key)[0], data.prefab);
                return { data, setWorldPosition() {}, getChildByName: () => ({ scale: { x: 1 } }) };
            },
            recycle(key, node) { returns.push(key); assert.equal(node.data.key, key); },
        },
    };
    /** 正式存档入口、场景初始化及单位生命周期。 */
    const Save = extractClass('assets/script/game/globalSystem/battleSaveSystem.ts', ['useCityRifle'], { app, BattleMode }, true);
    const Spawn = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts',
        ['initSpawnSystems', 'loadObjectPool', 'ensureEnemyPoolLoaded', 'getEnemyObject'],
        { app, BattleMode, Camera: class {}, EnemySpawnData, buildCombatPowerCorrection: () => 1, applyCombatPowerCorrection: value => value }, true);
    const Unit = extractClass('assets/script/game/entity/unit/unitController.ts', ['setStatus', 'readPoolKey', 'recycle'], { app, UnitStatus }, true);
    const Stats = extractClass('assets/script/game/entity/unit/unitStats.ts', ['hitFlashRed'], { Animation: class {} }, true);
    /** 重复进出场景，检查同编号的两种预制体不会互相覆盖。 */
    for (const [mapId, battleMode, snapshot, city] of [
        [1, BattleMode.NORMAL, null, true], [1, BattleMode.NORMAL, {}, false],
        [1, BattleMode.NORMAL, { useCityRifle: true }, true], [2, BattleMode.NORMAL, null, false],
        [0, BattleMode.NORMAL, null, false], [1, BattleMode.ENDLESS, null, false],
    ]) {
        Object.assign(app.combatData, { mapId, battleMode });
        app.combatData.useCityRifle = Object.assign(new Save(), { _pendingSnapshot: snapshot }).useCityRifle;
        /** 场景独立的刷怪器。 */
        const spawn = Object.assign(new Spawn(), { resetWaveState() {}, setEndlessWave() {}, _pendingEnemySpawnCount: 0 });
        await spawn.initSpawnSystems({ mapId });
        /** 该场景唯一允许的 110 资源。 */
        const key = city ? 'city_zombie_110' : 'enemy_melee_10';
        const prefab = city ? 'enemy/cityZombie/prefab/enemy' : 'enemy/enemy_3/prefab/enemy';
        assert.deepEqual(pools.get(key), [prefab, 10, 100, 'tutorial', 'UnitController']);
        assert.equal(spawn._unitAllData[101], units[101]);
        pools.delete(key);
        await spawn.ensureEnemyPoolLoaded(110);
        assert.deepEqual(pools.get(key), [prefab, 0, 1, 'tutorial', 'UnitController']);
        /** 正式刷怪后保留原数值、掉落与存档身份。 */
        const node = await spawn.getEnemyObject(110, {}, 1);
        assert.deepEqual(node.data, { ...units[110], key, prefab, name: city ? '普通感染者' : units[110].name,
            battleEnemyId: 110, runtimeCampId: 2, useHeroFallback: true, baseMultiplier: 1 });
        /** 受击时沿用旧动画，死亡后等淡出完成再回到出生池。 */
        Object.assign(new Stats(), { node: { getComponent: () => ({ play() { feedback.push('hit'); } }) } }).hitFlashRed();
        let finishFade;
        const unit = Object.assign(new Unit(), {
            node, unitData: node.data, unitMove: { stop() {} }, unitBrain: { onRecycle() {} },
            unitStats: { recycleHpUi() {} }, _bodyAnchorNode: { getWorldPosition() {} }, _deathGrayEffectWorldPosition: { clone() {} },
            unitAnimation: { playIdleAnimation() {}, playDeathOutAnimation(done) { finishFade = done; } },
            spawnDeathGrayEffect() { feedback.push('ashes'); }, cancelEnemySkills() {}, recycleRampageEffect() {},
            resetEnemySkillBehaviorLock() {}, setVisualCulled() {},
        });
        unit.setStatus(UnitStatus.DIE);
        assert.deepEqual(feedback.splice(0), ['hit', 'ashes']);
        assert.equal(returns.length, 0);
        await finishFade();
        assert.deepEqual(returns.splice(0), [key]);
        assert.equal(unit._status, UnitStatus.IDLE);
    }
});
