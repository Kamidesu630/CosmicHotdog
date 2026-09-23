import { _decorator, instantiate, Node, PolygonCollider2D, Prefab, UITransform, Vec2, Vec3 } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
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
import { BuildingController, BuildingData, BuildingInitParams } from '../../entity/building/buildingController';
import { BuildingMarker } from '../../entity/building/buildingMarker';
import { PathfindingSystems } from './pathfindingSystems/pathfindingSystems';
import { PlayerCollisionSystem } from './playerCollisionSystem';
import { BattlePauseReason, BattlePauseSystem } from './battlePauseSystem';
import { BattleTimeSystem } from './battleTimeSystem';
import { BattleFrameScheduler } from './battleFrameScheduler';
import { EnemyAiScheduler } from './enemyAiScheduler';
import { DamageNumberSystem } from './damageNumberSystem';
import { BattleSpatialHashSystem } from './battleSpatialHashSystem';
import { BattleVisualCullingSystem } from './battleVisualCullingSystem';
import { BattleOcclusionFadeSystem } from './battleOcclusionFadeSystem';
import { getDropItemPoolKey } from '../common/dropItem';
import { ChunkStreamingWorld } from './mapGeneration/chunkStreamingWorld';
import { CHUNK_SIZE, sampleChunkTypeWeight } from './mapGeneration/worldGenerationRules';
import { ChunkStreamingSystem } from './chunkStreamingSystem';
import { LocalFlowFieldManager } from './localFlowField/localFlowFieldManager';
import { MONSTER_DIRECT_CHASE_PERFORMANCE_TEST } from './localFlowField/localFlowFieldTypes';

const { ccclass } = _decorator;

/** 地图预制体在地图资源包内的固定路径 */
const MAP_PREFAB_PATH = 'prefab/map';

/** 性能测试期间暂停程序化地形注册到玩家碰撞系统 */
const PROCEDURAL_TERRAIN_PLAYER_COLLISION_REGISTRATION_PAUSED = false;

@ccclass('MapInitSystems')
export class MapInitSystems extends BaseWindow {
    private _mapData:any = null;
    /** 地图初始化任务 */
    private _initMapTask: Promise<void> = null;
    /** 动态九宫格世界 */
    private _streamingWorld: ChunkStreamingWorld = null;
    /** 玩家驱动的地块流送组件 */
    private _chunkStreamingSystem: ChunkStreamingSystem = null;
    /** 战斗系统是否已经显式关闭 */
    private _isBattleSystemsShutdown: boolean = false;
    /** 测试用世界 Seed */
    private _worldSeed: number = 9527;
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
        if (this._chunkStreamingSystem !== null) {
            this._chunkStreamingSystem.shutdown();
            this._chunkStreamingSystem = null;
            return;
        }
        if (this._streamingWorld !== null) {
            this._streamingWorld.clear();
        }
    }

    /**初始化地图*/
    public async initMap(){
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

        const mapBundleName = this._mapData.bundle;
        await app.loadResMgr.loadBundle(mapBundleName);

        const mapPrefab = await app.loadResMgr.loadAsset<Prefab>(MAP_PREFAB_PATH, Prefab, mapBundleName);
        app.combatData.isTargetRangeActive = false;

        this.initSorting2DSystem();
        this.initBattleSpatialHashSystem();
        this.initUnitRegistrySystem();
        this.initDropRegistrySystem();
        this.initBattleEffectSystem();
        this.initBattleStatusVfxSystem();
        this.initBattleItemSystem();
        this.initBattleFrameScheduler();
        this.initEnemyAiScheduler();
        this.initDamageNumberSystem();
        this.initBattleSkillSystem();
        this.initMapPathfindingSystems(CHUNK_SIZE, CHUNK_SIZE);
        this.initPlayerCollisionSystem();
        await this.initProceduralWorld(mapPrefab, mapBundleName);
        await this.initHero();
        this.initLocalFlowFieldManager();
        this.initChunkStreamingSystem();
        this.initBattleCameraSystem();
        await this.loadObjectPool();
        await this.initEnemySpawnerSystems();
        this.initBattleVisualCullingSystem();
        this.initBattleOcclusionFadeSystem();
        await this.initMapDropSystems();
        if (app.battleSaveSystem.hasPendingResume) {
            await app.battleSaveSystem.restorePendingBattle();
        }
        if (app.directPlayMgr.isActive && !app.directPlayMgr.hasPlayerEntered) {
            app.combatData.battlePauseSystem.resetToPaused(BattlePauseReason.DIRECT_AD);
        } else {
            app.combatData.battlePauseSystem.resetToRunning();
        }
    }

    /**对象池预热*/
    public async loadObjectPool(){
        await app.itemRuntimeData.ensureInitialized();

        /** 对象池注册任务列表 */
        const registerTaskList: Promise<void>[] = [];
        //动态预加载血条
        registerTaskList.push(app.objectPoolManager.registerConfigByPath('heroHpBar','prefab/common/heroHpBar',1,1,'battleCommon','HeroHpBar'));
        //怪物血条
        registerTaskList.push(app.objectPoolManager.registerConfigByPath('enemyHpBar','prefab/common/enemyHpBar',10,100,'battleCommon','EnemyHpBar'));
        //动态预加载 Boss 顶部血条
        registerTaskList.push(app.objectPoolManager.registerConfigByPath('bossHp','prefab/common/bossHp',2,100,'battleCommon','BossHpBar'));
        //动态预加载可视化数值
        registerTaskList.push(app.objectPoolManager.registerConfigByPath('critNormal','prefab/common/critNormal',15,100,'battleCommon','ShowNumber'));
        registerTaskList.push(app.objectPoolManager.registerConfigByPath('critRed','prefab/common/critRed',15,100,'battleCommon','ShowNumber'));
        //预加载通用命中特效
        registerTaskList.push(app.objectPoolManager.registerConfigByPath('commonHitEffect','common/prefab/commonHitEffect',10,100,app.skillRuntimeData.getSharedSkillBundle()));
        //预加载死亡文字特效
        registerTaskList.push(app.objectPoolManager.registerConfigByPath('overDead','prefab/effect/overDead',1,100,'battleCommon','EffectPlayAnim'));
        // 预加载 Boss 掉落金色光柱特效
        registerTaskList.push(app.objectPoolManager.registerConfigByPath('bossDropGoldLine','prefab/effect/goldLine',10,100,'battleCommon'));
        //预加载单位死亡灰烬特效
        registerTaskList.push(app.objectPoolManager.registerConfigByPath('ashes','common/prefab/ashes',15,100,'enemy','EffectPlayAnim'));
        //预加载方尖碑
        registerTaskList.push(app.objectPoolManager.registerConfigByPath('stele','prefab/common/stele',1,100,'battleCommon'));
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
        await Promise.all(registerTaskList);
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

        player.setWorldPosition(0, 0, 0);

        const useHeroId = app.userModel.useHeroId;
        const heroData = app.heroRuntimeData.getHeroRuntime(useHeroId);

        // 等待资源加载完成
        await this.loadRes(heroData.prefab, heroData.bundle, player);

        // 加载完成后再执行
        const playerScript = player.addComponent(HeroController);
        playerScript.heroData = heroData;

        playerScript.initUI();

        if (typeof this._mapData.daytime !== 'boolean') {
            throw new Error(`[MapInitSystems] 地图昼夜配置非法: mapId=${app.combatData.mapId}, daytime=${this._mapData.daytime}`);
        }
        if (this._mapData.daytime === false) {
            await this.initPlayerNightVisual(player, heroData.bundle);
        }

        // const monsetrScript = this.views['enemy'].addComponent(UnitController);
        // monsetrScript.enemyId = 1;
        // monsetrScript.initUI();
    }

    /** 初始化角色火把及分别位于地图层与子弹层的火把光晕 */
    private async initPlayerNightVisual(player: Node, playerBundleName: string) {
        /** 角色火把与双层火把光晕预制体 */
        const [torchPrefab, mapFireLightPrefab, bulletFireLightPrefab] = await Promise.all([
            app.loadResMgr.loadAsset<Prefab>(
                'common/prefab/huoba',
                Prefab,
                playerBundleName,
            ),
            app.loadResMgr.loadAsset<Prefab>(
                'common/prefab/playerFireLight',
                Prefab,
                playerBundleName,
            ),
            app.loadResMgr.loadAsset<Prefab>(
                'common/prefab/playerFireLight_2',
                Prefab,
                playerBundleName,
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

    /** 收集本局玩家与敌人会用到的子弹配置 */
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

        const spawnWaveKeyList = Object.keys(spawnWaveTable);
        for (let i = 0; i < spawnWaveKeyList.length; i++) {
            /** 当前波次键 */
            const waveKey = spawnWaveKeyList[i];
            /** 当前波次配置 */
            const waveData = spawnWaveTable[waveKey];
            /** 当前波次怪物ID列表 */
            const enemyIdList = waveData.enemyId;
            if (!Array.isArray(enemyIdList)) {
                throw new Error(`[MapInitSystems] 刷怪怪物配置不是数组: table=${this._mapData.spawnWave}, wave=${waveKey}`);
            }
            for (let j = 0; j < enemyIdList.length; j++) {
                /** 当前怪物ID */
                const enemyId = Number(enemyIdList[j]);
                /** 当前怪物配置 */
                const unitData = unitTable[String(enemyId)];
                if (!unitData) {
                    throw new Error(`[MapInitSystems] 刷怪关联怪物配置不存在: table=${this._mapData.spawnWave}, wave=${waveKey}, enemyId=${enemyId}`);
                }

                this._pushBulletDataById(
                    battleBulletDataList,
                    bulletTable,
                    Number(unitData.useBulletId),
                    `关卡怪物 enemyId=${enemyId}`,
                    20,
                );
            }
        }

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
        /** 性能测试期间保留系统实例，但暂停后续逐帧寻路计算 */
        script.enabled = !MONSTER_DIRECT_CHASE_PERFORMANCE_TEST;
    }

    /** 初始化玩家几何碰撞系统 */
    public initPlayerCollisionSystem() {
        /** 玩家碰撞系统实例 */
        const script = this.node.addComponent(PlayerCollisionSystem);
        app.combatData.playerCollisionSystem = script;
        script.initUI();
        script.disableMapBounds();
        script.clearObstacle();
    }

    /**
     * 初始化地图地形禁行区域
     * 规则：
     * - 仅地图 prefab 根节点上挂载的 PolygonCollider2D 视为禁行区，不区分启用状态；
     * - 地图禁行区按原始命中格严格生效，不走建筑占地那套规则化补齐逻辑；
     * - 未配置任何 PolygonCollider2D 时，保持整张地图矩形区域默认可走。
     */
    public initMapTerrainWalkableArea(mapNode: Node) {
        /** 地图根节点上的全部多边形碰撞器 */
        const polygonColliderList = mapNode.getComponents(PolygonCollider2D);
        if (polygonColliderList.length <= 0) {
            return;
        }

        /** 寻路系统实例 */
        const pathfindingSystems = app.combatData.mapPathfindingSystems;
        /** 玩家碰撞系统实例 */
        const playerCollisionSystem = app.combatData.playerCollisionSystem;
        for (let i = 0; i < polygonColliderList.length; i++) {
            /** 当前地图区域碰撞器 */
            const polygonCollider = polygonColliderList[i];
            /** 当前区域世界坐标多边形 */
            const worldPoints = this._collectPolygonWorldPoints(polygonCollider);
            pathfindingSystems.setStaticBlockedByWorldPolygon(worldPoints, true, false);
            playerCollisionSystem.registerObstacle(`mapTerrain_${polygonCollider.uuid}`, worldPoints);
        }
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
            unboundedWorld: true,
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

    /** 初始化动态九宫格程序化世界 */
    private async initProceduralWorld(mapPrefab: Prefab, mapBundleName: string) {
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
        app.objectPoolManager.registerConfig(mapPoolKey, mapPrefab, 9, 12);
        this.registerProceduralPrefabPoolList(terrainPoolKeyList, treePrefabList, poolKeyPrefix, 225, 1200);
        this.registerProceduralPrefabPoolList(terrainPoolKeyList, stonePrefabList, poolKeyPrefix, 225, 1500);
        this.registerProceduralPrefabPoolList(terrainPoolKeyList, grassPrefabList, poolKeyPrefix, 20, 600);
        await app.objectPoolManager.waitForRegisteredPoolWarmup(terrainPoolKeyList, (completedCount: number, totalCount: number) => {
            app.uiMgr.setLoadingGameWindowDescription(`正在生成地形 (${completedCount}/${totalCount})...`);
        });
        app.uiMgr.setLoadingGameWindowDescription('正在生成初始地形...');
        this._streamingWorld = new ChunkStreamingWorld({
            mapRoot: this.views['mapRoot'],
            entityRoot: this.views['entityRoot'],
            mapPrefab: mapPrefab,
            mapPoolKey: mapPoolKey,
            prefabSet: { poolKeyPrefix, treePrefabList, stonePrefabList, grassPrefabList },
            showDebug: this._showWorldGenerationDebug,
            spawnPooledNode: (poolKey: string, parent: Node) => app.objectPoolManager.spawnImmediately(poolKey, parent),
            recyclePooledNode: (poolKey: string, node: Node) => app.objectPoolManager.recycle(poolKey, node),
            obstacleRegistry: {
                register: (sourceId: string, worldPoints: Vec2[]) => {
                    if (PROCEDURAL_TERRAIN_PLAYER_COLLISION_REGISTRATION_PAUSED) {
                        return;
                    }
                    app.combatData.playerCollisionSystem.registerObstacle(sourceId, worldPoints);
                },
                unregister: (sourceId: string) => {
                    if (PROCEDURAL_TERRAIN_PLAYER_COLLISION_REGISTRATION_PAUSED) {
                        return;
                    }
                    app.combatData.playerCollisionSystem.unregisterObstacle(sourceId);
                },
            },
        });
        this._streamingWorld.initialize(this._worldSeed, 0, 0);
        this._streamingWorld.completeCurrentChunkGenerationDuringLoading();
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

    /** 输出指定样本量的地块类型权重统计 */
    public testChunkTypeWeight(sampleCount: number) {
        /** 当前权重统计结果 */
        const result = sampleChunkTypeWeight(this._worldSeed, sampleCount);
        console.log(`[MapInitSystems] ChunkType统计 sample=${sampleCount}`, result);
        return result;
    }

    /** 初始化地图建筑系统 */
    public async initBuildingSystems(map:Node){
        /** 地图上的全部建筑标记 */
        const markerList = map.getComponentsInChildren(BuildingMarker);
        /** 建筑配置表 */
        const buildingTable = app.dataConfig.getTable<Record<string, BuildingData>>('buildingData');
        /** 建筑世界坐标缓存，避免循环内反复创建对象 */
        const worldPosition = new Vec3();
        for (let i = 0; i < markerList.length; i++) {
            /** 当前建筑标记 */
            const marker = markerList[i];
            marker.initUI();
            /** 当前建筑ID */
            const buildingId = marker.buildingId;
            /** 当前建筑配置 */
            const buildingData = buildingTable[String(buildingId)];
            if (!buildingData) {
                throw new Error(`[MapInitSystems] 建筑配置不存在，buildingId=${buildingId}，marker=${marker.node.name}`);
            }

            await app.loadResMgr.loadBundle(buildingData.bundle);
            /** 当前建筑预制体 */
            const buildingPrefab = await app.loadResMgr.loadAsset<Prefab>(
                buildingData.prefab,
                Prefab,
                buildingData.bundle,
            );
            /** 当前建筑实体节点 */
            const buildingNode = instantiate(buildingPrefab);
            this.views['entityRoot'].addChild(buildingNode);

            marker.node.getWorldPosition(worldPosition);
            buildingNode.setWorldPosition(worldPosition);
            buildingNode.setRotation(marker.node.rotation);
            buildingNode.setScale(marker.node.scale);
            buildingNode.name = marker.node.name;
            /** 当前建筑静态占地来源ID列表 */
            const staticBlockSourceIdList = this._registerBuildingBlockedArea(buildingNode);

            /** 当前建筑控制器 */
            const buildingController = buildingNode.addComponent(BuildingController);
            /** 当前建筑初始化参数 */
            const initParams: BuildingInitParams = {
                marker,
                buildingId,
                staticBlockSourceIdList,
            };
            buildingController.initUI(initParams);
        }
    }

    /** 注册建筑占地区域到寻路系统 */
    private _registerBuildingBlockedArea(buildingNode: Node): string[] {
        /** 当前建筑全部碰撞器 */
        const polygonColliderList = buildingNode.getComponents(PolygonCollider2D);
        if (polygonColliderList.length <= 0) {
            throw new Error(`[MapInitSystems] 建筑缺少 PolygonCollider2D，node=${buildingNode.name}`);
        }

        /** 建筑静态占地来源ID列表 */
        const staticBlockSourceIdList: string[] = new Array<string>(polygonColliderList.length);
        for (let i = 0; i < polygonColliderList.length; i++) {
            /** 当前建筑碰撞器 */
            const polygonCollider = polygonColliderList[i];
            /** 当前静态占地来源ID */
            const staticBlockSourceId = `building_${buildingNode.uuid}_${polygonCollider.uuid}`;
            /** 世界坐标多边形点列表 */
            const worldPoints = this._collectPolygonWorldPoints(polygonCollider);
            app.combatData.mapPathfindingSystems.addStaticBlockByWorldPolygon(worldPoints, staticBlockSourceId);
            app.combatData.playerCollisionSystem.registerObstacle(staticBlockSourceId, worldPoints);
            staticBlockSourceIdList[i] = staticBlockSourceId;
        }
        return staticBlockSourceIdList;
    }

    /** 采集碰撞器世界坐标多边形 */
    private _collectPolygonWorldPoints(polygonCollider: PolygonCollider2D): Vec2[] {
        /** 当前碰撞器节点 */
        const colliderNode = polygonCollider.node;
        /** 当前变换组件 */
        const uiTransform = colliderNode.getComponent(UITransform);
        /** 碰撞器局部点列表 */
        const localPoints = polygonCollider.points;
        /** 世界坐标多边形点列表 */
        const worldPoints: Vec2[] = new Array<Vec2>(localPoints.length);
        for (let i = 0; i < localPoints.length; i++) {
            /** 当前局部点 */
            const localPoint = localPoints[i];
            /** 当前世界点 */
            const worldPoint = uiTransform.convertToWorldSpaceAR(new Vec3(localPoint.x, localPoint.y, 0));
            worldPoints[i] = new Vec2(worldPoint.x, worldPoint.y);
        }
        return worldPoints;
    }


}
