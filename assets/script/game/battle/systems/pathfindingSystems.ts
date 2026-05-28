import { _decorator, UITransform, Vec3 } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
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

@ccclass('PathfindingSystems')
export class PathfindingSystems extends BaseWindow {
    /** 单格像素尺寸 */
    private readonly _cellSize: number = 32;
    /** 直线移动代价 */
    private readonly _straightCost: number = 10;
    /** 对角移动代价 */
    private readonly _diagonalCost: number = 14;

    /** 地图宽高 */
    private _mapSize: { width: number, height: number } = { width: 0, height: 0 };
    /** 地图最小 X（中心原点） */
    private _minX: number = 0;
    /** 地图最小 Y（中心原点） */
    private _minY: number = 0;
    /** 网格列数 */
    private _cols: number = 0;
    /** 网格行数 */
    private _rows: number = 0;
    /** 网格总数 */
    private _cellCount: number = 0;

    /** 静态可行走标记：1=可走，0=阻塞 */
    private _staticWalkable: Uint8Array = new Uint8Array(0);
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

    constructor() {
        super();
        this.views['map'] = null;
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }

    public addListener() {
        this.initMapGrid();
    }

    /** 初始化地图网格 */
    public initMapGrid() {
        const mapNode = this.views['map'];
        if (!mapNode) {
            throw new Error('[PathfindingSystems] 未找到 map 节点，无法初始化寻路网格');
        }

        const uiTransform = mapNode.getComponent(UITransform);
        if (!uiTransform) {
            throw new Error('[PathfindingSystems] map 节点缺少 UITransform，无法初始化寻路网格');
        }

        this._mapSize = {
            width: uiTransform.width,
            height: uiTransform.height
        };

        this._minX = -this._mapSize.width * 0.5;
        this._minY = -this._mapSize.height * 0.5;
        this._cols = Math.ceil(this._mapSize.width / this._cellSize);
        this._rows = Math.ceil(this._mapSize.height / this._cellSize);
        this._cellCount = this._cols * this._rows;

        this._staticWalkable = new Uint8Array(this._cellCount);
        this._staticWalkable.fill(1);
        this._dynamicBlockCount = new Uint16Array(this._cellCount);

        this._visitedSearchId = new Uint32Array(this._cellCount);
        this._gCost = new Int32Array(this._cellCount);
        this._parentIndex = new Int32Array(this._cellCount);
        this._state = new Uint8Array(this._cellCount);
        this._heapPos = new Int32Array(this._cellCount);
        this._heapPos.fill(-1);
    }

    /** 获取网格尺寸信息 */
    public getGridInfo(): { cellSize: number, cols: number, rows: number, mapWidth: number, mapHeight: number } {
        return {
            cellSize: this._cellSize,
            cols: this._cols,
            rows: this._rows,
            mapWidth: this._mapSize.width,
            mapHeight: this._mapSize.height
        };
    }

    /** 世界坐标转网格坐标 */
    public worldToGrid(worldPos: Vec3): GridCoord {
        const gx = Math.floor((worldPos.x - this._minX) / this._cellSize);
        const gy = Math.floor((worldPos.y - this._minY) / this._cellSize);
        return { x: gx, y: gy };
    }

    /** 网格坐标转世界坐标（格子中心） */
    public gridToWorld(gridX: number, gridY: number): Vec3 {
        const worldX = this._minX + (gridX + 0.5) * this._cellSize;
        const worldY = this._minY + (gridY + 0.5) * this._cellSize;
        return new Vec3(worldX, worldY, 0);
    }

    /** 设置静态阻塞 */
    public setStaticBlocked(gridX: number, gridY: number, blocked: boolean): void {
        const idx = this._toIndex(gridX, gridY);
        this._staticWalkable[idx] = blocked ? 0 : 1;
    }

    /** 添加动态阻塞（世界坐标） */
    public addDynamicBlockByWorld(worldPos: Vec3, sourceId: string): void {
        const grid = this.worldToGrid(worldPos);
        this.addDynamicBlockByGrid(grid.x, grid.y, sourceId);
    }

    /** 添加动态阻塞（网格坐标） */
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
    }

    /** 移动动态阻塞来源（世界坐标） */
    public moveDynamicBlockByWorld(fromWorldPos: Vec3, toWorldPos: Vec3, sourceId: string): void {
        const fromGrid = this.worldToGrid(fromWorldPos);
        const toGrid = this.worldToGrid(toWorldPos);
        this.moveDynamicBlockByGrid(fromGrid.x, fromGrid.y, toGrid.x, toGrid.y, sourceId);
    }

    /** 移动动态阻塞来源（网格坐标） */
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
            return;
        }
        if (oldIndex !== fromIndex) {
            this._decreaseDynamicBlockCount(oldIndex);
            this._dynamicBlockCount[toIndex] = this._dynamicBlockCount[toIndex] + 1;
            this._dynamicSourceMap.set(sourceId, toIndex);
            return;
        }
        if (oldIndex === toIndex) {
            return;
        }
        this._decreaseDynamicBlockCount(oldIndex);
        this._dynamicBlockCount[toIndex] = this._dynamicBlockCount[toIndex] + 1;
        this._dynamicSourceMap.set(sourceId, toIndex);
    }

    /** 移除动态阻塞（来源 ID） */
    public removeDynamicBlockBySource(sourceId: string): void {
        const idx = this._dynamicSourceMap.get(sourceId);
        if (idx === undefined) {
            return;
        }
        this._decreaseDynamicBlockCount(idx);
        this._dynamicSourceMap.delete(sourceId);
    }

    /** 判断网格是否可走 */
    public isWalkableGrid(gridX: number, gridY: number): boolean {
        if (!this._isInsideGrid(gridX, gridY)) {
            return false;
        }
        const idx = this._toIndexUnchecked(gridX, gridY);
        if (this._staticWalkable[idx] === 0) {
            return false;
        }
        if (this._dynamicBlockCount[idx] > 0) {
            return false;
        }
        return true;
    }

    /** 判断世界坐标是否可走 */
    public isWalkableWorld(worldPos: Vec3): boolean {
        const grid = this.worldToGrid(worldPos);
        return this.isWalkableGrid(grid.x, grid.y);
    }

    /** 玩家/怪物查询：世界坐标寻路 */
    public queryPathByWorld(startWorldPos: Vec3, endWorldPos: Vec3): WorldPathResult {
        const startGrid = this.worldToGrid(startWorldPos);
        const endGrid = this.worldToGrid(endWorldPos);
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

    /** 玩家/怪物查询：直接返回世界坐标路径 */
    public findPathByWorld(startWorldPos: Vec3, endWorldPos: Vec3): Vec3[] {
        const result = this.queryPathByWorld(startWorldPos, endWorldPos);
        return result.worldPath;
    }

    /** 玩家/怪物查询：网格坐标寻路 */
    public findPathByGrid(startGridX: number, startGridY: number, endGridX: number, endGridY: number): GridCoord[] {
        return this._findGridPath(startGridX, startGridY, endGridX, endGridY);
    }

    /** 执行 A*，返回网格路径 */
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

    /** 扩展邻居节点（8 向） */
    private _expandNeighbors(currentIndex: number, endGridX: number, endGridY: number): void {
        const currentX = currentIndex % this._cols;
        const currentY = Math.floor(currentIndex / this._cols);

        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                if (dx === 0 && dy === 0) {
                    continue;
                }
                const nextX = currentX + dx;
                const nextY = currentY + dy;
                if (!this._isInsideGrid(nextX, nextY)) {
                    continue;
                }
                if (!this.isWalkableGrid(nextX, nextY)) {
                    continue;
                }

                const isDiagonal = dx !== 0 && dy !== 0;
                if (isDiagonal) {
                    const sideA = this.isWalkableGrid(currentX + dx, currentY);
                    const sideB = this.isWalkableGrid(currentX, currentY + dy);
                    if (!sideA || !sideB) {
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

    /** 构建最终路径 */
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

    /** 将节点压入 OpenList */
    private _pushOpen(index: number, endGridX: number, endGridY: number): void {
        const heapIndex = this._openHeap.length;
        this._openHeap.push(index);
        this._heapPos[index] = heapIndex;
        this._heapifyUp(heapIndex, endGridX, endGridY);
    }

    /** 弹出 OpenList 顶点 */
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

    /** 向上调整堆 */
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

    /** 向下调整堆 */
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

    /** 比较两个节点优先级 */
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

    /** Octile 启发函数（8 向） */
    private _heuristic(nodeIndex: number, endGridX: number, endGridY: number): number {
        const x = nodeIndex % this._cols;
        const y = Math.floor(nodeIndex / this._cols);
        const dx = Math.abs(x - endGridX);
        const dy = Math.abs(y - endGridY);
        const min = dx < dy ? dx : dy;
        return this._straightCost * (dx + dy) + (this._diagonalCost - this._straightCost * 2) * min;
    }

    /** 交换堆元素 */
    private _swapHeap(indexA: number, indexB: number): void {
        const nodeA = this._openHeap[indexA];
        const nodeB = this._openHeap[indexB];
        this._openHeap[indexA] = nodeB;
        this._openHeap[indexB] = nodeA;
        this._heapPos[nodeA] = indexB;
        this._heapPos[nodeB] = indexA;
    }

    /** 判断是否在网格范围内 */
    private _isInsideGrid(gridX: number, gridY: number): boolean {
        if (gridX < 0 || gridX >= this._cols) {
            return false;
        }
        if (gridY < 0 || gridY >= this._rows) {
            return false;
        }
        return true;
    }

    /** 坐标转索引（含范围检查） */
    private _toIndex(gridX: number, gridY: number): number {
        if (!this._isInsideGrid(gridX, gridY)) {
            throw new Error(`[PathfindingSystems] 网格坐标越界: (${gridX}, ${gridY})`);
        }
        return this._toIndexUnchecked(gridX, gridY);
    }

    /** 坐标转索引（无范围检查） */
    private _toIndexUnchecked(gridX: number, gridY: number): number {
        return gridY * this._cols + gridX;
    }

    /** 安全减少动态阻塞计数 */
    private _decreaseDynamicBlockCount(index: number): void {
        if (this._dynamicBlockCount[index] > 0) {
            this._dynamicBlockCount[index] = this._dynamicBlockCount[index] - 1;
        }
    }
}
