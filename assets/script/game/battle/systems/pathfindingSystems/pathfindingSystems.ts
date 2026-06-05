/**
 * PathfindingSystems 使用说明：
 * 1. 该系统负责战斗地图的 45° 棱形网格寻路，内部使用 8 方向 A*，并限制斜向穿角。
 * 2. 地图节点挂到 `views['map']` 后，调用初始化流程即可自动按地图尺寸构建网格缓存。
 * 3. `setStaticBlocked` 用于写入地形阻塞，`addDynamicBlockByGrid` / `moveDynamicBlockByGrid` / `removeDynamicBlockBySource`
 *    用于维护玩家、怪物、机关等动态占位。
 * 4. 外部寻路仍然直接调用 `queryPathByWorld` 或 `findPathByWorld`，返回的世界坐标为格子中心点。
 * 5. 建筑占地会先按棱形格与多边形相交结果采样，再自动裁剪毛刺并补齐为完整棱形区域。
 * 6. 调试网格可通过 `showDebugGrid` / `hideDebugGrid` / `refreshDebugGrid` 控制显示，用于可视化棱形格和阻塞状态。
 */
import { _decorator, UITransform, Vec2, Vec3 } from 'cc';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import { PathfindingAStar } from './pathfindingAStar';
import { PathfindingBlockMap } from './pathfindingBlockMap';
import { PathfindingDebugDrawer } from './pathfindingDebugDrawer';
import { PathfindingGrid } from './pathfindingGrid';
import { ClickedGridInfo, GridCoord, PathfindingGridInfo, WorldPathResult } from './pathfindingTypes';

const { ccclass } = _decorator;

export type { ClickedGridInfo, GridCoord, PathfindingGridInfo, WorldPathResult } from './pathfindingTypes';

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

    constructor() {
        super();
        this.views['map'] = null;
    }

    /** 初始化界面并触发寻路系统准备流程 */
    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }

    /** 绑定初始化入口，当前仅负责初始化地图网格缓存 */
    public addListener() {
        this.initMapGrid();
    }

    /** 初始化地图网格 */
    public initMapGrid() {
        const mapNode = this.views['map'];
        const uiTransform = mapNode.getComponent(UITransform);

        this._grid.initialize(uiTransform.width, uiTransform.height);
        this._blockMap.initialize();
        this._aStar.initialize();
        this._debugDrawer.bindMapNode(mapNode);
        this.refreshDebugGridIfNeeded();
    }

    /** 获取网格尺寸信息 */
    public getGridInfo(): PathfindingGridInfo {
        return this._grid.getGridInfo();
    }

    /** 世界坐标转网格坐标 */
    public worldToGrid(worldPos: Vec3): GridCoord {
        return this._grid.worldToGrid(worldPos);
    }

    /** 网格坐标转世界坐标 */
    public gridToWorld(gridX: number, gridY: number): Vec3 {
        return this._grid.gridToWorld(gridX, gridY);
    }

    /** 设置静态阻塞 */
    public setStaticBlocked(gridX: number, gridY: number, blocked: boolean): void {
        this._blockMap.setStaticBlocked(gridX, gridY, blocked);
        this.refreshDebugGridIfNeeded();
    }

    /** 按世界坐标多边形添加运行时静态阻塞 */
    public addStaticBlockByWorldPolygon(worldPoints: Vec2[], sourceId: string): void {
        this._blockMap.addStaticBlockByWorldPolygon(worldPoints, sourceId);
        this.refreshDebugGridIfNeeded();
    }

    /** 按来源 ID 移除运行时静态阻塞 */
    public removeStaticBlockBySource(sourceId: string): void {
        this._blockMap.removeStaticBlockBySource(sourceId);
        this.refreshDebugGridIfNeeded();
    }

    /** 按世界坐标多边形批量设置静态阻塞 */
    public setStaticBlockedByWorldPolygon(worldPoints: Vec2[], blocked: boolean): void {
        this._blockMap.setStaticBlockedByWorldPolygon(worldPoints, blocked);
        this.refreshDebugGridIfNeeded();
    }

    /** 添加动态阻塞（世界坐标） */
    public addDynamicBlockByWorld(worldPos: Vec3, sourceId: string): void {
        this._blockMap.addDynamicBlockByWorld(worldPos, sourceId);
        this.refreshDebugGridIfNeeded();
    }

    /** 添加动态阻塞（网格坐标） */
    public addDynamicBlockByGrid(gridX: number, gridY: number, sourceId: string): void {
        this._blockMap.addDynamicBlockByGrid(gridX, gridY, sourceId);
        this.refreshDebugGridIfNeeded();
    }

    /** 移动动态阻塞来源（世界坐标） */
    public moveDynamicBlockByWorld(fromWorldPos: Vec3, toWorldPos: Vec3, sourceId: string): void {
        this._blockMap.moveDynamicBlockByWorld(fromWorldPos, toWorldPos, sourceId);
        this.refreshDebugGridIfNeeded();
    }

    /** 移动动态阻塞来源（网格坐标） */
    public moveDynamicBlockByGrid(
        fromGridX: number,
        fromGridY: number,
        toGridX: number,
        toGridY: number,
        sourceId: string
    ): void {
        this._blockMap.moveDynamicBlockByGrid(fromGridX, fromGridY, toGridX, toGridY, sourceId);
        this.refreshDebugGridIfNeeded();
    }

    /** 移除动态阻塞（来源 ID） */
    public removeDynamicBlockBySource(sourceId: string): void {
        this._blockMap.removeDynamicBlockBySource(sourceId);
        this.refreshDebugGridIfNeeded();
    }

    /** 判断网格是否可走 */
    public isWalkableGrid(gridX: number, gridY: number): boolean {
        return this._blockMap.isWalkableGrid(gridX, gridY);
    }

    /** 判断世界坐标是否可走 */
    public isWalkableWorld(worldPos: Vec3): boolean {
        const grid = this._grid.worldToGrid(worldPos);
        return this._blockMap.isWalkableGrid(grid.x, grid.y);
    }

    /** 获取离世界坐标最近的可走格 */
    public getNearestWalkableGridByWorld(worldPos: Vec3, maxSearchRadius: number = 6): GridCoord | null {
        return this._grid.getNearestWalkableGridByWorld(worldPos, this._blockMap.isWalkableGrid.bind(this._blockMap), maxSearchRadius);
    }

    /** 查询点击世界坐标落到哪个格子 */
    public getClickedGridInfoByWorld(worldPos: Vec3): ClickedGridInfo {
        const grid = this._grid.worldToGrid(worldPos);
        return {
            grid: grid,
            walkable: this._blockMap.isWalkableGrid(grid.x, grid.y)
        };
    }

    /** 显示调试网格 */
    public showDebugGrid(): void {
        this._debugDrawer.show();
    }

    /** 隐藏调试网格 */
    public hideDebugGrid(): void {
        this._debugDrawer.hide();
    }

    /** 手动刷新调试网格 */
    public refreshDebugGrid(): void {
        this._debugDrawer.refresh();
    }

    /** 世界坐标寻路查询 */
    public queryPathByWorld(startWorldPos: Vec3, endWorldPos: Vec3): WorldPathResult {
        return this._aStar.queryPathByWorld(startWorldPos, endWorldPos);
    }

    /** 直接返回世界坐标路径 */
    public findPathByWorld(startWorldPos: Vec3, endWorldPos: Vec3): Vec3[] {
        return this._aStar.findPathByWorld(startWorldPos, endWorldPos);
    }

    /** 网格坐标寻路 */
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
}
