import { _decorator, Component, instantiate, Node, Prefab } from 'cc';
import app from '../app';
import { AppEventType } from '../appEventType';
import { BaseView } from '../framework/base/baseView';
import { MapInitSystems } from './battle/systems/mapInitSystems';
const { ccclass, property } = _decorator;

@ccclass('GameView')
export class GameView extends BaseView {

    public async initUI(data?: any): Promise<void> {
        this.initHome();
        this.addListener();
    }

    /**添加监听事件 */
    private addListener(){
        app.notification.on(AppEventType.GAME_BATTLE_WINDOW,this.startNormalGame,this);
        app.notification.on(AppEventType.GAME_INIT_GAME,this.initHome,this);
    }

    /**初始化游戏*/
    private async initHome(){
        
        this.node.children.forEach((node) => {
            node.destroy();
        });

        await app.uiMgr.showResidenWindow(AppEventType.GAME_STARTGAME_WINDOW,);
    }

    /**启动正常游戏模式*/
    public async startNormalGame(){
        const worldNode = await app.loadResMgr.loadAsset<Prefab>(
            'prefab/battle/world/world',
            Prefab
        );
        const world = instantiate(worldNode);
        this.node.addChild(world);
        world.setPosition(0, 0, 0);

        const mapInitScript = world.addComponent(MapInitSystems);
        mapInitScript.initUI();
        
        await app.uiMgr.showView(AppEventType.GAME_TOUCH_WINDOW,this.node);
        await app.uiMgr.showView(AppEventType.GAME_BATTLE_COMMON_UI_WINDOW,this.node);
    }



}


