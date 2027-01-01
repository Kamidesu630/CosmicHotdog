import { _decorator, instantiate, Node, Prefab, SpriteFrame, Vec2 } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { Vec3 } from 'cc';
import app from '../../../app';
import { BattleEffectSystem } from './battleEffectSystem/battleEffectSystem';
import { BattleStatusVfxSystem } from './battleStatusVfxSystem';
import { BattleCameraSystem } from './battleCameraSystem';
import { BattleItemSystem } from './battleItemSystem';
import { BattleSkillSystem } from './battleSkillSystem/battleSkillSystem';
import { DropRegistrySystem } from './dropRegistrySystem';
import { Sorting2DSystem } from './sorting2DSystem';
import { UnitRegistrySystem } from './unitRegistrySystem';
import { HeroController } from '../../entity/hero/heroController';
import { EnemySpawnSystems } from './spawn/enemySpawnSystems';
import { MapDropSystems } from './spawn/mapDropSystems';
import { resolveMapDropSpawnType } from './spawn/mapDropSpawnType';
import { PathfindingSystems } from './pathfindingSystems/pathfindingSystems';
import { PlayerCollisionSystem } from './playerCollisionSystem';
import { BattlePauseSystem } from './battlePauseSystem';
import { BattleTimeSystem } from './battleTimeSystem';
import { BattleFrameScheduler } from './battleFrameScheduler';
import { EnemyAiScheduler } from './enemyAiScheduler';
import { UnitMovementSystem } from './unitMovementSystem';
import { DamageNumberSystem } from './damageNumberSystem';
import { BattleSpatialHashSystem } from './battleSpatialHashSystem';
import { BattleVisualCullingSystem } from './battleVisualCullingSystem';
import {
    BOSS_INDICATOR_ICON_PATH,
    OBELISK_INDICATOR_ICON_PATH,
    ELITE_INDICATOR_ICON_PATH,
    ENEMY_WAVE_INDICATOR_BUNDLE_NAME,
    ENEMY_WAVE_INDICATOR_POOL_KEY,
    ENEMY_WAVE_INDICATOR_PREFAB_PATH,
    ENEMY_WAVE_INDICATOR_SCRIPT_NAME,
} from '../ui/battleCommon/enemyWaveIndicator';
import { BattleOcclusionFadeSystem } from './battleOcclusionFadeSystem';
import { getDropItemPoolKey } from '../common/dropItem';
import type { EquipmentSetRow } from '../../../model/equipmentData';
import type { UnitInitData } from '../../entity/unit/unitController';
import { CITY_MAP_BUNDLE, CityRoadLayout } from './mapGeneration/cityRoadLayout';
import { ChunkStreamingWorld } from './mapGeneration/chunkStreamingWorld';
import { CHUNK_SIZE, SPAWN_SAFE_RADIUS, SPAWN_CHUNK_RANGE } from './mapGeneration/worldGenerationRules';
import { deriveSeed } from './mapGeneration/seededRandom';
import { ChunkStreamingSystem } from './chunkStreamingSystem';
import { LocalFlowFieldManager } from './localFlowField/localFlowFieldManager';
import { PoolCapacityPolicy } from '../../../framework/manager/poolItemConfig';
import { TreasureBoxSystem } from './treasureBoxSystem';
import { TREASURE_MAP_ITEM_ID } from '../../../model/userModel';
import type { TreasureLocationProfile } from './treasureLocationData';
import type { TreasureLocationSystem } from './treasureLocationSystem';

const { ccclass } = _decorator;

/** 地图预制体在地图资源包内的固定路径 */
const MAP_PREFAB_PATH = 'prefab/map';

@ccclass('MapInitSystems')
export class MapInitSystems extends BaseWindow {
    private _mapData:any = null;
    /** 地图初始化任务 */
    private _initMapTask: Promise<void> = null;
    /** 动态九宫格世界 */
    private _streamingWorld: ChunkStreamingWorld = null;
    /** 当前战斗的地块宝箱与奖励系统 */
    private _treasureBoxSystem: TreasureBoxSystem = null;
    /** 本次地图生命周期持有的定位系统 */
    private _treasureLocationSystem: TreasureLocationSystem = null;
    /** 玩家驱动的地块流送组件 */
    private _chunkStreamingSystem: ChunkStreamingSystem = null;
    /** 战斗系统是否已经显式关闭 */
    private _isBattleSystemsShutdown: boolean = false;
    /** 本次加载使用的英雄位置，新局随机，续局恢复存档 */
    private readonly _heroSpawnPosition = new Vec3();
    /** 是否输出九宫格生成调试信息 */
    private _showWorldGenerationDebug: boolean = false;
    constructor(){
        super();
        this.views['worldRoot'] = null;
        this.views['mapRoot'] = null;
        this.views['mapLightRoot'] = null;
        this.views['entityRoot'] = null;
        this.views['bulletRoot'] = null;
        this.views['effectRoot'] = null;
        this.views['uiRoot'] = null;

        this.views['enemy'] = null;
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }

    public addListener(){
        this._initMapTask = this.initMap();
    }

    /** 等待地图初始化完成 */
    public async waitUntilReady() {
        if (this._initMapTask === null) {
            throw new Error('[MapInitSystems] 地图初始化任务尚未创建');
        }
        await this._initMapTask;
    }

    /** 在战斗根节点销毁前显式关闭依赖型系统 */
    public shutdownBattleSystems() {
        if (this._isBattleSystemsShutdown) {
            return;
        }
        this._isBattleSystemsShutdown = true;
        if (this._treasureLocationSystem !== null) this._treasureLocationSystem.shutdown();
        if (this._chunkStreamingSystem !== null) {
            this._chunkStreamingSystem.shutdown();
            this._chunkStreamingSystem = null;
        } else if (this._streamingWorld !== null) {
            this._streamingWorld.clear();
        }
        if (this._treasureBoxSystem !== null) {
            this._treasureBoxSystem.shutdown();
        }
    }

    /**初始化地图*/
    public async initMap(){
        /** 当前地图初始化阶段计时起点 */
        let stageStartMs = Date.now();
        app.combatData.battleTimeSystem = new BattleTimeSystem();
        app.combatData.battleTimeSystem.reset();
        app.combatData.battlePauseSystem = new BattlePauseSystem();
        app.combatData.battlePauseSystem.resetToPaused();
        app.combatData.worldRoot = {
            mapRoot: this.views['mapRoot'],
            mapLightRoot: this.views['mapLightRoot'],
            entityRoot: this.views['entityRoot'],
            bulletRoot: this.views['bulletRoot'],
            effectRoot: this.views['effectRoot'],
            uiRoot: this.views['uiRoot'],
        };
        let mapData:any = app.dataConfig.getTable("mapData");
        this._mapData = mapData[String(app.combatData.mapId)];
        // 无尽按昼夜选择地形分包，复制配置以免改动普通关卡共用数据。
        if (app.combatData.isEndlessMode) {
            this._mapData = { ...this._mapData, bundle: this._mapData.daytime ? 'map_2' : 'map_1' };
        }
        this.initWorldGenerationState();

        const mapBundleName = this._mapData.bundle;
        /** 城市新局重新抽种子，读档沿用原局的路网。 */
        let cityRoads: CityRoadLayout | undefined;
        if (mapBundleName === CITY_MAP_BUNDLE) {
            if (!app.battleSaveSystem.hasPendingResume) {
                app.combatData.worldSeed = Math.floor(Math.random() * 0x100000000);
            }
            cityRoads = new CityRoadLayout(app.combatData.worldSeed);
            if (app.battleSaveSystem.hasPendingResume) {
                cityRoads.snapToWalkable(this._heroSpawnPosition.x, this._heroSpawnPosition.y, 25, this._heroSpawnPosition);
            } else {
                const spawn = app.combatData.spawnChunk;
                const junction = cityRoads.junction(spawn.x, spawn.y);
                app.combatData.spawnChunk = { x: junction.x / CHUNK_SIZE, y: junction.y / CHUNK_SIZE };
                this._heroSpawnPosition.set(junction.x, junction.y, 0);
            }
        }
        await app.loadResMgr.loadBundle(mapBundleName);

        const mapPrefab = await app.loadResMgr.loadAsset<Prefab>(MAP_PREFAB_PATH, Prefab, mapBundleName);
        console.log(`[地图耗时] 地图配置与基础资源：${Date.now() - stageStartMs}ms`);
        stageStartMs = Date.now();
        app.combatData.isTargetRangeActive = false;

        this.initSorting2DSystem();
        this.initBattleSpatialHashSystem();
        this.initUnitRegistrySystem();
        this.initDropRegistrySystem();
        this.initBattleEffectSystem();
        this.initBattleStatusVfxSystem();
        this.initBattleItemSystem();
        this.initBattleFrameScheduler();
        this.initUnitMovementSystem();
        this.initEnemyAiScheduler();
        this.initDamageNumberSystem();
        this.initBattleSkillSystem();
        this.initMapPathfindingSystems(CHUNK_SIZE, CHUNK_SIZE);
        this.initPlayerCollisionSystem();
        if (cityRoads !== undefined) app.combatData.playerCollisionSystem.setCityRoads(cityRoads);
        await app.itemRuntimeData.ensureInitialized();
        this._treasureBoxSystem = new TreasureBoxSystem(this._mapData, app.combatData.spawnChunk);
        this._treasureBoxSystem.restoreSaveData(app.battleSaveSystem.pendingTreasureBoxes, cityRoads);
        app.combatData.dropRegistrySystem.bindTreasureBoxSystem(this._treasureBoxSystem);
        /** 当前存档的定位状态，续局绝不读取新使用的局外宝图 */
        const location = app.combatData.dropRegistrySystem.treasureLocation;
        this._treasureLocationSystem = location;
        if (app.battleSaveSystem.hasPendingResume) {
            location.restore(app.battleSaveSystem.pendingTreasureLocation);
        } else if (app.userModel.pendingTreasureMapToken !== '') {
            location.mapToken = app.userModel.pendingTreasureMapToken;
            /** 宝图在物品配置中的独立完整精度档 */
            const profile = app.dataConfig.getTable<Record<string, TreasureLocationProfile>>('consumableData')[TREASURE_MAP_ITEM_ID];
            location.setSource('item:20006', profile);
        }
        await this._treasureBoxSystem.prepare();
        await this.initProceduralWorld(mapPrefab, mapBundleName, cityRoads);
        console.log(`[地图耗时] 系统初始化、宝箱准备与初始地形：${Date.now() - stageStartMs}ms`);
        stageStartMs = Date.now();
        await this.initHero();
        console.log(`[地图耗时] 英雄创建：${Date.now() - stageStartMs}ms`);
        stageStartMs = Date.now();
        this.initLocalFlowFieldManager();
        this.initChunkStreamingSystem();
        this.initBattleCameraSystem();
        await this.loadObjectPool();
        console.log(`[地图耗时] 通用战斗资源注册：${Date.now() - stageStartMs}ms`);
        stageStartMs = Date.now();
        await this.initEnemySpawnerSystems();
        this.initBattleVisualCullingSystem();
        this.initBattleOcclusionFadeSystem();
        await this.initMapDropSystems();
        console.log(`[地图耗时] 怪物与地图事件准备：${Date.now() - stageStartMs}ms`);
        stageStartMs = Date.now();
        // 续局会访问任务和首领界面，由入场流程在地图与战斗界面均就绪后执行。
        await app.objectPoolManager.waitForAllRegisteredPoolWarmup((completedCount, totalCount) => {
            app.uiMgr.setLoadingGameWindowDescription(`正在预热战斗资源 (${completedCount}/${totalCount})...`);
        });
        console.log(`[地图耗时] 剩余对象池实例化：${Date.now() - stageStartMs}ms`);
    }

    /** 地图与战斗界面均完成入场后，先保存本局快照，再确认相同批次的宝图。 */
    public finishCityEntry() {
        if (this._isBattleSystemsShutdown) return;
        /** 当前地图的宝图批次，不能用另一局的存档确认。 */
        const token = this._treasureLocationSystem.mapToken;
        if (!token || token !== app.userModel.pendingTreasureMapToken) return;
        if (app.battleSaveSystem.saveCurrentBattle()) app.userModel.acknowledgeTreasureMap(token);
    }

    /**对象池预热*/
    public async loadObjectPool(){
        await app.itemRuntimeData.ensureInitialized();

        /** 对象池注册任务列表 */
        const registerTaskList: Promise<void>[] = [];
        if (!this._mapData.daytime) registerTaskList.push(app.audioMgr.preloadSunriseVictoryClip());
        /** 局内可随时换装，提前注册可装备套装的召唤物，避免首次触发时对象池缺失 */
        const sets = Object.values(app.dataConfig.getTable<Record<string, EquipmentSetRow>>('equipmentSetData'));
        for (const set of sets) {
            if (set.effectKey === 'underworldSet') {
                /** 召唤单位配置，缺配置直接暴露加载错误 */
                const unit = app.dataConfig.getTable<Record<string, UnitInitData>>('unitData')[String(set.effectValue_1[2])];
                /** 任务与套装共用本局 901 池，107 和旧模式仍用原预制体。 */
                const prefab = app.combatData.useCityRifle && unit.key === 'enemy_melee_901'
                    ? 'cityRecruit901/prefab/enemy' : String(unit.prefab);
                registerTaskList.push(app.objectPoolManager.registerConfigByPath(unit.key, prefab, 2, 8, String(unit.bundle), 'UnitController'));
            }
        }
        //动态预加载血条
        registerTaskList.push(app.objectPoolManager.registerConfigByPath('heroHpBar','prefab/common/heroHpBar',1,1,'battleCommon','HeroHpBar'));
        //怪物血条
        registerTaskList.push(app.objectPoolManager.registerConfigByPath('enemyHpBar','prefab/common/enemyHpBar',10,100,'battleCommon','EnemyHpBar'));
        // 狂暴特效按需取用，沿用对象池分帧创建，容量覆盖场上敌人。
        registerTaskList.push(app.objectPoolManager.registerConfigByPath('rampage','commonEnemy/prefab/rampage',10,1000,'battleCommon','EnemyRampageEffect'));
        // 玩家和敌方召唤共用单次动画，在 summonStart 事件帧生成单位。
        registerTaskList.push(app.objectPoolManager.registerConfigByPath('summonEffect','commonEnemy/prefab/rampage_2',2,100,'battleCommon','SummonEffect'));
        // Boss 挂点常驻标识，复用血条跟随与回收脚本
        registerTaskList.push(app.objectPoolManager.registerConfigByPath('marking','prefab/common/marking',2,100,'battleCommon','EnemyHpBar'));
        // 动态预加载持续目标方向指示器
        registerTaskList.push(app.objectPoolManager.registerConfigByPath(
            ENEMY_WAVE_INDICATOR_POOL_KEY,
            ENEMY_WAVE_INDICATOR_PREFAB_PATH,
            2,
            10,
            ENEMY_WAVE_INDICATOR_BUNDLE_NAME,
            ENEMY_WAVE_INDICATOR_SCRIPT_NAME,
        ));
        //动态预加载可视化数值
        registerTaskList.push(app.objectPoolManager.registerConfigByPath('critNormal','prefab/common/critNormal',15,100,'battleCommon','ShowNumber', PoolCapacityPolicy.REUSE_OLDEST));
        registerTaskList.push(app.objectPoolManager.registerConfigByPath('critRed','prefab/common/critRed',15,100,'battleCommon','ShowNumber', PoolCapacityPolicy.REUSE_OLDEST));
        //预加载通用命中特效
        registerTaskList.push(app.objectPoolManager.registerConfigByPath('commonHitEffect','commonSkill/prefab/commonHitEffect',10,100,app.skillRuntimeData.getSharedSkillBundle(), '', PoolCapacityPolicy.REUSE_OLDEST));
        /** 正式战斗共用失利徽章，保留原死亡事件轨道与对象池。 */
        const deathPath = app.combatData.mapId > 0 || app.combatData.isEndlessMode
            ? 'citySettlement/overDead' : 'prefab/effect/overDead';
        registerTaskList.push(app.objectPoolManager.registerConfigByPath('overDead', deathPath, 1, 100, 'battleCommon', 'EffectPlayAnim'));
        // 预加载 Boss 掉落金色光柱特效
        registerTaskList.push(app.objectPoolManager.registerConfigByPath('bossDropGoldLine','prefab/effect/goldLine',10,100,'battleCommon'));
        // 传送所需特效在入场时完成注册，使用时直接从对象池取出。
        registerTaskList.push(app.objectPoolManager.registerConfigByPath('transmitting','prefab/effect/transmitting',1,1,'battleCommon'));
        registerTaskList.push(app.objectPoolManager.registerConfigByPath('levelUpgrade','prefab/effect/levelUpgrade',1,100,'battleCommon','EffectPlayAnim'));
        //预加载单位死亡灰烬特效
        if (app.combatData.useCityRifle) registerTaskList.push(app.combatData.dropRegistrySystem.preloadCityExp());
        /** 每局重建灰烬池，城市只换独立尘雾预制体，沿用原回收时序。 */
        const ashesPath = app.combatData.useCityRifle ? 'cityFeedback/cityDust' : 'commonEnemy/prefab/ashes';
        registerTaskList.push(app.objectPoolManager.registerConfigByPath('ashes', ashesPath, 15, 100, 'battleCommon', 'EffectPlayAnim'));
        // 教程只有狼，不预热自爆和钟声特效，避免因此下载技能分包。
        if (app.combatData.mapId !== 0) {
            // 自爆死亡特效在入场时注册，播放时本体已回收，特效独立完成动画后回池。
            registerTaskList.push(app.objectPoolManager.registerConfigByPath(
                'selfDestruct', 'enemySkill/selfDestruct/prefab/selfDestruct', 2, 100, 'skill', 'EffectPlayAnim',
            ));
            // 钟声特效复用对象池，播放默认动画后自动回收。
            registerTaskList.push(app.objectPoolManager.registerConfigByPath(
                'bellEffect', 'enemySkill/bell/prefab/bellEffect', 2, 100, 'skill',
            ));
        }
        //预加载方尖碑
        /** 城市信标与原方尖碑沿用同一维修动画和对象池合同。 */
        const stelePath = app.combatData.useCityRifle ? 'cityBeacon/stele' : 'prefab/common/stele';
        registerTaskList.push(app.objectPoolManager.registerConfigByPath('stele',stelePath,1,100,'battleCommon'));
        //预加载属性词条卡牌
        registerTaskList.push(app.objectPoolManager.registerConfigByPath(
            'entryStats',
            'prefab/common/entrySelectStats',
                2,
            100,
            'battleCommon',
            'EntrySelectCard',
        ));
        //预加载普通武器词条卡牌
        registerTaskList.push(app.objectPoolManager.registerConfigByPath(
            'entryWeapon',
            'prefab/common/entrySelectWeapon',
                2,
            100,
            'battleCommon',
            'EntrySelectCard',
        ));
        //预加载进化样式词条卡牌，彩词条复用该卡牌池
        registerTaskList.push(app.objectPoolManager.registerConfigByPath(
            'entryWeaponAdv',
            'prefab/common/entrySelectWeaponAdv',
                2,
            100,
            'battleCommon',
            'EntrySelectCard',
        ));

        await app.combatData.battleStatusVfxSystem.preload();
        await this._preloadBattleBulletPools(registerTaskList);
        registerTaskList.push(
            app.objectPoolManager.registerConfigByPath(
                'dropItem',
                'prefab/common/dropItem',
                25,
                100,
                'battleCommon',
                'DropItem',
                PoolCapacityPolicy.BUSINESS_RECYCLE,
            )
        );
        registerTaskList.push(
            app.objectPoolManager.registerConfigByPath(
                'dropExp',
                'prefab/item/dropExp',
                25,
                100,
                'battleCommon',
                'DropItem',
                PoolCapacityPolicy.BUSINESS_RECYCLE,
            )
        );
        const itemRuntimeIterator = app.itemRuntimeData.itemRuntimeMap.values();
        for (const itemRuntime of itemRuntimeIterator) {
            if (!itemRuntime.isSpecialDrop) {
                continue;
            }
            if (itemRuntime.specialPath === null || itemRuntime.specialBundle === null) {
                throw new Error(`[MapInitSystems] 特殊掉落预制体配置不存在: itemId=${itemRuntime.itemId}`);
            }
            registerTaskList.push(
                app.objectPoolManager.registerConfigByPath(
                    getDropItemPoolKey(itemRuntime),
                    itemRuntime.specialPath,
                    10,
                    100,
                    itemRuntime.specialBundle,
                    'DropItem',
                    PoolCapacityPolicy.BUSINESS_RECYCLE,
                )
            );
        }
        registerTaskList.push(
            app.objectPoolManager.registerConfigByPath(
                'dropItemHud',
                'prefab/common/dropItemHud',
                20,
                100,
                'battleCommon',
            )
        );
        await Promise.all([
            ...registerTaskList,
            app.loadResMgr.loadAsset<SpriteFrame>(
                app.combatData.useCityRifle ? 'cityBeacon/marker/spriteFrame' : OBELISK_INDICATOR_ICON_PATH,
                SpriteFrame,
                ENEMY_WAVE_INDICATOR_BUNDLE_NAME,
            ),
            app.loadResMgr.loadAsset<SpriteFrame>(
                BOSS_INDICATOR_ICON_PATH,
                SpriteFrame,
                ENEMY_WAVE_INDICATOR_BUNDLE_NAME,
            ),
            app.loadResMgr.loadAsset<SpriteFrame>(
                ELITE_INDICATOR_ICON_PATH,
                SpriteFrame,
                ENEMY_WAVE_INDICATOR_BUNDLE_NAME,
            ),
        ]);
    }
    /**初始化英雄角色*/
    public async initHero(){
        await app.heroRuntimeData.ensureInitialized();

        const playNode = await app.loadResMgr.loadAsset<Prefab>(
            'prefab/battle/entity/player',
            Prefab
        );

        const player = instantiate(playNode);

        this.views['entityRoot'].addChild(player);

        player.setWorldPosition(this._heroSpawnPosition);

        const useHeroId = app.userModel.useHeroId;
        const heroData = app.heroRuntimeData.getHeroRuntime(useHeroId);

        /** 首关职业决定完整动画预制体，装备、旧技能和成长仍归局外英雄。 */
        const appearance = app.combatData.cityHeroId === 0 ? heroData
            : app.heroRuntimeData.getHeroRuntime(app.combatData.cityHeroId);
        await this.loadRes(appearance.prefab, appearance.bundle, player);

        // 加载完成后再执行
        const playerScript = player.addComponent(HeroController);
        playerScript.heroData = heroData;

        playerScript.initUI();
        if (app.combatData.useCityRifle) await playerScript.equipCityRifle();

        if (typeof this._mapData.daytime !== 'boolean') {
            throw new Error(`[MapInitSystems] 地图昼夜配置非法: mapId=${app.combatData.mapId}, daytime=${this._mapData.daytime}`);
        }
        if (this._mapData.daytime === false) {
            await this.initPlayerNightVisual(player);
        }

        // const monsetrScript = this.views['enemy'].addComponent(UnitController);
        // monsetrScript.enemyId = 1;
        // monsetrScript.initUI();
    }

    /** 初始化角色火把及分别位于地图层与子弹层的火把光晕 */
    private async initPlayerNightVisual(player: Node) {
        /** 角色火把与双层火把光晕预制体 */
        const [torchPrefab, mapFireLightPrefab, bulletFireLightPrefab] = await Promise.all([
            app.loadResMgr.loadAsset<Prefab>(
                'commonHero/prefab/huoba',
                Prefab,
                'battleCommon',
            ),
            app.loadResMgr.loadAsset<Prefab>(
                'commonHero/prefab/playerFireLight',
                Prefab,
                'battleCommon',
            ),
            app.loadResMgr.loadAsset<Prefab>(
                'commonHero/prefab/playerFireLight_2',
                Prefab,
                'battleCommon',
            ),
        ]);
        /** 角色手部火把 */
        const torch = instantiate(torchPrefab);
        const handNode = player
            .getChildByName('hero')
            .getChildByName('root')
            .getChildByName('heroAnim')
            .getChildByName('hand');
        handNode.addChild(torch);
        torch.setPosition(0, 0, 0);
        /** 地图层火把光晕 */
        const mapFireLight = instantiate(mapFireLightPrefab);
        /** 子弹层火把光晕 */
        const bulletFireLight = instantiate(bulletFireLightPrefab);
        this.views['mapLightRoot'].addChild(mapFireLight);
        this.views['bulletRoot'].addChild(bulletFireLight);

        app.combatData.unitRegistrySystem.registerUnitPositionSyncNodes(
            player,
            [mapFireLight, bulletFireLight],
        );
    }

    /**动态加载资源*/
    public async loadRes(url:string, bundleName:string, parent:Node){

        await app.loadResMgr.loadBundle(bundleName);

        const prefab = await app.loadResMgr.loadAsset<Prefab>(url, Prefab, bundleName);
        const node = instantiate(prefab);
        parent.addChild(node);
        node.setPosition(0, 0, 0);
    }

    /** 预加载本局玩家与敌人会用到的子弹与命中特效 */
    private _preloadBattleBulletPools(registerTaskList: Promise<void>[]) {
        /** 本局子弹预热配置列表 */
        const battleBulletDataList = this._collectBattleBulletDataList();
        /** 子弹配置表 */
        const bulletTable = app.dataConfig.getTable<Record<string, any>>('bulletData');
        /** 命中特效回退配置索引 */
        const hitEffectFallbackConfigMap = this._buildHitEffectFallbackConfigMap(bulletTable);
        /** 已注册的子弹对象池键集合 */
        const registeredBulletKeySet: Set<string> = new Set<string>();
        /** 命中特效配置索引 */
        const hitEffectConfigMap: Map<string, { prefabPath: string; bundleName: string; warmCount: number }> = new Map();
        for (let i = 0; i < battleBulletDataList.length; i++) {
            /** 当前子弹预热配置 */
            const battleBulletConfig = battleBulletDataList[i];
            /** 当前子弹配置 */
            const bulletData = battleBulletConfig.bulletData;
            /** 当前子弹对象池键 */
            const bulletKey = this._readRequiredStringField(bulletData, 'key', 'MapInitSystems 子弹配置');
            if (!registeredBulletKeySet.has(bulletKey)) {
                /** 减半后的当前子弹初始预热数量 */
                const bulletWarmCount = Math.ceil(battleBulletConfig.warmCount * 0.5);
                registerTaskList.push(
                    app.objectPoolManager.registerConfigByPath(
                        bulletKey,
                        this._readRequiredStringField(bulletData, 'prefab', 'MapInitSystems 子弹配置'),
                        bulletWarmCount,
                        100,
                        this._readRequiredStringField(bulletData, 'bundle', 'MapInitSystems 子弹配置'),
                        this._readRequiredStringField(bulletData, 'scriptName', 'MapInitSystems 子弹配置'),
                    )
                );
                registeredBulletKeySet.add(bulletKey);
            }

            this._mergeHitEffectConfig(
                hitEffectConfigMap,
                hitEffectFallbackConfigMap,
                bulletData,
                Math.ceil(battleBulletConfig.warmCount * 0.5),
            );
        }

        const hitEffectKeyList = Array.from(hitEffectConfigMap.keys());
        for (let i = 0; i < hitEffectKeyList.length; i++) {
            /** 当前命中特效对象池键 */
            const hitEffectKey = hitEffectKeyList[i];
            /** 当前命中特效配置 */
            const hitEffectConfig = hitEffectConfigMap.get(hitEffectKey);
            if (!hitEffectConfig) {
                throw new Error(`[MapInitSystems] 命中特效配置读取失败: hitKey=${hitEffectKey}`);
            }
            registerTaskList.push(
                app.objectPoolManager.registerConfigByPath(
                    hitEffectKey,
                    hitEffectConfig.prefabPath,
                    hitEffectConfig.warmCount,
                    100,
                    hitEffectConfig.bundleName,
                    '',
                    PoolCapacityPolicy.REUSE_OLDEST,
                )
            );
        }
    }

    /** 构建命中特效回退配置索引，消除对子弹注册顺序的隐式依赖 */
    private _buildHitEffectFallbackConfigMap(bulletTable: Record<string, any>) {
        /** 命中特效回退配置索引 */
        const hitEffectFallbackConfigMap: Map<string, { prefabPath: string; bundleName: string }> = new Map();
        /** 子弹配置键列表 */
        const bulletKeyList = Object.keys(bulletTable);
        for (let i = 0; i < bulletKeyList.length; i++) {
            /** 当前子弹配置 */
            const bulletData = bulletTable[bulletKeyList[i]];
            /** 当前命中特效对象池键 */
            const hitEffectKey = String(bulletData.hitKey || '').trim();
            if (!hitEffectKey) {
                continue;
            }
            if (hitEffectFallbackConfigMap.has(hitEffectKey)) {
                continue;
            }

            /** 当前命中特效预制体路径 */
            const hitPrefabPath = String(bulletData.hitPrefab || '').trim();
            if (!hitPrefabPath) {
                continue;
            }

            /** 当前资源包名 */
            const bundleName = this._readRequiredStringField(bulletData, 'bundle', 'MapInitSystems 子弹命中特效回退配置');
            hitEffectFallbackConfigMap.set(hitEffectKey, {
                prefabPath: hitPrefabPath,
                bundleName: bundleName,
            });
        }
        return hitEffectFallbackConfigMap;
    }

    /** 收集可生成单位及当前地图事件所需的子弹配置。 */
    private _collectBattleBulletDataList() {
        /** 子弹配置表 */
        const bulletTable = app.dataConfig.getTable<Record<string, any>>('bulletData');
        /** 怪物配置表 */
        const unitTable = app.dataConfig.getTable<Record<string, any>>('unitData');
        /** 建筑配置表 */
        const buildingTable = app.dataConfig.getTable<Record<string, any>>('buildingData');
        /** 当前地图统一波次配置表 */
        const spawnWaveTable = app.dataConfig.getTable<Record<string, any>>(String(this._mapData.spawnWave));

        /** 本局全部子弹预热配置列表 */
        const battleBulletDataList: Array<{ bulletData: any; warmCount: number }> = [];

        /** 生态、支线、召唤和GM都可能生成波次原表以外的单位，按单位引用收集弹丸依赖。 */
        for (const unitId of Object.keys(unitTable)) {
            /** 当前可生成单位的配置，不预加载单位自身预制体。 */
            const unitData = unitTable[unitId];
            // 主动及附加弹幕共用Boss弹丸，提前注册，战斗内不临时加载资源。
            if (unitData.unitType === 'boss' || (unitData.useSkill !== undefined
                && unitData.useSkill.some((id: number) => [101, 103, 104, 106, 108, 109].includes(id)))) {
                this._pushBulletDataById(battleBulletDataList, bulletTable, 2, `环形弹幕 unitId=${unitId}`, 24);
            }
            // 散弹及附加散弹需同时预热母弹资源，分裂爆炸复用母弹的命中特效池。
            if (unitData.unitType === 'boss' || (unitData.useSkill !== undefined
                && unitData.useSkill.some((id: number) => [104, 106, 109].includes(id)))) {
                this._pushBulletDataById(battleBulletDataList, bulletTable, 3, `散弹母弹 unitId=${unitId}`, 20);
            }
            this._pushBulletDataById(
                battleBulletDataList,
                bulletTable,
                Number(unitData.useBulletId),
                `单位 unitId=${unitId}`,
                20,
            );
        }

        /** 地图事件中的建筑弹丸仍按当前波次收集。 */
        const spawnWaveKeyList = Object.keys(spawnWaveTable);
        for (let i = 0; i < spawnWaveKeyList.length; i++) {
            /** 当前波次键 */
            const waveKey = spawnWaveKeyList[i];
            /** 当前波次配置 */
            const waveData = spawnWaveTable[waveKey];
            /** 当前波次事件对象编号列表 */
            const spawnIdList = waveData.eventPool;
            if (spawnIdList === undefined) {
                continue;
            }
            if (!Array.isArray(spawnIdList)) {
                throw new Error(`[MapInitSystems] 波次事件对象配置不是数组: table=${this._mapData.spawnWave}, wave=${waveKey}`);
            }
            for (let j = 0; j < spawnIdList.length; j++) {
                /** 当前对象ID */
                const spawnId = Number(spawnIdList[j]);
                /** 当前对象类型 */
                const spawnType = resolveMapDropSpawnType(spawnId);
                if (spawnType === 'item') {
                    continue;
                }
                if (spawnType === 'building') {
                    /** 当前建筑配置 */
                    const buildingData = buildingTable[String(spawnId)];
                    if (!buildingData) {
                        throw new Error(`[MapInitSystems] 波次事件关联建筑配置不存在: table=${this._mapData.spawnWave}, wave=${waveKey}, buildingId=${spawnId}`);
                    }
                    this._pushBulletDataById(
                        battleBulletDataList,
                        bulletTable,
                        Number(buildingData.useBulletId),
                        `地图事件建筑 buildingId=${spawnId}`,
                        20,
                    );
                    continue;
                }
                /** 当前单位配置 */
                const unitData = unitTable[String(spawnId)];
                if (!unitData) {
                    throw new Error(`[MapInitSystems] 波次事件关联单位配置不存在: table=${this._mapData.spawnWave}, wave=${waveKey}, unitId=${spawnId}`);
                }
                this._pushBulletDataById(
                    battleBulletDataList,
                    bulletTable,
                    Number(unitData.useBulletId),
                    `地图事件单位 unitId=${spawnId}`,
                    20,
                );
            }
        }

        return battleBulletDataList;
    }

    /** 按子弹ID压入本局子弹配置列表 */
    private _pushBulletDataById(
        battleBulletDataList: Array<{ bulletData: any; warmCount: number }>,
        bulletTable: Record<string, any>,
        bulletId: number,
        sourceLabel: string,
        warmCount: number,
    ) {
        if (!Number.isFinite(bulletId) || bulletId <= 0) {
            return;
        }

        /** 当前子弹配置 */
        const bulletData = bulletTable[String(bulletId)];
        if (!bulletData) {
            throw new Error(`[MapInitSystems] ${sourceLabel} 关联子弹配置不存在: bulletId=${bulletId}`);
        }
        battleBulletDataList.push({
            bulletData: bulletData,
            warmCount: warmCount,
        });
    }

    /** 合并命中特效配置并校验复用关系 */
    private _mergeHitEffectConfig(
        hitEffectConfigMap: Map<string, { prefabPath: string; bundleName: string; warmCount: number }>,
        hitEffectFallbackConfigMap: Map<string, { prefabPath: string; bundleName: string }>,
        bulletData: any,
        warmCount: number,
    ) {
        /** 当前命中特效对象池键 */
        const hitEffectKey = this._readRequiredStringField(bulletData, 'hitKey', 'MapInitSystems 子弹命中特效配置');
        /** 当前命中特效预制体路径 */
        let hitPrefabPath = String(bulletData.hitPrefab || '').trim();
        /** 当前资源包名 */
        let bundleName = this._readRequiredStringField(bulletData, 'bundle', 'MapInitSystems 子弹命中特效配置');
        /** 当前命中特效回退配置 */
        const fallbackConfig = hitEffectFallbackConfigMap.get(hitEffectKey);
        if (!hitPrefabPath) {
            if (fallbackConfig) {
                hitPrefabPath = fallbackConfig.prefabPath;
                bundleName = fallbackConfig.bundleName;
            }
        }
        /** 当前命中特效预热数量 */
        const hitWarmCount = warmCount;
        /** 已存在的命中特效配置 */
        const existedConfig = hitEffectConfigMap.get(hitEffectKey);
        if (existedConfig) {
            if (hitPrefabPath) {
                if (existedConfig.prefabPath !== hitPrefabPath) {
                    throw new Error(`[MapInitSystems] 命中特效复用配置冲突: hitKey=${hitEffectKey}, existedPrefab=${existedConfig.prefabPath}, currentPrefab=${hitPrefabPath}`);
                }
                if (existedConfig.bundleName !== bundleName) {
                    throw new Error(`[MapInitSystems] 命中特效资源包配置冲突: hitKey=${hitEffectKey}, existedBundle=${existedConfig.bundleName}, currentBundle=${bundleName}`);
                }
            }
            if (hitWarmCount > existedConfig.warmCount) {
                existedConfig.warmCount = hitWarmCount;
            }
            return;
        }

        if (!hitPrefabPath) {
            throw new Error(`[MapInitSystems] 首次注册命中特效缺少 hitPrefab: bulletKey=${bulletData.key}, hitKey=${hitEffectKey}`);
        }

        hitEffectConfigMap.set(hitEffectKey, {
            prefabPath: hitPrefabPath,
            bundleName: bundleName,
            warmCount: hitWarmCount,
        });
    }

    /** 读取必填字符串字段 */
    private _readRequiredStringField(rawData: any, fieldName: string, sourceLabel: string) {
        const fieldValue = String(rawData[fieldName] || '').trim();
        if (!fieldValue) {
            throw new Error(`[${sourceLabel}] 缺少 ${fieldName}: dataKey=${rawData.key || rawData.name || 'unknown'}`);
        }
        return fieldValue;
    }

    /** 初始化地图寻路系统 */
    public initMapPathfindingSystems(mapWidth: number, mapHeight: number){
        const script = this.node.addComponent(PathfindingSystems);
        app.combatData.mapPathfindingSystems = script;
        script.initUI([mapWidth, mapHeight]);
        // script.showDebugGrid();
    }

    /** 初始化玩家中心局部流场 */
    public initLocalFlowFieldManager() {
        const script = this.node.addComponent(LocalFlowFieldManager);
        app.combatData.localFlowFieldManager = script;
        script.initialize(app.combatData.playerCollisionSystem, app.combatData.heroData.node, true);
    }

    /** 初始化玩家几何碰撞系统 */
    public initPlayerCollisionSystem() {
        /** 玩家碰撞系统实例 */
        const script = this.node.addComponent(PlayerCollisionSystem);
        app.combatData.playerCollisionSystem = script;
        script.initUI();
        script.clearObstacle();
    }

    /** 初始化单位注册系统 */
    public initBattleSpatialHashSystem() {
        const script = this.node.addComponent(BattleSpatialHashSystem);
        app.combatData.battleSpatialHashSystem = script;
        script.initUI();
    }

    /** 初始化单位注册系统 */
    public initUnitRegistrySystem() {
        const script = this.node.addComponent(UnitRegistrySystem);
        app.combatData.unitRegistrySystem = script;
        script.initUI();
    }

    /** 初始化掉落注册系统 */
    public initDropRegistrySystem() {
        const script = this.node.addComponent(DropRegistrySystem);
        app.combatData.dropRegistrySystem = script;
        script.initUI();
    }

    /** 初始化战斗效果执行系统 */
    public initBattleEffectSystem() {
        const script = this.node.addComponent(BattleEffectSystem);
        app.combatData.battleEffectSystem = script;
        script.initUI();
    }

    /** 初始化战斗状态视觉特效系统 */
    public initBattleStatusVfxSystem() {
        const script = this.node.addComponent(BattleStatusVfxSystem);
        app.combatData.battleStatusVfxSystem = script;
        script.initUI();
    }

    /** 初始化物品效果入口系统 */
    public initBattleItemSystem() {
        const script = this.node.addComponent(BattleItemSystem);
        app.combatData.battleItemSystem = script;
        script.initUI();
    }

    /** 初始化技能效果入口系统 */
    public initBattleSkillSystem() {
        const script = this.node.addComponent(BattleSkillSystem);
        app.combatData.battleSkillSystem = script;
        script.initUI();
    }

    /** 初始化战斗分帧调度器 */
    public initBattleFrameScheduler() {
        const script = this.node.addComponent(BattleFrameScheduler);
        app.combatData.battleFrameScheduler = script;
        script.initUI();
        app.objectPoolManager.bindBattleFrameScheduler(script);
    }

    /** 初始化普通怪距离分层 AI 调度器 */
    public initEnemyAiScheduler() {
        const script = this.node.addComponent(EnemyAiScheduler);
        app.combatData.enemyAiScheduler = script;
        script.initUI();
    }

    /** 初始化战斗单位统一移动调度器 */
    public initUnitMovementSystem() {
        /** 战斗单位统一移动调度组件 */
        const script = this.node.addComponent(UnitMovementSystem);
        app.combatData.unitMovementSystem = script;
    }

    /** 初始化伤害飘字分帧系统 */
    public initDamageNumberSystem() {
        const script = this.node.addComponent(DamageNumberSystem);
        app.combatData.damageNumberSystem = script;
    }

    /** 初始化战斗镜头系统 */
    public initBattleCameraSystem() {
        /** 英雄主相机节点 */
        const cameraNode = app.combatData.heroData.node.getChildByName('mainCamera');
        /** 当前镜头系统脚本 */
        let script = cameraNode.getComponent(BattleCameraSystem);
        if (script === null) {
            script = cameraNode.addComponent(BattleCameraSystem);
        }
        app.combatData.battleCameraSystem = script;
        script.initUI();
    }

    /** 初始化战斗单位视觉裁剪系统 */
    public initBattleVisualCullingSystem() {
        const script = this.node.addComponent(BattleVisualCullingSystem);
        app.combatData.battleVisualCullingSystem = script;
        script.initUI();
        if (this._streamingWorld !== null) {
            this._streamingWorld.setVisualCullingRegistry(script);
        }
    }

    /** 初始化 2D 排序系统 */
    public initSorting2DSystem() {
        const script = this.node.addComponent(Sorting2DSystem);
        app.combatData.sorting2DSystem = script;
        script.initWithEntityRoot(this.views['entityRoot']);
    }

    /** 初始化关卡怪物生成系统 */
    public async initEnemySpawnerSystems(){
        const script = this.node.addComponent(EnemySpawnSystems);
        app.combatData.enemySpawnSystems = script;
        script.initUI({
            mapId: app.combatData.mapId,
        });
        await script.waitUntilReady();
    }

    /** 初始化角色遮挡物半透明系统 */
    public initBattleOcclusionFadeSystem() {
        if (this._streamingWorld === null) {
            return;
        }
        /** 遮挡物半透明系统 */
        const script = this.node.addComponent(BattleOcclusionFadeSystem);
        script.initUI();
        this._streamingWorld.setOcclusionFadeRegistry(script);
    }

    /** 初始化地图随机事件系统 */
    public async initMapDropSystems() {
        const script = this.node.addComponent(MapDropSystems);
        script.initUI({
            mapId: app.combatData.mapId,
        });
        await script.waitUntilReady();
    }

    /** 新局先随机出生地块，再随机其安全区内的位置；续局恢复原局记录 */
    private initWorldGenerationState() {
        if (app.combatData.mapId === 0) {
            app.combatData.worldSeed = deriveSeed(9527, 'map_0');
            app.combatData.spawnChunk = { x: 0, y: 0 };
            this._heroSpawnPosition.set(0, 0, 0);
        } else if (app.battleSaveSystem.hasPendingResume) {
            app.combatData.worldSeed = app.battleSaveSystem.pendingWorldSeed;
            app.combatData.spawnChunk = { ...app.battleSaveSystem.pendingSpawnChunk };
            /** 旧存档没有坐标时沿用当时的原点出生规则 */
            const position = app.battleSaveSystem.pendingHeroWorldPosition;
            if (position === undefined) {
                this._heroSpawnPosition.set(0, 0, 0);
            } else {
                this._heroSpawnPosition.set(position.x, position.y, position.z);
            }
        } else {
            app.combatData.worldSeed = deriveSeed(9527, `map_${app.combatData.mapId}`);
            app.combatData.spawnChunk = {
                x: Math.floor(Math.random() * (SPAWN_CHUNK_RANGE * 2 + 1)) - SPAWN_CHUNK_RANGE,
                y: Math.floor(Math.random() * (SPAWN_CHUNK_RANGE * 2 + 1)) - SPAWN_CHUNK_RANGE,
            };
            /** 非种子随机方向，同关卡重新挑战也会重新抽取 */
            const angle = Math.random() * Math.PI * 2;
            /** 预留角色碰撞余量，出生点限制在安全圆的内部 */
            const radius = Math.sqrt(Math.random()) * SPAWN_SAFE_RADIUS * 0.7;
            this._heroSpawnPosition.set(app.combatData.spawnChunk.x * CHUNK_SIZE + Math.cos(angle) * radius,
                app.combatData.spawnChunk.y * CHUNK_SIZE + Math.sin(angle) * radius, 0);
        }
    }

    /** 初始化动态九宫格程序化世界 */
    private async initProceduralWorld(mapPrefab: Prefab, mapBundleName: string, cityRoads?: CityRoadLayout) {
        /** 当前地图预制体目录内的全部资源 */
        const mapPrefabList = await app.loadResMgr.preloadBundleDir<Prefab>(mapBundleName, 'prefab', Prefab);
        /** 树木预制体列表 */
        const treePrefabList = this.collectProceduralPrefabList(mapPrefabList, /^tree_(\d+)$/);
        /** 石头预制体列表 */
        const stonePrefabList = this.collectProceduralPrefabList(mapPrefabList, /^stone_(\d+)$/);
        /** 草丛预制体列表 */
        const grassPrefabList = this.collectProceduralPrefabList(mapPrefabList, /^grass_(\d+)$/);
        /** 当前地图对象池键前缀 */
        const poolKeyPrefix = `pcg_${mapBundleName}`;
        /** 程序化地形对象池键名列表 */
        const mapPoolKey = `${poolKeyPrefix}_map`;
        const terrainPoolKeyList: string[] = [mapPoolKey];
        app.objectPoolManager.registerConfig(mapPoolKey, mapPrefab, 9, 100);
        this.registerProceduralPrefabPoolList(terrainPoolKeyList, treePrefabList, poolKeyPrefix, 225, 1200);
        this.registerProceduralPrefabPoolList(terrainPoolKeyList, stonePrefabList, poolKeyPrefix, 225, 1500);
        this.registerProceduralPrefabPoolList(terrainPoolKeyList, grassPrefabList, poolKeyPrefix, 20, 600);
        if (cityRoads !== undefined) {
            /** 两种道路和三种建筑都使用同一个地形对象池入口。 */
            const roads = this.collectProceduralPrefabList(mapPrefabList, /^road_[12]$/);
            const buildings = this.collectProceduralPrefabList(mapPrefabList, /^architecture_[123]$/);
            if (roads.length !== 2 || buildings.length !== 3) {
                throw new Error('[MapInitSystems] map_3 道路或建筑预制体缺失');
            }
            this.registerProceduralPrefabPoolList(terrainPoolKeyList, roads, poolKeyPrefix, 36, 96);
            this.registerProceduralPrefabPoolList(terrainPoolKeyList, buildings, poolKeyPrefix, 81, 180);
        }
        await app.objectPoolManager.waitForRegisteredPoolWarmup(terrainPoolKeyList, (completedCount: number, totalCount: number) => {
            app.uiMgr.setLoadingGameWindowDescription(`正在生成地形 (${completedCount}/${totalCount})...`);
        });
        app.uiMgr.setLoadingGameWindowDescription('正在生成初始地形...');
        this._streamingWorld = new ChunkStreamingWorld({
            openChunksOnly: app.combatData.isEndlessMode,
            cityRoads,
            mapRoot: this.views['mapRoot'],
            entityRoot: this.views['entityRoot'],
            mapPrefab: mapPrefab,
            mapPoolKey: mapPoolKey,
            prefabSet: { poolKeyPrefix, treePrefabList, stonePrefabList, grassPrefabList },
            showDebug: this._showWorldGenerationDebug,
            spawnPooledNode: (poolKey: string, parent: Node) => app.objectPoolManager.spawnImmediately(poolKey, parent),
            recyclePooledNode: (poolKey: string, node: Node) => app.objectPoolManager.recycle(poolKey, node),
            onChunkGenerated: (coordinate, instanceId) => this._treasureBoxSystem.onChunkGenerated(coordinate, instanceId),
            onChunkUnloading: instanceId => this._treasureBoxSystem.onChunkUnloading(instanceId),
            obstacleRegistry: {
                register: (sourceId: string, worldPoints: Vec2[]) => {
                    app.combatData.playerCollisionSystem.registerObstacle(sourceId, worldPoints);
                },
                unregister: (sourceId: string) => {
                    app.combatData.playerCollisionSystem.unregisterObstacle(sourceId);
                },
            },
        });
        this._treasureBoxSystem.bindStreamingWorld(this._streamingWorld);
        app.combatData.chunkStreamingWorld = this._streamingWorld;
        this._streamingWorld.initialize(app.combatData.worldSeed, this._heroSpawnPosition.x, this._heroSpawnPosition.y,
            app.combatData.spawnChunk.x, app.combatData.spawnChunk.y);
        this._streamingWorld.completeInitialChunkGenerationDuringLoading();
        return [];
    }

    /** 按命名规则收集并稳定排序程序化预制体 */
    private collectProceduralPrefabList(prefabList: readonly Prefab[], namePattern: RegExp) {
        /** 匹配命名规则的预制体列表 */
        const matchedPrefabList = prefabList.filter((prefab) => namePattern.test(prefab.name));
        matchedPrefabList.sort((left, right) => {
            const leftIndex = Number(left.name.substring(left.name.lastIndexOf('_') + 1));
            const rightIndex = Number(right.name.substring(right.name.lastIndexOf('_') + 1));
            return leftIndex - rightIndex;
        });
        return matchedPrefabList;
    }

    /** 注册单类程序化预制体对象池 */
    private registerProceduralPrefabPoolList(
        terrainPoolKeyList: string[],
        prefabList: readonly Prefab[],
        poolKeyPrefix: string,
        totalWarmCount: number,
        totalMaxCount: number,
    ) {
        if (prefabList.length === 0) {
            return;
        }
        /** 单个预制体的预热数量 */
        const warmCount = Math.ceil(totalWarmCount / prefabList.length);
        /** 单个预制体的最大缓存数量 */
        const maxCount = Math.ceil(totalMaxCount / prefabList.length);
        for (let index = 0; index < prefabList.length; index++) {
            const poolKey = `${poolKeyPrefix}_${prefabList[index].name}`;
            terrainPoolKeyList.push(poolKey);
            app.objectPoolManager.registerConfig(poolKey, prefabList[index], warmCount, maxCount);
        }
    }

    /** 初始化玩家驱动的地块流送系统 */
    private initChunkStreamingSystem() {
        /** 地块流送组件 */
        const streamingSystem = this.node.addComponent(ChunkStreamingSystem);
        streamingSystem.initialize(this._streamingWorld, app.combatData.heroData.node, app.combatData.battleFrameScheduler);
        this._chunkStreamingSystem = streamingSystem;
    }

}
