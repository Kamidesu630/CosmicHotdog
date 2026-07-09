import { _decorator, instantiate, Node, Prefab, Vec3 } from 'cc';
import app from '../../../../app';
import { AppEventType } from '../../../../appEventType';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import type { UnitInitData } from '../../../entity/unit/unitController';
import { UnitController } from '../../../entity/unit/unitController';
import {
    BuildingController,
    type BuildingData,
    type BuildingInitParams,
    type BuildingMapDropLifeController,
} from '../../../entity/building/buildingController';
import { MapDropData, MapDropStageRuntime, MapDropUnitRuntime, MapDropWaveRuntime } from './mapDropData';
const { ccclass } = _decorator;

/** 建筑编号起始值 */
const BUILDING_ID_MIN = 1000;

/** 激活中的单种地图掉落生成状态 */
interface ActiveMapDropUnitState {
    /** 掉落单位运行时配置 */
    unitSpawnRuntime: MapDropUnitRuntime;
    /** 已生成数量 */
    spawnedCount: number;
    /** 下次生成时间 */
    nextSpawnTime: number;
}

/** 激活中的地图掉落波次状态 */
interface ActiveMapDropWaveState {
    /** 波次运行时配置 */
    waveRuntime: MapDropWaveRuntime;
    /** 当前波次各单位生成状态 */
    unitStateList: ActiveMapDropUnitState[];
}

/** 存活中的地图掉落实例 */
interface ActiveMapDropUnitLife {
    /** 当前实例节点 */
    node: Node;
    /** 到期时间 */
    expireTime: number;
    /** 是否暂停回收计时 */
    isRecyclePaused: boolean;
}

@ccclass('MapDropSystems')
export class MapDropSystems extends BaseWindow {
    /** 地图掉落数据 */
    private mapDropData: MapDropData = null;

    /** 单位配置总表 */
    private _unitAllData: Record<string, UnitInitData> = {};

    /** 建筑配置总表 */
    private _buildingAllData: Record<string, BuildingData> = {};

    /** 当前地图掉落运行时数据 */
    private currentStageRuntime: MapDropStageRuntime = null;

    /** 已进行战斗时间 */
    private elapsedBattleTime: number = 0;

    /** 下一个待激活波次下标 */
    private nextWaveIndex: number = 0;

    /** 激活中的波次列表 */
    private activeWaveStateList: ActiveMapDropWaveState[] = [];

    /** 存活中的地图掉落实例列表 */
    private activeUnitLifeList: ActiveMapDropUnitLife[] = [];

    /** 是否已完成初始化 */
    private isReady: boolean = false;

    /** 是否已刷完全部波次 */
    private isFinished: boolean = false;

    /** 是否正在处理生成 */
    private isProcessingSpawn: boolean = false;

    /** 当前是否处于暂停状态 */
    private _isPaused: boolean = false;

    /** 是否已经注册暂停事件 */
    private _isPauseListenerRegistered: boolean = false;

    /** 全图随机找点尝试次数 */
    private randomPositionTryCount: number = 48;

    /** 临时随机世界坐标缓存 */
    private randomWorldPosition: Vec3 = new Vec3();

    constructor() {
        super();
    }

    public initUI(data?: unknown) {
        super.initUI();
        this.addListener(data);
    }

    public addListener(data?: unknown) {
        this.registerPauseListener();
        void this.initMapDropSystems(data);
    }

    /** 等待系统准备完成 */
    public async waitUntilReady() {
        while (!this.isReady) {
            await this.waitNextFrame();
        }
    }

    /** 注册暂停事件 */
    private registerPauseListener() {
        this._isPaused = !app.commonModel.gameStatus;
        if (this._isPauseListenerRegistered) {
            return;
        }

        app.notification.on(AppEventType.GAME_PAUSE, this.onGamePause, this);
        app.notification.on(AppEventType.GAME_START, this.onGameStart, this);
        this._isPauseListenerRegistered = true;
    }

    /** 游戏暂停 */
    private onGamePause() {
        this._isPaused = true;
    }

    /** 游戏恢复 */
    private onGameStart() {
        this._isPaused = false;
    }

    /** 初始化地图掉落系统 */
    private async initMapDropSystems(data?: unknown) {
        this.mapDropData = new MapDropData();
        this.mapDropData.initUI(data);
        this._unitAllData = app.dataConfig.getTable('unitData');
        this._buildingAllData = app.dataConfig.getTable('buildingData');

        if (!this.mapDropData.hasCurrentStageRuntime()) {
            this.currentStageRuntime = null;
            this.resetRuntimeState();
            this.isReady = true;
            return;
        }

        this.currentStageRuntime = this.mapDropData.getCurrentStageRuntime();
        await this.loadObjectPool();
        this.resetRuntimeState();
        this.isReady = true;
    }

    /** 预加载地图掉落单位对象池 */
    private async loadObjectPool() {
        const spawnIdList = this.mapDropData.getCurrentStageUnitIdList();
        const warmupCountMap = this.mapDropData.getCurrentStageWarmupCountByUnitId();
        const loadTaskList: Promise<void>[] = [];

        for (let i = 0; i < spawnIdList.length; i++) {
            const spawnId = spawnIdList[i];
            if (this.isBuildingSpawnId(spawnId)) {
                const buildingData = this._buildingAllData[String(spawnId)];
                if (!buildingData) {
                    throw new Error(`[MapDropSystems] 地图掉落关联建筑不存在: buildingId=${spawnId}`);
                }
                loadTaskList.push(app.loadResMgr.loadBundle(String(buildingData.bundle)).then(() => undefined));
                continue;
            }

            const unitData = this._unitAllData[String(spawnId)];
            if (!unitData) {
                throw new Error(`[MapDropSystems] 地图掉落关联单位不存在: unitId=${spawnId}`);
            }

            const warmCount = warmupCountMap.get(spawnId);
            if (warmCount === undefined) {
                throw new Error(`[MapDropSystems] 地图掉落预热数量不存在: spawnId=${spawnId}`);
            }

            loadTaskList.push(
                app.objectPoolManager.registerConfigByPath(
                    String(unitData.key),
                    String(unitData.prefab),
                    warmCount,
                    999,
                    String(unitData.bundle),
                    'UnitController',
                )
            );
        }

        await Promise.all(loadTaskList);
    }

    /** 重置运行时状态 */
    private resetRuntimeState() {
        this.elapsedBattleTime = 0;
        this.nextWaveIndex = 0;
        this.activeWaveStateList = [];
        this.activeUnitLifeList = [];
        this.isFinished = false;
        this.isProcessingSpawn = false;
    }

    update(dt: number) {
        if (!this.isReady || this._isPaused || !app.commonModel.gameStatus) {
            return;
        }
        if (!this.currentStageRuntime) {
            return;
        }

        this.elapsedBattleTime += dt;
        this.recycleExpiredUnits();
        this.activateReadyWaveList();
        if (this.isProcessingSpawn) {
            return;
        }
        if (this.isFinished) {
            return;
        }
        void this.processActiveWaveList();
    }

    /** 激活所有到时波次 */
    private activateReadyWaveList() {
        while (this.nextWaveIndex < this.currentStageRuntime.waveList.length) {
            const waveRuntime = this.currentStageRuntime.waveList[this.nextWaveIndex];
            if (waveRuntime.startTime > this.elapsedBattleTime) {
                return;
            }

            this.activeWaveStateList.push(this.buildActiveWaveState(waveRuntime));
            this.nextWaveIndex += 1;
        }
    }

    /** 构建激活波次状态 */
    private buildActiveWaveState(waveRuntime: MapDropWaveRuntime) {
        const unitStateList: ActiveMapDropUnitState[] = [];
        for (let i = 0; i < waveRuntime.unitSpawnList.length; i++) {
            const unitSpawnRuntime = waveRuntime.unitSpawnList[i];
            unitStateList.push({
                unitSpawnRuntime: unitSpawnRuntime,
                spawnedCount: 0,
                nextSpawnTime: waveRuntime.startTime,
            });
        }
        return {
            waveRuntime: waveRuntime,
            unitStateList: unitStateList,
        };
    }

    /** 处理激活中的波次列表 */
    private async processActiveWaveList() {
        this.isProcessingSpawn = true;
        try {
            for (let i = this.activeWaveStateList.length - 1; i >= 0; i--) {
                const activeWaveState = this.activeWaveStateList[i];
                await this.processSingleWave(activeWaveState);
                if (!this.isWaveFinished(activeWaveState)) {
                    continue;
                }

                this.activeWaveStateList.splice(i, 1);
            }

            if (this.nextWaveIndex >= this.currentStageRuntime.waveList.length) {
                if (this.activeWaveStateList.length <= 0) {
                    this.isFinished = true;
                }
            }
        } finally {
            this.isProcessingSpawn = false;
        }
    }

    /** 处理单个波次 */
    private async processSingleWave(activeWaveState: ActiveMapDropWaveState) {
        for (let i = 0; i < activeWaveState.unitStateList.length; i++) {
            const unitState = activeWaveState.unitStateList[i];
            while (true) {
                if (unitState.spawnedCount >= unitState.unitSpawnRuntime.count) {
                    break;
                }
                if (unitState.nextSpawnTime > this.elapsedBattleTime) {
                    break;
                }
                await this.waitUntilGameResumed();
                const spawnPosition = this.findRandomSpawnWorldPosition(unitState.unitSpawnRuntime.unitId);
                if (spawnPosition === null) {
                    return;
                }

                await this.spawnMapDropUnit(unitState.unitSpawnRuntime, spawnPosition);
                unitState.spawnedCount += 1;
                unitState.nextSpawnTime = this.buildNextSpawnTime(
                    activeWaveState.waveRuntime,
                    unitState.unitSpawnRuntime,
                    unitState.spawnedCount,
                );
            }
        }
    }

    /** 判断当前波次是否已经生成完成 */
    private isWaveFinished(activeWaveState: ActiveMapDropWaveState) {
        for (let i = 0; i < activeWaveState.unitStateList.length; i++) {
            const unitState = activeWaveState.unitStateList[i];
            if (unitState.spawnedCount < unitState.unitSpawnRuntime.count) {
                return false;
            }
        }
        return true;
    }

    /** 计算下一次生成时间 */
    private buildNextSpawnTime(
        waveRuntime: MapDropWaveRuntime,
        unitSpawnRuntime: MapDropUnitRuntime,
        spawnedCount: number,
    ) {
        if (unitSpawnRuntime.spawnInterval <= 0) {
            return waveRuntime.startTime;
        }
        return waveRuntime.startTime + unitSpawnRuntime.spawnInterval * spawnedCount;
    }

    /** 全图随机查找一个可生成世界坐标 */
    private findRandomSpawnWorldPosition(spawnId: number) {
        const pathfindingSystems = app.combatData.mapPathfindingSystems;
        const gridInfo = pathfindingSystems.getGridInfo();
        const spawnRadius = this.resolveSpawnRadius(spawnId);

        const halfWidth = gridInfo.mapWidth * 0.5;
        const halfHeight = gridInfo.mapHeight * 0.5;
        for (let i = 0; i < this.randomPositionTryCount; i++) {
            const spawnX = (Math.random() * 2 - 1) * halfWidth;
            const spawnY = (Math.random() * 2 - 1) * halfHeight;
            this.randomWorldPosition.set(spawnX, spawnY, 0);
            pathfindingSystems.clampWorldPosInsideMapBounds(this.randomWorldPosition, spawnRadius, this.randomWorldPosition);
            if (!pathfindingSystems.isWalkableWorldWithRadius(this.randomWorldPosition, spawnRadius)) {
                continue;
            }
            return this.randomWorldPosition.clone();
        }

        return null;
    }

    /** 生成单个地图掉落单位 */
    private async spawnMapDropUnit(unitSpawnRuntime: MapDropUnitRuntime, spawnWorldPosition: Vec3) {
        const unitNode = await this.spawnMapDropNode(unitSpawnRuntime.unitId, spawnWorldPosition);
        unitNode.setWorldPosition(spawnWorldPosition);
        app.combatData.sorting2DSystem.markSiblingOrderDirty();

        if (!this.isBuildingSpawnId(unitSpawnRuntime.unitId)) {
            const unitRuntime = app.combatData.unitRegistrySystem.getUnitByNode(unitNode);
            if (unitRuntime === null) {
                throw new Error(`[MapDropSystems] 地图掉落对象注册失败: spawnId=${unitSpawnRuntime.unitId}`);
            }
        }

        if (unitSpawnRuntime.poolDuration <= 0) {
            return;
        }

        this.activeUnitLifeList.push({
            node: unitNode,
            expireTime: this.elapsedBattleTime + unitSpawnRuntime.poolDuration,
            isRecyclePaused: false,
        });
    }

    /** 生成地图掉落对象 */
    private async spawnMapDropNode(
        spawnId: number,
        spawnWorldPosition: Vec3,
    ) {
        if (this.isBuildingSpawnId(spawnId)) {
            return await this.spawnMapDropBuildingNode(spawnId, spawnWorldPosition);
        }
        return await this.getMapDropUnitNode(spawnId, spawnWorldPosition);
    }

    /** 取出地图掉落单位对象 */
    private async getMapDropUnitNode(unitId: number, spawnWorldPosition: Vec3) {
        const unitData = this._unitAllData[String(unitId)];
        if (!unitData) {
            throw new Error(`[MapDropSystems] 生成单位不存在: unitId=${unitId}`);
        }
        const initData: UnitInitData = {
            ...unitData,
            runtimeCampId: 2,
            excludeFromVictoryCondition: true,
        };
        const unitNode = await app.objectPoolManager.spawnAndInit(
            String(unitData.key),
            initData,
            app.combatData.worldRoot.entityRoot,
            spawnWorldPosition,
        );
        unitNode.active = true;
        return unitNode;
    }

    /** 生成地图掉落建筑对象 */
    private async spawnMapDropBuildingNode(
        buildingId: number,
        spawnWorldPosition: Vec3,
    ) {
        const buildingData = this._buildingAllData[String(buildingId)];
        if (!buildingData) {
            throw new Error(`[MapDropSystems] 生成建筑不存在: buildingId=${buildingId}`);
        }

        await app.loadResMgr.loadBundle(String(buildingData.bundle));
        const buildingPrefab = await app.loadResMgr.loadAsset<Prefab>(
            String(buildingData.prefab),
            Prefab,
            String(buildingData.bundle),
        );
        const buildingNode = instantiate(buildingPrefab);
        app.combatData.worldRoot.mapRoot.addChild(buildingNode);
        buildingNode.setWorldPosition(spawnWorldPosition);

        const mapDropLifeController = this.createMapDropLifeController(buildingNode);
        const buildingController = buildingNode.addComponent(BuildingController);
        const initParams: BuildingInitParams = {
            marker: null,
            buildingId: buildingId,
            staticBlockSourceIdList: [],
            mapDropLifeController: mapDropLifeController,
        };
        buildingController.initUI(initParams);
        return buildingNode;
    }

    /** 回收到期单位 */
    private recycleExpiredUnits() {
        for (let i = this.activeUnitLifeList.length - 1; i >= 0; i--) {
            const unitLife = this.activeUnitLifeList[i];
            if (unitLife.isRecyclePaused) {
                continue;
            }
            if (unitLife.expireTime > this.elapsedBattleTime) {
                continue;
            }

            this.activeUnitLifeList.splice(i, 1);
            this.recycleMapDropRuntimeByNode(unitLife.node);
        }
    }

    /** 判断是否为建筑生成编号 */
    private isBuildingSpawnId(spawnId: number) {
        return spawnId >= BUILDING_ID_MIN;
    }

    /** 解析生成对象体积半径 */
    private resolveSpawnRadius(spawnId: number) {
        if (this.isBuildingSpawnId(spawnId)) {
            return 0;
        }

        const unitData = this._unitAllData[String(spawnId)];
        if (!unitData) {
            throw new Error(`[MapDropSystems] 生成单位不存在: unitId=${spawnId}`);
        }

        const unitSize = Number(unitData.size);
        if (!Number.isFinite(unitSize)) {
            throw new Error(`[MapDropSystems] 单位尺寸非法: unitId=${spawnId}, size=${unitData.size}`);
        }
        return unitSize;
    }

    /** 等待下一帧 */
    private waitNextFrame() {
        return new Promise<void>((resolve) => {
            this.scheduleOnce(() => {
                resolve();
            }, 0);
        });
    }

    /** 等待游戏恢复 */
    private async waitUntilGameResumed() {
        while (this._isPaused || !app.commonModel.gameStatus) {
            await this.waitNextFrame();
        }
    }

    protected onDestroy() {
        if (this._isPauseListenerRegistered) {
            app.notification.off(AppEventType.GAME_PAUSE, this.onGamePause, this);
            app.notification.off(AppEventType.GAME_START, this.onGameStart, this);
            this._isPauseListenerRegistered = false;
        }
    }

    /** 创建地图掉落实例生命周期控制器 */
    private createMapDropLifeController(targetNode: Node): BuildingMapDropLifeController {
        return {
            pauseRecycleTimer: () => {
                this.pauseMapDropRecycleTimerByNode(targetNode);
            },
            finishRecycle: () => {
                this.finishMapDropLifeByNode(targetNode);
            },
        };
    }

    /** 按节点暂停地图掉落实例回收计时 */
    private pauseMapDropRecycleTimerByNode(targetNode: Node) {
        const unitLife = this.findActiveUnitLifeByNode(targetNode);
        if (unitLife === null) {
            return;
        }

        unitLife.isRecyclePaused = true;
    }

    /** 按节点结束地图掉落实例生命周期 */
    private finishMapDropLifeByNode(targetNode: Node) {
        this.removeActiveUnitLifeByNode(targetNode);
        this.recycleMapDropRuntimeByNode(targetNode);
    }

    /** 按节点查找存活实例 */
    private findActiveUnitLifeByNode(targetNode: Node) {
        for (let i = 0; i < this.activeUnitLifeList.length; i++) {
            const unitLife = this.activeUnitLifeList[i];
            if (unitLife.node !== targetNode) {
                continue;
            }
            return unitLife;
        }
        return null;
    }

    /** 按节点移除存活实例记录 */
    private removeActiveUnitLifeByNode(targetNode: Node) {
        for (let i = this.activeUnitLifeList.length - 1; i >= 0; i--) {
            if (this.activeUnitLifeList[i].node !== targetNode) {
                continue;
            }
            this.activeUnitLifeList.splice(i, 1);
            return;
        }
    }

    /** 按节点执行地图掉落实例回收 */
    private recycleMapDropRuntimeByNode(targetNode: Node) {
        const unitRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (unitRuntime !== null) {
            const controller = unitRuntime.controller;
            if (controller instanceof UnitController) {
                controller.recycle();
                return;
            }
        }

        const buildingController = targetNode.getComponent(BuildingController);
        if (buildingController !== null) {
            buildingController.destroyBuilding();
            return;
        }

        throw new Error(`[MapDropSystems] 未支持的地图掉落回收类型: node=${targetNode.name}`);
    }
}
