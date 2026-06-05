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
import { _decorator, Color, Graphics, Node, UITransform, Vec2, Vec3 } from 'cc';
import { BaseWindow } from '../../../../framework/base/baseWindow';
const { ccclass } = _decorator;

/** 网格坐标 */
export interface GridCoord {
    /** 网格 X */
    x: number;
    /** 网格 Y */
    y: number;
}

/** 世界坐标寻路结果 */
export interface WorldPathResult {
    /** 是否寻路成功 */
    success: boolean;
    /** 失败原因 */
    reason: string;
    /** 世界坐标路径点（格子中心） */
    worldPath: Vec3[];
    /** 网格路径点 */
    gridPath: GridCoord[];
}

/** 点击格子查询结果 */
export interface ClickedGridInfo {
    /** 点击命中的网格坐标 */
    grid: GridCoord;
    /** 当前格子是否可走 */
    walkable: boolean;
}

/** 网格矩形搜索边界 */
interface GridRect {
    /** 最小列 */
    minX: number;
    /** 最大列 */
    maxX: number;
    /** 最小行 */
    minY: number;
    /** 最大行 */
    maxY: number;
}

@ccclass('PathfindingSystems')
export class PathfindingSystems extends BaseWindow {
    /** 棱形格横向对角线长度 */
    private readonly _cellWidth: number = 32;
    /** 棱形格纵向对角线长度 */
    private readonly _cellHeight: number = 32;
    /** 直线移动代价 */
    private readonly _straightCost: number = 10;
    /** 对角移动代价 */
    private readonly _diagonalCost: number = 14;

    /** 地图宽高 */
    private _mapSize: { width: number, height: number } = { width: 0, height: 0 };
    /** 半格宽 */
    private _halfCellWidth: number = 0;
    /** 半格高 */
    private _halfCellHeight: number = 0;
    /** 棱形坐标原点 X */
    private _originCoordX: number = 0;
    /** 棱形坐标原点 Y */
    private _originCoordY: number = 0;
    /** 网格列数 */
    private _cols: number = 0;
    /** 网格行数 */
    private _rows: number = 0;
    /** 网格总数 */
    private _cellCount: number = 0;

    /** 基础静态可行走标记：1=可走，0=阻塞 */
    private _staticWalkable: Uint8Array = new Uint8Array(0);
    /** 运行时静态阻塞计数：0=无阻塞 */
    private _staticBlockCount: Uint16Array = new Uint16Array(0);
    /** 动态阻塞计数：0=无阻塞 */
    private _dynamicBlockCount: Uint16Array = new Uint16Array(0);

    /** 当前搜索序号 */
    private _searchId: number = 0;
    /** 节点最近访问搜索序号 */
    private _visitedSearchId: Uint32Array = new Uint32Array(0);
    /** 节点 G 代价 */
    private _gCost: Int32Array = new Int32Array(0);
    /** 节点父节点索引 */
    private _parentIndex: Int32Array = new Int32Array(0);
    /** 节点状态：0=未入堆,1=已入堆,2=已关闭 */
    private _state: Uint8Array = new Uint8Array(0);

    /** 二叉堆节点索引数组（OpenList） */
    private _openHeap: number[] = [];
    /** 二叉堆位置映射：节点索引 -> 堆下标 */
    private _heapPos: Int32Array = new Int32Array(0);

    /** 动态阻塞来源映射：sourceId -> cellIndex */
    private _dynamicSourceMap: Map<string, number> = new Map<string, number>();
    /** 运行时静态阻塞来源映射：sourceId -> 占用格子索引列表 */
    private _staticSourceMap: Map<string, number[]> = new Map<string, number[]>();
    /** 调试网格节点 */
    private _debugGridNode: Node = null;
    /** 调试网格绘制组件 */
    private _debugGraphics: Graphics = null;
    /** 调试网格是否显示 */
    private _isDebugGridVisible: boolean = false;
    /** 调试网格线颜色 */
    private readonly _debugGridLineColor: Color = new Color(80, 180, 255, 255);
    /** 静态阻塞填充颜色 */
    private readonly _debugStaticBlockedColor: Color = new Color(255, 80, 80, 255);
    /** 动态阻塞填充颜色 */
    private readonly _debugDynamicBlockedColor: Color = new Color(255, 210, 80, 255);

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

    /**
     * 初始化地图网格
     * 作用：
     * - 读取地图节点尺寸；
     * - 计算棱形网格行列与边界；
     * - 分配静态阻塞、动态阻塞和 A* 搜索复用缓存。
     */
    public initMapGrid() {
        const mapNode = this.views['map'];
        const uiTransform = mapNode.getComponent(UITransform);

        this._mapSize = {
            width: uiTransform.width,
            height: uiTransform.height,
        };

        this._halfCellWidth = this._cellWidth * 0.5;
        this._halfCellHeight = this._cellHeight * 0.5;

        /** 地图半宽 */
        const halfMapWidth = this._mapSize.width * 0.5;
        /** 地图半高 */
        const halfMapHeight = this._mapSize.height * 0.5;
        /** 地图角点列表 */
        const mapCornerList = [
            new Vec2(-halfMapWidth, -halfMapHeight),
            new Vec2(halfMapWidth, -halfMapHeight),
            new Vec2(halfMapWidth, halfMapHeight),
            new Vec2(-halfMapWidth, halfMapHeight),
        ];

        /** 棱形坐标最小 X */
        let minDiamondX = 2147483647;
        /** 棱形坐标最大 X */
        let maxDiamondX = -2147483647;
        /** 棱形坐标最小 Y */
        let minDiamondY = 2147483647;
        /** 棱形坐标最大 Y */
        let maxDiamondY = -2147483647;
        for (let i = 0; i < mapCornerList.length; i++) {
            /** 当前角点 */
            const corner = mapCornerList[i];
            /** 当前角点对应棱形坐标 */
            const diamondCoord = this._worldToDiamondCoord(corner.x, corner.y);
            if (diamondCoord.x < minDiamondX) {
                minDiamondX = diamondCoord.x;
            }
            if (diamondCoord.x > maxDiamondX) {
                maxDiamondX = diamondCoord.x;
            }
            if (diamondCoord.y < minDiamondY) {
                minDiamondY = diamondCoord.y;
            }
            if (diamondCoord.y > maxDiamondY) {
                maxDiamondY = diamondCoord.y;
            }
        }

        this._originCoordX = Math.floor(minDiamondX);
        this._originCoordY = Math.floor(minDiamondY);
        this._cols = Math.ceil(maxDiamondX - this._originCoordX);
        this._rows = Math.ceil(maxDiamondY - this._originCoordY);
        this._cellCount = this._cols * this._rows;

        this._staticWalkable = new Uint8Array(this._cellCount);
        this._staticWalkable.fill(1);
        this._staticBlockCount = new Uint16Array(this._cellCount);
        this._dynamicBlockCount = new Uint16Array(this._cellCount);
        this._staticSourceMap.clear();
        this._dynamicSourceMap.clear();

        this._visitedSearchId = new Uint32Array(this._cellCount);
        this._gCost = new Int32Array(this._cellCount);
        this._parentIndex = new Int32Array(this._cellCount);
        this._state = new Uint8Array(this._cellCount);
        this._heapPos = new Int32Array(this._cellCount);
        this._heapPos.fill(-1);

        this._refreshDebugGridIfNeeded();
    }

    /**
     * 获取网格尺寸信息
     * 返回值包含：
     * - 单格像素尺寸；
     * - 网格列数、行数；
     * - 地图原始宽高。
     */
    public getGridInfo(): { cellSize: number, cols: number, rows: number, mapWidth: number, mapHeight: number } {
        return {
            cellSize: this._cellWidth,
            cols: this._cols,
            rows: this._rows,
            mapWidth: this._mapSize.width,
            mapHeight: this._mapSize.height,
        };
    }

    /**
     * 世界坐标转网格坐标
     * 说明：
     * - 输入任意世界坐标；
     * - 返回该坐标落入的棱形网格下标。
     */
    public worldToGrid(worldPos: Vec3): GridCoord {
        /** 当前棱形浮点坐标 */
        const diamondCoord = this._worldToDiamondCoord(worldPos.x, worldPos.y);
        return {
            x: Math.floor(diamondCoord.x - this._originCoordX),
            y: Math.floor(diamondCoord.y - this._originCoordY),
        };
    }

    /**
     * 网格坐标转世界坐标（格子中心）
     * 说明：
     * - 输入格子坐标；
     * - 返回该格子中心点对应的世界坐标。
     */
    public gridToWorld(gridX: number, gridY: number): Vec3 {
        /** 当前格中心棱形坐标 X */
        const diamondX = this._originCoordX + gridX + 0.5;
        /** 当前格中心棱形坐标 Y */
        const diamondY = this._originCoordY + gridY + 0.5;
        return new Vec3(
            (diamondX - diamondY) * this._halfCellWidth,
            (diamondX + diamondY) * this._halfCellHeight,
            0,
        );
    }

    /**
     * 设置静态阻塞
     * 用途：
     * - 标记地图中固定不可通过的格子；
     * - `blocked = true` 表示阻塞，`false` 表示恢复可走。
     */
    public setStaticBlocked(gridX: number, gridY: number, blocked: boolean): void {
        const idx = this._toIndex(gridX, gridY);
        this._staticWalkable[idx] = blocked ? 0 : 1;
        this._refreshDebugGridIfNeeded();
    }

    /**
     * 按世界坐标多边形添加运行时静态阻塞
     * 用途：
     * - 给建筑、障碍物等固定占地区域一次性登记不可走格；
     * - 同一个 `sourceId` 重复登记时会先移除旧占地，再写入新占地。
     */
    public addStaticBlockByWorldPolygon(worldPoints: Vec2[], sourceId: string): void {
        /** 该多边形覆盖到的格子索引列表 */
        const coveredCellIndexList = this._collectPolygonCellIndexes(worldPoints);
        /** 旧占地格子列表 */
        const oldCellIndexList = this._staticSourceMap.get(sourceId);
        if (oldCellIndexList !== undefined) {
            this._removeStaticBlockIndexList(oldCellIndexList);
        }
        this._staticSourceMap.set(sourceId, coveredCellIndexList);
        for (let i = 0; i < coveredCellIndexList.length; i++) {
            /** 当前格子索引 */
            const cellIndex = coveredCellIndexList[i];
            this._staticBlockCount[cellIndex] = this._staticBlockCount[cellIndex] + 1;
        }
        this._refreshDebugGridIfNeeded();
    }

    /**
     * 按来源 ID 移除运行时静态阻塞
     * 用途：
     * - 建筑销毁、机关关闭、临时墙体消失时，精确移除自己的占地区域；
     * - 不会误伤其他来源叠加在同一格子的静态阻塞。
     */
    public removeStaticBlockBySource(sourceId: string): void {
        /** 当前来源占地格子列表 */
        const cellIndexList = this._staticSourceMap.get(sourceId);
        if (cellIndexList === undefined) {
            return;
        }
        this._removeStaticBlockIndexList(cellIndexList);
        this._staticSourceMap.delete(sourceId);
        this._refreshDebugGridIfNeeded();
    }

    /**
     * 按世界坐标多边形批量设置静态阻塞
     * 用途：
     * - 兼容原有直接写基础地形阻塞的接口；
     * - 仅用于地图地形这类非运行时来源，不参与 sourceId 管理。
     */
    public setStaticBlockedByWorldPolygon(worldPoints: Vec2[], blocked: boolean): void {
        /** 该多边形覆盖到的格子索引列表 */
        const coveredCellIndexList = this._collectPolygonCellIndexes(worldPoints);
        for (let i = 0; i < coveredCellIndexList.length; i++) {
            /** 当前格子索引 */
            const cellIndex = coveredCellIndexList[i];
            this._staticWalkable[cellIndex] = blocked ? 0 : 1;
        }
        this._refreshDebugGridIfNeeded();
    }

    /** 收集世界坐标多边形覆盖到的全部格子索引 */
    private _collectPolygonCellIndexes(worldPoints: Vec2[]): number[] {
        /** 多边形棱形坐标最小 X */
        let minDiamondX = 2147483647;
        /** 多边形棱形坐标最大 X */
        let maxDiamondX = -2147483647;
        /** 多边形棱形坐标最小 Y */
        let minDiamondY = 2147483647;
        /** 多边形棱形坐标最大 Y */
        let maxDiamondY = -2147483647;
        for (let i = 0; i < worldPoints.length; i++) {
            /** 当前顶点 */
            const point = worldPoints[i];
            /** 当前顶点棱形坐标 */
            const diamondCoord = this._worldToDiamondCoord(point.x, point.y);
            if (diamondCoord.x < minDiamondX) {
                minDiamondX = diamondCoord.x;
            }
            if (diamondCoord.x > maxDiamondX) {
                maxDiamondX = diamondCoord.x;
            }
            if (diamondCoord.y < minDiamondY) {
                minDiamondY = diamondCoord.y;
            }
            if (diamondCoord.y > maxDiamondY) {
                maxDiamondY = diamondCoord.y;
            }
        }

        /** 起始列 */
        const startX = Math.max(0, Math.floor(minDiamondX - this._originCoordX));
        /** 结束列 */
        const endX = Math.min(this._cols - 1, Math.ceil(maxDiamondX - this._originCoordX) - 1);
        /** 起始行 */
        const startY = Math.max(0, Math.floor(minDiamondY - this._originCoordY));
        /** 结束行 */
        const endY = Math.min(this._rows - 1, Math.ceil(maxDiamondY - this._originCoordY) - 1);

        /** 原始覆盖格子列表 */
        const rawGridList: GridCoord[] = [];
        for (let gridY = startY; gridY <= endY; gridY++) {
            for (let gridX = startX; gridX <= endX; gridX++) {
                if (!this._doesPolygonOverlapCell(worldPoints, gridX, gridY)) {
                    continue;
                }
                rawGridList.push({
                    x: gridX,
                    y: gridY,
                });
            }
        }
        if (rawGridList.length <= 0) {
            return [];
        }
        return this._normalizeFootprintCellIndexes(rawGridList);
    }

    /** 规则化占地草图，裁掉毛刺并补齐为完整棱形 */
    private _normalizeFootprintCellIndexes(rawGridList: GridCoord[]): number[] {
        /** 占地最小列 */
        let minX = rawGridList[0].x;
        /** 占地最大列 */
        let maxX = rawGridList[0].x;
        /** 占地最小行 */
        let minY = rawGridList[0].y;
        /** 占地最大行 */
        let maxY = rawGridList[0].y;
        /** 每列命中数量 */
        const columnCountMap: Map<number, number> = new Map<number, number>();
        /** 每行命中数量 */
        const rowCountMap: Map<number, number> = new Map<number, number>();
        for (let i = 0; i < rawGridList.length; i++) {
            /** 当前格子 */
            const grid = rawGridList[i];
            if (grid.x < minX) {
                minX = grid.x;
            }
            if (grid.x > maxX) {
                maxX = grid.x;
            }
            if (grid.y < minY) {
                minY = grid.y;
            }
            if (grid.y > maxY) {
                maxY = grid.y;
            }
            this._increaseCountMap(columnCountMap, grid.x);
            this._increaseCountMap(rowCountMap, grid.y);
        }

        /** 是否发生边界裁剪 */
        let hasTrimmed = true;
        while (hasTrimmed) {
            hasTrimmed = false;
            /** 当前宽度 */
            const width = maxX - minX + 1;
            /** 当前高度 */
            const height = maxY - minY + 1;
            if (width <= 2) {
                break;
            }
            if (height <= 2) {
                break;
            }

            /** 左边界命中数 */
            const leftCount = this._getCountMapValue(columnCountMap, minX);
            if (this._shouldTrimFootprintEdge(leftCount, height)) {
                minX += 1;
                hasTrimmed = true;
                continue;
            }

            /** 右边界命中数 */
            const rightCount = this._getCountMapValue(columnCountMap, maxX);
            if (this._shouldTrimFootprintEdge(rightCount, height)) {
                maxX -= 1;
                hasTrimmed = true;
                continue;
            }

            /** 下边界命中数 */
            const bottomCount = this._getCountMapValue(rowCountMap, minY);
            if (this._shouldTrimFootprintEdge(bottomCount, width)) {
                minY += 1;
                hasTrimmed = true;
                continue;
            }

            /** 上边界命中数 */
            const topCount = this._getCountMapValue(rowCountMap, maxY);
            if (this._shouldTrimFootprintEdge(topCount, width)) {
                maxY -= 1;
                hasTrimmed = true;
            }
        }

        /** 规则化后的格子索引列表 */
        const normalizedCellIndexList: number[] = [];
        for (let gridY = minY; gridY <= maxY; gridY++) {
            for (let gridX = minX; gridX <= maxX; gridX++) {
                normalizedCellIndexList.push(this._toIndexUnchecked(gridX, gridY));
            }
        }
        return normalizedCellIndexList;
    }

    /** 计数映射自增 */
    private _increaseCountMap(countMap: Map<number, number>, key: number): void {
        const oldValue = countMap.get(key);
        if (oldValue === undefined) {
            countMap.set(key, 1);
            return;
        }
        countMap.set(key, oldValue + 1);
    }

    /** 读取计数映射值 */
    private _getCountMapValue(countMap: Map<number, number>, key: number): number {
        const value = countMap.get(key);
        if (value === undefined) {
            return 0;
        }
        return value;
    }

    /** 判断当前边界是否应视为毛刺并裁掉 */
    private _shouldTrimFootprintEdge(edgeCount: number, oppositeSpan: number): boolean {
        if (edgeCount <= 0) {
            return true;
        }
        if (edgeCount <= 1) {
            return true;
        }
        if (oppositeSpan >= 6) {
            if (edgeCount <= 2) {
                return true;
            }
        }
        if (edgeCount * 4 <= oppositeSpan) {
            return true;
        }
        return false;
    }

    /**
     * 添加动态阻塞（世界坐标）
     * 用途：
     * - 适合外部拿到单位世界坐标时直接登记占位；
     * - 同一个 `sourceId` 表示同一个动态来源。
     */
    public addDynamicBlockByWorld(worldPos: Vec3, sourceId: string): void {
        const grid = this.worldToGrid(worldPos);
        this.addDynamicBlockByGrid(grid.x, grid.y, sourceId);
    }

    /**
     * 添加动态阻塞（网格坐标）
     * 用途：
     * - 给玩家、怪物、机关等动态对象登记当前所在格子的占位；
     * - 若同一个来源之前已有占位，会先移除旧占位再登记新占位。
     */
    public addDynamicBlockByGrid(gridX: number, gridY: number, sourceId: string): void {
        const idx = this._toIndex(gridX, gridY);
        const oldIndex = this._dynamicSourceMap.get(sourceId);
        if (oldIndex !== undefined) {
            if (oldIndex === idx) {
                return;
            }
            this._decreaseDynamicBlockCount(oldIndex);
        }
        this._dynamicSourceMap.set(sourceId, idx);
        this._dynamicBlockCount[idx] = this._dynamicBlockCount[idx] + 1;
        this._refreshDebugGridIfNeeded();
    }

    /**
     * 移动动态阻塞来源（世界坐标）
     * 用途：
     * - 单位移动后，同步更新该单位在寻路系统中的占位格。
     */
    public moveDynamicBlockByWorld(fromWorldPos: Vec3, toWorldPos: Vec3, sourceId: string): void {
        const fromGrid = this.worldToGrid(fromWorldPos);
        const toGrid = this.worldToGrid(toWorldPos);
        this.moveDynamicBlockByGrid(fromGrid.x, fromGrid.y, toGrid.x, toGrid.y, sourceId);
    }

    /**
     * 移动动态阻塞来源（网格坐标）
     * 用途：
     * - 在网格层更新动态对象占位；
     * - 若旧记录不存在，会直接按新位置登记。
     */
    public moveDynamicBlockByGrid(
        fromGridX: number,
        fromGridY: number,
        toGridX: number,
        toGridY: number,
        sourceId: string
    ): void {
        const fromIndex = this._toIndex(fromGridX, fromGridY);
        const toIndex = this._toIndex(toGridX, toGridY);
        const oldIndex = this._dynamicSourceMap.get(sourceId);
        if (oldIndex === undefined) {
            this._dynamicBlockCount[toIndex] = this._dynamicBlockCount[toIndex] + 1;
            this._dynamicSourceMap.set(sourceId, toIndex);
            this._refreshDebugGridIfNeeded();
            return;
        }
        if (oldIndex !== fromIndex) {
            this._decreaseDynamicBlockCount(oldIndex);
            this._dynamicBlockCount[toIndex] = this._dynamicBlockCount[toIndex] + 1;
            this._dynamicSourceMap.set(sourceId, toIndex);
            this._refreshDebugGridIfNeeded();
            return;
        }
        if (oldIndex === toIndex) {
            return;
        }
        this._decreaseDynamicBlockCount(oldIndex);
        this._dynamicBlockCount[toIndex] = this._dynamicBlockCount[toIndex] + 1;
        this._dynamicSourceMap.set(sourceId, toIndex);
        this._refreshDebugGridIfNeeded();
    }

    /**
     * 移除动态阻塞（来源 ID）
     * 用途：
     * - 动态对象离场、死亡、销毁时清理其占位；
     * - 需要与登记时使用相同的 `sourceId`。
     */
    public removeDynamicBlockBySource(sourceId: string): void {
        const idx = this._dynamicSourceMap.get(sourceId);
        if (idx === undefined) {
            return;
        }
        this._decreaseDynamicBlockCount(idx);
        this._dynamicSourceMap.delete(sourceId);
        this._refreshDebugGridIfNeeded();
    }

    /**
     * 判断网格是否可走
     * 判定规则：
     * - 越界不可走；
     * - 静态阻塞不可走；
     * - 动态阻塞计数大于 0 不可走。
     */
    public isWalkableGrid(gridX: number, gridY: number): boolean {
        if (!this._isInsideGrid(gridX, gridY)) {
            return false;
        }
        const idx = this._toIndexUnchecked(gridX, gridY);
        if (this._staticWalkable[idx] === 0) {
            return false;
        }
        if (this._staticBlockCount[idx] > 0) {
            return false;
        }
        if (this._dynamicBlockCount[idx] > 0) {
            return false;
        }
        return true;
    }

    /**
     * 判断世界坐标是否可走
     * 用途：
     * - 外部在真正移动或落点校验前，快速确认目标位置是否能进入。
     */
    public isWalkableWorld(worldPos: Vec3): boolean {
        const grid = this.worldToGrid(worldPos);
        return this.isWalkableGrid(grid.x, grid.y);
    }

    /**
     * 获取离世界坐标最近的可走格
     * 用途：
     * - 当起点或终点因边缘抖动落到越界/阻塞格时，回吸到最近可走格；
     * - 优先用于寻路入口修正，避免边缘单位直接卡死。
     */
    public getNearestWalkableGridByWorld(worldPos: Vec3, maxSearchRadius: number = 6): GridCoord | null {
        const grid = this.worldToGrid(worldPos);
        return this._findNearestWalkableGrid(grid.x, grid.y, maxSearchRadius);
    }

    /**
     * 查询点击世界坐标落到哪个格子
     * 返回值说明：
     * - `grid` 为点击位置对应的网格坐标；
     * - `walkable` 表示该格子当前是否可走，可直接用于点地移动判定。
     */
    public getClickedGridInfoByWorld(worldPos: Vec3): ClickedGridInfo {
        const grid = this.worldToGrid(worldPos);
        return {
            grid: grid,
            walkable: this.isWalkableGrid(grid.x, grid.y)
        };
    }

    /**
     * 显示调试网格
     * 说明：
     * - 蓝色线框表示网格边界；
     * - 红色填充表示静态阻塞；
     * - 黄色填充表示动态阻塞。
     */
    public showDebugGrid(): void {
        this._ensureDebugGridNode();
        this._isDebugGridVisible = true;
        this._debugGridNode.active = true;
        this.refreshDebugGrid();
    }

    /** 隐藏调试网格 */
    public hideDebugGrid(): void {
        this._ensureDebugGridNode();
        this._isDebugGridVisible = false;
        this._debugGridNode.active = false;
    }

    /** 手动刷新调试网格 */
    public refreshDebugGrid(): void {
        this._ensureDebugGridNode();
        this._debugGraphics.clear();
        this._drawBlockedCells();
        this._drawGridLines();
    }

    /**
     * 世界坐标寻路查询
     * 返回值说明：
     * - `success = true` 时，`worldPath` 与 `gridPath` 均为有效路径；
     * - `success = false` 时，表示当前起点到终点不可达。
     */
    public queryPathByWorld(startWorldPos: Vec3, endWorldPos: Vec3): WorldPathResult {
        const startGrid = this.getNearestWalkableGridByWorld(startWorldPos);
        const endGrid = this.getNearestWalkableGridByWorld(endWorldPos);
        if (startGrid === null || endGrid === null) {
            return {
                success: false,
                reason: '起点或终点附近不存在可达网格',
                worldPath: [],
                gridPath: []
            };
        }
        const gridPath = this._findGridPath(startGrid.x, startGrid.y, endGrid.x, endGrid.y);
        if (gridPath.length === 0) {
            return {
                success: false,
                reason: '未找到可达路径',
                worldPath: [],
                gridPath: []
            };
        }

        const worldPath: Vec3[] = new Array<Vec3>(gridPath.length);
        for (let i = 0; i < gridPath.length; i++) {
            worldPath[i] = this.gridToWorld(gridPath[i].x, gridPath[i].y);
        }
        return {
            success: true,
            reason: '',
            worldPath: worldPath,
            gridPath: gridPath
        };
    }

    /**
     * 直接返回世界坐标路径
     * 用途：
     * - 外部只关心路径点数组时使用；
     * - 无法到达时返回空数组。
     */
    public findPathByWorld(startWorldPos: Vec3, endWorldPos: Vec3): Vec3[] {
        const result = this.queryPathByWorld(startWorldPos, endWorldPos);
        return result.worldPath;
    }

    /**
     * 网格坐标寻路
     * 用途：
     * - 当调用方已经持有网格坐标时，避免重复做世界坐标换算。
     */
    public findPathByGrid(startGridX: number, startGridY: number, endGridX: number, endGridY: number): GridCoord[] {
        return this._findGridPath(startGridX, startGridY, endGridX, endGridY);
    }

    /**
     * 执行 A* 并返回网格路径
     * 说明：
     * - 起点、终点越界或不可走时直接返回空路径；
     * - 起点终点相同时返回仅含起点的一格路径。
     */
    private _findGridPath(startGridX: number, startGridY: number, endGridX: number, endGridY: number): GridCoord[] {
        if (!this._isInsideGrid(startGridX, startGridY)) {
            return [];
        }
        if (!this._isInsideGrid(endGridX, endGridY)) {
            return [];
        }
        if (!this.isWalkableGrid(startGridX, startGridY)) {
            return [];
        }
        if (!this.isWalkableGrid(endGridX, endGridY)) {
            return [];
        }

        const startIndex = this._toIndexUnchecked(startGridX, startGridY);
        const endIndex = this._toIndexUnchecked(endGridX, endGridY);
        if (startIndex === endIndex) {
            return [{ x: startGridX, y: startGridY }];
        }

        this._searchId = this._searchId + 1;
        if (this._searchId === 0) {
            this._searchId = 1;
            this._visitedSearchId.fill(0);
        }

        this._openHeap.length = 0;

        this._visitedSearchId[startIndex] = this._searchId;
        this._gCost[startIndex] = 0;
        this._parentIndex[startIndex] = -1;
        this._state[startIndex] = 1;
        this._pushOpen(startIndex, endGridX, endGridY);

        while (this._openHeap.length > 0) {
            const currentIndex = this._popOpen(endGridX, endGridY);
            this._state[currentIndex] = 2;
            if (currentIndex === endIndex) {
                return this._buildPath(endIndex);
            }
            this._expandNeighbors(currentIndex, endGridX, endGridY);
        }
        return [];
    }

    /**
     * 扩展邻居节点（8 向）
     * 说明：
     * - 仍然支持上下左右与四个对角方向；
     * - 对角移动时要求相邻两侧直线格也可走，避免穿角。
     */
    private _expandNeighbors(currentIndex: number, endGridX: number, endGridY: number): void {
        const currentX = currentIndex % this._cols;
        const currentY = Math.floor(currentIndex / this._cols);

        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                if (dx === 0) {
                    if (dy === 0) {
                        continue;
                    }
                }
                const nextX = currentX + dx;
                const nextY = currentY + dy;
                if (!this._isInsideGrid(nextX, nextY)) {
                    continue;
                }
                if (!this.isWalkableGrid(nextX, nextY)) {
                    continue;
                }

                const isDiagonal = dx !== 0 ? dy !== 0 : false;
                if (isDiagonal) {
                    const sideA = this.isWalkableGrid(currentX + dx, currentY);
                    if (!sideA) {
                        continue;
                    }
                    const sideB = this.isWalkableGrid(currentX, currentY + dy);
                    if (!sideB) {
                        continue;
                    }
                }

                const nextIndex = this._toIndexUnchecked(nextX, nextY);
                if (this._visitedSearchId[nextIndex] !== this._searchId) {
                    this._visitedSearchId[nextIndex] = this._searchId;
                    this._gCost[nextIndex] = 2147483647;
                    this._parentIndex[nextIndex] = -1;
                    this._state[nextIndex] = 0;
                }
                if (this._state[nextIndex] === 2) {
                    continue;
                }

                const moveCost = isDiagonal ? this._diagonalCost : this._straightCost;
                const newG = this._gCost[currentIndex] + moveCost;
                if (newG >= this._gCost[nextIndex]) {
                    continue;
                }

                this._gCost[nextIndex] = newG;
                this._parentIndex[nextIndex] = currentIndex;

                if (this._state[nextIndex] === 1) {
                    this._heapifyUp(this._heapPos[nextIndex], endGridX, endGridY);
                } else {
                    this._state[nextIndex] = 1;
                    this._pushOpen(nextIndex, endGridX, endGridY);
                }
            }
        }
    }

    /** 从终点沿父节点回溯，构建起点到终点的正向路径 */
    private _buildPath(endIndex: number): GridCoord[] {
        const reversed: GridCoord[] = [];
        let currentIndex = endIndex;
        while (currentIndex >= 0) {
            const x = currentIndex % this._cols;
            const y = Math.floor(currentIndex / this._cols);
            reversed.push({ x: x, y: y });
            currentIndex = this._parentIndex[currentIndex];
        }

        const path: GridCoord[] = new Array<GridCoord>(reversed.length);
        const maxIndex = reversed.length - 1;
        for (let i = 0; i < reversed.length; i++) {
            path[i] = reversed[maxIndex - i];
        }
        return path;
    }

    /** 将节点压入 OpenList 二叉堆 */
    private _pushOpen(index: number, endGridX: number, endGridY: number): void {
        const heapIndex = this._openHeap.length;
        this._openHeap.push(index);
        this._heapPos[index] = heapIndex;
        this._heapifyUp(heapIndex, endGridX, endGridY);
    }

    /** 弹出 OpenList 堆顶节点，即当前优先级最高节点 */
    private _popOpen(endGridX: number, endGridY: number): number {
        const top = this._openHeap[0];
        const last = this._openHeap.pop();
        this._heapPos[top] = -1;
        if (this._openHeap.length > 0) {
            this._openHeap[0] = last;
            this._heapPos[last] = 0;
            this._heapifyDown(0, endGridX, endGridY);
        }
        return top;
    }

    /** 节点优先级提升后的堆上浮调整 */
    private _heapifyUp(heapIndex: number, endGridX: number, endGridY: number): void {
        let index = heapIndex;
        while (index > 0) {
            const parent = (index - 1) >> 1;
            const currentNode = this._openHeap[index];
            const parentNode = this._openHeap[parent];
            if (!this._isBetter(currentNode, parentNode, endGridX, endGridY)) {
                break;
            }
            this._swapHeap(index, parent);
            index = parent;
        }
    }

    /** 堆顶替换后的堆下沉调整 */
    private _heapifyDown(heapIndex: number, endGridX: number, endGridY: number): void {
        let index = heapIndex;
        while (true) {
            const left = index * 2 + 1;
            if (left >= this._openHeap.length) {
                break;
            }
            const right = left + 1;
            let best = left;
            if (right < this._openHeap.length) {
                const leftNode = this._openHeap[left];
                const rightNode = this._openHeap[right];
                if (this._isBetter(rightNode, leftNode, endGridX, endGridY)) {
                    best = right;
                }
            }
            const currentNode = this._openHeap[index];
            const bestNode = this._openHeap[best];
            if (this._isBetter(currentNode, bestNode, endGridX, endGridY)) {
                break;
            }
            this._swapHeap(index, best);
            index = best;
        }
    }

    /** 比较两个节点优先级，优先 F 更小，F 相同则优先 G 更大 */
    private _isBetter(nodeA: number, nodeB: number, endGridX: number, endGridY: number): boolean {
        const fA = this._gCost[nodeA] + this._heuristic(nodeA, endGridX, endGridY);
        const fB = this._gCost[nodeB] + this._heuristic(nodeB, endGridX, endGridY);
        if (fA < fB) {
            return true;
        }
        if (fA > fB) {
            return false;
        }
        return this._gCost[nodeA] > this._gCost[nodeB];
    }

    /** Octile 启发函数（8 向），用于估算当前节点到终点的剩余代价 */
    private _heuristic(nodeIndex: number, endGridX: number, endGridY: number): number {
        const x = nodeIndex % this._cols;
        const y = Math.floor(nodeIndex / this._cols);
        const dx = Math.abs(x - endGridX);
        const dy = Math.abs(y - endGridY);
        const min = dx < dy ? dx : dy;
        return this._straightCost * (dx + dy) + (this._diagonalCost - this._straightCost * 2) * min;
    }

    /** 交换堆元素并同步更新节点在堆中的位置映射 */
    private _swapHeap(indexA: number, indexB: number): void {
        const nodeA = this._openHeap[indexA];
        const nodeB = this._openHeap[indexB];
        this._openHeap[indexA] = nodeB;
        this._openHeap[indexB] = nodeA;
        this._heapPos[nodeA] = indexB;
        this._heapPos[nodeB] = indexA;
    }

    /** 判断给定网格坐标是否位于当前地图网格范围内 */
    private _isInsideGrid(gridX: number, gridY: number): boolean {
        if (gridX < 0) {
            return false;
        }
        if (gridX >= this._cols) {
            return false;
        }
        if (gridY < 0) {
            return false;
        }
        if (gridY >= this._rows) {
            return false;
        }
        return true;
    }

    /** 查找离指定网格最近的可走格，优先用于边缘越界纠偏 */
    private _findNearestWalkableGrid(gridX: number, gridY: number, maxSearchRadius: number): GridCoord | null {
        /** 起始列，越界时先夹到地图范围内 */
        const clampedX = this._clampGridX(gridX);
        /** 起始行，越界时先夹到地图范围内 */
        const clampedY = this._clampGridY(gridY);
        if (this.isWalkableGrid(clampedX, clampedY)) {
            return {
                x: clampedX,
                y: clampedY,
            };
        }

        for (let radius = 1; radius <= maxSearchRadius; radius++) {
            const rect = this._buildSearchRect(clampedX, clampedY, radius);
            const nearestGrid = this._scanWalkableOnRectBorder(rect, clampedX, clampedY);
            if (nearestGrid !== null) {
                return nearestGrid;
            }
        }
        return null;
    }

    /** 将列号夹到合法范围，避免边缘外坐标直接越界 */
    private _clampGridX(gridX: number): number {
        if (gridX < 0) {
            return 0;
        }
        if (gridX >= this._cols) {
            return this._cols - 1;
        }
        return gridX;
    }

    /** 将行号夹到合法范围，避免边缘外坐标直接越界 */
    private _clampGridY(gridY: number): number {
        if (gridY < 0) {
            return 0;
        }
        if (gridY >= this._rows) {
            return this._rows - 1;
        }
        return gridY;
    }

    /** 构建指定半径的搜索边界矩形 */
    private _buildSearchRect(centerX: number, centerY: number, radius: number): GridRect {
        return {
            minX: Math.max(0, centerX - radius),
            maxX: Math.min(this._cols - 1, centerX + radius),
            minY: Math.max(0, centerY - radius),
            maxY: Math.min(this._rows - 1, centerY + radius),
        };
    }

    /** 扫描矩形边框上的可走格，返回最近的一个 */
    private _scanWalkableOnRectBorder(rect: GridRect, centerX: number, centerY: number): GridCoord | null {
        /** 当前命中的最佳格子 */
        let bestGrid: GridCoord = null;
        /** 当前最佳距离平方 */
        let bestDistanceSq = 2147483647;

        for (let gridX = rect.minX; gridX <= rect.maxX; gridX++) {
            bestGrid = this._tryUpdateNearestWalkable(rect.minY, gridX, centerX, centerY, bestGrid, bestDistanceSq);
            if (bestGrid !== null) {
                bestDistanceSq = this._getGridDistanceSq(bestGrid.x, bestGrid.y, centerX, centerY);
            }
            if (rect.maxY !== rect.minY) {
                bestGrid = this._tryUpdateNearestWalkable(rect.maxY, gridX, centerX, centerY, bestGrid, bestDistanceSq);
                if (bestGrid !== null) {
                    bestDistanceSq = this._getGridDistanceSq(bestGrid.x, bestGrid.y, centerX, centerY);
                }
            }
        }

        for (let gridY = rect.minY + 1; gridY <= rect.maxY - 1; gridY++) {
            bestGrid = this._tryUpdateNearestWalkable(gridY, rect.minX, centerX, centerY, bestGrid, bestDistanceSq);
            if (bestGrid !== null) {
                bestDistanceSq = this._getGridDistanceSq(bestGrid.x, bestGrid.y, centerX, centerY);
            }
            if (rect.maxX !== rect.minX) {
                bestGrid = this._tryUpdateNearestWalkable(gridY, rect.maxX, centerX, centerY, bestGrid, bestDistanceSq);
                if (bestGrid !== null) {
                    bestDistanceSq = this._getGridDistanceSq(bestGrid.x, bestGrid.y, centerX, centerY);
                }
            }
        }

        return bestGrid;
    }

    /** 尝试用当前格子刷新最近可走格结果 */
    private _tryUpdateNearestWalkable(
        gridY: number,
        gridX: number,
        centerX: number,
        centerY: number,
        bestGrid: GridCoord | null,
        bestDistanceSq: number
    ): GridCoord | null {
        if (!this.isWalkableGrid(gridX, gridY)) {
            return bestGrid;
        }

        /** 当前格子到中心的距离平方 */
        const currentDistanceSq = this._getGridDistanceSq(gridX, gridY, centerX, centerY);
        if (currentDistanceSq > bestDistanceSq) {
            return bestGrid;
        }
        if (currentDistanceSq === bestDistanceSq && bestGrid !== null) {
            if (gridY > bestGrid.y) {
                return bestGrid;
            }
            if (gridY === bestGrid.y && gridX >= bestGrid.x) {
                return bestGrid;
            }
        }
        return {
            x: gridX,
            y: gridY,
        };
    }

    /** 计算两个网格点的距离平方 */
    private _getGridDistanceSq(gridX: number, gridY: number, centerX: number, centerY: number): number {
        const deltaX = gridX - centerX;
        const deltaY = gridY - centerY;
        return deltaX * deltaX + deltaY * deltaY;
    }

    /** 网格坐标转一维索引，带范围检查，越界时直接抛错 */
    private _toIndex(gridX: number, gridY: number): number {
        if (!this._isInsideGrid(gridX, gridY)) {
            throw new Error(`[PathfindingSystems] 网格坐标越界: (${gridX}, ${gridY})`);
        }
        return this._toIndexUnchecked(gridX, gridY);
    }

    /** 网格坐标转一维索引，无范围检查，供内部热路径调用 */
    private _toIndexUnchecked(gridX: number, gridY: number): number {
        return gridY * this._cols + gridX;
    }

    /** 世界坐标转棱形浮点坐标 */
    private _worldToDiamondCoord(worldX: number, worldY: number): Vec2 {
        return new Vec2(
            (worldX / this._halfCellWidth + worldY / this._halfCellHeight) * 0.5,
            (worldY / this._halfCellHeight - worldX / this._halfCellWidth) * 0.5,
        );
    }

    /** 减少动态阻塞计数，避免重复移除时出现负值 */
    private _decreaseDynamicBlockCount(index: number): void {
        if (this._dynamicBlockCount[index] > 0) {
            this._dynamicBlockCount[index] = this._dynamicBlockCount[index] - 1;
        }
    }

    /** 减少一组运行时静态阻塞计数 */
    private _removeStaticBlockIndexList(cellIndexList: number[]): void {
        for (let i = 0; i < cellIndexList.length; i++) {
            /** 当前格子索引 */
            const cellIndex = cellIndexList[i];
            if (this._staticBlockCount[cellIndex] > 0) {
                this._staticBlockCount[cellIndex] = this._staticBlockCount[cellIndex] - 1;
            }
        }
    }

    /** 按需创建调试网格节点与绘制组件 */
    private _ensureDebugGridNode(): void {
        if (this._debugGridNode) {
            return;
        }

        const mapNode = this.views['map'];
        const debugNode = new Node('pathfindingDebugGrid');
        debugNode.setParent(mapNode);
        debugNode.setPosition(0, 0, 0);

        const debugTransform = debugNode.addComponent(UITransform);
        debugTransform.width = this._mapSize.width;
        debugTransform.height = this._mapSize.height;

        this._debugGraphics = debugNode.addComponent(Graphics);
        this._debugGridNode = debugNode;
        this._debugGridNode.active = false;
    }

    /** 调试网格开启时自动刷新 */
    private _refreshDebugGridIfNeeded(): void {
        if (!this._isDebugGridVisible) {
            return;
        }
        this.refreshDebugGrid();
    }

    /** 绘制静态阻塞与动态阻塞填充 */
    private _drawBlockedCells(): void {
        for (let y = 0; y < this._rows; y++) {
            for (let x = 0; x < this._cols; x++) {
                const cellIndex = this._toIndexUnchecked(x, y);
                if (this._staticWalkable[cellIndex] === 0 || this._staticBlockCount[cellIndex] > 0) {
                    this._debugGraphics.fillColor = this._debugStaticBlockedColor;
                    this._drawDiamondCell(x, y, true);
                }

                if (this._dynamicBlockCount[cellIndex] > 0) {
                    this._debugGraphics.fillColor = this._debugDynamicBlockedColor;
                    this._drawDiamondCell(x, y, true);
                }
            }
        }
    }

    /** 绘制整张地图的网格线 */
    private _drawGridLines(): void {
        this._debugGraphics.strokeColor = this._debugGridLineColor;
        this._debugGraphics.lineWidth = 2;
        for (let y = 0; y < this._rows; y++) {
            for (let x = 0; x < this._cols; x++) {
                this._drawDiamondCell(x, y, false);
            }
        }
    }

    /** 绘制单个棱形格 */
    private _drawDiamondCell(gridX: number, gridY: number, fill: boolean): void {
        /** 当前格中心点 */
        const center = this.gridToWorld(gridX, gridY);
        this._debugGraphics.moveTo(center.x, center.y + this._halfCellHeight);
        this._debugGraphics.lineTo(center.x + this._halfCellWidth, center.y);
        this._debugGraphics.lineTo(center.x, center.y - this._halfCellHeight);
        this._debugGraphics.lineTo(center.x - this._halfCellWidth, center.y);
        this._debugGraphics.close();
        if (fill) {
            this._debugGraphics.fill();
            return;
        }
        this._debugGraphics.stroke();
    }

    /** 判断多边形是否与指定棱形格发生重叠 */
    private _doesPolygonOverlapCell(worldPoints: Vec2[], gridX: number, gridY: number): boolean {
        /** 当前棱形四个角点 */
        const diamondCornerList = this._buildDiamondCornerList(gridX, gridY);
        for (let i = 0; i < diamondCornerList.length; i++) {
            if (this._isPointInsidePolygon(diamondCornerList[i], worldPoints)) {
                return true;
            }
        }

        for (let i = 0; i < worldPoints.length; i++) {
            if (this._isPointInsidePolygon(worldPoints[i], diamondCornerList)) {
                return true;
            }
        }

        for (let i = 0; i < worldPoints.length; i++) {
            /** 当前多边形边起点 */
            const pointA = worldPoints[i];
            /** 当前多边形边终点 */
            const pointB = worldPoints[(i + 1) % worldPoints.length];
            for (let j = 0; j < diamondCornerList.length; j++) {
                /** 当前棱形边起点 */
                const pointC = diamondCornerList[j];
                /** 当前棱形边终点 */
                const pointD = diamondCornerList[(j + 1) % diamondCornerList.length];
                if (this._isSegmentIntersect(pointA, pointB, pointC, pointD)) {
                    return true;
                }
            }
        }
        return false;
    }

    /** 构建棱形格四个角点 */
    private _buildDiamondCornerList(gridX: number, gridY: number): Vec2[] {
        /** 当前格中心点 */
        const center = this.gridToWorld(gridX, gridY);
        return [
            new Vec2(center.x, center.y + this._halfCellHeight),
            new Vec2(center.x + this._halfCellWidth, center.y),
            new Vec2(center.x, center.y - this._halfCellHeight),
            new Vec2(center.x - this._halfCellWidth, center.y),
        ];
    }

    /** 射线法判断点是否位于多边形内 */
    private _isPointInsidePolygon(point: Vec2, polygonPoints: Vec2[]): boolean {
        /** 是否在多边形内部 */
        let inside = false;
        for (let i = 0, j = polygonPoints.length - 1; i < polygonPoints.length; j = i++) {
            /** 当前顶点 */
            const pointI = polygonPoints[i];
            /** 上一个顶点 */
            const pointJ = polygonPoints[j];
            if (this._isPointOnSegment(point, pointJ, pointI)) {
                return true;
            }
            const hasCross = (pointI.y > point.y) !== (pointJ.y > point.y);
            if (!hasCross) {
                continue;
            }
            const crossX = (pointJ.x - pointI.x) * (point.y - pointI.y) / (pointJ.y - pointI.y) + pointI.x;
            if (point.x < crossX) {
                inside = !inside;
            }
        }
        return inside;
    }

    /** 判断两条线段是否相交 */
    private _isSegmentIntersect(pointA: Vec2, pointB: Vec2, pointC: Vec2, pointD: Vec2): boolean {
        /** AB 对 C 的叉积 */
        const abCrossC = this._cross(pointA, pointB, pointC);
        /** AB 对 D 的叉积 */
        const abCrossD = this._cross(pointA, pointB, pointD);
        /** CD 对 A 的叉积 */
        const cdCrossA = this._cross(pointC, pointD, pointA);
        /** CD 对 B 的叉积 */
        const cdCrossB = this._cross(pointC, pointD, pointB);

        if (abCrossC === 0) {
            if (this._isPointOnSegment(pointC, pointA, pointB)) {
                return true;
            }
        }
        if (abCrossD === 0) {
            if (this._isPointOnSegment(pointD, pointA, pointB)) {
                return true;
            }
        }
        if (cdCrossA === 0) {
            if (this._isPointOnSegment(pointA, pointC, pointD)) {
                return true;
            }
        }
        if (cdCrossB === 0) {
            if (this._isPointOnSegment(pointB, pointC, pointD)) {
                return true;
            }
        }
        const abHasCross = (abCrossC > 0) !== (abCrossD > 0);
        if (!abHasCross) {
            return false;
        }
        return (cdCrossA > 0) !== (cdCrossB > 0);
    }

    /** 计算二维叉积符号 */
    private _cross(pointA: Vec2, pointB: Vec2, pointC: Vec2): number {
        return (pointB.x - pointA.x) * (pointC.y - pointA.y) - (pointB.y - pointA.y) * (pointC.x - pointA.x);
    }

    /** 判断点是否在线段上 */
    private _isPointOnSegment(point: Vec2, segmentStart: Vec2, segmentEnd: Vec2): boolean {
        /** 叉积结果 */
        const cross = this._cross(segmentStart, segmentEnd, point);
        if (Math.abs(cross) > 0.0001) {
            return false;
        }
        const minX = Math.min(segmentStart.x, segmentEnd.x);
        const maxX = Math.max(segmentStart.x, segmentEnd.x);
        const minY = Math.min(segmentStart.y, segmentEnd.y);
        const maxY = Math.max(segmentStart.y, segmentEnd.y);
        if (point.x < minX || point.x > maxX) {
            return false;
        }
        if (point.y < minY || point.y > maxY) {
            return false;
        }
        return true;
    }
}
