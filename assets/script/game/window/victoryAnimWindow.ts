import { _decorator, Animation } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';

const { ccclass } = _decorator;

@ccclass('victoryAnimWindow')
export class VictoryAnimWindow extends BaseWindow {
    /** 胜利过渡动画总时长 */
    private _victoryAnimDuration: number = 3.33;
    /** 是否已经触发过胜利结算 */
    private _hasTriggeredVictoryWindow: boolean = false;

    constructor() {
        super();
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }

    public addListener() {
        this.playInAnimation();
    }

    /**播放入场动画*/
    public playInAnimation() {
        const anim = this.node.getComponent(Animation);
        anim.play();
        this.scheduleOnce(this.showVictoryWindow, this._victoryAnimDuration * 0.5);
    }

    /** 触发胜利结算窗口 */
    private showVictoryWindow = () => {
        if (this._hasTriggeredVictoryWindow) {
            return;
        }
        this._hasTriggeredVictoryWindow = true;
        this.unschedule(this.showVictoryWindow);
        void app.uiMgr.showWindow(AppEventType.GAME_VICTORY_WINDOW);
        // 延迟一秒关闭自身
        this.scheduleOnce(() => {
            this.closeSelf();
        }, 1);
    }

    protected onDestroy(): void {
        this.unschedule(this.showVictoryWindow);
    }
}
