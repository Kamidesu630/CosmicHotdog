import { _decorator, Component, instantiate, Node, Prefab } from 'cc';
import app from '../app';
import { AppEventType } from '../appEventType';
import { BaseView } from '../framework/base/baseView';
import { MapInitSystems } from './battle/systems/mapInitSystems';
const { ccclass, property } = _decorator;

@ccclass('GameView')
export class GameView extends BaseView {

    private _mapData:any[] = null;
    public async initUI(data?: any): Promise<void> {
        this.initHome();
        this.addListener();
    }

    /**添加监听事件 */
    private addListener(){
        let mapData:{map:[]} = app.dataConfig.getTable("mapData");
        this._mapData = mapData.map;

        app.notification.on(AppEventType.GAME_BATTLE_WINDOW,this.startNormalGame,this);
    }

    /**初始化游戏*/
    private async initHome(){
        await app.uiMgr.showResidenWindow(AppEventType.GAME_STARTGAME_WINDOW,);
    }

    /**启动正常游戏模式*/
    public async startNormalGame(){
        const mapBundleName = this._mapData[0].bundle;
        const mapPrefabName = this._mapData[0].prefab;
        await app.loadResMgr.loadBundle(mapBundleName);

        const mapPrefab = await app.loadResMgr.loadAsset<Prefab>(mapPrefabName, Prefab, mapBundleName);
        const mapNode = instantiate(mapPrefab);
        this.node.addChild(mapNode);
        mapNode.setPosition(0, 0, 0);
        const mapInitScript = mapNode.addComponent(MapInitSystems);
        mapInitScript.initUI();

        await app.uiMgr.showView(AppEventType.GAME_TOUCH_WINDOW,this.node);
    }



}


