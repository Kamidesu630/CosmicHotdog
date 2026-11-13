import { Node } from 'cc';
import app from '../../../../app';
import { BattleMode, GameOverReason } from '../../../../model/combatData';
import { ENDLESS_SPAWN_WAVE_TABLE_NAME } from '../../systems/spawn/enemySpawnData';
import { BATTLE_CLEAR_EXTEND_SECOND } from '../../systems/spawn/enemyStageBalance';

/** 只记录局内累计时长，所有关卡均无通关时间限制 */
export class TimerPanel {
    /** 原关卡时间展示节点，无时间限制后隐藏 */
    private _timerRoot: Node;
    /** 原倒计时预警容器 */
    private _warningRoot: Node;
    /** 原倒计时预警动画节点 */
    private _warningAnimationNode: Node;
    /** 已记录的局内累计整秒值，避免重复更新任务 */
    private _recordedBattleElapsedSecond = -1;

    constructor(timerRoot: Node, warningRoot: Node, warningAnimationNode: Node) {
        this._timerRoot = timerRoot;
        this._warningRoot = warningRoot;
        this._warningAnimationNode = warningAnimationNode;
    }

    /** 隐藏时间及预警节点，保留内部累计计时 */
    public init() {
        this._timerRoot.active = false;
        this._warningRoot.active = false;
        this._warningAnimationNode.active = false;
        this._recordedBattleElapsedSecond = -1;
        app.commonModel.battleElapsedSecond = 0;
        app.combatData.isBossWaveReached = false;
        app.combatData.battleRemainTime = this.readMapClearTime();
        app.combatData.gameOverReason = GameOverReason.NONE;
        app.combatData.resetGameOverWarningRequested = false;
        app.combatData.isEnemyRampage = false;
        app.combatData.isSunriseVictoryPending = false;
    }

    /** 累计时间只供刷怪、任务及结算使用，不触发胜利、失败或狂暴 */
    public tick() {
        if (!app.commonModel.gameStatus || app.combatData.isBattleTransitionPlaying) return;
        app.combatData.resetGameOverWarningRequested = false;
        /** 当前已经过的完整战斗秒数 */
        const currentElapsedSecond = Math.floor(app.combatData.battleTimeSystem.elapsedSeconds);
        if (currentElapsedSecond !== this._recordedBattleElapsedSecond) {
            this.recordBattleElapsedSecond(currentElapsedSecond);
        }
    }

    /** 记录局内累计时长，供结算与任务使用 */
    private recordBattleElapsedSecond(totalSecond: number) {
        /** 当前需要记录的完整秒数 */
        const elapsedSecond = Math.max(0, totalSecond | 0);
        this._recordedBattleElapsedSecond = elapsedSecond;
        app.commonModel.battleElapsedSecond = elapsedSecond;
        if (app.combatData.battleMode === BattleMode.NORMAL) {
            app.taskSystem.recordSurviveTimeByCurrentMap(elapsedSecond);
        }
    }

    /** 关卡预定时长仅用于兼容旧存档字段，不参与胜负判定 */
    private readMapClearTime() {
        // 无尽八分钟仅为十波设计参考，保留存档字段，不建立倒计时限制。
        if (app.combatData.isEndlessMode) return 480;
        /** 当前地图配置 */
        const mapRow = app.dataConfig.getTable<Record<string, { spawnWave: string; stageDuration?: number; waveProgressMode?: string }>>('mapData')[String(app.combatData.mapId)];
        if (app.combatData.battleMode !== BattleMode.ENDLESS && mapRow.waveProgressMode !== 'remaining' && mapRow.stageDuration !== undefined) {
            if (!Number.isFinite(mapRow.stageDuration) || mapRow.stageDuration <= 0) {
                throw new Error(`[TimerPanel] 关卡计划时长非法: mapId=${app.combatData.mapId}`);
            }
            return mapRow.stageDuration;
        }
        /** 当前模式的刷怪表名 */
        const tableName = app.combatData.battleMode === BattleMode.ENDLESS ? ENDLESS_SPAWN_WAVE_TABLE_NAME : mapRow.spawnWave;
        /** 当前模式全部配表波次 */
        const waves = app.dataConfig.getTable<Record<string, { startTime: number; bossWave?: boolean; isClusterWave?: boolean }>>(tableName);
        if (app.combatData.battleMode !== BattleMode.ENDLESS && mapRow.waveProgressMode === 'remaining') {
            return 60 + Object.values(waves).filter(wave => wave.isClusterWave).length * 30;
        }
        /** 最后一波普通怪的开始时间 */
        let lastStartTime = -1;
        for (const wave of Object.values(waves)) {
            if (wave.bossWave === true) continue;
            if (!Number.isFinite(wave.startTime) || wave.startTime < 0) {
                throw new Error(`[TimerPanel] 常规波次开始时间非法: table=${tableName}, startTime=${wave.startTime}`);
            }
            lastStartTime = Math.max(lastStartTime, wave.startTime);
        }
        if (lastStartTime < 0) throw new Error(`[TimerPanel] 地图缺少常规波次: mapId=${app.combatData.mapId}`);
        return lastStartTime + BATTLE_CLEAR_EXTEND_SECOND;
    }
}
