import { _decorator, Camera, Color, Component, instantiate, Label, Node, Prefab, ProgressBar, tween, UIOpacity, UITransform, Vec3 } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';
import { PathfindingSystems } from './pathfindingSystems';
const { ccclass, property } = _decorator;

@ccclass('MapInitSystems')
export class MapInitSystems extends BaseWindow {
    constructor(){
        super();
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
        this.initHero();
        this.initMapPathfindingSystems();
    }

    /**初始化英雄角色*/
    public async initHero(){ 
        const playNode = await app.loadResMgr.loadAsset<Prefab>('prefab/battle/entity/player', Prefab);
        const player = instantiate(playNode);
        this.node.addChild(player);
        player.setPosition(0, 0, 0);
        // const playerScript = player.addComponent();
        // playerScript.init();

        const heroData:{hero:[]} = app.dataConfig.getTable("heroData");
        const hero:any = heroData.hero[app.userModel.useHeroId];
        this.loadRes(hero.prefab,hero.bundle,player);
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


} 