import { Camera, Node, NodePool, Vec3 } from "cc";
import app from "../app";
import { AppEventType } from "../appEventType";

export class CommonModel{
    /**游戏场景*/
    private _gameScene:Node = null;
    /** 战斗累计整秒数 */
    private _battleElapsedSecond: number = 0;
    /**游戏场景*/
    set gameScene(val:Node) {
        this._gameScene = val;
    }
    /**游戏场景*/
    get gameScene(){
        return this._gameScene;
    }

    /**游戏状态*/
    private _gameStatus:boolean = false;

    /**设置游戏状态*/
    set gameStatus(val:boolean){
        this._gameStatus = val;
        if(!this._gameStatus){
            app.notification.emit(AppEventType.GAME_PAUSE,val);
        }
        else if(this._gameStatus){
            app.notification.emit(AppEventType.GAME_START,val);
        }

    }

    /**触摸坐标*/
    private _touchPos:Vec3 = new Vec3();
    /**设置触摸坐标*/
    set touchPos(val:Vec3) {
        this._touchPos = val;
    }
    /**获取触摸坐标*/
    get touchPos(){
        return this._touchPos;
    }

    /**获取游戏状态*/
    get gameStatus(){
        return this._gameStatus;
    }

    /** 设置战斗累计整秒数 */
    set battleElapsedSecond(val: number) {
        this._battleElapsedSecond = val;
    }

    /** 获取战斗累计整秒数 */
    get battleElapsedSecond() {
        return this._battleElapsedSecond;
    }
}
