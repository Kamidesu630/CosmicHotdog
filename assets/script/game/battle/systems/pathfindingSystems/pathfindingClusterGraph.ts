import { PathfindingBlockMap } from './pathfindingBlockMap';
import { PathfindingGrid } from './pathfindingGrid';

/** 单个导航区块包含的网格边长 */
export const PATHFINDING_CLUSTER_CELL_SPAN: number = 16;

/** 固定区块导航图，先筛选 A* 需要搜索的地图走廊 */
export class PathfindingClusterGraph {
    /** 导航区块列数 */
    private _clusterCols: number = 0;
    /** 导航区块行数 */
    private _clusterRows: number = 0;
    /** 区块邻接表 */
    private _neighborMap: Map<number, Set<number>> = new Map<number, Set<number>>();
    /** 导航图是否需要重建 */
    private _isDirty: boolean = true;

    constructor(
        private readonly _grid: PathfindingGrid,
        private readonly _blockMap: PathfindingBlockMap,
    ) {
    }

    /** 初始化区块尺寸并标记为待构建 */
    public initialize() {
        this._clusterCols = Math.ceil(this._grid.cols / PATHFINDING_CLUSTER_CELL_SPAN);
        this._clusterRows = Math.ceil(this._grid.rows / PATHFINDING_CLUSTER_CELL_SPAN);
        this._neighborMap.clear();
        this._isDirty = true;
    }

    /** 静态建筑阻塞变化后使导航图失效 */
    public invalidate() {
        this._isDirty = true;
    }

    /** 查找起终点之间的区块级最短通路 */
    public findClusterPath(startGridX: number, startGridY: number, endGridX: number, endGridY: number): number[] {
        this._ensureBuilt();
        /** 起点区块索引 */
        const startClusterIndex = this._toClusterIndexByGrid(startGridX, startGridY);
        /** 终点区块索引 */
        const endClusterIndex = this._toClusterIndexByGrid(endGridX, endGridY);
        if (startClusterIndex === endClusterIndex) {
            return [startClusterIndex];
        }
        if (!this._neighborMap.has(startClusterIndex) || !this._neighborMap.has(endClusterIndex)) {
            return [];
        }

        /** 区块访问标记 */
        const visited = new Uint8Array(this._clusterCols * this._clusterRows);
        /** 区块父节点索引 */
        const parentIndexList = new Int32Array(this._clusterCols * this._clusterRows);
        parentIndexList.fill(-1);
        /** 区块宽度优先队列 */
        const queue: number[] = [startClusterIndex];
        visited[startClusterIndex] = 1;
        let queueIndex = 0;

        while (queueIndex < queue.length) {
            /** 当前区块索引 */
            const currentIndex = queue[queueIndex];
            queueIndex += 1;
            const neighborSet = this._neighborMap.get(currentIndex);
            if (neighborSet === undefined) {
                throw new Error(`[PathfindingClusterGraph] 区块邻接信息缺失: cluster=${currentIndex}`);
            }
            for (const neighborIndex of neighborSet) {
                if (visited[neighborIndex] === 1) {
                    continue;
                }
                visited[neighborIndex] = 1;
                parentIndexList[neighborIndex] = currentIndex;
                if (neighborIndex === endClusterIndex) {
                    return this._buildClusterPath(endClusterIndex, parentIndexList);
                }
                queue.push(neighborIndex);
            }
        }
        return [];
    }

    /** 将区块通路转换为带一圈冗余的 A* 搜索走廊 */
    public buildAllowedClusterMask(clusterPath: number[]): Uint8Array {
        /** 允许搜索的区块标记 */
        const allowedMask = new Uint8Array(this._clusterCols * this._clusterRows);
        for (let i = 0; i < clusterPath.length; i++) {
            /** 当前通路区块索引 */
            const clusterIndex = clusterPath[i];
            /** 当前通路区块列 */
            const clusterX = clusterIndex % this._clusterCols;
            /** 当前通路区块行 */
            const clusterY = Math.floor(clusterIndex / this._clusterCols);
            for (let offsetY = -1; offsetY <= 1; offsetY++) {
                for (let offsetX = -1; offsetX <= 1; offsetX++) {
                    const nearX = clusterX + offsetX;
                    const nearY = clusterY + offsetY;
                    if (nearX < 0 || nearX >= this._clusterCols || nearY < 0 || nearY >= this._clusterRows) {
                        continue;
                    }
                    allowedMask[nearY * this._clusterCols + nearX] = 1;
                }
            }
        }
        return allowedMask;
    }

    /** 判断网格是否落在允许搜索的区块走廊内 */
    public isGridAllowed(gridX: number, gridY: number, allowedMask: Uint8Array): boolean {
        return allowedMask[this._toClusterIndexByGrid(gridX, gridY)] === 1;
    }

    /** 确保导航图已按当前静态阻塞构建 */
    private _ensureBuilt() {
        if (!this._isDirty) {
            return;
        }
        this._neighborMap.clear();
        const validGridList = this._grid.allValidGridList;
        for (let i = 0; i < validGridList.length; i++) {
            /** 当前网格 */
            const grid = validGridList[i];
            if (!this._blockMap.isWalkableGrid(grid.x, grid.y)) {
                continue;
            }
            const currentClusterIndex = this._toClusterIndexByGrid(grid.x, grid.y);
            this._ensureNeighborSet(currentClusterIndex);
            for (let offsetY = -1; offsetY <= 1; offsetY++) {
                for (let offsetX = -1; offsetX <= 1; offsetX++) {
                    if (offsetX === 0 && offsetY === 0) {
                        continue;
                    }
                    const nextX = grid.x + offsetX;
                    const nextY = grid.y + offsetY;
                    if (!this._grid.hasGridCell(nextX, nextY)) {
                        continue;
                    }
                    if (!this._blockMap.isWalkableGrid(nextX, nextY)) {
                        continue;
                    }
                    const nextClusterIndex = this._toClusterIndexByGrid(nextX, nextY);
                    if (nextClusterIndex === currentClusterIndex) {
                        continue;
                    }
                    this._ensureNeighborSet(currentClusterIndex).add(nextClusterIndex);
                    this._ensureNeighborSet(nextClusterIndex).add(currentClusterIndex);
                }
            }
        }
        this._isDirty = false;
    }

    /** 获取指定区块的邻接集合，不存在时立即创建 */
    private _ensureNeighborSet(clusterIndex: number): Set<number> {
        let neighborSet = this._neighborMap.get(clusterIndex);
        if (neighborSet === undefined) {
            neighborSet = new Set<number>();
            this._neighborMap.set(clusterIndex, neighborSet);
        }
        return neighborSet;
    }

    /** 将网格坐标转换为区块索引 */
    private _toClusterIndexByGrid(gridX: number, gridY: number): number {
        const clusterX = Math.floor(gridX / PATHFINDING_CLUSTER_CELL_SPAN);
        const clusterY = Math.floor(gridY / PATHFINDING_CLUSTER_CELL_SPAN);
        return clusterY * this._clusterCols + clusterX;
    }

    /** 按父节点表回溯出正向区块通路 */
    private _buildClusterPath(endClusterIndex: number, parentIndexList: Int32Array): number[] {
        /** 反向区块通路 */
        const reversedPath: number[] = [];
        let currentIndex = endClusterIndex;
        while (currentIndex >= 0) {
            reversedPath.push(currentIndex);
            currentIndex = parentIndexList[currentIndex];
        }
        reversedPath.reverse();
        return reversedPath;
    }
}
