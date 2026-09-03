import { Vec3 } from 'cc';
import { PathfindingBlockMap } from './pathfindingBlockMap';
import { PathfindingClusterGraph } from './pathfindingClusterGraph';
import { PathfindingGrid } from './pathfindingGrid';
import { GridCoord, WorldPathResult } from './pathfindingTypes';

/** 可续跑 A* 搜索运行时数据 */
interface PathfindingSearchRuntime {
    /** 起点稀疏索引 */
    startIndex: number;
    /** 终点稀疏索引 */
    endIndex: number;
    /** 终点网格列 */
    endGridX: number;
    /** 终点网格行 */
    endGridY: number;
    /** 单位碰撞半径 */
    radius: number;
    /** 当前搜索允许经过的区块掩码，空表示整图 */
    allowedClusterMask: Uint8Array | null;
    /** 是否已从区块走廊切换到整图回退 */
    isFallbackSearch: boolean;
    /** 是否以攻击范围内任意可达格作为终点 */
    isAttackRangeSearch: boolean;
    /** 攻击目标世界坐标 X */
    targetWorldX: number;
    /** 攻击目标世界坐标 Y */
    targetWorldY: number;
    /** 攻击范围平方 */
    attackRangeSq: number;
}

/** A* 搜索层，负责路径计算 */
export class PathfindingAStar {
    /** 直线移动代价 */
    private readonly _straightCost: number = 10;
    /** 对角移动代价 */
    private readonly _diagonalCost: number = 14;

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
    /** 区块级导航图 */
    private _clusterGraph: PathfindingClusterGraph;
    /** 当前进行中的可续跑搜索 */
    private _activeSearchRuntime: PathfindingSearchRuntime = null;

    constructor(
        private readonly _grid: PathfindingGrid,
        private readonly _blockMap: PathfindingBlockMap
    ) {
        this._clusterGraph = new PathfindingClusterGraph(this._grid, this._blockMap);
    }

    /** 按当前网格尺寸初始化搜索缓存 */
    public initialize() {
        this._visitedSearchId = new Uint32Array(this._grid.validCellCount);
        this._gCost = new Int32Array(this._grid.validCellCount);
        this._parentIndex = new Int32Array(this._grid.validCellCount);
        this._state = new Uint8Array(this._grid.validCellCount);
        this._heapPos = new Int32Array(this._grid.validCellCount);
        this._heapPos.fill(-1);
        this._openHeap.length = 0;
        this._searchId = 0;
        this._activeSearchRuntime = null;
        this._clusterGraph.initialize();
    }

    /** 静态阻塞变化后使区块导航图失效 */
    public invalidateClusterGraph() {
        this._clusterGraph.invalidate();
    }

    /** 世界坐标寻路查询 */
    public queryPathByWorld(startWorldPos: Vec3, endWorldPos: Vec3): WorldPathResult {
        return this.queryPathByWorldWithRadius(startWorldPos, endWorldPos, 0);
    }

    /** 带体积的世界坐标寻路查询 */
    public queryPathByWorldWithRadius(startWorldPos: Vec3, endWorldPos: Vec3, radius: number): WorldPathResult {
        if (this._activeSearchRuntime !== null) {
            throw new Error('[PathfindingAStar] 可续跑搜索进行中，不能执行同步寻路');
        }
        const startGrid = this._grid.getNearestWalkableGridByWorld(
            startWorldPos,
            (gridX: number, gridY: number) => this._blockMap.isWalkableGridWithRadius(gridX, gridY, radius)
        );
        const endGrid = this._grid.getNearestWalkableGridByWorld(
            endWorldPos,
            (gridX: number, gridY: number) => this._blockMap.isWalkableGridWithRadius(gridX, gridY, radius)
        );
        if (startGrid === null || endGrid === null) {
            return {
                success: false,
                reason: '起点或终点附近不存在可达网格',
                worldPath: [],
                gridPath: []
            };
        }

        const gridPath = this.findPathByGridWithRadius(startGrid.x, startGrid.y, endGrid.x, endGrid.y, radius);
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
            worldPath[i] = this._grid.gridToWorld(gridPath[i].x, gridPath[i].y);
        }
        return {
            success: true,
            reason: '',
            worldPath: worldPath,
            gridPath: gridPath
        };
    }

    /** 是否存在进行中的可续跑搜索 */
    public get isPathSearchActive(): boolean {
        return this._activeSearchRuntime !== null;
    }

    /** 初始化一次可续跑的带体积世界坐标寻路 */
    public beginPathSearchByWorldWithRadius(startWorldPos: Vec3, endWorldPos: Vec3, radius: number): WorldPathResult | null {
        if (this._activeSearchRuntime !== null) {
            throw new Error('[PathfindingAStar] 同一时刻只能进行一次可续跑搜索');
        }

        const startGrid = this._grid.getNearestWalkableGridByWorld(
            startWorldPos,
            (gridX: number, gridY: number) => this._blockMap.isWalkableGridWithRadius(gridX, gridY, radius)
        );
        const endGrid = this._grid.getNearestWalkableGridByWorld(
            endWorldPos,
            (gridX: number, gridY: number) => this._blockMap.isWalkableGridWithRadius(gridX, gridY, radius)
        );
        if (startGrid === null || endGrid === null) {
            return this.buildFailedResult('起点或终点附近不存在可达网格');
        }

        const startIndex = this._grid.toIndex(startGrid.x, startGrid.y);
        const endIndex = this._grid.toIndex(endGrid.x, endGrid.y);
        if (startIndex === endIndex) {
            return this.buildWorldPathResult([{ x: startGrid.x, y: startGrid.y }]);
        }

        const clusterPath = this._clusterGraph.findClusterPath(startGrid.x, startGrid.y, endGrid.x, endGrid.y);
        if (clusterPath.length === 0) {
            return this.buildFailedResult('未找到可达路径');
        }
        const allowedClusterMask = this._clusterGraph.buildAllowedClusterMask(clusterPath);
        this._activeSearchRuntime = {
            startIndex: startIndex,
            endIndex: endIndex,
            endGridX: endGrid.x,
            endGridY: endGrid.y,
            radius: radius,
            allowedClusterMask: allowedClusterMask,
            isFallbackSearch: false,
            isAttackRangeSearch: false,
            targetWorldX: endWorldPos.x,
            targetWorldY: endWorldPos.y,
            attackRangeSq: 0,
        };
        this.initializeActiveSearch();
        return null;
    }

    /** 初始化一次以攻击范围内任意可达格为终点的可续跑 A* */
    public beginPathSearchToAttackRangeByWorld(startWorldPos: Vec3, targetWorldPos: Vec3, attackRange: number, radius: number): WorldPathResult | null {
        if (this._activeSearchRuntime !== null) {
            throw new Error('[PathfindingAStar] 同一时刻只能进行一次可续跑搜索');
        }
        if (attackRange <= 0) {
            throw new Error(`[PathfindingAStar] 攻击范围必须大于0: attackRange=${attackRange}`);
        }

        const startGrid = this._grid.getNearestWalkableGridByWorld(
            startWorldPos,
            (gridX: number, gridY: number) => this._blockMap.isWalkableGridWithRadius(gridX, gridY, radius)
        );
        if (startGrid === null) {
            return this.buildFailedResult('起点附近不存在可达网格');
        }

        const startIndex = this._grid.toIndex(startGrid.x, startGrid.y);
        const targetGrid = this._grid.worldToGrid(targetWorldPos);
        const attackRangeSq = attackRange * attackRange;
        this._activeSearchRuntime = {
            startIndex: startIndex,
            endIndex: -1,
            endGridX: targetGrid.x,
            endGridY: targetGrid.y,
            radius: radius,
            allowedClusterMask: null,
            isFallbackSearch: true,
            isAttackRangeSearch: true,
            targetWorldX: targetWorldPos.x,
            targetWorldY: targetWorldPos.y,
            attackRangeSq: attackRangeSq,
        };
        if (this.isGridInsideAttackRange(startIndex, this._activeSearchRuntime)) {
            const result = this.buildWorldPathResult([{ x: startGrid.x, y: startGrid.y }]);
            this._activeSearchRuntime = null;
            return result;
        }

        this.initializeActiveSearch();
        return null;
    }

    /** 推进当前搜索，本次最多扩展指定数量的节点 */
    public stepActivePathSearch(maxExpandCount: number): WorldPathResult | null {
        const runtime = this._activeSearchRuntime;
        if (runtime === null) {
            throw new Error('[PathfindingAStar] 当前不存在可续跑搜索');
        }
        if (maxExpandCount <= 0) {
            throw new Error(`[PathfindingAStar] 节点扩展预算必须大于0: ${maxExpandCount}`);
        }

        let expandedCount = 0;
        while (expandedCount < maxExpandCount) {
            if (this._openHeap.length === 0) {
                if (!runtime.isFallbackSearch) {
                    runtime.allowedClusterMask = null;
                    runtime.isFallbackSearch = true;
                    this.initializeActiveSearch();
                    continue;
                }
                this._activeSearchRuntime = null;
                return this.buildFailedResult('未找到可达路径');
            }

            const currentIndex = this.popOpen(runtime.endGridX, runtime.endGridY);
            this._state[currentIndex] = 2;
            expandedCount += 1;
            if (this.isSearchArrived(currentIndex, runtime)) {
                const gridPath = this.buildPath(currentIndex);
                this._activeSearchRuntime = null;
                return this.buildWorldPathResult(gridPath);
            }
            this.expandNeighbors(currentIndex, runtime.endGridX, runtime.endGridY, runtime.radius, runtime.allowedClusterMask);
        }
        return null;
    }

    /** 取消当前可续跑搜索 */
    public cancelActivePathSearch() {
        this._activeSearchRuntime = null;
        this._openHeap.length = 0;
    }

    /** 直接返回世界坐标路径 */
    public findPathByWorld(startWorldPos: Vec3, endWorldPos: Vec3): Vec3[] {
        return this.queryPathByWorld(startWorldPos, endWorldPos).worldPath;
    }

    /** 直接返回带体积的世界坐标路径 */
    public findPathByWorldWithRadius(startWorldPos: Vec3, endWorldPos: Vec3, radius: number): Vec3[] {
        return this.queryPathByWorldWithRadius(startWorldPos, endWorldPos, radius).worldPath;
    }

    /** 网格坐标寻路 */
    public findPathByGrid(startGridX: number, startGridY: number, endGridX: number, endGridY: number): GridCoord[] {
        return this.findGridPath(startGridX, startGridY, endGridX, endGridY, 0);
    }

    /** 带体积的网格坐标寻路 */
    public findPathByGridWithRadius(startGridX: number, startGridY: number, endGridX: number, endGridY: number, radius: number): GridCoord[] {
        return this.findGridPath(startGridX, startGridY, endGridX, endGridY, radius);
    }

    /** 执行 A* 并返回网格路径 */
    private findGridPath(startGridX: number, startGridY: number, endGridX: number, endGridY: number, radius: number): GridCoord[] {
        if (!this._grid.isInsideGrid(startGridX, startGridY)) {
            return [];
        }
        if (!this._grid.isInsideGrid(endGridX, endGridY)) {
            return [];
        }
        if (!this._blockMap.isWalkableGridWithRadius(startGridX, startGridY, radius)) {
            return [];
        }
        if (!this._blockMap.isWalkableGridWithRadius(endGridX, endGridY, radius)) {
            return [];
        }

        const startIndex = this._grid.toIndex(startGridX, startGridY);
        const endIndex = this._grid.toIndex(endGridX, endGridY);
        if (startIndex === endIndex) {
            return [{ x: startGridX, y: startGridY }];
        }

        /** 起终点之间的区块通路 */
        const clusterPath = this._clusterGraph.findClusterPath(startGridX, startGridY, endGridX, endGridY);
        if (clusterPath.length === 0) {
            return [];
        }
        /** 限制 A* 搜索范围的区块走廊 */
        const allowedClusterMask = this._clusterGraph.buildAllowedClusterMask(clusterPath);
        const corridorPath = this._findGridPathInAllowedClusters(startIndex, endIndex, endGridX, endGridY, radius, allowedClusterMask);
        if (corridorPath.length > 0) {
            return corridorPath;
        }

        return this._findGridPathInAllowedClusters(startIndex, endIndex, endGridX, endGridY, radius, null);
    }

    /** 初始化当前续跑搜索的数组状态与 OpenList */
    private initializeActiveSearch() {
        const runtime = this._activeSearchRuntime;
        this._searchId = this._searchId + 1;
        if (this._searchId === 0) {
            this._searchId = 1;
            this._visitedSearchId.fill(0);
        }
        this._openHeap.length = 0;
        this._visitedSearchId[runtime.startIndex] = this._searchId;
        this._gCost[runtime.startIndex] = 0;
        this._parentIndex[runtime.startIndex] = -1;
        this._state[runtime.startIndex] = 1;
        this.pushOpen(runtime.startIndex, runtime.endGridX, runtime.endGridY);
    }

    /** 将网格路径转换为标准寻路结果 */
    private buildWorldPathResult(gridPath: GridCoord[]): WorldPathResult {
        const worldPath: Vec3[] = new Array<Vec3>(gridPath.length);
        for (let i = 0; i < gridPath.length; i++) {
            worldPath[i] = this._grid.gridToWorld(gridPath[i].x, gridPath[i].y);
        }
        return { success: true, reason: '', worldPath: worldPath, gridPath: gridPath };
    }

    /** 构建寻路失败结果 */
    private buildFailedResult(reason: string): WorldPathResult {
        return { success: false, reason: reason, worldPath: [], gridPath: [] };
    }

    /** 判断当前扩展节点是否已进入攻击范围或抵达固定终点 */
    private isSearchArrived(currentIndex: number, runtime: PathfindingSearchRuntime): boolean {
        if (!runtime.isAttackRangeSearch) {
            return currentIndex === runtime.endIndex;
        }
        return this.isGridInsideAttackRange(currentIndex, runtime);
    }

    /** 判断网格中心是否进入攻击目标范围 */
    private isGridInsideAttackRange(gridIndex: number, runtime: PathfindingSearchRuntime): boolean {
        const grid = this._grid.getGridCoordBySparseIndex(gridIndex);
        const worldX = -this._grid.halfGridWidth + (grid.x + 0.5) * this._grid.cellWidth;
        const worldY = -this._grid.halfGridHeight + (grid.y + 0.5) * this._grid.cellHeight;
        const offsetX = worldX - runtime.targetWorldX;
        const offsetY = worldY - runtime.targetWorldY;
        return offsetX * offsetX + offsetY * offsetY <= runtime.attackRangeSq;
    }

    /** 在指定区块走廊内执行 A*，走廊为空时搜索整张地图 */
    private _findGridPathInAllowedClusters(
        startIndex: number,
        endIndex: number,
        endGridX: number,
        endGridY: number,
        radius: number,
        allowedClusterMask: Uint8Array | null,
    ): GridCoord[] {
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
        this.pushOpen(startIndex, endGridX, endGridY);

        while (this._openHeap.length > 0) {
            const currentIndex = this.popOpen(endGridX, endGridY);
            this._state[currentIndex] = 2;
            if (currentIndex === endIndex) {
                return this.buildPath(endIndex);
            }
            this.expandNeighbors(currentIndex, endGridX, endGridY, radius, allowedClusterMask);
        }
        return [];
    }

    /** 扩展邻居节点 */
    private expandNeighbors(
        currentIndex: number,
        endGridX: number,
        endGridY: number,
        radius: number,
        allowedClusterMask: Uint8Array | null,
    ) {
        const currentGrid = this._grid.getGridCoordBySparseIndex(currentIndex);
        const currentX = currentGrid.x;
        const currentY = currentGrid.y;

        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                if (dx === 0) {
                    if (dy === 0) {
                        continue;
                    }
                }

                const nextX = currentX + dx;
                const nextY = currentY + dy;
                if (!this._grid.isInsideGrid(nextX, nextY)) {
                    continue;
                }
                if (allowedClusterMask !== null && !this._clusterGraph.isGridAllowed(nextX, nextY, allowedClusterMask)) {
                    continue;
                }
                if (!this._blockMap.isWalkableGridWithRadius(nextX, nextY, radius)) {
                    continue;
                }

                const isDiagonal = dx !== 0 ? dy !== 0 : false;
                if (isDiagonal) {
                    const sideA = this._blockMap.isWalkableGridWithRadius(currentX + dx, currentY, radius);
                    if (!sideA) {
                        continue;
                    }
                    const sideB = this._blockMap.isWalkableGridWithRadius(currentX, currentY + dy, radius);
                    if (!sideB) {
                        continue;
                    }
                }

                const nextIndex = this._grid.toIndex(nextX, nextY);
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
                    this.heapifyUp(this._heapPos[nextIndex], endGridX, endGridY);
                } else {
                    this._state[nextIndex] = 1;
                    this.pushOpen(nextIndex, endGridX, endGridY);
                }
            }
        }
    }

    /** 从终点回溯正向路径 */
    private buildPath(endIndex: number): GridCoord[] {
        const reversed: GridCoord[] = [];
        let currentIndex = endIndex;
        while (currentIndex >= 0) {
            const grid = this._grid.getGridCoordBySparseIndex(currentIndex);
            reversed.push({ x: grid.x, y: grid.y });
            currentIndex = this._parentIndex[currentIndex];
        }

        const path: GridCoord[] = new Array<GridCoord>(reversed.length);
        const maxIndex = reversed.length - 1;
        for (let i = 0; i < reversed.length; i++) {
            path[i] = reversed[maxIndex - i];
        }
        return path;
    }

    /** 压入 OpenList */
    private pushOpen(index: number, endGridX: number, endGridY: number) {
        const heapIndex = this._openHeap.length;
        this._openHeap.push(index);
        this._heapPos[index] = heapIndex;
        this.heapifyUp(heapIndex, endGridX, endGridY);
    }

    /** 弹出堆顶 */
    private popOpen(endGridX: number, endGridY: number): number {
        const top = this._openHeap[0];
        const last = this._openHeap.pop();
        this._heapPos[top] = -1;
        if (this._openHeap.length > 0) {
            this._openHeap[0] = last;
            this._heapPos[last] = 0;
            this.heapifyDown(0, endGridX, endGridY);
        }
        return top;
    }

    /** 堆上浮 */
    private heapifyUp(heapIndex: number, endGridX: number, endGridY: number) {
        let index = heapIndex;
        while (index > 0) {
            const parent = (index - 1) >> 1;
            const currentNode = this._openHeap[index];
            const parentNode = this._openHeap[parent];
            if (!this.isBetter(currentNode, parentNode, endGridX, endGridY)) {
                break;
            }
            this.swapHeap(index, parent);
            index = parent;
        }
    }

    /** 堆下沉 */
    private heapifyDown(heapIndex: number, endGridX: number, endGridY: number) {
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
                if (this.isBetter(rightNode, leftNode, endGridX, endGridY)) {
                    best = right;
                }
            }
            const currentNode = this._openHeap[index];
            const bestNode = this._openHeap[best];
            if (this.isBetter(currentNode, bestNode, endGridX, endGridY)) {
                break;
            }
            this.swapHeap(index, best);
            index = best;
        }
    }

    /** 比较两个节点优先级 */
    private isBetter(nodeA: number, nodeB: number, endGridX: number, endGridY: number): boolean {
        const fA = this._gCost[nodeA] + this.heuristic(nodeA, endGridX, endGridY);
        const fB = this._gCost[nodeB] + this.heuristic(nodeB, endGridX, endGridY);
        if (fA < fB) {
            return true;
        }
        if (fA > fB) {
            return false;
        }
        return this._gCost[nodeA] > this._gCost[nodeB];
    }

    /** Octile 启发函数 */
    private heuristic(nodeIndex: number, endGridX: number, endGridY: number): number {
        const grid = this._grid.getGridCoordBySparseIndex(nodeIndex);
        const x = grid.x;
        const y = grid.y;
        const dx = Math.abs(x - endGridX);
        const dy = Math.abs(y - endGridY);
        const min = dx < dy ? dx : dy;
        return this._straightCost * (dx + dy) + (this._diagonalCost - this._straightCost * 2) * min;
    }

    /** 交换堆元素 */
    private swapHeap(indexA: number, indexB: number) {
        const nodeA = this._openHeap[indexA];
        const nodeB = this._openHeap[indexB];
        this._openHeap[indexA] = nodeB;
        this._openHeap[indexB] = nodeA;
        this._heapPos[nodeA] = indexB;
        this._heapPos[nodeB] = indexA;
    }
}
