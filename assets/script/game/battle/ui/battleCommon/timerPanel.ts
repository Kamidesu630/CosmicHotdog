import { Animation, Color, Label, Node, Sprite, SpriteFrame } from 'cc';
import app from '../../../../app';
import { AppEventType } from '../../../../appEventType';
import { BattleMode, GameOverReason } from '../../../../model/combatData';
import { ENDLESS_SPAWN_WAVE_TABLE_NAME } from '../../systems/spawn/enemySpawnData';
import { BattleUnitType } from '../../systems/unitRegistrySystem';
import { UnitController } from '../../../entity/unit/unitController';
import { SkyTimePanel } from './skyTimePanel';
import { BATTLE_CLEAR_EXTEND_SECOND } from '../../systems/spawn/enemyStageBalance';

/** 地图配置 */
interface MapRow {
    /** 刷怪与掉落波次配置表名称 */
    spawnWave: string;
    /** 当前地图是否为白天 */
    daytime: boolean;
}

/** 刷怪波次配置 */
interface SpawnWaveRow {
    /** 开局后开始刷新的绝对时间 */
    startTime?: number;
    /** 本波怪物共享持续时间 */
    duration: number;
    /** 是否为 Boss 波次 */
    bossWave?: boolean;
}

/** 战斗局内计时面板 */
export class TimerPanel {
    /** 计时根节点 */
    private _timerRoot: Node;

    /** 警告倒计时根节点 */
    private _warningRoot: Node;

    /** 警告倒计时动画节点 */
    private _warningAnimationNode: Node;

    /** 警告倒计时文本 */
    private _warningTimeText: Label = null;

    /** 警告动画组件 */
    private _warningAnimation: Animation = null;

    /** 当前记录的局内累计整秒值 */
    private _recordedBattleElapsedSecond: number = -1;

    /** 当前显示的警告倒计时整秒值 */
    private _displayWarningRemainSecond: number = -1;

    /** 最后警告秒数阈值 */
    private _warningThresholdSecond: number = 60;

    /** 是否已经显示过最后阶段警告 */
    private _isWarningShowing: boolean = false;

    /** 是否允许进入最后一分钟时显示预警 */
    private _isWarningArmed: boolean = true;

    /** 是否正在播放警告入场动画 */
    private _isWarningInPlaying: boolean = false;

    /** 是否已经派发日出胜利，避免重复结算 */
    private _hasTriggeredSunriseVictory = false;

    /** 开局缓存地图昼夜状态，避免逐帧读取配置 */
    private _isDaytime: boolean;
    /** 日落后强化狼群的刷新间隔秒数 */
    private _moonriseWolfSpawnIntervalSecond = 10;
    /** 距离上一批强化狼群已过去的战斗秒数 */
    private _moonriseWolfElapsedSecond = 0;
    /** 日出退散已播放秒数 */
    private _sunriseElapsedSecond = 0;

    constructor(timerRoot: Node, warningRoot: Node, warningAnimationNode: Node) {
        this._timerRoot = timerRoot;
        this._warningRoot = warningRoot;
        this._warningAnimationNode = warningAnimationNode;
    }

    /** 初始化局内计时 */
    public init() {
        this._warningTimeText = this._warningAnimationNode.getChildByName('time').getComponent(Label);
        this._warningAnimation = this._warningAnimationNode.getComponent(Animation);
        app.commonModel.battleElapsedSecond = 0;
        this._recordedBattleElapsedSecond = -1;
        this._displayWarningRemainSecond = -1;
        this._isWarningShowing = false;
        this._isWarningArmed = true;
        this._isWarningInPlaying = false;
        this._hasTriggeredSunriseVictory = false;
        this._sunriseElapsedSecond = 0;
        this._moonriseWolfElapsedSecond = 0;
        app.combatData.isBossWaveReached = false;
        app.combatData.battleRemainTime = this.readMapClearTime();
        app.combatData.gameOverReason = GameOverReason.NONE;
        app.combatData.resetGameOverWarningRequested = false;
        this._warningRoot.active = false;
        this._warningAnimation.off(Animation.EventType.FINISHED, this.onWarningAnimationFinished, this);
        this._warningAnimation.on(Animation.EventType.FINISHED, this.onWarningAnimationFinished, this);
        this.refreshWarningTimeText(app.combatData.battleRemainTime);
        this._isDaytime = this.readMapDaytime();
        this.initWarningAppearance().catch(error => {
            console.error('[TimerPanel] 昼夜倒计时背景加载失败', error);
        });
        this.initSkyTimePanel();
    }

    /** 逐帧更新局内计时 */
    public tick() {
        if (!app.commonModel.gameStatus) {
            return;
        }
        if (app.combatData.isBattleTransitionPlaying) {
            return;
        }

        if (app.combatData.resetGameOverWarningRequested) {
            this.resetWarningDisplayState();
        }

        const currentElapsedSecond = Math.floor(app.combatData.battleTimeSystem.elapsedSeconds);
        if (currentElapsedSecond !== this._recordedBattleElapsedSecond) {
            this.recordBattleElapsedSecond(currentElapsedSecond);
        }

        if (app.combatData.mapId === 0 || app.combatData.battleMode === BattleMode.ENDLESS) {
            return;
        }

        if (app.combatData.isSunriseVictoryPending) {
            this._sunriseElapsedSecond += app.combatData.battleTimeSystem.deltaSeconds;
            if (this._sunriseElapsedSecond >= 3 && !this._hasTriggeredSunriseVictory) {
                this._hasTriggeredSunriseVictory = true;
                app.notification.emit(AppEventType.GAME_VICTORY_EVENT);
            }
            return;
        }
        if (app.combatData.isEnemyRampage) {
            if (!app.combatData.isEnemyRetreating && !app.combatData.commonBattleHUD.isMainQuestCompleted) {
                this._moonriseWolfElapsedSecond += app.combatData.battleTimeSystem.deltaSeconds;
                if (this._moonriseWolfElapsedSecond >= this._moonriseWolfSpawnIntervalSecond) {
                    this._moonriseWolfElapsedSecond %= this._moonriseWolfSpawnIntervalSecond;
                    app.combatData.enemySpawnSystems.spawnMoonriseWolfCluster();
                }
            }
            return;
        }

        // 暂停使用 Boss 阶段停止倒计时逻辑，保留供后续其他模式复用。
        // if (app.combatData.isBossWaveReached) {
        //     if (this._isWarningShowing) {
        //         this.hideWarningCountDown();
        //     }
        //     return;
        // }

        if (app.combatData.isTargetRangeActive) {
            return;
        }

        // Boss胜利任务已完成时等待掉落结算，夜晚也不能提前触发日出退散。
        if (app.combatData.commonBattleHUD.isMainQuestCompleted || app.combatData.commonBattleHUD.isNightBossQuestCompleted) {
            if (this._isWarningShowing) {
                this.hideWarningCountDown();
            }
            return;
        }

        app.combatData.battleRemainTime -= app.combatData.battleTimeSystem.deltaSeconds;
        if (app.combatData.battleRemainTime <= 0) {
            app.combatData.battleRemainTime = 0;
            this.refreshWarningTimeText(0);
            this.hideWarningCountDown();
            if (this._isDaytime) this.startEnemyRampage();
            else this.startSunriseVictory();
            return;
        }

        this.updateWarningCountDown();
    }

    /** 根据关卡昼夜替换倒计时背景与文本颜色 */
    private async initWarningAppearance() {
        this._warningTimeText.color = new Color(this._isDaytime ? '#009EE9' : '#EE833C');
        /** 当前昼夜背景资源 */
        const frame = await app.loadResMgr.loadAsset<SpriteFrame>(
            `img/bg_battle_time_${this._isDaytime ? 2 : 1}/spriteFrame`, SpriteFrame, 'battleCommon');
        // 资源异步完成时界面可能已退出。
        if (this._warningAnimationNode.isValid) {
            this._warningAnimationNode.getChildByName('bg').getComponent(Sprite).spriteFrame = frame;
        }
    }

    /** 白天超时后强化首领和精英，并追加月升狼群集群 */
    private startEnemyRampage() {
        app.combatData.isEnemyRampage = true;
        this._moonriseWolfElapsedSecond = 0;
        app.audioMgr.playEnemyRampageClip();
        for (const runtime of app.combatData.unitRegistrySystem.getUnitsByType(BattleUnitType.ENEMY)) {
            (runtime.controller as UnitController).enterRampage();
        }
        app.combatData.enemySpawnSystems.spawnMoonriseWolfCluster();
    }

    /** 黑夜日出后先播放三秒退散，再由原结算入口发放奖励 */
    private startSunriseVictory() {
        app.combatData.commonBattleHUD.completeMainSurvivalQuest();
        app.combatData.isSunriseVictoryPending = true;
        app.combatData.isEnemyRetreating = true;
        this._sunriseElapsedSecond = 0;
        app.audioMgr.stopBgAudio();
        app.audioMgr.stopLowHealthClip();
        app.audioMgr.playSunriseVictoryClip();
        app.battleSaveSystem.clearSave();
        for (const runtime of app.combatData.unitRegistrySystem.getUnitsByType(BattleUnitType.ENEMY)) {
            (runtime.controller as UnitController).fleeFromHero();
        }
    }

    /** 初始化独立天幕时间面板 */
    private initSkyTimePanel() {
        if (app.combatData.battleMode === BattleMode.ENDLESS) {
            this._timerRoot.active = false;
            return;
        }

        this._timerRoot.active = true;
        let skyTimePanel = this._timerRoot.getComponent(SkyTimePanel);
        if (skyTimePanel === null) {
            skyTimePanel = this._timerRoot.addComponent(SkyTimePanel);
        }
        skyTimePanel.initUI({
            totalBattleSecond: app.combatData.battleRemainTime,
            daytime: this.readMapDaytime(),
        });
    }

    /** 读取当前地图昼夜配置 */
    private readMapDaytime() {
        const mapTable = app.dataConfig.getTable<Record<string, MapRow>>('mapData');
        const mapId = app.combatData.mapId;
        const mapRow = mapTable[String(mapId)];
        if (!mapRow) {
            throw new Error(`[TimerPanel] 地图配置不存在: mapId=${mapId}`);
        }
        if (typeof mapRow.daytime !== 'boolean') {
            throw new Error(`[TimerPanel] 地图昼夜配置非法: mapId=${mapId}, daytime=${mapRow.daytime}`);
        }
        return mapRow.daytime;
    }

    /** 记录局内累计时长，供结算与任务使用 */
    private recordBattleElapsedSecond(totalSecond: number) {
        const safeTotalSecond = Math.max(0, totalSecond | 0);
        this._recordedBattleElapsedSecond = safeTotalSecond;
        app.commonModel.battleElapsedSecond = safeTotalSecond;
        if (app.combatData.battleMode === BattleMode.NORMAL) {
            app.taskSystem.recordSurviveTimeByCurrentMap(safeTotalSecond);
        }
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
        app.audioMgr.playWaringClip();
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
        // 复活后仍按剩余时间显示预警，避免最后一分钟内无法再次开启。
        this._isWarningArmed = true;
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

    /** 根据最后一个常规波次读取当前地图通关倒计时 */
    private readMapClearTime() {
        const mapTable = app.dataConfig.getTable<Record<string, MapRow>>('mapData');
        const mapId = app.combatData.mapId;
        const mapRow = mapTable[String(mapId)];
        if (!mapRow) {
            throw new Error(`[TimerPanel] 地图配置不存在: mapId=${mapId}`);
        }

        const spawnWaveTableName = app.combatData.battleMode === BattleMode.ENDLESS
            ? ENDLESS_SPAWN_WAVE_TABLE_NAME
            : String(mapRow.spawnWave);
        const spawnWaveTable = app.dataConfig.getTable<Record<string, SpawnWaveRow>>(spawnWaveTableName);
        const waveKeyList = Object.keys(spawnWaveTable);
        /** 最后一个常规波次的刷新时间 */
        let latestNormalWaveStartTime = -1;
        for (let i = 0; i < waveKeyList.length; i++) {
            const waveKey = waveKeyList[i];
            const waveRow = spawnWaveTable[waveKey];
            if (waveRow.bossWave === true) {
                continue;
            }

            const startTime = Number(waveRow.startTime);
            if (!Number.isFinite(startTime) || startTime < 0) {
                throw new Error(`[TimerPanel] 常规波次开始时间非法: table=${spawnWaveTableName}, wave=${waveKey}, startTime=${waveRow.startTime}`);
            }
            latestNormalWaveStartTime = Math.max(latestNormalWaveStartTime, startTime);
        }

        if (latestNormalWaveStartTime < 0) {
            throw new Error(`[TimerPanel] 地图缺少常规波次: mapId=${mapId}, table=${spawnWaveTableName}`);
        }

        return latestNormalWaveStartTime + BATTLE_CLEAR_EXTEND_SECOND;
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
