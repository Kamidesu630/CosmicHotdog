import { Node, Prefab, Vec2, Vec3 } from 'cc';
import { ChunkPrefabSet, ChunkType, createChunkGenerationProfile } from './chunkGenerationProfile';
import { ChunkGenerator, ChunkObstacleRegistry } from './chunkGenerator';
import { CityChunkGenerator } from './cityChunkGenerator';
import { CITY_VISUAL_PADDING, type CityRoadLayout } from './cityRoadLayout';
import { ReservedArea } from './reservedArea';
import { CHUNK_SIZE, CONNECTION_DEPTH, createConnectionReservedAreaList, getChunkConnectionSet, getChunkObstacleBoundary, getChunkSeed, getChunkType, SPAWN_SAFE_RADIUS } from './worldGenerationRules';

/** 地块坐标 */
export interface ChunkCoordinate {
    x: number;
    y: number;
}

/** 已加载地块实例 */
interface ChunkInstance {
    /** 地块坐标 */
    coordinate: ChunkCoordinate;
    /** 地图节点 */
    mapNode: Node;
    /** 内容生成器 */
    generator: Pick<ChunkGenerator, 'processGenerationItem' | 'processClearItem' | 'forEachGeneratedNode'>;
    /** 地块实例唯一编号 */
    instanceId: number;
    /** 地块内容是否已经全部生成 */
    generationComplete: boolean;
    /** 开始实际回收前的剩余等待时间 */
    unloadRemainingTime: number;
    /** 是否已经开始逐项回收 */
    unloadStarted: boolean;
}

/** 动态九宫格世界配置 */
export interface ChunkStreamingWorldConfig {
    /** 无尽模式只生成空地，类型查询与障碍边界使用同一规则。 */
    openChunksOnly?: boolean;
    /** 城市路网与单位碰撞共用同一个实例。 */
    cityRoads?: CityRoadLayout;
    mapRoot: Node;
    entityRoot: Node;
    mapPrefab: Prefab;
    /** 地块底图对象池键 */
    mapPoolKey: string;
    prefabSet: ChunkPrefabSet;
    obstacleRegistry: ChunkObstacleRegistry;
    showDebug: boolean;
    spawnPooledNode(poolKey: string, parent: Node): Node;
    recyclePooledNode(poolKey: string, node: Node): void;
    /** 单个地块地形全部生成完成 */
    onChunkGenerated(coordinate: ChunkCoordinate, instanceId: number): void;
    /** 单个地块实际开始回收 */
    onChunkUnloading(instanceId: number): void;
}

/** 程序化地形表现裁剪注册器 */
export interface ChunkVisualCullingRegistry {
    registerTerrainVisual(node: Node, padding?: number): void;
    unregisterTerrainVisual(node: Node): void;
}

/** 程序化地形遮挡透明注册器 */
export interface ChunkOcclusionFadeRegistry {
    registerOccluder(node: Node): void;
    unregisterOccluder(node: Node): void;
}

/** 动态九宫格 Chunk Streaming 世界 */
export class ChunkStreamingWorld {
    /** 世界配置 */
    private readonly _config: ChunkStreamingWorldConfig;
    /** 跨地块的道路和房屋统一画在全部地基上方。 */
    private readonly _cityOverlayLayer: Node;
    /** 当前加载的地块表 */
    private readonly _loadedChunkMap: Map<string, ChunkInstance> = new Map<string, ChunkInstance>();
    /** 当前九宫格需要保留的地块坐标表 */
    private readonly _requiredChunkMap: Map<string, ChunkCoordinate> = new Map<string, ChunkCoordinate>();
    /** 已离开九宫格且正在等待或执行回收的地块表 */
    private readonly _unloadingChunkMap: Map<string, ChunkInstance> = new Map<string, ChunkInstance>();
    /** 世界 Seed */
    private _worldSeed: number = 0;
    /** 本局出生地块横坐标，重载时继续保留安全区 */
    private _spawnChunkX = 0;
    /** 本局出生地块纵坐标 */
    private _spawnChunkY = 0;
    /** 当前地块横坐标 */
    private _currentChunkX: number = 0;
    /** 当前地块纵坐标 */
    private _currentChunkY: number = 0;
    /** 当前地形表现裁剪注册器 */
    private _visualCullingRegistry: ChunkVisualCullingRegistry = null;
    /** 已注册到视觉裁剪系统的节点集合 */
    private readonly _visualRegisteredNodeSet: Set<Node> = new Set<Node>();
    /** 当前地形遮挡透明注册器 */
    private _occlusionFadeRegistry: ChunkOcclusionFadeRegistry = null;
    /** 已注册到遮挡透明系统的节点集合 */
    private readonly _occlusionRegisteredNodeSet: Set<Node> = new Set<Node>();
    /** 等待分帧生成的地块队列 */
    private readonly _generationQueue: ChunkInstance[] = [];
    /** 等待分帧回收的地块队列 */
    private readonly _unloadQueue: ChunkInstance[] = [];
    /** 地块实例编号种子 */
    private _chunkInstanceIdSeed: number = 0;
    /** 切换中心地块所需越过边界的额外距离 */
    private readonly _switchHysteresis: number = 192;
    /** 地块实际回收前允许玩家折返的等待时间 */
    private readonly _unloadGraceDuration: number = 0.4;

    constructor(config: ChunkStreamingWorldConfig) {
        this._config = config;
        if (config.cityRoads !== undefined) {
            this._cityOverlayLayer = new Node('CityOverlay');
            this._cityOverlayLayer.layer = config.mapRoot.layer;
            config.mapRoot.addChild(this._cityOverlayLayer);
        }
    }

    /** 初始化玩家所在位置周围的九宫格 */
    public initialize(worldSeed: number, worldX: number, worldY: number, spawnChunkX = 0, spawnChunkY = 0) {
        this.clear();
        this._worldSeed = worldSeed;
        this._spawnChunkX = spawnChunkX;
        this._spawnChunkY = spawnChunkY;
        /** 初始地块坐标 */
        const coordinate = this.worldToChunk(worldX, worldY);
        this._currentChunkX = coordinate.x;
        this._currentChunkY = coordinate.y;
        this.refreshLoadedChunks(coordinate.x, coordinate.y);
    }

    /** 根据玩家世界位置刷新九宫格，仅跨地块时生效 */
    public refreshByWorldPosition(worldX: number, worldY: number) {
        /** 带边界滞回的下一个中心地块坐标 */
        const coordinate = this.resolveStreamingCenterCoordinate(worldX, worldY);
        if (coordinate.x === this._currentChunkX && coordinate.y === this._currentChunkY) {
            return false;
        }
        this._currentChunkX = coordinate.x;
        this._currentChunkY = coordinate.y;
        this.refreshLoadedChunks(coordinate.x, coordinate.y);
        return true;
    }

    /** 根据当前位置与当前中心地块计算带滞回的流送中心 */
    private resolveStreamingCenterCoordinate(worldX: number, worldY: number): ChunkCoordinate {
        const halfChunkSize = CHUNK_SIZE * 0.5;
        const switchDistance = halfChunkSize + this._switchHysteresis;
        let nextChunkX = this._currentChunkX;
        let nextChunkY = this._currentChunkY;
        const currentCenterX = this._currentChunkX * CHUNK_SIZE;
        const currentCenterY = this._currentChunkY * CHUNK_SIZE;
        if (worldX - currentCenterX > switchDistance || worldX - currentCenterX < -switchDistance) {
            nextChunkX = Math.floor((worldX + halfChunkSize) / CHUNK_SIZE);
        }
        if (worldY - currentCenterY > switchDistance || worldY - currentCenterY < -switchDistance) {
            nextChunkY = Math.floor((worldY + halfChunkSize) / CHUNK_SIZE);
        }
        return { x: nextChunkX, y: nextChunkY };
    }

    /** 世界坐标转换为统一地块坐标 */
    public worldToChunk(worldX: number, worldY: number): ChunkCoordinate {
        return {
            x: Math.floor((worldX + CHUNK_SIZE * 0.5) / CHUNK_SIZE),
            y: Math.floor((worldY + CHUNK_SIZE * 0.5) / CHUNK_SIZE),
        };
    }

    /** 清理全部已加载地块 */
    public clear() {
        this._requiredChunkMap.clear();
        /** 当前全部地块键名 */
        const keyList = Array.from(this._loadedChunkMap.keys());
        for (let index = 0; index < keyList.length; index++) {
            this.unloadChunk(keyList[index], 0);
        }
        for (let index = 0; index < this._unloadQueue.length; index++) {
            this._unloadQueue[index].unloadRemainingTime = 0;
        }
        while (this._unloadQueue.length > 0) {
            this.processUnloadItem();
        }
    }

    /** 获取当前地块坐标 */
    public getCurrentChunkCoordinate(): ChunkCoordinate {
        return { x: this._currentChunkX, y: this._currentChunkY };
    }

    /** 获取当前加载地块数量 */
    public getLoadedChunkCount() {
        return this._loadedChunkMap.size;
    }

    /** GM刷新前立即完成已加载地块，确保宝箱采样时障碍已经登记 */
    public completePendingGenerationByGm() {
        while (this._generationQueue.length > 0) {
            this.processGenerationItem();
        }
    }

    /** 遍历当前已加载地块，不包含正在卸载的旧地块 */
    public forEachLoadedChunk(callback: (coordinate: ChunkCoordinate, instanceId: number) => void) {
        for (const instance of this._loadedChunkMap.values()) {
            callback(instance.coordinate, instance.instanceId);
        }
    }

    /** 查询排除半径之外最近的已生成空地，边界留白用于容纳整个任务区域 */
    public findNearestOpenChunkWorldPosition(position: Vec3, minDistance = 0, margin = 0) {
        /** 地块内可放置区域中心的半宽与排除距离平方 */
        const halfSize = CHUNK_SIZE * 0.5 - margin;
        const minDistanceSq = minDistance * minDistance;
        /** 当前最近空地中心及其边界、中心距离平方 */
        let nearest: ChunkCoordinate = null;
        let nearestDistanceSq = Infinity;
        let nearestCenterDistanceSq = Infinity;
        /** 城市选有道路的瓦片，其他地图沿用空地规则。 */
        const cityRoads = this._config.cityRoads;
        for (const instance of this._loadedChunkMap.values()) {
            if (!instance.generationComplete) continue;
            /** 当前实际加载地块的确定性类型 */
            const coordinate = instance.coordinate;
            const vertical = cityRoads !== undefined && cityRoads.hasVerticalRoad(coordinate.x);
            const horizontal = cityRoads !== undefined && cityRoads.hasHorizontalRoad(coordinate.y);
            if (cityRoads !== undefined) {
                if (!vertical && !horizontal) continue;
            } else if (getChunkType(getChunkSeed(this._worldSeed, coordinate.x, coordinate.y),
                coordinate.x, coordinate.y, this._spawnChunkX, this._spawnChunkY, this._config.openChunksOnly) !== ChunkType.Open) {
                continue;
            }
            /** 玩家到地块中心与矩形边界的距离，位于地块内时边界距离为零 */
            const dx = Math.abs(position.x - coordinate.x * CHUNK_SIZE);
            const dy = Math.abs(position.y - coordinate.y * CHUNK_SIZE);
            // 地块中心可以位于排除圈内，只要留白后的地块仍有圈外可用位置。
            const farthestDistanceSq = cityRoads === undefined ? (dx + halfSize) ** 2 + (dy + halfSize) ** 2
                : Math.max(vertical ? dx * dx + (dy + halfSize) ** 2 : 0,
                    horizontal ? (dx + halfSize) ** 2 + dy * dy : 0);
            if (farthestDistanceSq <= minDistanceSq) continue;
            const edgeX = Math.max(0, dx - halfSize);
            const edgeY = Math.max(0, dy - halfSize);
            const distanceSq = Math.max(minDistanceSq, edgeX * edgeX + edgeY * edgeY);
            const centerDistanceSq = dx * dx + dy * dy;
            if (distanceSq < nearestDistanceSq || distanceSq === nearestDistanceSq && centerDistanceSq < nearestCenterDistanceSq) {
                nearest = coordinate;
                nearestDistanceSq = distanceSq;
                nearestCenterDistanceSq = centerDistanceSq;
            }
        }
        // 附近空地可能还在分帧生成，调用方等待后重新查询。
        if (nearest === null) return null;
        return new Vec3(nearest.x * CHUNK_SIZE, nearest.y * CHUNK_SIZE, position.z);
    }

    /** 查询目标坐标是否已有地块实例，远处掉落可延迟创建实体 */
    public getLoadedChunkInstanceId(coordinate: ChunkCoordinate) {
        /** 目标位置的已加载地块，远处掉落允许只保留记录 */
        const instance = this._loadedChunkMap.get(getChunkKey(coordinate.x, coordinate.y));
        return instance === undefined ? null : instance.instanceId;
    }

    /** 获取当前加载地块键名列表 */
    public getLoadedChunkKeyList() {
        return Array.from(this._loadedChunkMap.keys());
    }

    /** 接入视觉裁剪系统，并注册当前已生成的地形节点 */
    public setVisualCullingRegistry(registry: ChunkVisualCullingRegistry) {
        if (this._visualCullingRegistry !== null) {
            throw new Error('[ChunkStreamingWorld] 视觉裁剪注册器重复设置');
        }
        this._visualCullingRegistry = registry;
        for (const instance of this._loadedChunkMap.values()) {
            instance.generator.forEachGeneratedNode((node: Node) => this.registerGeneratedNodeVisual(node));
        }
    }

    /** 接入遮挡透明系统，并注册当前已生成的遮挡节点 */
    public setOcclusionFadeRegistry(registry: ChunkOcclusionFadeRegistry) {
        if (this._occlusionFadeRegistry !== null) {
            throw new Error('[ChunkStreamingWorld] 遮挡透明注册器重复设置');
        }
        this._occlusionFadeRegistry = registry;
        for (const instance of this._loadedChunkMap.values()) {
            instance.generator.forEachGeneratedNode((node: Node, occludesPlayer: boolean) => {
                if (occludesPlayer) {
                    this.registerGeneratedNodeOcclusion(node);
                }
            });
        }
    }

    /** 按单帧预算处理地块生成与回收 */
    public processStreamingWork(unloadItemBudget: number, generationItemBudget: number, deltaTime: number) {
        for (let index = 0; index < this._unloadQueue.length; index++) {
            const instance = this._unloadQueue[index];
            if (instance.unloadStarted || instance.unloadRemainingTime <= 0) {
                continue;
            }
            instance.unloadRemainingTime = Math.max(0, instance.unloadRemainingTime - deltaTime);
        }
        for (let index = 0; index < unloadItemBudget && this._unloadQueue.length > 0; index++) {
            if (!this.processUnloadItem()) {
                break;
            }
        }
        for (let index = 0; index < generationItemBudget && this._generationQueue.length > 0; index++) {
            this.processGenerationItem();
        }
    }

    /** 在加载阶段立即完成玩家当前所在地块的全部内容生成 */
    public completeCurrentChunkGenerationDuringLoading() {
        const key = getChunkKey(this._currentChunkX, this._currentChunkY);
        const instance = this._loadedChunkMap.get(key);
        if (instance === undefined) {
            throw new Error(`[ChunkStreamingWorld] 当前地块尚未加载: key=${key}`);
        }
        const generationIndex = this._generationQueue.indexOf(instance);
        if (generationIndex < 0) {
            throw new Error(`[ChunkStreamingWorld] 当前地块不在待生成队列: key=${key}`);
        }
        this._generationQueue.splice(generationIndex, 1);
        while (!instance.generator.processGenerationItem()) {
        }
        instance.generationComplete = true;
        this._config.onChunkGenerated(instance.coordinate, instance.instanceId);
    }

    /** 入场前生成完整初始九宫格，移动后的新增地块继续沿用分帧流送 */
    public completeInitialChunkGenerationDuringLoading() {
        this.completeCurrentChunkGenerationDuringLoading();
        while (this._generationQueue.length > 0) {
            this.processGenerationItem();
        }
    }

    /** 使用集合差集刷新目标九宫格 */
    private refreshLoadedChunks(centerX: number, centerY: number) {
        this._requiredChunkMap.clear();
        for (let y = centerY - 1; y <= centerY + 1; y++) {
            for (let x = centerX - 1; x <= centerX + 1; x++) {
                this._requiredChunkMap.set(getChunkKey(x, y), { x: x, y: y });
            }
        }
        /** 旧地块键名列表 */
        const loadedKeyList = Array.from(this._loadedChunkMap.keys());
        for (let index = 0; index < loadedKeyList.length; index++) {
            if (!this._requiredChunkMap.has(loadedKeyList[index])) {
                this.unloadChunk(loadedKeyList[index]);
            }
        }
        for (const [key, coordinate] of this._requiredChunkMap) {
            if (this._loadedChunkMap.has(key)) {
                continue;
            }
            const unloadingInstance = this._unloadingChunkMap.get(key);
            if (unloadingInstance !== undefined) {
                if (!unloadingInstance.unloadStarted) {
                    this.restorePendingUnloadChunk(key, unloadingInstance);
                }
                continue;
            }
            this.loadChunk(key, coordinate.x, coordinate.y);
        }
        if (this._config.showDebug) {
            console.log(`[ChunkStreamingWorld] Current=(${centerX},${centerY}) Loaded=${this._loadedChunkMap.size}`, this.getLoadedChunkKeyList());
        }
    }

    /** 加载单个坐标地块 */
    private loadChunk(key: string, chunkX: number, chunkY: number) {
        if (this._config.cityRoads !== undefined) {
            this.loadCityChunk(key, chunkX, chunkY, this._config.cityRoads);
            return;
        }
        /** 地块世界中心横坐标 */
        const originX = chunkX * CHUNK_SIZE;
        /** 地块世界中心纵坐标 */
        const originY = chunkY * CHUNK_SIZE;
        /** 当前地块 Seed */
        const chunkSeed = getChunkSeed(this._worldSeed, chunkX, chunkY);
        /** 当前地块类型 */
        const chunkType = getChunkType(chunkSeed, chunkX, chunkY, this._spawnChunkX, this._spawnChunkY, this._config.openChunksOnly);
        /** 当前四边连接 */
        const connectionSet = getChunkConnectionSet(this._worldSeed, chunkX, chunkY);
        /** 当前保留区域 */
        const reservedAreaList: ReservedArea[] = createConnectionReservedAreaList(connectionSet);
        if (chunkX === this._spawnChunkX && chunkY === this._spawnChunkY) {
            reservedAreaList.push({ shape: 'circle', x: 0, y: 0, radius: SPAWN_SAFE_RADIUS });
        }
        /** 地块半尺寸 */
        const halfSize = CHUNK_SIZE * 0.5;
        /** 四侧连通目标 */
        const targetList = [
            new Vec2(-halfSize + CONNECTION_DEPTH * 0.5, connectionSet.left.center),
            new Vec2(halfSize - CONNECTION_DEPTH * 0.5, connectionSet.right.center),
            new Vec2(connectionSet.bottom.center, -halfSize + CONNECTION_DEPTH * 0.5),
            new Vec2(connectionSet.top.center, halfSize - CONNECTION_DEPTH * 0.5),
        ];
        /** 当前基础地图节点 */
        const mapNode = this._config.spawnPooledNode(this._config.mapPoolKey, this._config.mapRoot);
        mapNode.active = true;
        mapNode.name = `Chunk_${chunkX}_${chunkY}`;
        mapNode.setPosition(originX, originY, 0);
        /** 当前内容生成器 */
        /** 当前地块实例唯一编号 */
        const instanceId = ++this._chunkInstanceIdSeed;
        const generator = new ChunkGenerator(this._config.entityRoot, this._config.mapRoot, {
            width: CHUNK_SIZE,
            height: CHUNK_SIZE,
            connectivityCellSize: 64,
            connectivityClearance: 25,
            obstacleBoundary: getChunkObstacleBoundary(this._worldSeed, chunkX, chunkY, this._spawnChunkX, this._spawnChunkY, this._config.openChunksOnly),
            obstacleRegistry: this._config.obstacleRegistry,
            originX: originX,
            originY: originY,
            reservedAreaList: reservedAreaList,
            connectivityTargetList: targetList,
            sourceKey: `${chunkX}_${chunkY}_${instanceId}`,
            spawnPooledNode: this._config.spawnPooledNode,
            recyclePooledNode: this._config.recyclePooledNode,
            onGeneratedNode: (node: Node, occludesPlayer: boolean) => {
                this.registerGeneratedNodeVisual(node);
                if (occludesPlayer) {
                    this.registerGeneratedNodeOcclusion(node);
                }
            },
            onBeforeRecycleNode: (node: Node, occludesPlayer: boolean) => {
                this.unregisterGeneratedNodeVisual(node);
                if (occludesPlayer) {
                    this.unregisterGeneratedNodeOcclusion(node);
                }
            },
        });
        generator.beginGenerate(chunkSeed, createChunkGenerationProfile(chunkType, this._config.prefabSet));
        /** 当前加载地块实例 */
        const instance: ChunkInstance = {
            coordinate: { x: chunkX, y: chunkY },
            mapNode: mapNode,
            generator: generator,
            instanceId: instanceId,
            generationComplete: false,
            unloadRemainingTime: 0,
            unloadStarted: false,
        };
        this._loadedChunkMap.set(key, instance);
        this._generationQueue.push(instance);
        if (this._config.showDebug) {
            console.log(`[ChunkStreamingWorld] Load=(${chunkX},${chunkY}) Type=${ChunkType[chunkType]} Seed=${chunkSeed}`);
        }
    }

    /** 城市沿用九宫格和同一条分帧队列，地图节点由现有对象池回收。 */
    private loadCityChunk(key: string, x: number, y: number, roads: CityRoadLayout) {
        const mapNode = this._config.spawnPooledNode(this._config.mapPoolKey, this._config.mapRoot);
        mapNode.name = `Chunk_${x}_${y}`;
        mapNode.setPosition(x * CHUNK_SIZE, y * CHUNK_SIZE, 0);
        this._cityOverlayLayer.setSiblingIndex(this._config.mapRoot.children.length - 1);
        const generator = new CityChunkGenerator(mapNode, this._cityOverlayLayer, roads.visuals(x, y), this._config.prefabSet.poolKeyPrefix,
            this._config.spawnPooledNode, this._config.recyclePooledNode,
            (node) => this.registerGeneratedNodeVisual(node), (node) => this.unregisterGeneratedNodeVisual(node));
        mapNode.active = true;
        const instance: ChunkInstance = {
            coordinate: { x, y }, mapNode, generator, instanceId: ++this._chunkInstanceIdSeed,
            generationComplete: false, unloadRemainingTime: 0, unloadStarted: false,
        };
        this._loadedChunkMap.set(key, instance);
        this._generationQueue.push(instance);
    }

    /** 卸载指定地块 */
    private unloadChunk(key: string, graceDuration: number = this._unloadGraceDuration) {
        /** 当前地块实例 */
        const instance = this._loadedChunkMap.get(key);
        if (instance === undefined) {
            throw new Error(`[ChunkStreamingWorld] 卸载地块不存在: key=${key}`);
        }
        const generationIndex = this._generationQueue.indexOf(instance);
        if (generationIndex >= 0) {
            this._generationQueue.splice(generationIndex, 1);
        }
        this._loadedChunkMap.delete(key);
        instance.unloadRemainingTime = graceDuration;
        instance.unloadStarted = false;
        this._unloadingChunkMap.set(key, instance);
        this._unloadQueue.push(instance);
    }

    /** 玩家折返时恢复尚未开始回收的地块 */
    private restorePendingUnloadChunk(key: string, instance: ChunkInstance) {
        const unloadIndex = this._unloadQueue.indexOf(instance);
        if (unloadIndex < 0) {
            throw new Error(`[ChunkStreamingWorld] 待恢复地块不在回收队列: key=${key}`);
        }
        this._unloadQueue.splice(unloadIndex, 1);
        this._unloadingChunkMap.delete(key);
        instance.unloadRemainingTime = 0;
        this._loadedChunkMap.set(key, instance);
        if (!instance.generationComplete) {
            this._generationQueue.push(instance);
        }
    }

    /** 处理队首地块的一个元素生成任务 */
    private processGenerationItem() {
        /** 当前生成地块 */
        const instance = this._generationQueue.shift();
        if (instance === undefined) {
            throw new Error('[ChunkStreamingWorld] 生成队列长度与内容不一致');
        }
        const isComplete = instance.generator.processGenerationItem();
        if (isComplete) {
            instance.generationComplete = true;
            this._config.onChunkGenerated(instance.coordinate, instance.instanceId);
        } else {
            this._generationQueue.push(instance);
        }
    }

    /** 处理队首地块的一个元素回收任务 */
    private processUnloadItem() {
        let unloadIndex = -1;
        for (let index = 0; index < this._unloadQueue.length; index++) {
            if (this._unloadQueue[index].unloadRemainingTime <= 0) {
                unloadIndex = index;
                break;
            }
        }
        if (unloadIndex < 0) {
            return false;
        }
        /** 当前回收地块 */
        const instance = this._unloadQueue[unloadIndex];
        if (!instance.unloadStarted) {
            this._config.onChunkUnloading(instance.instanceId);
        }
        instance.unloadStarted = true;
        const isComplete = instance.generator.processClearItem();
        if (!isComplete) {
            return true;
        }
        this._config.recyclePooledNode(this._config.mapPoolKey, instance.mapNode);
        this._unloadQueue.splice(unloadIndex, 1);
        const key = getChunkKey(instance.coordinate.x, instance.coordinate.y);
        this._unloadingChunkMap.delete(key);
        const requiredCoordinate = this._requiredChunkMap.get(key);
        if (requiredCoordinate !== undefined) {
            this.loadChunk(key, requiredCoordinate.x, requiredCoordinate.y);
        }
        return true;
    }

    /** 将新生成节点接入视觉裁剪系统 */
    private registerGeneratedNodeVisual(node: Node) {
        if (this._visualCullingRegistry === null) {
            return;
        }
        this._visualCullingRegistry.registerTerrainVisual(node, this._config.cityRoads === undefined ? 0 : CITY_VISUAL_PADDING);
        this._visualRegisteredNodeSet.add(node);
    }

    /** 将即将回收的节点移出视觉裁剪系统 */
    private unregisterGeneratedNodeVisual(node: Node) {
        if (!this._visualRegisteredNodeSet.has(node)) {
            return;
        }
        this._visualCullingRegistry.unregisterTerrainVisual(node);
        this._visualRegisteredNodeSet.delete(node);
    }

    /** 将新生成节点接入遮挡透明系统 */
    private registerGeneratedNodeOcclusion(node: Node) {
        if (this._occlusionFadeRegistry === null) {
            return;
        }
        this._occlusionFadeRegistry.registerOccluder(node);
        this._occlusionRegisteredNodeSet.add(node);
    }

    /** 将即将回收的节点移出遮挡透明系统 */
    private unregisterGeneratedNodeOcclusion(node: Node) {
        if (!this._occlusionRegisteredNodeSet.has(node)) {
            return;
        }
        this._occlusionFadeRegistry.unregisterOccluder(node);
        this._occlusionRegisteredNodeSet.delete(node);
    }
}

/** 生成统一且无冲突的地块键名 */
export function getChunkKey(x: number, y: number) {
    return `${x},${y}`;
}
