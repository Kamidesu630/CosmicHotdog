import { _decorator, Component, Node } from 'cc';
import app from '../app';
import { AppEventType } from '../appEventType';
import { BaseView } from '../framework/base/baseView';
const { ccclass, property } = _decorator;

@ccclass('GameView')
export class GameView extends BaseView {
    public async initUI(data?: any): Promise<void> {
        this.initHome();
        this.addListener();
    }

    /**添加监听事件 */
    private addListener(){
        app.notification.on(AppEventType.GAME_START,this.startNormalGame,this);
    }

    /**初始化游戏*/
    private async initHome(){
        await app.uiMgr.showResidenWindow(AppEventType.GAME_STARTGAME_WINDOW,);
    }

    /**启动正常游戏模式*/
    public async startNormalGame(){
        await app.uiMgr.showView(AppEventType.GAME_TOUCH_WINDOW,this.node);
    }



}


