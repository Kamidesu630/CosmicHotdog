/**
 * PathfindingSystems 使用说明：
 * 1. 该系统负责战斗地图的 32×32 正方形网格寻路，内部使用 8 方向 A*，并限制斜向穿角。
 * 2. 地图节点挂到 `views['map']` 后，调用初始化流程即可自动按地图尺寸构建网格缓存。
 * 3. `setStaticBlocked` 用于写入地形阻塞，`addDynamicBlockByGrid` / `moveDynamicBlockByGrid` / `removeDynamicBlockBySource`
 *    用于维护玩家、怪物、机关等动态占位。
 * 4. 外部寻路仍然直接调用 `queryPathByWorld` 或 `findPathByWorld`，返回的世界坐标为格子中心点。
 * 5. 地图级 PolygonCollider2D 禁行区支持严格采样：按多边形命中的原始格子直接阻塞，不自动补齐规则外形。
 * 6. 建筑占地默认仍走规则化采样：会先按正方形格与多边形相交结果采样，再自动裁剪毛刺并补齐为完整区域。
 * 7. 调试网格可通过 `showDebugGrid` / `hideDebugGrid` / `refreshDebugGrid` 控制显示，用于可视化正方形格和阻塞状态。
 * 8. 同起点区块、同目标区块、同单位半径的怪物会复用共享路径走廊，降低跨地形追击时的重复 A*。
 */
import { _decorator, Vec2, Vec3 } from 'cc';
import app from '../../../../app';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import { BattleFrameTaskCategory } from '../battleFrameScheduler';
import type { UnitMove } from '../../../entity/unit/unitMove';
import { PathfindingAStar } from './pathfindingAStar';
import { PathfindingBlockMap } from './pathfindingBlockMap';
import { PATHFINDING_CLUSTER_CELL_SPAN } from './pathfindingClusterGraph';
import { PathfindingDebugDrawer } from './pathfindingDebugDrawer';
import { PathfindingGrid } from './pathfindingGrid';
import { ClickedGridInfo, GridCoord, PathfindingGridInfo, WorldPathResult } from './pathfindingTypes';

const { ccclass } = _decorator;

export type { ClickedGridInfo, GridCoord, PathfindingGridInfo, WorldPathResult } from './pathfindingTypes';

/** 共享路径走廊缓存 */
interface SharedPathCacheEntry {
    /** 缓存的世界路径点 */
    worldPath: Vec3[];
    /** 缓存的网格路径点 */
    gridPath: GridCoord[];
}

/** 最近合法落点额外限制 */
type NearestWalkablePositionFilter = (worldPosition: Vec3) => boolean;

@ccclass('PathfindingSystems')
export class PathfindingSystems extends BaseWindow {
    /** 网格定义层 */
    private _grid: PathfindingGrid = new PathfindingGrid();
    /** 阻塞数据层 */
    private _blockMap: PathfindingBlockMap = new PathfindingBlockMap(this._grid);
    /** A* 搜索层 */
    private _aStar: PathfindingAStar = new PathfindingAStar(this._grid, this._blockMap);
    /** 调试绘制层 */
    private _debugDrawer: PathfindingDebugDrawer = new PathfindingDebugDrawer(this._grid, this._blockMap);
    /** 等待执行 A* 的怪物移动组件队列 */
    private _unitPathfindingQueue: UnitMove[] = [];
    /** 已在寻路队列中的怪物集合，避免重复入队 */
    private _queuedUnitMoveSet: Set<UnitMove> = new Set<UnitMove>();
    /** 是否已注册寻路分帧任务 */
    private _isPathfindingTaskRegistered: boolean = false;
    /** 每帧允许 A* 扩展的最大节点数量 */
    private readonly _pathfindingExpandCountPerFrame: number = 300;
    /** 当前正在执行可续跑 A* 的单位 */
    private _activePathfindingUnitMove: UnitMove = null;
    /** 当前活动搜索完成后需要写入的共享缓存键 */
    private _activePathfindingCacheKey: string = null;
    /** 共享路径走廊最大缓存数量 */
    private readonly _sharedPathCacheMaxCount: number = 64;
    /** 共享路径走廊缓存，按访问顺序维护 */
    private _sharedPathCache: Map<string, SharedPathCacheEntry> = new Map<string, SharedPathCacheEntry>();
    /** 最近合法落点查询的候选坐标缓存 */
    private _nearestWalkableCandidateWorldPosition: Vec3 = new Vec3();

    constructor() {
        super();
        this.views['map'] = null;
    }

    /** 初始化界面并触发寻路系统准备流程 */
    public initUI(data: number[]) {
        super.initUI();
        this.addListener(data[0], data[1]);
    }

    /** 绑定初始化入口，当前仅负责初始化地图网格缓存 */
    public addListener(mapWidth: number, mapHeight: number) {
        this.initMapGrid(mapWidth, mapHeight);
        app.combatData.battleFrameScheduler.registerTask(BattleFrameTaskCategory.PATHFINDING, this);
        this._isPathfindingTaskRegistered = true;
    }

    /** 将怪物加入 A* 队列，同一怪物在等待期间只保留一次请求 */
    public requestUnitPathfinding(unitMove: UnitMove) {
        if (this._queuedUnitMoveSet.has(unitMove)) {
            return;
        }
        this._queuedUnitMoveSet.add(unitMove);
        this._unitPathfindingQueue.push(unitMove);
    }

    /** 取消怪物尚未执行的 A* 请求，避免过期请求占用队列配额 */
    public cancelUnitPathfinding(unitMove: UnitMove) {
        if (this._queuedUnitMoveSet.delete(unitMove)) {
            const queueIndex = this._unitPathfindingQueue.indexOf(unitMove);
            if (queueIndex >= 0) {
                this._unitPathfindingQueue.splice(queueIndex, 1);
            }
        }
        if (this._activePathfindingUnitMove === unitMove) {
            this._aStar.cancelActivePathSearch();
            this._activePathfindingUnitMove = null;
            this._activePathfindingCacheKey = null;
        }
    }

    /** 每帧推进一段活动 A* 搜索，或启动一个新的单位寻路请求 */
    public processFrameTask() {
        if (this._activePathfindingUnitMove !== null) {
            const result = this._aStar.stepActivePathSearch(this._pathfindingExpandCountPerFrame);
            if (result === null) {
                return;
            }
            const activeUnitMove = this._activePathfindingUnitMove;
            const activeCacheKey = this._activePathfindingCacheKey;
            this._activePathfindingUnitMove = null;
            this._activePathfindingCacheKey = null;
            if (result.success && activeCacheKey !== null) {
                this.cacheSharedPath(activeCacheKey, result);
            }
            activeUnitMove.completeQueuedPathfinding(result);
        }

        const unitMove = this._unitPathfindingQueue.shift();
        if (unitMove === undefined) {
            return;
        }
        this._queuedUnitMoveSet.delete(unitMove);
        unitMove.beginQueuedPathfinding();
    }

    /** 启动单位的可续跑 A*，命中缓存或非法起终点时立即返回结果 */
    public beginUnitPathfinding(startWorldPos: Vec3, endWorldPos: Vec3, radius: number, unitMove: UnitMove): WorldPathResult | null {
        if (this._activePathfindingUnitMove !== null || this._aStar.isPathSearchActive) {
            throw new Error('[PathfindingSystems] 已存在进行中的 A* 搜索');
        }

        let cacheKey: string = null;
        if (radius > 0) {
            cacheKey = this.buildSharedPathCacheKey(startWorldPos, endWorldPos, radius);
            const cacheEntry = this.getSharedPathCacheEntry(cacheKey);
            if (cacheEntry !== undefined) {
                const sharedResult = this.tryBuildSharedPathResult(cacheEntry, startWorldPos, endWorldPos, radius);
                if (sharedResult !== null) {
                    return sharedResult;
                }
            }
        }

        const result = this._aStar.beginPathSearchByWorldWithRadius(startWorldPos, endWorldPos, radius);
        if (result !== null) {
            return result;
        }
        this._activePathfindingUnitMove = unitMove;
        this._activePathfindingCacheKey = cacheKey;
        return null;
    }

    /** 启动一次以攻击范围内任意可达格为终点的单位寻路 */
    public beginUnitPathfindingToAttackRange(
        startWorldPos: Vec3,
        targetWorldPos: Vec3,
        attackRange: number,
        radius: number,
        unitMove: UnitMove,
    ): WorldPathResult | null {
        if (this._activePathfindingUnitMove !== null || this._aStar.isPathSearchActive) {
            throw new Error('[PathfindingSystems] 已存在进行中的 A* 搜索');
        }

        const result = this._aStar.beginPathSearchToAttackRangeByWorld(
            startWorldPos,
            targetWorldPos,
            attackRange,
            radius,
        );
        if (result !== null) {
            return result;
        }
        this._activePathfindingUnitMove = unitMove;
        this._activePathfindingCacheKey = null;
        return null;
    }

    /**
     * 初始化地图网格
     * 用途：
     * - 使用地图配置尺寸构建正方形网格；
     * - 重置阻塞数据、A* 缓存和调试绘制绑定。
     */
    public initMapGrid(mapWidth: number, mapHeight: number) {
        const mapNode = this.views['map'];

        this._grid.initialize(mapWidth, mapHeight);
        this._blockMap.initialize();
        this._aStar.initialize();
        this._activePathfindingUnitMove = null;
        this._activePathfindingCacheKey = null;
        this.clearSharedPathCache();
        this._debugDrawer.bindMapNode(mapNode);
        this.refreshDebugGridIfNeeded();
    }

    /**
     * 获取网格尺寸信息
     * @returns 当前网格的单格尺寸、行列数与地图宽高
     */
    public getGridInfo(): PathfindingGridInfo {
        return this._grid.getGridInfo();
    }

    /**
     * 世界坐标转网格坐标
     * @param worldPos 世界坐标，默认以地图中心为原点
     * @returns 该坐标落入的正方形格下标
     */
    public worldToGrid(worldPos: Vec3): GridCoord {
        return this._grid.worldToGrid(worldPos);
    }

    /**
     * 网格坐标转世界坐标
     * @param gridX 目标格子的列号
     * @param gridY 目标格子的行号
     * @returns 该格子中心点对应的世界坐标
     */
    public gridToWorld(gridX: number, gridY: number): Vec3 {
        return this._grid.gridToWorld(gridX, gridY);
    }

    /**
     * 设置静态阻塞
     * @param gridX 目标格子的列号
     * @param gridY 目标格子的行号
     * @param blocked `true` 表示设为阻塞，`false` 表示恢复可走
     */
    public setStaticBlocked(gridX: number, gridY: number, blocked: boolean) {
        this._blockMap.setStaticBlocked(gridX, gridY, blocked);
        this.invalidateStaticNavigation();
        this.refreshDebugGridIfNeeded();
    }

    /**
     * 批量设置整张地图的基础静态阻塞
     * @param blocked `true` 表示整张地图默认不可走，`false` 表示整张地图默认可走
     */
    public fillStaticBlocked(blocked: boolean) {
        this._blockMap.fillStaticBlocked(blocked);
        this.invalidateStaticNavigation();
        this.refreshDebugGridIfNeeded();
    }

    /**
     * 按世界坐标多边形添加运行时静态阻塞
     * @param worldPoints 多边形顶点列表，使用世界坐标
     * @param sourceId 阻塞来源唯一标识，用于后续精准移除
     * @param normalizeFootprint `true` 表示将采样结果规则化为完整区域，`false` 表示按原始命中格严格生效
     */
    public addStaticBlockByWorldPolygon(worldPoints: Vec2[], sourceId: string, normalizeFootprint: boolean = true) {
        this._blockMap.addStaticBlockByWorldPolygon(worldPoints, sourceId, normalizeFootprint);
        this.invalidateStaticNavigation();
        this.refreshDebugGridIfNeeded();
    }

    /**
     * 按来源 ID 移除运行时静态阻塞
     * @param sourceId 阻塞来源唯一标识，需与添加时保持一致
     */
    public removeStaticBlockBySource(sourceId: string) {
        this._blockMap.removeStaticBlockBySource(sourceId);
        this.invalidateStaticNavigation();
        this.refreshDebugGridIfNeeded();
    }

    /**
     * 按世界坐标多边形批量设置静态阻塞
     * @param worldPoints 多边形顶点列表，使用世界坐标
     * @param blocked `true` 表示覆盖区域设为阻塞，`false` 表示恢复可走
     * @param normalizeFootprint `true` 表示将采样结果规则化为完整区域，`false` 表示按原始命中格严格生效
     */
    public setStaticBlockedByWorldPolygon(worldPoints: Vec2[], blocked: boolean, normalizeFootprint: boolean = true) {
        this._blockMap.setStaticBlockedByWorldPolygon(worldPoints, blocked, normalizeFootprint);
        this.invalidateStaticNavigation();
        this.refreshDebugGridIfNeeded();
    }

    /**
     * 添加动态阻塞（世界坐标）
     * @param worldPos 动态对象当前世界坐标
     * @param sourceId 动态来源唯一标识，例如单位 ID
     */
    public addDynamicBlockByWorld(worldPos: Vec3, sourceId: string) {
        this._blockMap.addDynamicBlockByWorld(worldPos, sourceId);
        this._aStar.invalidateClusterGraph();
        this.clearSharedPathCache();
        this.refreshDebugGridIfNeeded();
    }

    /**
     * 添加动态阻塞（网格坐标）
     * @param gridX 目标格子的列号
     * @param gridY 目标格子的行号
     * @param sourceId 动态来源唯一标识，例如单位 ID
     */
    public addDynamicBlockByGrid(gridX: number, gridY: number, sourceId: string) {
        this._blockMap.addDynamicBlockByGrid(gridX, gridY, sourceId);
        this._aStar.invalidateClusterGraph();
        this.clearSharedPathCache();
        this.refreshDebugGridIfNeeded();
    }

    /**
     * 移动动态阻塞来源（世界坐标）
     * @param fromWorldPos 上一次所在的世界坐标
     * @param toWorldPos 本次移动后的世界坐标
     * @param sourceId 动态来源唯一标识，例如单位 ID
     */
    public moveDynamicBlockByWorld(fromWorldPos: Vec3, toWorldPos: Vec3, sourceId: string) {
        this._blockMap.moveDynamicBlockByWorld(fromWorldPos, toWorldPos, sourceId);
        this._aStar.invalidateClusterGraph();
        this.clearSharedPathCache();
        this.refreshDebugGridIfNeeded();
    }

    /**
     * 移动动态阻塞来源（网格坐标）
     * @param fromGridX 上一次所在格子的列号
     * @param fromGridY 上一次所在格子的行号
     * @param toGridX 本次移动后格子的列号
     * @param toGridY 本次移动后格子的行号
     * @param sourceId 动态来源唯一标识，例如单位 ID
     */
    public moveDynamicBlockByGrid(
        fromGridX: number,
        fromGridY: number,
        toGridX: number,
        toGridY: number,
        sourceId: string
    ) {
        this._blockMap.moveDynamicBlockByGrid(fromGridX, fromGridY, toGridX, toGridY, sourceId);
        this._aStar.invalidateClusterGraph();
        this.clearSharedPathCache();
        this.refreshDebugGridIfNeeded();
    }

    /**
     * 移除动态阻塞（来源 ID）
     * @param sourceId 动态来源唯一标识，需与添加时保持一致
     */
    public removeDynamicBlockBySource(sourceId: string) {
        this._blockMap.removeDynamicBlockBySource(sourceId);
        this._aStar.invalidateClusterGraph();
        this.clearSharedPathCache();
        this.refreshDebugGridIfNeeded();
    }

    /**
     * 判断网格是否可走
     * @param gridX 目标格子的列号
     * @param gridY 目标格子的行号
     * @returns `true` 表示该格当前可走，`false` 表示越界或被阻塞
     */
    public isWalkableGrid(gridX: number, gridY: number): boolean {
        return this._blockMap.isWalkableGrid(gridX, gridY);
    }

    /**
     * 判断世界坐标是否可走
     * @param worldPos 要检测的世界坐标点
     * @returns `true` 表示该坐标落点可走，`false` 表示越界或被阻塞
     */
    public isWalkableWorld(worldPos: Vec3): boolean {
        const grid = this._grid.worldToGrid(worldPos);
        return this._blockMap.isWalkableGrid(grid.x, grid.y);
    }

    /**
     * 判断带体积的世界坐标是否可走
     * @param worldPos 圆形体积中心点的世界坐标
     * @param radius 圆形体积半径
     * @returns `true` 表示整个位体积都处于可走区域，`false` 表示压到边界或阻塞
     */
    public isWalkableWorldWithRadius(worldPos: Vec3, radius: number): boolean {
        return this._blockMap.isWalkableWorldWithRadius(worldPos, radius);
    }

    /** 获取地图宽度 */
    public getMapWidth() {
        return this._grid.mapWidth;
    }

    /** 获取地图高度 */
    public getMapHeight() {
        return this._grid.mapHeight;
    }

    /**
     * 判断两点之间是否可以直线通过
     * @param startWorldPos 起点世界坐标
     * @param endWorldPos 终点世界坐标
     * @param radius 单位体积半径
     * @returns `true` 表示整条连线都处于可通过区域
     */
    public hasLineOfSightByWorldWithRadius(startWorldPos: Vec3, endWorldPos: Vec3, radius: number): boolean {
        return this._blockMap.hasLineOfSightByWorldWithRadius(startWorldPos, endWorldPos, radius);
    }

    /**
     * 将世界坐标夹到地图边界内
     * @param worldPos 原始世界坐标
     * @param radius 单位体积半径
     * @param out 输出坐标缓存
     * @returns 被地图边界裁剪后的世界坐标
     */
    public clampWorldPosInsideMapBounds(worldPos: Vec3, radius: number, out: Vec3): Vec3 {
        return this._grid.clampWorldPosInsideMapBounds(worldPos, radius, out);
    }

    /**
     * 获取离世界坐标最近的可走格
     * @param worldPos 作为搜索中心的世界坐标
     * @param maxSearchRadius 最大搜索半径，单位为格数
     * @returns 最近的可走格坐标；若附近不存在可走格则返回 `null`
     */
    public getNearestWalkableGridByWorld(worldPos: Vec3, maxSearchRadius: number = 6): GridCoord | null {
        return this._grid.getNearestWalkableGridByWorld(worldPos, this._blockMap.isWalkableGrid.bind(this._blockMap), maxSearchRadius);
    }

    /** 按单位体积查找最近合法世界坐标 */
    public findNearestWalkableWorldPositionWithRadius(
        worldPosition: Vec3,
        radius: number,
        out: Vec3,
        maxSearchRadius: number = 8,
        minSearchRadius: number = 0,
        filter?: NearestWalkablePositionFilter,
    ) {
        const nearestGrid = this._grid.getNearestWalkableGridByWorld(
            worldPosition,
            (gridX: number, gridY: number) => {
                if (!this._blockMap.isWalkableGridWithRadius(gridX, gridY, radius)) {
                    return false;
                }
                if (filter === undefined) {
                    return true;
                }
                this._grid.gridToWorld(gridX, gridY, this._nearestWalkableCandidateWorldPosition);
                return filter(this._nearestWalkableCandidateWorldPosition);
            },
            maxSearchRadius,
            minSearchRadius,
        );
        if (nearestGrid === null) {
            return false;
        }
        this._grid.gridToWorld(nearestGrid.x, nearestGrid.y, out);
        return true;
    }

    /**
     * 查询点击世界坐标落到哪个格子
     * @param worldPos 点击或指向的世界坐标
     * @returns 命中的格子坐标与当前可走性结果
     */
    public getClickedGridInfoByWorld(worldPos: Vec3): ClickedGridInfo {
        const grid = this._grid.worldToGrid(worldPos);
        return {
            grid: grid,
            walkable: this._blockMap.isWalkableGrid(grid.x, grid.y)
        };
    }

    /** 显示调试网格 */
    public showDebugGrid() {
        this._debugDrawer.show();
    }

    /** 当前调试网格是否显示 */
    public get isDebugGridVisible(): boolean {
        return this._debugDrawer.isVisible;
    }

    /** 隐藏调试网格 */
    public hideDebugGrid() {
        this._debugDrawer.hide();
    }

    /** 手动刷新调试网格 */
    public refreshDebugGrid() {
        this._debugDrawer.refresh();
    }

    /**
     * 世界坐标寻路查询
     * @param startWorldPos 起点世界坐标
     * @param endWorldPos 终点世界坐标
     * @returns 寻路结果，包含成功状态、失败原因、世界路径与网格路径
     */
    public queryPathByWorld(startWorldPos: Vec3, endWorldPos: Vec3): WorldPathResult {
        return this._aStar.queryPathByWorld(startWorldPos, endWorldPos);
    }

    /**
     * 带体积的世界坐标寻路查询
     * @param startWorldPos 起点世界坐标
     * @param endWorldPos 终点世界坐标
     * @param radius 单位体积半径
     * @returns 寻路结果，路径只会经过该半径可通过的区域
     */
    public queryPathByWorldWithRadius(startWorldPos: Vec3, endWorldPos: Vec3, radius: number): WorldPathResult {
        if (radius <= 0) {
            return this._aStar.queryPathByWorldWithRadius(startWorldPos, endWorldPos, radius);
        }

        const cacheKey = this.buildSharedPathCacheKey(startWorldPos, endWorldPos, radius);
        const cacheEntry = this.getSharedPathCacheEntry(cacheKey);
        if (cacheEntry !== undefined) {
            const sharedResult = this.tryBuildSharedPathResult(cacheEntry, startWorldPos, endWorldPos, radius);
            if (sharedResult !== null) {
                return sharedResult;
            }
        }

        const result = this._aStar.queryPathByWorldWithRadius(startWorldPos, endWorldPos, radius);
        if (result.success) {
            this.cacheSharedPath(cacheKey, result);
        }
        return result;
    }

    /**
     * 直接返回世界坐标路径
     * @param startWorldPos 起点世界坐标
     * @param endWorldPos 终点世界坐标
     * @returns 世界坐标路径点数组；不可达时返回空数组
     */
    public findPathByWorld(startWorldPos: Vec3, endWorldPos: Vec3): Vec3[] {
        return this._aStar.findPathByWorld(startWorldPos, endWorldPos);
    }

    /**
     * 直接返回带体积的世界坐标路径
     * @param startWorldPos 起点世界坐标
     * @param endWorldPos 终点世界坐标
     * @param radius 单位体积半径
     * @returns 世界坐标路径点数组；不可达时返回空数组
     */
    public findPathByWorldWithRadius(startWorldPos: Vec3, endWorldPos: Vec3, radius: number): Vec3[] {
        return this.queryPathByWorldWithRadius(startWorldPos, endWorldPos, radius).worldPath;
    }

    /**
     * 网格坐标寻路
     * @param startGridX 起点格子的列号
     * @param startGridY 起点格子的行号
     * @param endGridX 终点格子的列号
     * @param endGridY 终点格子的行号
     * @returns 网格路径点数组；不可达时返回空数组
     */
    public findPathByGrid(startGridX: number, startGridY: number, endGridX: number, endGridY: number): GridCoord[] {
        return this._aStar.findPathByGrid(startGridX, startGridY, endGridX, endGridY);
    }

    /** 调试网格开启时自动刷新 */
    private refreshDebugGridIfNeeded() {
        if (!this._debugDrawer.isVisible) {
            return;
        }
        this._debugDrawer.refresh();
    }

    /** 使静态导航数据与共享路径走廊同时失效 */
    private invalidateStaticNavigation() {
        this._aStar.invalidateClusterGraph();
        this.clearSharedPathCache();
    }

    /** 构建共享路径走廊缓存键 */
    private buildSharedPathCacheKey(startWorldPos: Vec3, endWorldPos: Vec3, radius: number): string {
        /** 起点所在网格 */
        const startGrid = this._grid.worldToGrid(startWorldPos);
        /** 终点所在网格 */
        const endGrid = this._grid.worldToGrid(endWorldPos);
        /** 起点区块列 */
        const startClusterX = Math.floor(startGrid.x / PATHFINDING_CLUSTER_CELL_SPAN);
        /** 起点区块行 */
        const startClusterY = Math.floor(startGrid.y / PATHFINDING_CLUSTER_CELL_SPAN);
        /** 终点区块列 */
        const endClusterX = Math.floor(endGrid.x / PATHFINDING_CLUSTER_CELL_SPAN);
        /** 终点区块行 */
        const endClusterY = Math.floor(endGrid.y / PATHFINDING_CLUSTER_CELL_SPAN);
        return `${startClusterX}_${startClusterY}_${endClusterX}_${endClusterY}_${radius}`;
    }

    /** 按最近使用顺序读取共享路径走廊缓存 */
    private getSharedPathCacheEntry(cacheKey: string): SharedPathCacheEntry | undefined {
        const cacheEntry = this._sharedPathCache.get(cacheKey);
        if (cacheEntry === undefined) {
            return undefined;
        }
        this._sharedPathCache.delete(cacheKey);
        this._sharedPathCache.set(cacheKey, cacheEntry);
        return cacheEntry;
    }

    /** 缓存一次完整 A* 计算出的路径走廊 */
    private cacheSharedPath(cacheKey: string, result: WorldPathResult) {
        this._sharedPathCache.delete(cacheKey);
        this._sharedPathCache.set(cacheKey, {
            // 缓存必须与单位当前移动路径隔离，单位清空路径时不能修改共享缓存
            worldPath: result.worldPath.slice(),
            gridPath: result.gridPath.slice(),
        });
        if (this._sharedPathCache.size > this._sharedPathCacheMaxCount) {
            /** 最早访问的缓存键 */
            const oldestCacheKey = this._sharedPathCache.keys().next().value as string;
            this._sharedPathCache.delete(oldestCacheKey);
        }
    }

    /** 尝试从共享路径走廊构建当前单位可用的路径 */
    private tryBuildSharedPathResult(
        cacheEntry: SharedPathCacheEntry,
        startWorldPos: Vec3,
        endWorldPos: Vec3,
        radius: number,
    ): WorldPathResult | null {
        /** 共享路径最后一个路径点 */
        const cachedEndWorldPos = cacheEntry.worldPath[cacheEntry.worldPath.length - 1];
        if (!this.hasLineOfSightByWorldWithRadius(cachedEndWorldPos, endWorldPos, radius)) {
            return null;
        }

        /** 当前单位能够接入的共享路径点下标 */
        const joinIndex = this.findSharedPathJoinIndex(cacheEntry.worldPath, startWorldPos, radius);
        if (joinIndex < 0) {
            return null;
        }

        /** 共享路径起点之后的路径点数量 */
        const sharedPointCount = cacheEntry.worldPath.length - joinIndex;
        /** 当前单位使用的世界路径 */
        const worldPath = new Array<Vec3>(sharedPointCount + 2);
        worldPath[0] = new Vec3(startWorldPos.x, startWorldPos.y, startWorldPos.z);
        for (let i = 0; i < sharedPointCount; i++) {
            worldPath[i + 1] = cacheEntry.worldPath[joinIndex + i];
        }
        worldPath[worldPath.length - 1] = new Vec3(endWorldPos.x, endWorldPos.y, endWorldPos.z);

        /** 当前单位所在网格 */
        const startGrid = this._grid.worldToGrid(startWorldPos);
        /** 当前单位目标所在网格 */
        const endGrid = this._grid.worldToGrid(endWorldPos);
        /** 当前单位使用的网格路径 */
        const gridPath = new Array<GridCoord>(sharedPointCount + 2);
        gridPath[0] = startGrid;
        for (let i = 0; i < sharedPointCount; i++) {
            gridPath[i + 1] = cacheEntry.gridPath[joinIndex + i];
        }
        gridPath[gridPath.length - 1] = endGrid;
        return {
            success: true,
            reason: '',
            worldPath: worldPath,
            gridPath: gridPath,
        };
    }

    /** 在共享路径前段中查找当前单位可直线接入的路径点 */
    private findSharedPathJoinIndex(worldPath: Vec3[], startWorldPos: Vec3, radius: number): number {
        /** 单次共享路径接入最多尝试的路径点数量 */
        const maxJoinCheckCount = 3;
        /** 首次尝试的路径点下标 */
        const firstJoinIndex = Math.min(worldPath.length - 1, 8);
        for (let checkIndex = 0; checkIndex < maxJoinCheckCount; checkIndex++) {
            /** 当前尝试的路径点下标 */
            const joinIndex = firstJoinIndex - checkIndex * 4;
            if (joinIndex < 0) {
                break;
            }
            if (this.hasLineOfSightByWorldWithRadius(startWorldPos, worldPath[joinIndex], radius)) {
                return joinIndex;
            }
        }
        if (firstJoinIndex % 4 !== 0 && this.hasLineOfSightByWorldWithRadius(startWorldPos, worldPath[0], radius)) {
            return 0;
        }
        return -1;
    }

    /** 清空共享路径走廊缓存 */
    private clearSharedPathCache() {
        this._sharedPathCache.clear();
    }

}
