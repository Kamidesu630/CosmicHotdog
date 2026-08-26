import { _decorator, Component } from 'cc';
import app from '../../app';
import { AppEventType } from '../../appEventType';

const { ccclass } = _decorator;

/** 局内窗口预热顺序，优先覆盖升级与结算流程 */
const BATTLE_WINDOW_WARMUP_EVENT_LIST: AppEventType[] = [
    AppEventType.GAME_REWARD_THREE_WINDOW,
    AppEventType.GAME_VICTORY_TRANSITION_WINDOW,
    AppEventType.GAME_VICTORY_WINDOW,
    AppEventType.GAME_OVER_WINDOW,
    AppEventType.GAME_SETTING_WINDOW,
    AppEventType.GAME_HELP_WINDOW,
];

/**
 * 局内窗口后台预热系统
 *
 * 战斗世界就绪后按帧预热局内高频窗口，不阻塞战斗开始。
 * 离开战斗时停止后续任务，下次进入战斗时从未完成位置继续。
 */
@ccclass('BattleWindowWarmupSystem')
export class BattleWindowWarmupSystem extends Component {
    /** 下一个待预热窗口索引 */
    private _nextWarmupIndex: number = 0;

    /** 当前是否正在执行预热 */
    private _isWarmingUp: boolean = false;

    /** 预热任务版本，用于忽略停止后的异步结果 */
    private _warmupVersion: number = 0;

    /** 开始或恢复局内窗口预热 */
    public startWarmup() {
        if (this._isWarmingUp || this._nextWarmupIndex >= BATTLE_WINDOW_WARMUP_EVENT_LIST.length) {
            return;
        }
        this._isWarmingUp = true;
        this._warmupVersion++;
        this.scheduleOnce(this.processNextWarmup, 0);
    }

    /** 停止局内窗口预热 */
    public stopWarmup() {
        this._isWarmingUp = false;
        this._warmupVersion++;
        this.unschedule(this.processNextWarmup);
    }

    /** 执行一个局内窗口预热任务 */
    private processNextWarmup = async () => {
        if (!this._isWarmingUp || !app.combatData.isBattleFlowActive) {
            this._isWarmingUp = false;
            return;
        }
        if (this._nextWarmupIndex >= BATTLE_WINDOW_WARMUP_EVENT_LIST.length) {
            this._isWarmingUp = false;
            return;
        }

        /** 当前预热任务版本 */
        const warmupVersion = this._warmupVersion;
        /** 当前待预热窗口事件 */
        const eventName = BATTLE_WINDOW_WARMUP_EVENT_LIST[this._nextWarmupIndex];
        this._nextWarmupIndex += 1;
        try {
            await app.uiMgr.preloadWindowPrefab(eventName);
        }
        catch (error) {
            console.error(`[BattleWindowWarmupSystem] 局内窗口预热失败: event=${eventName}`, error);
        }

        if (!this._isWarmingUp
            || warmupVersion !== this._warmupVersion
            || !app.combatData.isBattleFlowActive) {
            this._isWarmingUp = false;
            return;
        }
        this.scheduleOnce(this.processNextWarmup, 0);
    }
}
