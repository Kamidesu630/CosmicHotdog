import { _decorator, Animation } from 'cc';
import { BaseWindow, BOTTOM_WINDOW_SHOW_DURATION } from '../../framework/base/baseWindow';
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
    private showVictoryWindow = async () => {
        if (this._hasTriggeredVictoryWindow) {
            return;
        }
        this._hasTriggeredVictoryWindow = true;
        this.unschedule(this.showVictoryWindow);
        /** 最终胜利结算窗口 */
        const victoryWindow = await app.uiMgr.showUniqueWindow(AppEventType.GAME_VICTORY_WINDOW);
        if (victoryWindow === null) {
            throw new Error('[VictoryAnimWindow] 胜利结算窗口创建请求被取消');
        }
        /** 异步加载期间过渡窗口可能已随场景切换销毁 */
        if (!this.isValid) {
            return;
        }
        /** 等待最终结算窗口的底部入场动画结束后再关闭过渡界面 */
        this.scheduleOnce(() => {
            this.closeSelf();
        }, BOTTOM_WINDOW_SHOW_DURATION);
    }

    protected onDestroy(): void {
        this.unschedule(this.showVictoryWindow);
    }
}
