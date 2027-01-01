'use strict';
/** 测试入口、断言与正式方法提取器。 */
const test = require('node:test'), assert = require('node:assert/strict');
const { extractClass, load } = require('./phase0TestHelpers.cjs');

test('死亡退出后连续重开，地图先就绪时保持暂停，HUD加载完成才恢复刷怪', async () => {
    /** 连续重开及直玩广告入场，共享应用入口模拟清理后的空HUD。 */
    const app = { commonModel: { gameStatus: false },
        combatData: { mapId: 1, autoPlay: { setEnabled() {} }, battleMode: 'normal', beginBattleEquipment() {}, initializeAffixRerollRemainCount() {}, initializeEntrySelectAdRemainCount() {},
            dropRegistrySystem: { treasureLocation: { mapToken: '' }, bindTreasureBoxSystem() {} } },
        battleSaveSystem: { canStartCityBattle: () => true, useCityRifle: true, cityControls: {}, createCityEntries: () => null, hasPendingResume: false, consumeResumedRewardedAdCount: () => 0 },
        userModel: { pendingBattleBuffs: [], pendingTreasureMapToken: '', consumePendingBattleBuffs() {} },
        gameRulesConfig: { defaultAffixRerollCount: 1, refreshCount: 1, rerollCount: 1 },
        skillRuntimeData: { async ensureInitialized() {} }, itemRuntimeData: { async ensureInitialized() {} },
        objectPoolManager: { async waitForAllRegisteredPoolWarmup() {} },
        directPlayMgr: { isActive: false }, sdkMgr: { trackLevelEnter() {} },
        dataConfig: { getTable: () => ({ 1: { spawnWave: 'spawnWaveData1', bundle: 'map_1' } }), async ensureSpawnWaveLoaded() {} } };
    /** 使用报错中的正式HUD计数刷新入口。 */
    const Spawn = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', ['updateEnemyCountLog'], { app });
    const spawn = Object.assign(new Spawn(), { _enemyCountLogElapsed: 0, getFieldEnemyCount: () => 3 });
    /** 暂停状态替身在恢复时直接执行实际HUD访问，复现过早运行的错误。 */
    class Pause {
        resetToPaused() { app.commonModel.gameStatus = false; }
        resetToRunning() { app.commonModel.gameStatus = true; spawn.updateEnemyCountLog(1); }
    }
    /** 地图资源和引擎表现隔离，地图正式异步初始化顺序保持完整。 */
    const MapInit = extractClass('assets/script/game/battle/systems/mapInitSystems.ts', ['initMap'], {
        app, BattlePauseSystem: Pause, BattlePauseReason: { DIRECT_AD: 'directAd' },
        BattleTimeSystem: class { reset() {} }, TreasureBoxSystem: class { restoreSaveData() {} async prepare() {} },
        CITY_MAP_BUNDLE: load('assets/script/game/battle/systems/mapGeneration/cityRoadLayout.ts').CITY_MAP_BUNDLE,
        MAP_PREFAB_PATH: 'map', CHUNK_SIZE: 10, Prefab: class {}, console: { log() {} },
    });
    /** 正式入场流程，不以测试替身改变HUD和地图之间的依赖关系。 */
    const View = extractClass('assets/script/game/gameView.ts', ['enterCurrentBattle'], {
        app, Prefab: class {}, Widget: class {}, MapInitSystems: MapInit, instantiate: value => value,
        AppEventType: { GAME_TOUCH_WINDOW: 'touch', GAME_BATTLE_COMMON_UI_WINDOW: 'hud' },
        BattleMode: { NORMAL: 'normal' }, BattlePauseReason: { DIRECT_AD: 'directAd' },
    });
    for (let round = 0; round < 4; round++) {
        /** 本轮HUD加载闸门、地图创建通知与实际显示次数。 */
        let finishHud, notifyMap, hudRefreshes = 0;
        const hudGate = new Promise(resolve => { finishHud = resolve; });
        const mapCreated = new Promise(resolve => { notifyMap = resolve; });
        app.combatData.commonBattleHUD = null;
        app.commonModel.gameStatus = false;
        app.directPlayMgr.isActive = round === 3;
        /** 当前地图组件与世界节点，仅替换节点接口。 */
        const map = Object.assign(new MapInit(), { views: {},
            initUI() { this.task = this.initMap(); }, async waitUntilReady() { await this.task; } });
        for (const name of ['initWorldGenerationState', 'initSorting2DSystem', 'initBattleSpatialHashSystem', 'initUnitRegistrySystem',
            'initDropRegistrySystem', 'initBattleEffectSystem', 'initBattleStatusVfxSystem', 'initBattleItemSystem', 'initBattleFrameScheduler',
            'initUnitMovementSystem', 'initEnemyAiScheduler', 'initDamageNumberSystem', 'initBattleSkillSystem', 'initMapPathfindingSystems',
            'initPlayerCollisionSystem', 'initProceduralWorld', 'initHero', 'initLocalFlowFieldManager', 'initChunkStreamingSystem',
            'initBattleCameraSystem', 'loadObjectPool', 'initEnemySpawnerSystems', 'initBattleVisualCullingSystem', 'initBattleOcclusionFadeSystem',
            'initMapDropSystems']) map[name] = () => {};
        const world = { setPosition() {}, getComponent: () => ({ updateAlignment() {} }), getChildByName: () => ({ setWorldPosition() {} }),
            addComponent() { notifyMap(map); return map; } };
        app.loadResMgr = { async loadBundle() {}, async loadAsset(name) { return name === 'prefab/battle/world/world' ? world : {}; } };
        app.uiMgr = { setLoadingGameWindowDescription() {}, async showView(name) {
            if (name === 'hud') {
                await hudGate;
                app.combatData.commonBattleHUD = { isFieldEnemyNumVisible: true, refreshFieldEnemyNum(count) {
                    assert.equal(count, 3); hudRefreshes++;
                } };
            }
        } };
        /** 真实入场任务在HUD未完成时必须保持等待。 */
        const view = Object.assign(new View(), { node: { addChild() {} }, trackFirstLevelTutorialStart() {} });
        const entering = view.enterCurrentBattle();
        await mapCreated;
        await map.task;
        assert.equal(app.combatData.commonBattleHUD, null);
        assert.equal(app.commonModel.gameStatus, false);
        assert.equal(hudRefreshes, 0);
        finishHud();
        await entering;
        assert.equal(app.commonModel.gameStatus, !app.directPlayMgr.isActive);
        assert.equal(hudRefreshes, app.directPlayMgr.isActive ? 0 : 1);
    }
});

test('刷怪和地图掉落的初始化失败传回地图，不再按帧等待', async () => {
    /** 共用帧调度接口，模拟资源加载返回成功或拒绝。 */
    const app = { combatData: { battleFrameScheduler: { registerTask() {} } } };
    for (const [name, init] of [['enemySpawnSystems', 'initSpawnSystems'], ['mapDropSystems', 'initMapDropSystems']]) {
        /** 使用组件实际的初始化调用与等待方法。 */
        const System = extractClass('assets/script/game/battle/systems/spawn/' + name + '.ts',
            ['addListener', 'waitUntilReady'], { app, BattleFrameTaskCategory: { SPAWN: 1 } }, true);
        for (const fail of [false, true]) {
            /** 同一阶段的两个等待者必须收到同一结果。 */
            const system = Object.assign(new System(), {
                _registerPauseListener() {}, registerPauseListener() {},
                waitNextFrame() { assert.fail('初始化失败不应进入逐帧轮询'); },
                async [init]() {
                    await Promise.resolve();
                    if (fail) throw new Error('测试资源加载失败');
                    this.isReady = true;
                },
            });
            system.addListener({ mapId: 1 });
            /** 两次观察均不应重新发起初始化。 */
            const ready = Promise.all([system.waitUntilReady(), system.waitUntilReady()]);
            if (fail) await assert.rejects(ready, /测试资源加载失败/);
            else {
                await ready;
                assert.equal(system.isReady, true);
            }
        }
    }
});

test('城市入场只在本局快照成功写入后确认相同宝图，失败、重入和失效地图均不多扣', () => {
    /** 存档与确认顺序，用户数据仅为内存替身。 */
    const calls = [];
    /** 切换写入结果，分别模拟禁写、异常和实际成功。 */
    let result = false;
    const app = {
        battleSaveSystem: { saveCurrentBattle() {
            calls.push('保存');
            if (result instanceof Error) throw result;
            return result;
        } },
        userModel: { pendingTreasureMapToken: '本局', acknowledgeTreasureMap(token) {
            calls.push(token);
            this.pendingTreasureMapToken = '';
        } },
    };
    /** 真实地图的末尾确认方法。 */
    const MapInit = extractClass('assets/script/game/battle/systems/mapInitSystems.ts', ['finishCityEntry'], { app }, true);
    /** 已关闭地图及旧批次均不得写入。 */
    const map = Object.assign(new MapInit(), { _isBattleSystemsShutdown: true, _treasureLocationSystem: { mapToken: '本局' } });
    map.finishCityEntry();
    map._isBattleSystemsShutdown = false;
    map._treasureLocationSystem.mapToken = '旧局';
    map.finishCityEntry();
    assert.deepEqual(calls, []);
    map._treasureLocationSystem.mapToken = '本局';
    map.finishCityEntry();
    result = new Error('存储异常');
    assert.throws(() => map.finishCityEntry(), /存储异常/);
    assert.deepEqual(calls, ['保存', '保存']);
    result = true;
    map.finishCityEntry();
    map.finishCityEntry();
    assert.deepEqual(calls, ['保存', '保存', '保存', '本局']);
});

test('地图与界面任一失败须等另一条加载链结束，续局只在两者就绪后恢复一次', async () => {
    for (const failure of ['地图', '界面', '换档', '无']) {
        /** 可独立释放的资源任务。 */
        const pending = {};
        /** 正式控制器调用顺序。 */
        const calls = [];
        /** 等到指定边界后由用例注入成功或失败。 */
        const gate = name => new Promise((resolve, reject) => {
            pending[name] = () => {
                calls.push(name);
                if (failure === name) reject(new Error(name + '失败'));
                else resolve();
            };
        });
        /** 场景系统及世界节点边界。 */
        const map = { initUI() {}, waitUntilReady: () => gate('地图') };
        const world = { setPosition() {}, getComponent: () => ({ updateAlignment() {} }),
            getChildByName: () => ({ setWorldPosition() {} }), addComponent: () => map };
        /** 只在加载期间替换的存档必须在恢复前被发现。 */
        const app = {
            combatData: { mapId: 1, autoPlay: { setEnabled() {} }, beginBattleEquipment() {},
                initializeAffixRerollRemainCount() {}, initializeEntrySelectAdRemainCount() {},
                battlePauseSystem: { resetToRunning() { calls.push('运行'); } } },
            userModel: {}, directPlayMgr: { isActive: false }, gameRulesConfig: {},
            battleSaveSystem: { useCityRifle: true, canStartCityBattle: () => failure !== '换档' || !calls.length,
                hasPendingResume: true, cityControls: {}, createCityEntries: () => null,
                restorePendingBattle() { calls.push('恢复'); }, consumeResumedRewardedAdCount: () => 0 },
            sdkMgr: { restoreCurrentLevelRewardedAdCount() {} },
            skillRuntimeData: { async ensureInitialized() {} },
            dataConfig: { getTable: () => ({ 1: { spawnWave: 'spawnWaveData1' } }), async ensureSpawnWaveLoaded() {} },
            loadResMgr: { loadAsset: () => world },
            uiMgr: { setLoadingGameWindowDescription() {}, async showView(name) { if (name === 'hud') await gate('界面'); } },
        };
        /** 真实进场方法，保留并行等待、恢复和暂停释放。 */
        const View = extractClass('assets/script/game/gameView.ts', ['enterCurrentBattle'], {
            app, Prefab: class {}, Widget: class {}, MapInitSystems: class {}, instantiate: value => value,
            AppEventType: { GAME_TOUCH_WINDOW: 'touch', GAME_BATTLE_COMMON_UI_WINDOW: 'hud' },
        });
        const view = Object.assign(new View(), { node: { addChild() {} }, trackFirstLevelTutorialStart() {} });
        /** 记录结束，提前注册错误处理，确保不存在未观察的拒绝。 */
        const result = view.enterCurrentBattle().then(() => calls.push('就绪'), error => calls.push(error.message));
        await new Promise(resolve => setImmediate(resolve));
        const first = failure === '界面' ? '界面' : '地图';
        const second = first === '地图' ? '界面' : '地图';
        pending[first]();
        await new Promise(resolve => setImmediate(resolve));
        assert.deepEqual(calls, [first]);
        pending[second]();
        await result;
        assert.deepEqual(calls.slice(2), failure === '无' ? ['恢复', '运行', '就绪']
            : [failure === '换档' ? '[入场] 对局记录已变化' : failure + '失败']);
    }
});
