import { Label, Node } from 'cc';
import app from '../../../../app';

/** 战斗局内计时面板 */
export class TimerPanel {
    /** 计时根节点 */
    private _timerRoot: Node;

    /** 局内计时文本组件 */
    private _timeText: Label = null;

    /** 局内累计时间 */
    private _battleElapsedTime: number = 0;

    /** 当前显示的整秒值 */
    private _displayBattleElapsedSecond: number = -1;

    constructor(timerRoot: Node) {
        this._timerRoot = timerRoot;
    }

    /** 初始化局内计时 */
    public init() {
        this._timeText = this._timerRoot.getChildByName('txt').getComponent(Label);
        this._battleElapsedTime = 0;
        this._displayBattleElapsedSecond = -1;
        this.refreshBattleTimeText(0);
    }

    /** 逐帧更新局内计时 */
    public tick(dt: number) {
        if (!app.commonModel.gameStatus) {
            return;
        }

        this._battleElapsedTime += dt;
        const currentElapsedSecond = Math.floor(this._battleElapsedTime);
        if (currentElapsedSecond === this._displayBattleElapsedSecond) {
            return;
        }

        this.refreshBattleTimeText(currentElapsedSecond);
    }

    /** 刷新局内计时文本 */
    private refreshBattleTimeText(totalSecond: number) {
        const safeTotalSecond = Math.max(0, totalSecond | 0);
        const minute = Math.floor(safeTotalSecond / 60);
        const second = safeTotalSecond % 60;
        this._displayBattleElapsedSecond = safeTotalSecond;
        this._timeText.string = `${this.formatTimeNumber(minute)}:${this.formatTimeNumber(second)}`;
    }

    /** 格式化双位时间数字 */
    private formatTimeNumber(value: number) {
        const safeValue = Math.max(0, value | 0);
        if (safeValue >= 10) {
            return `${safeValue}`;
        }
        return `0${safeValue}`;
    }
}
