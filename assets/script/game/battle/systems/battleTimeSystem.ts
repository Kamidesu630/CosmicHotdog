import app from '../../../app';

/** 局内游戏时间系统，统一维护暂停外的真实战斗时间 */
export class BattleTimeSystem {
    /** 当前局内累计时间 */
    private _elapsedSeconds: number = 0;

    /** 最近一次推进时间的毫秒时间戳 */
    private _lastTimeMs: number = 0;

    /** 本次推进的局内时间增量 */
    private _deltaSeconds: number = 0;

    /** 是否已经进入运行状态 */
    private _isRunning: boolean = false;

    /** 重置当前局内时间 */
    public reset() {
        this._elapsedSeconds = 0;
        this._lastTimeMs = Date.now();
        this._deltaSeconds = 0;
        this._isRunning = false;
    }

    /** 恢复局内累计时间 */
    public restoreElapsedSeconds(elapsedSeconds: number) {
        this._elapsedSeconds = elapsedSeconds;
        this._lastTimeMs = Date.now();
        this._deltaSeconds = 0;
        this._isRunning = false;
    }

    /** 推进局内时间 */
    public update() {
        const currentTimeMs = Date.now();
        this._deltaSeconds = 0;
        if (!app.commonModel.gameStatus || app.combatData.isBossBattleTransitionPlaying) {
            this._lastTimeMs = currentTimeMs;
            this._isRunning = false;
            return;
        }
        if (!this._isRunning) {
            this._lastTimeMs = currentTimeMs;
            this._isRunning = true;
            return;
        }
        this._deltaSeconds = (currentTimeMs - this._lastTimeMs) / 1000;
        this._lastTimeMs = currentTimeMs;
        this._elapsedSeconds += this._deltaSeconds;
    }

    /** 获取当前局内累计时间 */
    public get elapsedSeconds() {
        return this._elapsedSeconds;
    }

    /** 获取本次局内时间增量 */
    public get deltaSeconds() {
        return this._deltaSeconds;
    }
}
