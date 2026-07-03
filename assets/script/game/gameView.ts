import { _decorator, instantiate, Prefab } from 'cc';
import app from '../app';
import { AppEventType } from '../appEventType';
import { BaseView } from '../framework/base/baseView';
import { MapInitSystems } from './battle/systems/mapInitSystems';
const { ccclass } = _decorator;

@ccclass('GameView')
export class GameView extends BaseView {
    public async initUI(data?: any): Promise<void> {
        await this.initHome();
        this.addListener();
    }

    /**添加监听事件 */
    private addListener() {
        app.notification.on(AppEventType.GAME_BATTLE_WINDOW, this.startNormalGame, this);
        app.notification.on(AppEventType.GAME_INIT_GAME, this.initHome, this);
        app.notification.on(AppEventType.GAME_RESTART_EVENT, this.restartGame, this);
        app.notification.on(AppEventType.GAME_OPEN_SETTING_EVENT, this.openSettingWindow, this);
        app.notification.on(AppEventType.GAME_OVER_EVENT, this.onGameOver, this);
        app.notification.on(AppEventType.GAME_VICTORY_EVENT, this.onGameVictory, this);
    }

    /**初始化游戏*/
    private async initHome() {
        this.clearChild();
        await app.uiMgr.showResidenWindow(AppEventType.GAME_STARTGAME_WINDOW);
    }

    /**清理子节点*/
    public clearChild() {
        this.node.children.forEach((node) => {
            node.destroy();
        });
    }

    /**启动正常游戏模式*/
    public async startNormalGame() {
        app.uiMgr.showLoadingGameWindow();

        const worldNode = await app.loadResMgr.loadAsset<Prefab>(
            'prefab/battle/world/world',
            Prefab
        );
        const world = instantiate(worldNode);
        this.node.addChild(world);
        world.setPosition(0, 0, 0);

        const mapInitScript = world.addComponent(MapInitSystems);
        mapInitScript.initUI();

        await app.uiMgr.showView(AppEventType.GAME_TOUCH_WINDOW, this.node);
        await mapInitScript.waitUntilReady();
        await app.uiMgr.showView(AppEventType.GAME_BATTLE_COMMON_UI_WINDOW, this.node);
        app.uiMgr.completeLoadingGameWindow();
    }

    /** 重开当前战斗 */
    private async restartGame() {
        app.commonModel.gameStatus = false;
        this.clearChild();
        await this.startNormalGame();
    }

    /** 打开全局共享设置界面 */
    private openSettingWindow(data?: any) {
        const initData = data || Object.create(null);
        if (initData.pauseGame === true) {
            app.commonModel.gameStatus = false;
        }
        void app.uiMgr.showWindow(AppEventType.GAME_SETTING_WINDOW, initData);
    }

    /** 统一处理失败结算界面 */
    private onGameOver() {
        app.commonModel.gameStatus = false;
        void app.uiMgr.showWindow(AppEventType.GAME_OVER_WINDOW);
    }

    /** 统一处理胜利结算界面 */
    private onGameVictory() {
        if (!app.commonModel.gameStatus) {
            return;
        }
        app.commonModel.gameStatus = false;
        app.taskSystem.recordClearStageByCurrentMap();
        void app.uiMgr.showWindow(AppEventType.GAME_VICTORY_TRANSITION_WINDOW);
    }
}
