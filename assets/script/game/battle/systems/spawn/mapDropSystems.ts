import { _decorator, instantiate, Node, Prefab, Vec3 } from 'cc';
import app from '../../../../app';
import { AppEventType } from '../../../../appEventType';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import type { UnitInitData } from '../../../entity/unit/unitController';
import { UnitController } from '../../../entity/unit/unitController';
import {
    BuildingType,
    BuildingController,
    type BuildingData,
    type BuildingInitParams,
    type BuildingMapDropLifeController,
} from '../../../entity/building/buildingController';
import { isWorldPositionInsidePolygon } from '../../common/bossArenaUtils';
import { MapDropData, MapDropSpawnRuntime, MapDropStageRuntime, MapDropWaveRuntime } from './mapDropData';
import { DropItemInitData, getDropItemPoolKey } from '../../common/dropItem';
import { BattleFrameTaskCategory } from '../battleFrameScheduler';
import type { BattleFrameScheduler } from '../battleFrameScheduler';
const { ccclass } = _decorator;

/** 激活中的单种地图掉落生成状态 */
interface ActiveMapDropSpawnState {
    /** 掉落生成运行时配置 */
    spawnRuntime: MapDropSpawnRuntime;
    /** 已生成数量 */
    spawnedCount: number;
    /** 下次生成时间 */
    nextSpawnTime: number;
}

/** 激活中的地图掉落波次状态 */
interface ActiveMapDropWaveState {
    /** 波次运行时配置 */
    waveRuntime: MapDropWaveRuntime;
    /** 当前波次各对象生成状态 */
    spawnStateList: ActiveMapDropSpawnState[];
}

/** 存活中的地图掉落实例 */
interface ActiveMapDropRuntimeLife {
    /** 当前实例节点 */
    node: Node;
    /** 到期时间 */
    expireTime: number;
    /** 是否暂停回收计时 */
    isRecyclePaused: boolean;
}

/** 地图掉落生成坐标 */
interface MapDropSpawnPosition {
    /** 生成世界坐标 */
    worldPosition: Vec3;
    /** 占领圈事件点索引，非占领圈为 -1 */
    capturePointIndex: number;
}

/** 地图掉落区域运行时数据 */
interface ItemDropPolygonRuntime {
    /** 世界坐标顶点列表 */
    worldPointList: Vec3[];
    /** 区域最小横坐标 */
    minX: number;
    /** 区域最大横坐标 */
    maxX: number;
    /** 区域最小纵坐标 */
    minY: number;
    /** 区域最大纵坐标 */
    maxY: number;
    /** 区域面积 */
    area: number;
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
    private activeRuntimeLifeList: ActiveMapDropRuntimeLife[] = [];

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

    /** 注册时绑定的战斗分帧调度器 */
    private _battleFrameScheduler: BattleFrameScheduler = null;

    /** 单帧单个掉落找点最大尝试次数 */
    private readonly _itemDropPositionTryCountPerFrame: number = 8;

    /** 临时随机世界坐标缓存 */
    private randomWorldPosition: Vec3 = new Vec3();

    /** 已被活跃占领圈占用的地图事件点索引集合 */
    private activeCapturePointIndexSet: Set<number> = new Set<number>();

    /** 占领圈节点对应的地图事件点索引 */
    private capturePointIndexByNode: Map<Node, number> = new Map<Node, number>();

    /** 地图掉落区域运行时列表 */
    private itemDropPolygonRuntimeList: ItemDropPolygonRuntime[] = [];

    /** 地图掉落区域总面积 */
    private itemDropPolygonTotalArea: number = 0;

    constructor() {
        super();
    }

    public initUI(data?: unknown) {
        super.initUI();
        this.addListener(data);
    }

    public addListener(data?: unknown) {
        this.registerPauseListener();
        this._battleFrameScheduler = app.combatData.battleFrameScheduler;
        this._battleFrameScheduler.registerTask(BattleFrameTaskCategory.SPAWN, this);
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
        this.initItemDropPolygonRuntimeList();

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

    /** 预加载地图掉落对象资源 */
    private async loadObjectPool() {
        const spawnIdList = this.mapDropData.getCurrentStageUnitIdList();
        /** 当前地图建筑编号列表 */
        const buildingIdList = this.mapDropData.getCurrentStageBuildingIdList();
        const warmupCountMap = this.mapDropData.getCurrentStageWarmupCountByUnitId();
        const loadTaskList: Promise<void>[] = [];

        for (let i = 0; i < spawnIdList.length; i++) {
            const spawnId = spawnIdList[i];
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
                    100,
                    String(unitData.bundle),
                    'UnitController',
                )
            );
        }

        for (let i = 0; i < buildingIdList.length; i++) {
            /** 当前建筑编号 */
            const buildingId = buildingIdList[i];
            /** 当前建筑配置 */
            const buildingData = this._buildingAllData[String(buildingId)];
            if (!buildingData) {
                throw new Error(`[MapDropSystems] 地图掉落关联建筑不存在: buildingId=${buildingId}`);
            }
            loadTaskList.push(app.loadResMgr.loadBundle(String(buildingData.bundle)).then(() => undefined));
        }

        await Promise.all(loadTaskList);
    }

    /** 重置运行时状态 */
    private resetRuntimeState() {
        this.elapsedBattleTime = 0;
        this.nextWaveIndex = 0;
        this.activeWaveStateList = [];
        this.activeRuntimeLifeList = [];
        this.activeCapturePointIndexSet.clear();
        this.capturePointIndexByNode.clear();
        this.isFinished = false;
        this.isProcessingSpawn = false;
    }

    /** 执行一次地图掉落位置搜索与实际生成分帧任务 */
    public processFrameTask(deltaTime: number) {
        if (!this.isReady || this._isPaused || !app.commonModel.gameStatus) {
            return;
        }
        if (!this.currentStageRuntime) {
            return;
        }

        this.elapsedBattleTime += deltaTime;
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
        const spawnStateList: ActiveMapDropSpawnState[] = [];
        for (let i = 0; i < waveRuntime.spawnList.length; i++) {
            const spawnRuntime = waveRuntime.spawnList[i];
            spawnStateList.push({
                spawnRuntime: spawnRuntime,
                spawnedCount: 0,
                nextSpawnTime: waveRuntime.startTime,
            });
        }
        return {
            waveRuntime: waveRuntime,
            spawnStateList: spawnStateList,
        };
    }

    /** 处理激活中的波次列表 */
    private async processActiveWaveList() {
        this.isProcessingSpawn = true;
        try {
            for (let i = this.activeWaveStateList.length - 1; i >= 0; i--) {
                const activeWaveState = this.activeWaveStateList[i];
                const hasProcessedSpawnRequest = await this.processSingleWave(activeWaveState);
                if (this.isWaveFinished(activeWaveState)) {
                    this.activeWaveStateList.splice(i, 1);
                }
                if (hasProcessedSpawnRequest) {
                    break;
                }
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
        for (let i = 0; i < activeWaveState.spawnStateList.length; i++) {
            const spawnState = activeWaveState.spawnStateList[i];
            if (spawnState.spawnedCount >= spawnState.spawnRuntime.count) {
                continue;
            }
            if (spawnState.nextSpawnTime > this.elapsedBattleTime) {
                continue;
            }
            await this.waitUntilGameResumed();
            const spawnPosition = this.findSpawnWorldPosition(spawnState.spawnRuntime);
            if (spawnPosition === null) {
                return true;
            }

            try {
                await this.spawnMapDropRuntime(
                    spawnState.spawnRuntime,
                    spawnPosition.worldPosition,
                    spawnPosition.capturePointIndex,
                );
            } catch (error) {
                this.releaseCapturePointIndex(spawnPosition.capturePointIndex);
                throw error;
            }
            spawnState.spawnedCount += 1;
            spawnState.nextSpawnTime = this.buildNextSpawnTime(
                activeWaveState.waveRuntime,
                spawnState.spawnRuntime,
                spawnState.spawnedCount,
            );
            return true;
        }
        return false;
    }

    /** 判断当前波次是否已经生成完成 */
    private isWaveFinished(activeWaveState: ActiveMapDropWaveState) {
        for (let i = 0; i < activeWaveState.spawnStateList.length; i++) {
            const spawnState = activeWaveState.spawnStateList[i];
            if (spawnState.spawnedCount < spawnState.spawnRuntime.count) {
                return false;
            }
        }
        return true;
    }

    /** 计算下一次生成时间 */
    private buildNextSpawnTime(
        waveRuntime: MapDropWaveRuntime,
        spawnRuntime: MapDropSpawnRuntime,
        spawnedCount: number,
    ) {
        if (spawnRuntime.spawnInterval <= 0) {
            return waveRuntime.startTime;
        }
        return waveRuntime.startTime + spawnRuntime.spawnInterval * spawnedCount;
    }

    /** 查找一个可生成世界坐标 */
    private findSpawnWorldPosition(spawnRuntime: MapDropSpawnRuntime) {
        if (this.isCapturePointBuilding(spawnRuntime)) {
            return this.findCapturePointSpawnWorldPosition();
        }
        if (spawnRuntime.spawnType === 'unit' || spawnRuntime.spawnType === 'item') {
            return this.findItemDropSpawnWorldPosition(spawnRuntime);
        }
        throw new Error(`[MapDropSystems] 不支持的地图掉落生成类型: spawnType=${spawnRuntime.spawnType}, spawnId=${spawnRuntime.spawnId}`);
    }

    /** 从地图掉落区域并集内随机查找一个可生成世界坐标 */
    private findItemDropSpawnWorldPosition(spawnRuntime: MapDropSpawnRuntime) {
        /** 寻路系统实例 */
        const pathfindingSystems = app.combatData.mapPathfindingSystems;
        /** 生成对象体积半径 */
        const spawnRadius = this.resolveSpawnRadius(spawnRuntime);
        for (let i = 0; i < this._itemDropPositionTryCountPerFrame; i++) {
            /** 本次随机选中的掉落区域 */
            const polygonRuntime = this.selectRandomItemDropPolygonRuntime();
            /** 本次随机横坐标 */
            const spawnX = polygonRuntime.minX + Math.random() * (polygonRuntime.maxX - polygonRuntime.minX);
            /** 本次随机纵坐标 */
            const spawnY = polygonRuntime.minY + Math.random() * (polygonRuntime.maxY - polygonRuntime.minY);
            this.randomWorldPosition.set(spawnX, spawnY, 0);
            if (!isWorldPositionInsidePolygon(this.randomWorldPosition, polygonRuntime.worldPointList)) {
                continue;
            }

            /** 当前坐标命中的掉落区域数量 */
            const overlapCount = this.getItemDropPolygonOverlapCount(this.randomWorldPosition);
            if (overlapCount > 1 && Math.random() * overlapCount >= 1) {
                continue;
            }
            if (!pathfindingSystems.isWalkableWorldWithRadius(this.randomWorldPosition, spawnRadius)) {
                continue;
            }
            return {
                worldPosition: this.randomWorldPosition.clone(),
                capturePointIndex: -1,
            };
        }

        return null;
    }

    /** 按面积权重随机选择一个地图掉落区域 */
    private selectRandomItemDropPolygonRuntime() {
        /** 随机面积位置 */
        const randomAreaPosition = Math.random() * this.itemDropPolygonTotalArea;
        /** 已累计的区域面积 */
        let accumulatedArea = 0;
        for (let i = 0; i < this.itemDropPolygonRuntimeList.length; i++) {
            /** 当前掉落区域运行时数据 */
            const polygonRuntime = this.itemDropPolygonRuntimeList[i];
            accumulatedArea += polygonRuntime.area;
            if (randomAreaPosition < accumulatedArea) {
                return polygonRuntime;
            }
        }
        throw new Error('[MapDropSystems] 地图掉落区域面积累计异常');
    }

    /** 获取指定世界坐标命中的地图掉落区域数量 */
    private getItemDropPolygonOverlapCount(worldPosition: Vec3) {
        /** 命中的掉落区域数量 */
        let overlapCount = 0;
        for (let i = 0; i < this.itemDropPolygonRuntimeList.length; i++) {
            /** 当前掉落区域运行时数据 */
            const polygonRuntime = this.itemDropPolygonRuntimeList[i];
            if (isWorldPositionInsidePolygon(worldPosition, polygonRuntime.worldPointList)) {
                overlapCount += 1;
            }
        }
        return overlapCount;
    }

    /** 初始化地图掉落区域运行时数据 */
    private initItemDropPolygonRuntimeList() {
        /** 地图掉落区域世界坐标多边形列表 */
        const itemDropWorldPolygonList = app.combatData.itemDropWorldPolygonList;
        if (itemDropWorldPolygonList.length <= 0) {
            throw new Error('[MapDropSystems] 地图掉落区域为空');
        }

        this.itemDropPolygonRuntimeList = new Array<ItemDropPolygonRuntime>(itemDropWorldPolygonList.length);
        this.itemDropPolygonTotalArea = 0;
        for (let i = 0; i < itemDropWorldPolygonList.length; i++) {
            /** 当前掉落区域世界坐标顶点列表 */
            const worldPointList = itemDropWorldPolygonList[i];
            /** 当前区域最小横坐标 */
            let minX = worldPointList[0].x;
            /** 当前区域最大横坐标 */
            let maxX = worldPointList[0].x;
            /** 当前区域最小纵坐标 */
            let minY = worldPointList[0].y;
            /** 当前区域最大纵坐标 */
            let maxY = worldPointList[0].y;
            /** 当前区域有向面积两倍值 */
            let signedDoubleArea = 0;
            for (let j = 0; j < worldPointList.length; j++) {
                /** 当前顶点 */
                const currentPoint = worldPointList[j];
                /** 下一顶点 */
                const nextPoint = worldPointList[(j + 1) % worldPointList.length];
                minX = Math.min(minX, currentPoint.x);
                maxX = Math.max(maxX, currentPoint.x);
                minY = Math.min(minY, currentPoint.y);
                maxY = Math.max(maxY, currentPoint.y);
                signedDoubleArea += currentPoint.x * nextPoint.y - nextPoint.x * currentPoint.y;
            }

            /** 当前区域面积 */
            const area = Math.abs(signedDoubleArea) * 0.5;
            if (area <= 0) {
                throw new Error(`[MapDropSystems] 地图掉落区域面积非法: index=${i}, area=${area}`);
            }
            this.itemDropPolygonRuntimeList[i] = {
                worldPointList: worldPointList,
                minX: minX,
                maxX: maxX,
                minY: minY,
                maxY: maxY,
                area: area,
            };
            this.itemDropPolygonTotalArea += area;
        }
        if (this.itemDropPolygonTotalArea <= 0) {
            throw new Error('[MapDropSystems] 地图掉落区域总面积非法');
        }
    }

    /** 从未被占用的地图事件点中随机查找占领圈生成坐标 */
    private findCapturePointSpawnWorldPosition() {
        /** 地图事件点世界坐标列表 */
        const mapEventWorldPositionList = app.combatData.mapEventWorldPositionList;
        /** 寻路系统实例 */
        const pathfindingSystems = app.combatData.mapPathfindingSystems;
        /** 可用事件点索引列表 */
        const availablePointIndexList: number[] = [];
        for (let i = 0; i < mapEventWorldPositionList.length; i++) {
            if (this.activeCapturePointIndexSet.has(i)) {
                continue;
            }
            if (!pathfindingSystems.isWalkableWorldWithRadius(mapEventWorldPositionList[i], 0)) {
                continue;
            }
            availablePointIndexList.push(i);
        }
        if (availablePointIndexList.length <= 0) {
            return null;
        }

        /** 随机选中的事件点索引 */
        const capturePointIndex = availablePointIndexList[Math.floor(Math.random() * availablePointIndexList.length)];
        this.activeCapturePointIndexSet.add(capturePointIndex);
        return {
            worldPosition: mapEventWorldPositionList[capturePointIndex],
            capturePointIndex: capturePointIndex,
        };
    }

    /** 判断当前生成对象是否为占领圈建筑 */
    private isCapturePointBuilding(spawnRuntime: MapDropSpawnRuntime) {
        if (spawnRuntime.spawnType !== 'building') {
            return false;
        }
        /** 当前建筑配置 */
        const buildingData = this._buildingAllData[String(spawnRuntime.spawnId)];
        if (!buildingData) {
            throw new Error(`[MapDropSystems] 生成建筑不存在: buildingId=${spawnRuntime.spawnId}`);
        }
        return buildingData.type === BuildingType.TRIGGER;
    }

    /** 生成单个地图掉落对象 */
    private async spawnMapDropRuntime(
        spawnRuntime: MapDropSpawnRuntime,
        spawnWorldPosition: Vec3,
        capturePointIndex: number,
    ) {
        if (spawnRuntime.spawnType === 'item') {
            await this.spawnMapDropItem(spawnRuntime, spawnWorldPosition);
            return;
        }

        const unitNode = await this.spawnMapDropNode(spawnRuntime, spawnWorldPosition);
        unitNode.setWorldPosition(spawnWorldPosition);
        if (capturePointIndex >= 0) {
            this.capturePointIndexByNode.set(unitNode, capturePointIndex);
        }
        app.combatData.sorting2DSystem.markSiblingOrderDirty();

        if (spawnRuntime.spawnType === 'unit') {
            const unitRuntime = app.combatData.unitRegistrySystem.getUnitByNode(unitNode);
            if (unitRuntime === null) {
                throw new Error(`[MapDropSystems] 地图掉落对象注册失败: spawnId=${spawnRuntime.spawnId}`);
            }
        }

        if (spawnRuntime.poolDuration <= 0) {
            return;
        }

        this.activeRuntimeLifeList.push({
            node: unitNode,
            expireTime: this.elapsedBattleTime + spawnRuntime.poolDuration,
            isRecyclePaused: false,
        });
    }

    /** 生成地图掉落对象 */
    private async spawnMapDropNode(
        spawnRuntime: MapDropSpawnRuntime,
        spawnWorldPosition: Vec3,
    ) {
        if (spawnRuntime.spawnType === 'building') {
            return await this.spawnMapDropBuildingNode(spawnRuntime.spawnId, spawnWorldPosition);
        }
        return await this.getMapDropUnitNode(spawnRuntime.spawnId, spawnWorldPosition);
    }

    /** 生成地图掉落物品 */
    private async spawnMapDropItem(spawnRuntime: MapDropSpawnRuntime, spawnWorldPosition: Vec3) {
        /** 当前物品运行时数据 */
        const itemRuntime = app.itemRuntimeData.getItemRuntime(spawnRuntime.spawnId);
        /** 当前物品掉落初始化参数 */
        const initData: DropItemInitData = {
            itemId: itemRuntime.itemId,
            count: 1,
            spawnWorldPosition: spawnWorldPosition.clone(),
            targetWorldPosition: spawnWorldPosition.clone(),
            spawnDelaySec: 0,
            experienceMultiplier: 1,
            autoRecycleDelaySec: spawnRuntime.poolDuration,
            countsTowardGlobalActiveLimit: itemRuntime.itemType !== 'heal',
        };
        await app.objectPoolManager.spawnAndInit(
            getDropItemPoolKey(itemRuntime),
            initData,
            app.combatData.worldRoot.entityRoot,
            spawnWorldPosition,
        );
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

    /** 回收到期地图掉落实例 */
    private recycleExpiredUnits() {
        for (let i = this.activeRuntimeLifeList.length - 1; i >= 0; i--) {
            const unitLife = this.activeRuntimeLifeList[i];
            if (unitLife.isRecyclePaused) {
                continue;
            }
            if (unitLife.expireTime > this.elapsedBattleTime) {
                continue;
            }

            this.activeRuntimeLifeList.splice(i, 1);
            this.recycleMapDropRuntimeByNode(unitLife.node);
        }
    }

    /** 解析生成对象体积半径 */
    private resolveSpawnRadius(spawnRuntime: MapDropSpawnRuntime) {
        if (spawnRuntime.spawnType !== 'unit') {
            return 0;
        }

        const unitData = this._unitAllData[String(spawnRuntime.spawnId)];
        if (!unitData) {
            throw new Error(`[MapDropSystems] 生成单位不存在: unitId=${spawnRuntime.spawnId}`);
        }

        const unitSize = Number(unitData.size);
        if (!Number.isFinite(unitSize)) {
            throw new Error(`[MapDropSystems] 单位尺寸非法: unitId=${spawnRuntime.spawnId}, size=${unitData.size}`);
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
        if (this._battleFrameScheduler !== null && this._battleFrameScheduler.isValid) {
            this._battleFrameScheduler.unregisterTask(BattleFrameTaskCategory.SPAWN, this);
        }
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
        for (let i = 0; i < this.activeRuntimeLifeList.length; i++) {
            const unitLife = this.activeRuntimeLifeList[i];
            if (unitLife.node !== targetNode) {
                continue;
            }
            return unitLife;
        }
        return null;
    }

    /** 按节点移除存活实例记录 */
    private removeActiveUnitLifeByNode(targetNode: Node) {
        for (let i = this.activeRuntimeLifeList.length - 1; i >= 0; i--) {
            if (this.activeRuntimeLifeList[i].node !== targetNode) {
                continue;
            }
            this.activeRuntimeLifeList.splice(i, 1);
            return;
        }
    }

    /** 按节点执行地图掉落实例回收 */
    private recycleMapDropRuntimeByNode(targetNode: Node) {
        this.releaseCapturePointIndexByNode(targetNode);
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

    /** 释放指定地图事件点索引 */
    private releaseCapturePointIndex(capturePointIndex: number) {
        if (capturePointIndex < 0) {
            return;
        }
        this.activeCapturePointIndexSet.delete(capturePointIndex);
    }

    /** 按占领圈节点释放对应地图事件点 */
    private releaseCapturePointIndexByNode(targetNode: Node) {
        const capturePointIndex = this.capturePointIndexByNode.get(targetNode);
        if (capturePointIndex === undefined) {
            return;
        }
        this.capturePointIndexByNode.delete(targetNode);
        this.activeCapturePointIndexSet.delete(capturePointIndex);
    }
}
