/**
 * PathfindingSystems 使用说明：
 * 1. 该系统只维护战斗地图的 32×32 静态可通行数据，普通怪导航由 LocalFlowFieldManager 负责。
 * 2. 地图节点挂到 `views['map']` 后，调用初始化流程即可自动按地图尺寸构建网格缓存。
 * 3. `setStaticBlocked` 用于写入地形阻塞，`addDynamicBlockByGrid` / `moveDynamicBlockByGrid` / `removeDynamicBlockBySource`
 *    用于维护玩家、怪物、机关等动态占位。
 * 4. 地图级 PolygonCollider2D 禁行区支持严格采样：按多边形命中的原始格子直接阻塞，不自动补齐规则外形。
 * 5. 建筑占地默认仍走规则化采样：会先按正方形格与多边形相交结果采样，再自动裁剪毛刺并补齐为完整区域。
 * 6. 调试网格可通过 `showDebugGrid` / `hideDebugGrid` / `refreshDebugGrid` 控制显示，用于可视化正方形格和阻塞状态。
 */
import { _decorator, Vec2, Vec3 } from 'cc';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import { PathfindingBlockMap } from './pathfindingBlockMap';
import { PathfindingDebugDrawer } from './pathfindingDebugDrawer';
import { PathfindingGrid } from './pathfindingGrid';
import { ClickedGridInfo, GridCoord, PathfindingGridInfo } from './pathfindingTypes';

const { ccclass } = _decorator;

export type { ClickedGridInfo, GridCoord, PathfindingGridInfo } from './pathfindingTypes';

/** 最近合法落点额外限制 */
type NearestWalkablePositionFilter = (worldPosition: Vec3) => boolean;

@ccclass('PathfindingSystems')
export class PathfindingSystems extends BaseWindow {
    /** 静态阻挡变化版本，供局部流场按需刷新 */
    private _navigationRevision: number = 0;
    /** 网格定义层 */
    private _grid: PathfindingGrid = new PathfindingGrid();
    /** 阻塞数据层 */
    private _blockMap: PathfindingBlockMap = new PathfindingBlockMap(this._grid);
    /** 调试绘制层 */
    private _debugDrawer: PathfindingDebugDrawer = new PathfindingDebugDrawer(this._grid, this._blockMap);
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
    }

    /**
     * 初始化地图网格
     * 用途：
     * - 使用地图配置尺寸构建正方形网格；
     * - 重置阻塞数据和调试绘制绑定。
     */
    public initMapGrid(mapWidth: number, mapHeight: number) {
        const mapNode = this.views['map'];

        this._grid.initialize(mapWidth, mapHeight);
        this._blockMap.initialize();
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
        this.refreshDebugGridIfNeeded();
    }

    /**
     * 移除动态阻塞（来源 ID）
     * @param sourceId 动态来源唯一标识，需与添加时保持一致
     */
    public removeDynamicBlockBySource(sourceId: string) {
        this._blockMap.removeDynamicBlockBySource(sourceId);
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

    /** 判断标准圆形导航体能否安全占据指定世界坐标 */
    public isWorldPositionWalkable(worldPos: Vec3, radius: number) {
        return this._blockMap.isWalkableWorldWithRadius(worldPos, radius);
    }

    /** 当前静态导航数据版本 */
    public get navigationRevision() {
        return this._navigationRevision;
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

    /** 调试网格开启时自动刷新 */
    private refreshDebugGridIfNeeded() {
        if (!this._debugDrawer.isVisible) {
            return;
        }
        this._debugDrawer.refresh();
    }

    /** 标记静态导航数据已变化 */
    private invalidateStaticNavigation() {
        this._navigationRevision += 1;
    }

}
