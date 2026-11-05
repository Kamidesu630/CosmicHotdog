import app from '../../../app';

/** 局内游戏时间系统，仅累计关卡运行时的引擎帧时间 */
export class BattleTimeSystem {
    /** 当前局内累计时间 */
    private _elapsedSeconds: number = 0;

    /** 本次推进的局内时间增量 */
    private _deltaSeconds: number = 0;

    /** 是否已经进入运行状态 */
    private _isRunning: boolean = false;

    /** 重置当前局内时间 */
    public reset() {
        this._elapsedSeconds = 0;
        this._deltaSeconds = 0;
        this._isRunning = false;
    }

    /** 恢复局内累计时间 */
    public restoreElapsedSeconds(elapsedSeconds: number) {
        this._elapsedSeconds = elapsedSeconds;
        this._deltaSeconds = 0;
        this._isRunning = false;
    }

    /** 清除当前帧增量，恢复前台时跳过包含后台间隔的首帧 */
    public resetFrameDelta() {
        this._deltaSeconds = 0;
        this._isRunning = false;
    }

    /** 按引擎帧时间推进局内时间，暂停和过场期间不累计 */
    public update(deltaTime: number) {
        this._deltaSeconds = 0;
        if (!app.commonModel.gameStatus || app.combatData.isBattleTransitionPlaying) {
            this._isRunning = false;
            return;
        }
        if (!this._isRunning) {
            this._isRunning = true;
            return;
        }
        this._deltaSeconds = deltaTime;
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
