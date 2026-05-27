import { _decorator, Component, Node } from 'cc';
import app from '../app';
import { AppEventType } from '../appEventType';
import { BaseView } from '../framework/base/baseView';
const { ccclass, property } = _decorator;

@ccclass('GameView')
export class GameView extends BaseView {
    public async initUI(data?: any): Promise<void> {
        this.initHome();
    }

    /**添加监听事件 */
    private addListener(){
    }

    /**初始化游戏*/
    private async initHome(){
        await app.uiMgr.showResidenWindow(AppEventType.GAME_STARTGAME_WINDOW,this.node);
        await app.uiMgr.showResidenWindow(AppEventType.GAME_TOP_WINDOW);
    }

}


