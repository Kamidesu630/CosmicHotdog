import { Animation, Label, Node } from 'cc';
import app from '../../../../app';
import { AppEventType } from '../../../../appEventType';
import { GameOverReason } from '../../../../model/combatData';
import { BattlePauseReason } from '../../systems/battlePauseSystem';

/** 地图配置 */
interface MapRow {
    /** 通关倒计时秒数 */
    clearTime: number;
    /** 关卡编号 */
    stageId: number;
}

/** 刷怪波次配置 */
interface SpawnWaveRow {
    /** 关卡编号 */
    stageId: number;
    /** 是否为 Boss 波次 */
    bossWave?: boolean;
}

/** 战斗局内计时面板 */
export class TimerPanel {
    /** 计时根节点 */
    private _timerRoot: Node;

    /** 局内计时文本组件 */
    private _timeText: Label = null;

    /** 警告倒计时根节点 */
    private _warningRoot: Node;

    /** 警告倒计时文本 */
    private _warningTimeText: Label = null;

    /** 警告动画组件 */
    private _warningAnimation: Animation = null;

    /** 当前显示的整秒值 */
    private _displayBattleElapsedSecond: number = -1;

    /** 当前显示的警告倒计时整秒值 */
    private _displayWarningRemainSecond: number = -1;

    /** 最后警告秒数阈值 */
    private _warningThresholdSecond: number = 15;

    /** 是否已经显示过最后阶段警告 */
    private _isWarningShowing: boolean = false;

    /** 是否允许进入最后15秒时显示预警 */
    private _isWarningArmed: boolean = true;

    /** 是否正在播放警告入场动画 */
    private _isWarningInPlaying: boolean = false;

    /** 是否已经触发过超时失败 */
    private _hasTriggeredTimeOut: boolean = false;

    /** 当前关卡是否包含 Boss 波次 */
    private _hasBossWave: boolean = false;

    constructor(timerRoot: Node, warningRoot: Node) {
        this._timerRoot = timerRoot;
        this._warningRoot = warningRoot;
    }

    /** 初始化局内计时 */
    public init() {
        this._timeText = this._timerRoot.getChildByName('txt').getComponent(Label);
        this._warningTimeText = this._warningRoot.getChildByName('time').getComponent(Label);
        this._warningAnimation = this._warningRoot.getComponent(Animation);
        app.commonModel.battleElapsedSecond = 0;
        this._displayBattleElapsedSecond = -1;
        this._displayWarningRemainSecond = -1;
        this._isWarningShowing = false;
        this._isWarningArmed = true;
        this._isWarningInPlaying = false;
        this._hasTriggeredTimeOut = false;
        app.combatData.isBossWaveReached = false;
        app.combatData.battleRemainTime = this.readMapClearTime();
        app.combatData.gameOverReason = GameOverReason.NONE;
        app.combatData.resetGameOverWarningRequested = false;
        this._warningRoot.active = false;
        this._warningAnimation.off(Animation.EventType.FINISHED, this.onWarningAnimationFinished, this);
        this._warningAnimation.on(Animation.EventType.FINISHED, this.onWarningAnimationFinished, this);
        this.refreshBattleTimeText(0);
        this.refreshWarningTimeText(app.combatData.battleRemainTime);
    }

    /** 逐帧更新局内计时 */
    public tick() {
        if (!app.commonModel.gameStatus) {
            return;
        }
        if (app.combatData.isBossBattleTransitionPlaying) {
            return;
        }

        if (app.combatData.resetGameOverWarningRequested) {
            this.resetWarningDisplayState();
        }

        const currentElapsedSecond = Math.floor(app.combatData.battleTimeSystem.elapsedSeconds);
        if (currentElapsedSecond === this._displayBattleElapsedSecond) {
        } else {
            this.refreshBattleTimeText(currentElapsedSecond);
        }

        if (this._hasBossWave && app.combatData.isBossWaveReached) {
            if (this._isWarningShowing) {
                this.hideWarningCountDown();
            }
            return;
        }

        if (this._hasTriggeredTimeOut && app.combatData.battleRemainTime > 0 && app.combatData.gameOverReason === GameOverReason.NONE) {
            this._hasTriggeredTimeOut = false;
        }

        if (app.combatData.isTargetRangeActive) {
            return;
        }

        app.combatData.battleRemainTime -= app.combatData.battleTimeSystem.deltaSeconds;
        if (app.combatData.battleRemainTime <= 0) {
            app.combatData.battleRemainTime = 0;
            this.refreshWarningTimeText(0);
            this.triggerTimeOutGameOver();
            return;
        }

        this.updateWarningCountDown();
    }

    /** 刷新局内计时文本 */
    private refreshBattleTimeText(totalSecond: number) {
        const safeTotalSecond = Math.max(0, totalSecond | 0);
        const minute = Math.floor(safeTotalSecond / 60);
        const second = safeTotalSecond % 60;
        this._displayBattleElapsedSecond = safeTotalSecond;
        app.commonModel.battleElapsedSecond = safeTotalSecond;
        app.taskSystem.recordSurviveTimeByCurrentMap(safeTotalSecond);
        this._timeText.string = `${this.formatTimeNumber(minute)}:${this.formatTimeNumber(second)}`;
    }

    /** 更新最后阶段失败倒计时 */
    private updateWarningCountDown() {
        const remainSecond = Math.ceil(app.combatData.battleRemainTime);
        if (remainSecond > this._warningThresholdSecond) {
            this._isWarningArmed = true;
            if (!this._isWarningShowing) {
                return;
            }

            this.hideWarningCountDown();
            return;
        }

        if (!this._isWarningArmed) {
            return;
        }

        if (!this._isWarningShowing) {
            this.showWarningCountDown();
        }

        if (remainSecond === this._displayWarningRemainSecond) {
            return;
        }

        this.refreshWarningTimeText(remainSecond);
    }

    /** 显示最后阶段失败倒计时 */
    private showWarningCountDown() {
        this._isWarningShowing = true;
        this._isWarningInPlaying = true;
        this._warningRoot.active = true;
        this._warningAnimation.stop();
        this._warningAnimation.play('waringRedIn');
    }

    /** 隐藏最后阶段失败倒计时 */
    private hideWarningCountDown() {
        this._isWarningShowing = false;
        this._isWarningInPlaying = false;
        this._displayWarningRemainSecond = -1;
        this._warningAnimation.stop();
        this._warningRoot.active = false;
    }

    /** 重置失败预警显示状态 */
    private resetWarningDisplayState() {
        app.combatData.resetGameOverWarningRequested = false;
        this._isWarningArmed = false;
        this.hideWarningCountDown();
    }

    /** 刷新最后阶段失败倒计时文本 */
    private refreshWarningTimeText(totalSecond: number) {
        const safeTotalSecond = Math.max(0, totalSecond | 0);
        const minute = Math.floor(safeTotalSecond / 60);
        const second = safeTotalSecond % 60;
        this._displayWarningRemainSecond = safeTotalSecond;
        this._warningTimeText.string = `${this.formatTimeNumber(minute)}:${this.formatTimeNumber(second)}`;
    }

    /** 警告动画播放完成 */
    private onWarningAnimationFinished() {
        if (!this._isWarningInPlaying) {
            return;
        }

        this._isWarningInPlaying = false;
        this._warningAnimation.play('waringRedScale');
    }

    /** 读取当前地图通关倒计时 */
    private readMapClearTime() {
        const mapTable = app.dataConfig.getTable<Record<string, MapRow>>('mapData');
        const spawnWaveTable = app.dataConfig.getTable<Record<string, SpawnWaveRow>>('spawnWaveData');
        const mapId = app.combatData.mapId;
        const mapRow = mapTable[String(mapId)];
        if (!mapRow) {
            throw new Error(`[TimerPanel] 地图配置不存在: mapId=${mapId}`);
        }

        const clearTime = Number(mapRow.clearTime);
        if (!Number.isFinite(clearTime) || clearTime <= 0) {
            throw new Error(`[TimerPanel] 地图通关倒计时非法: mapId=${mapId}, clearTime=${mapRow.clearTime}`);
        }

        const stageId = Number(mapRow.stageId);
        if (!Number.isFinite(stageId) || stageId <= 0) {
            throw new Error(`[TimerPanel] 地图关卡编号非法: mapId=${mapId}, stageId=${mapRow.stageId}`);
        }

        this._hasBossWave = false;
        const waveKeyList = Object.keys(spawnWaveTable);
        for (let i = 0; i < waveKeyList.length; i++) {
            const waveRow = spawnWaveTable[waveKeyList[i]];
            if (Number(waveRow.stageId) !== stageId) {
                continue;
            }
            if (waveRow.bossWave !== true) {
                continue;
            }
            this._hasBossWave = true;
            break;
        }
        return clearTime;
    }

    /** 触发超时失败 */
    private triggerTimeOutGameOver() {
        if (this._hasTriggeredTimeOut) {
            return;
        }

        this._hasTriggeredTimeOut = true;
        app.combatData.gameOverReason = GameOverReason.TIME_OUT;
        app.combatData.battlePauseSystem.pause(BattlePauseReason.GAME_OVER);
        app.notification.emit(AppEventType.GAME_OVER_EVENT);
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
