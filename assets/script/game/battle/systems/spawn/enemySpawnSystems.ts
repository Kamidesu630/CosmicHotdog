import { _decorator, Node, Vec3, view } from 'cc';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import { EnemySpawnData, SpawnEntryRuntime, SpawnStageRuntime, SpawnWaveRuntime } from './enemySpawnData';
import app from '../../../../app';
import { AppEventType } from '../../../../appEventType';
import { BattleUnitType } from '../unitRegistrySystem';
const { ccclass } = _decorator;

@ccclass('EnemySpawnSystems')
export class EnemySpawnSystems extends BaseWindow {
    /** 敌人生成数据 */
    private enemySpawnData: EnemySpawnData = null;

    /** 敌人配置总表 */
    private enemyAllData: any = {};

    /** 当前关卡刷怪运行时数据 */
    private currentStageRuntime: SpawnStageRuntime = null;

    /** 当前执行到的波次下标 */
    private currentWaveIndex: number = 0;

    /** 当前波次剩余等待时间 */
    private currentWaveCountdown: number = 0;

    /** 是否已完成初始化 */
    private isReady: boolean = false;

    /** 是否已刷完全部波次 */
    private isFinished: boolean = false;

    /** 是否正在执行当前波次生成 */
    private isSpawningWave: boolean = false;

    /** 玩家世界坐标缓存 */
    private heroWorldPosition: Vec3 = new Vec3();

    /** 临时生成世界坐标缓存 */
    private spawnWorldPosition: Vec3 = new Vec3();

    /** 可视范围外最小额外边距 */
    private spawnOutsidePadding: number = 96;

    /** 刷怪环带厚度 */
    private spawnRingThickness: number = 160;

    /** 单次找点最大尝试次数 */
    private spawnPositionTryCount: number = 24;

    /**调试模式*/
    private debugMode: boolean = true;

    /** 当前是否处于暂停状态 */
    private _isPaused: boolean = false;

    /** 是否已经注册暂停事件 */
    private _isPauseListenerRegistered: boolean = false;

    constructor() {
        super();
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener(data);
    }
    
    public addListener(data?: any) {
        this._registerPauseListener();
        this.initSpawnSystems(data);
    }

    /** 注册暂停事件 */
    private _registerPauseListener() {
        this._isPaused = !app.commonModel.gameStatus;
        if (this._isPauseListenerRegistered) {
            return;
        }

        app.notification.on(AppEventType.GAME_PAUSE, this._onGamePause, this);
        app.notification.on(AppEventType.GAME_START, this._onGameStart, this);
        this._isPauseListenerRegistered = true;
    }

    /** 游戏暂停 */
    private _onGamePause() {
        this._isPaused = true;
    }

    /** 游戏恢复 */
    private _onGameStart() {
        this._isPaused = false;
    }

    /** 初始化生成系统 */
    private async initSpawnSystems(data?: any) {
        this.enemySpawnData = new EnemySpawnData();
        this.enemySpawnData.initUI(data);

        this.enemyAllData = app.dataConfig.getTable('enemyData');
        this.currentStageRuntime = this.enemySpawnData.getCurrentStageRuntime();
        await this.loadObjectPool();
        this.resetWaveState();
        this.isReady = true;
    }

    /** 等待生成系统准备完成 */
    public async waitUntilReady() {
        while (!this.isReady) {
            await this.waitNextFrame();
        }
    }

    /** 预加载怪物对象池 */
    public async loadObjectPool() {
        const enemyIdList = this.enemySpawnData.getCurrentStageEnemyIdList();
        const enemyWarmupCountMap = this.enemySpawnData.getCurrentStageWarmupCountByEnemyId();
        const loadTaskList: Promise<void>[] = [];

        for (let i = 0; i < enemyIdList.length; i++) {
            const enemyId = enemyIdList[i];
            const enemyData = this.enemyAllData[String(enemyId)];
            const warmCount = enemyWarmupCountMap.get(enemyId) || 0;
            loadTaskList.push(
                app.objectPoolManager.registerConfigByPath(
                    enemyData.key,
                    enemyData.prefab,
                    warmCount,
                    999,
                    enemyData.bundle,
                    enemyData.scriptName,
                )
            );
        }

        await Promise.all(loadTaskList);
    }

    /** 重置关卡波次状态 */
    private resetWaveState() {
        this.currentWaveIndex = 0;
        this.currentWaveCountdown = 0;
        this.isFinished = false;
        this.isSpawningWave = false;

        const firstWaveRuntime = this.currentStageRuntime.waveList[0];
        if (firstWaveRuntime) {
            this.currentWaveCountdown = firstWaveRuntime.spawnEntryList[0].interval;
        }
    }

    update(dt: number) {
        if (!this.isReady || this.isFinished || this._isPaused || !app.commonModel.gameStatus) {
            return;
        }

        if (!app.combatData.heroData.node) {
            return;
        }

        if (this.isSpawningWave) {
            return;
        }

        this.currentWaveCountdown -= dt;
        if (this.currentWaveCountdown > 0) {
            return;
        }

        this.startCurrentWave();
    }

    /** 启动当前波次生成 */
    private async startCurrentWave() {
        const waveRuntime = this.currentStageRuntime.waveList[this.currentWaveIndex];
        if (!waveRuntime) {
            this.isFinished = true;
            return;
        }

        this.debugLog(
            /** 当前波次编号 */
            waveRuntime.wave,
            /** 当前阶段文本 */
            '开始刷新',
        );

        this.isSpawningWave = true;
        await this.spawnWave(waveRuntime);
        this.isSpawningWave = false;

        this.debugLog(
            /** 当前波次编号 */
            waveRuntime.wave,
            /** 当前阶段文本 */
            '生成完毕',
        );

        this.moveToNextWave();
    }

    /** 生成单个波次 */
    private async spawnWave(
        /** 当前波次数据 */
        waveRuntime: SpawnWaveRuntime,
    ) {
        for (let i = 0; i < waveRuntime.spawnEntryList.length; i++) {
            const spawnEntry = waveRuntime.spawnEntryList[i];
            for (let j = 0; j < spawnEntry.count; j++) {
                await this.waitUntilGameResumed();
                const enemyId = this.pickEnemyIdByEntry(spawnEntry);
                const spawnPosition = this.findSpawnWorldPosition(enemyId);
                if (!spawnPosition) {
                    continue;
                }
                await this.spawnEnemy(enemyId, spawnPosition);
            }
        }
    }

    /** 切换到下一波 */
    private moveToNextWave() {
        this.currentWaveIndex += 1;

        const nextWaveRuntime = this.currentStageRuntime.waveList[this.currentWaveIndex];
        if (!nextWaveRuntime) {
            this.isFinished = true;
            return;
        }

        this.currentWaveCountdown = nextWaveRuntime.spawnEntryList[0].interval;
    }

    /** 按权重从刷怪项中抽取怪物编号 */
    private pickEnemyIdByEntry(
        /** 当前刷怪项 */
        spawnEntry: SpawnEntryRuntime,
    ) {
        const poolRuntime = spawnEntry.poolRuntime;
        const randomWeight = Math.random() * poolRuntime.totalWeight;
        let weightCursor = 0;

        for (let i = 0; i < poolRuntime.enemyList.length; i++) {
            const enemyEntry = poolRuntime.enemyList[i];
            weightCursor += enemyEntry.weight;
            if (randomWeight <= weightCursor) {
                return enemyEntry.enemyId;
            }
        }

        return poolRuntime.enemyList[poolRuntime.enemyList.length - 1].enemyId;
    }

    /** 查找可生成的世界坐标 */
    private findSpawnWorldPosition(enemyId: number) {
        const pathfindingSystems = app.combatData.mapPathfindingSystems;
        const heroNode = app.combatData.heroData.node;
        const visibleSize = view.getVisibleSize();
        const minSpawnRadius = Math.max(visibleSize.width, visibleSize.height) * 0.5 + this.spawnOutsidePadding;
        const enemyData = this.enemyAllData[String(enemyId)];
        const enemySize = enemyData.size;

        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(heroNode, this.heroWorldPosition);

        for (let i = 0; i < this.spawnPositionTryCount; i++) {
            const angle = Math.random() * Math.PI * 2;
            const radius = minSpawnRadius + Math.random() * this.spawnRingThickness;
            const spawnX = this.heroWorldPosition.x + Math.cos(angle) * radius;
            const spawnY = this.heroWorldPosition.y + Math.sin(angle) * radius;
            this.spawnWorldPosition.set(spawnX, spawnY, this.heroWorldPosition.z);

            pathfindingSystems.clampWorldPosInsideMapBounds(
                this.spawnWorldPosition,
                enemySize,
                this.spawnWorldPosition
            );

            if (!pathfindingSystems.isWalkableWorldWithRadius(this.spawnWorldPosition, enemySize)) {
                continue;
            }

            return this.spawnWorldPosition.clone();
        }

        return null;
    }

    /** 生成单个怪物 */
    private async spawnEnemy(
        /** 怪物编号 */
        enemyId: number,
        /** 生成世界坐标 */
        spawnWorldPosition: Vec3,
    ) {
        const enemyObject = await this.getEnemyObject(enemyId, spawnWorldPosition);
        enemyObject.setWorldPosition(spawnWorldPosition);
        app.combatData.sorting2DSystem.markSiblingOrderDirty();
    }

    /** 取出怪物对象 */
    private async getEnemyObject(
        /** 怪物编号 */
        enemyId: number,
        /** 生成世界坐标 */
        spawnWorldPosition: Vec3,
    ) {
        const enemyData = this.enemyAllData[String(enemyId)];
        const enemyObject = await app.objectPoolManager.spawnAndInit(
            enemyData.key,
            enemyData,
            app.combatData.worldRoot.entityRoot,
            spawnWorldPosition,
        );
        return enemyObject;
    }

    /** 等待下一帧 */
    private waitNextFrame() {
        return new Promise<void>((resolve) => {
            this.scheduleOnce(() => {
                resolve();
            }, 0);
        });
    }

    /** 等待游戏恢复，避免暂停期间继续刷完整波 */
    private async waitUntilGameResumed() {
        while (this._isPaused || !app.commonModel.gameStatus) {
            await this.waitNextFrame();
        }
    }

    /**调试日志*/
    private debugLog(
        /** 当前波次编号 */
        wave: number,
        /** 当前阶段文本 */
        phase: string,
    ) {
        if (!this.debugMode) {
            return;
        }

        const enemyList = app.combatData.unitRegistrySystem.getUnitsByType(BattleUnitType.ENEMY);
        console.log(`[EnemySpawnSystems] ${phase} wave=${wave}, enemyCount=${enemyList.length}`);
    }
}
