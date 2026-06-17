import { _decorator, instantiate, Node, PolygonCollider2D, Prefab, UITransform, Vec2, Vec3 } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';
import { BattleEffectSystem } from './battleEffectSystem/battleEffectSystem';
import { BattleItemSystem } from './battleItemSystem';
import { BattleSkillSystem } from './battleSkillSystem/battleSkillSystem';
import { DropRegistrySystem } from './dropRegistrySystem';
import { Sorting2DSystem } from './sorting2DSystem';
import { UnitRegistrySystem } from './unitRegistrySystem';
import { HeroController } from '../../entity/hero/heroController';
import { EnemySpawnSystems } from './spawn/enemySpawnSystems';
import { BuildingController, BuildingData, BuildingInitParams } from '../../entity/building/buildingController';
import { BuildingMarker } from '../../entity/building/buildingMarker';
import { PathfindingSystems } from './pathfindingSystems/pathfindingSystems';
const { ccclass } = _decorator;

@ccclass('MapInitSystems')
export class MapInitSystems extends BaseWindow {
    private _mapData:any = null;
    constructor(){
        super();
        this.views['worldRoot'] = null;
        this.views['mapRoot'] = null;
        this.views['entityRoot'] = null;
        this.views['bulletRoot'] = null;
        this.views['effectRoot'] = null;
        this.views['uiRoot'] = null;

        this.views['enemy'] = null;
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }
    
    public addListener(){
        this.initMap();
    }

    /**初始化地图*/
    public async initMap(){ 
        app.combatData.worldRoot = {
            mapRoot: this.views['mapRoot'],
            entityRoot: this.views['entityRoot'],
            bulletRoot: this.views['bulletRoot'],
            effectRoot: this.views['effectRoot'],
            uiRoot: this.views['uiRoot'],
        };
        let mapData:any = app.dataConfig.getTable("mapData");
        this._mapData = mapData[String(app.combatData.mapId)];

        const mapBundleName = this._mapData.bundle;
        const mapPrefabName = this._mapData.prefab;
        await app.loadResMgr.loadBundle(mapBundleName);

        const mapPrefab = await app.loadResMgr.loadAsset<Prefab>(mapPrefabName, Prefab, mapBundleName);
        const mapNode = instantiate(mapPrefab);
        this.views['mapRoot'].addChild(mapNode);
        mapNode.setPosition(0, 0, 0);

        this.initSorting2DSystem();
        this.initUnitRegistrySystem();
        this.initDropRegistrySystem();
        this.initBattleEffectSystem();
        this.initBattleItemSystem();
        this.initBattleSkillSystem();
        this.initMapPathfindingSystems();
        await this.initHero();
        await this.loadObjectPool();
        await this.initEnemySpawnerSystems();
        await this.initBuildingSystems(mapNode);
        app.commonModel.gameStatus = true;
    }

    /**对象池预热*/
    public async loadObjectPool(){
        await app.itemRuntimeData.ensureInitialized();

        //动态预加载血条
        await app.objectPoolManager.registerConfigByPath('hpBar','prefab/common/hpBar',20,9999,'battleCommon','HpBar');
        //动态预加载可视化数值
        await app.objectPoolManager.registerConfigByPath('showNumber','prefab/common/showNumber',20,9999,'battleCommon','ShowNumber');
        //预加载通用命中特效
        await app.objectPoolManager.registerConfigByPath('commonHitEffect','prefab/commonHitEffect',20,9999,'skillEffect','AnimationPlay');
        //预加载技能指示器
        await app.objectPoolManager.registerConfigByPath('skillType_Circle','prefab/skill/skillType_Circle',1,1,'battleCommon','ShowSkillIndicator');
        await app.objectPoolManager.registerConfigByPath('skillType_Line','prefab/skill/skillType_Line',1,1,'battleCommon','ShowSkillIndicator');
        /** 全部物品运行时列表 */
        const itemRuntimeList = Array.from(app.itemRuntimeData.itemRuntimeMap.values());
        /** 物品对象池注册任务列表 */
        const registerTaskList: Promise<void>[] = [];
        for (let i = 0; i < itemRuntimeList.length; i++) {
            /** 当前物品运行时数据 */
            const itemRuntime = itemRuntimeList[i];
            registerTaskList.push(
                app.objectPoolManager.registerConfigByPath(
                    itemRuntime.key,
                    itemRuntime.prefab,
                    10,
                    9999,
                    itemRuntime.bundle,
                    'DropItem',
                )
            );
        }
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

        player.setPosition(0, 0, 0);

        const useHeroId = app.userModel.useHeroId;
        const heroData = app.heroRuntimeData.getHeroRuntime(useHeroId);

        // 等待资源加载完成
        await this.loadRes(heroData.prefab, heroData.bundle, player);

        // 加载完成后再执行
        const playerScript = player.addComponent(HeroController);
        playerScript.heroData = heroData;

        playerScript.initUI();

        // const monsetrScript = this.views['enemy'].addComponent(EnemyController);
        // monsetrScript.enemyId = 1;
        // monsetrScript.initUI();
    }

    /**动态加载资源*/
    public async loadRes(url:string, bundleName:string, parent:Node){

        await app.loadResMgr.loadBundle(bundleName);

        const prefab = await app.loadResMgr.loadAsset<Prefab>(url, Prefab, bundleName);
        const node = instantiate(prefab);
        parent.addChild(node);
        node.setPosition(0, 0, 0);
    }

    /** 初始化地图寻路系统 */
    public initMapPathfindingSystems(){
        const script = this.node.addComponent(PathfindingSystems);
        app.combatData.mapPathfindingSystems = script;
        script.initUI();
        // script.showDebugGrid();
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

    /** 初始化 2D 排序系统 */
    public initSorting2DSystem() {
        const script = this.node.addComponent(Sorting2DSystem);
        app.combatData.sorting2DSystem = script;
        script.initWithEntityRoot(this.views['entityRoot']);
    }

    /** 初始化关卡怪物生成系统 */
    public async initEnemySpawnerSystems(){
        const script = this.node.addComponent(EnemySpawnSystems);
        script.initUI(this._mapData.stageId);
        await script.waitUntilReady();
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
            /** 当前建筑静态占地来源ID */
            const staticBlockSourceId = `building_${buildingNode.uuid}`;
            this._registerBuildingBlockedArea(buildingNode, staticBlockSourceId);

            /** 当前建筑控制器 */
            const buildingController = buildingNode.addComponent(BuildingController);
            /** 当前建筑初始化参数 */
            const initParams: BuildingInitParams = {
                marker,
                buildingId,
                staticBlockSourceId,
            };
            buildingController.initUI(initParams);
        }
    }

    /** 注册建筑占地区域到寻路系统 */
    private _registerBuildingBlockedArea(buildingNode: Node, staticBlockSourceId: string): void {
        /** 当前建筑碰撞器 */
        const polygonCollider = buildingNode.getComponent(PolygonCollider2D);
        if (!polygonCollider) {
            throw new Error(`[MapInitSystems] 建筑缺少 PolygonCollider2D，node=${buildingNode.name}`);
        }
        /** 当前建筑变换组件 */
        const uiTransform = buildingNode.getComponent(UITransform);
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
        app.combatData.mapPathfindingSystems.addStaticBlockByWorldPolygon(worldPoints, staticBlockSourceId);
    }


} 
