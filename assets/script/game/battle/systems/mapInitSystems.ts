import { _decorator, Camera, Color, Component, instantiate, Label, Node, Prefab, ProgressBar, tween, UIOpacity, UITransform, Vec3 } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';
import { BattleEffectSystem } from './battleEffectSystem';
import { DropRegistrySystem } from './dropRegistrySystem';
import { PathfindingSystems } from './pathfindingSystems';
import { Sorting2DSystem } from './sorting2DSystem';
import { UnitRegistrySystem } from './unitRegistrySystem';
import { HeroController } from '../../entity/hero/heroController';
import { EnemySpawnSystems } from './spawn/enemySpawnSystems';
const { ccclass, property } = _decorator;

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
        this.initMapPathfindingSystems();
        await this.initHero();
        await this.loadObjectPool();
        await this.initEnemySpawnerSystems();
        app.commonModel.gameStatus = true;
    }

    /**对象池预热*/
    public async loadObjectPool(){
        await app.itemRuntimeData.ensureInitialized();

        //动态预加载血条
        await app.objectPoolManager.registerConfigByPath('hpBar','prefab/common/hpBar',20,9999,'battleCommon','HpBar');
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


} 
