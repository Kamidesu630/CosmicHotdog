'use strict';
/** 测试入口、断言与正式方法提取器。 */
const test = require('node:test'), assert = require('node:assert/strict');
const { extractClass, load } = require('./phase0TestHelpers.cjs');

test('死亡退出后连续重开，地图先就绪时保持暂停，HUD加载完成才恢复刷怪', async () => {
    /** 连续重开及直玩广告入场，共享应用入口模拟清理后的空HUD。 */
    const app = { commonModel: { gameStatus: false },
        combatData: { mapId: 2, battleMode: 'normal', beginBattleEquipment() {}, initializeAffixRerollRemainCount() {}, initializeEntrySelectAdRemainCount() {},
            dropRegistrySystem: { treasureLocation: { mapToken: '' }, bindTreasureBoxSystem() {} } },
        battleSaveSystem: { hasPendingResume: false, consumeResumedRewardedAdCount: () => 0 },
        userModel: { pendingBattleBuffs: [], pendingTreasureMapToken: '', consumePendingBattleBuffs() {} },
        gameRulesConfig: { defaultAffixRerollCount: 1, refreshCount: 1, rerollCount: 1 },
        skillRuntimeData: { async ensureInitialized() {} }, itemRuntimeData: { async ensureInitialized() {} },
        objectPoolManager: { async waitForAllRegisteredPoolWarmup() {} },
        directPlayMgr: { isActive: false }, sdkMgr: { trackLevelEnter() {} },
        dataConfig: { getTable: () => ({ 2: { spawnWave: 'spawnWaveData2', bundle: 'map_1' } }), async ensureSpawnWaveLoaded() {} } };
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
