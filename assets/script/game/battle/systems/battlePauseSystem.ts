import app from '../../../app';
import { AppEventType } from '../../../appEventType';

/** 战斗暂停来源 */
export enum BattlePauseReason {
    /** 教程只暂停战斗系统，界面动画与指定输入保持运行 */
    NOVICE = 'novice',
    /** 临时背包窗口暂停 */
    BACKPACK = 'backpack',
    /** 技能瞄准暂停 */
    SKILL_AIM = 'skillAim',
    /** 词条奖励暂停 */
    REWARD = 'reward',
    /** 首关城市成长独占的选牌暂停。 */
    CITY_ENTRY = 'cityEntry',
    /** 设置窗口暂停 */
    SETTING = 'setting',
    /** 帮助窗口暂停 */
    HELP = 'help',
    /** GM 窗口暂停 */
    GM = 'gm',
    /** 失败结算暂停 */
    GAME_OVER = 'gameOver',
    /** 胜利结算暂停 */
    VICTORY = 'victory',
    /** 直玩广告交互前暂停 */
    DIRECT_AD = 'directAd',
    /** 场景切换与重开暂停 */
    FLOW = 'flow',
}

/** 战斗暂停状态管理器 */
export class BattlePauseSystem {
    /** 当前激活的暂停来源集合 */
    private _pauseReasonSet: Set<string> = new Set<string>();

    /** 添加一个暂停来源 */
    public pause(reason: BattlePauseReason | string) {
        const safeReason = String(reason).trim();
        if (safeReason.length <= 0) {
            throw new Error('[BattlePauseSystem] 暂停来源不能为空');
        }
        if (this._pauseReasonSet.has(safeReason)) {
            return;
        }

        const wasPaused = this.isPaused();
        this._pauseReasonSet.add(safeReason);
        if (wasPaused) {
            app.commonModel.gameStatus = false;
            return;
        }
        this._emitPauseState(false, safeReason);
    }

    /** 移除一个暂停来源 */
    public resume(reason: BattlePauseReason | string) {
        const safeReason = String(reason).trim();
        if (safeReason.length <= 0) {
            throw new Error('[BattlePauseSystem] 恢复来源不能为空');
        }
        if (!this._pauseReasonSet.delete(safeReason)) {
            return;
        }
        if (this.isPaused()) {
            app.commonModel.gameStatus = false;
            return;
        }
        this._emitPauseState(true, safeReason);
    }

    /** 清空全部暂停来源并恢复运行 */
    public resetToRunning() {
        this._pauseReasonSet.clear();
        this._emitPauseState(true);
    }

    /** 清空全部暂停来源并切到暂停 */
    public resetToPaused(reason: BattlePauseReason | string = '') {
        this._pauseReasonSet.clear();
        const safeReason = String(reason).trim();
        if (safeReason.length > 0) {
            this._pauseReasonSet.add(safeReason);
        }
        this._emitPauseState(false);
    }

    /** 当前是否仍有暂停来源 */
    public isPaused() {
        return this._pauseReasonSet.size > 0;
    }

    /** 是否包含指定暂停来源 */
    public hasReason(reason: BattlePauseReason | string) {
        return this._pauseReasonSet.has(String(reason).trim());
    }

    /** 教程输入只穿过自身暂停，不能穿过背包或结算等其他来源 */
    public hasOnlyReason(reason: BattlePauseReason) {
        return this._pauseReasonSet.size === 1 && this._pauseReasonSet.has(reason);
    }

    /** 统一同步暂停状态并派发事件 */
    private _emitPauseState(isRunning: boolean, reason: string = '') {
        app.commonModel.gameStatus = isRunning;
        if (isRunning) {
            app.notification.emit(AppEventType.GAME_START, true, reason);
            return;
        }
        app.notification.emit(AppEventType.GAME_PAUSE, false, reason);
    }
}
