import { Vec2, Vec3 } from 'cc';
import { PathfindingGrid } from './pathfindingGrid';
import { GridCoord } from './pathfindingTypes';

/** 阻塞数据层，负责静态/动态占位管理 */
export class PathfindingBlockMap {
    /** 基础静态可行走标记：1=可走，0=阻塞 */
    private _staticWalkable: Uint8Array = new Uint8Array(0);
    /** 运行时静态阻塞计数：0=无阻塞 */
    private _staticBlockCount: Uint16Array = new Uint16Array(0);
    /** 动态阻塞计数：0=无阻塞 */
    private _dynamicBlockCount: Uint16Array = new Uint16Array(0);

    /** 动态阻塞来源映射：sourceId -> cellIndex */
    private _dynamicSourceMap: Map<string, number> = new Map<string, number>();
    /** 运行时静态阻塞来源映射：sourceId -> 占用格子索引列表 */
    private _staticSourceMap: Map<string, number[]> = new Map<string, number[]>();

    /** 网格中心世界坐标缓存，避免 A* 扩展时重复创建对象 */
    private _gridCenterWorldPosition: Vec3 = new Vec3();
    /** 直线视线采样世界坐标缓存 */
    private _lineSampleWorldPosition: Vec3 = new Vec3();

    constructor(private readonly _grid: PathfindingGrid) {
    }

    /** 按当前网格尺寸初始化阻塞数据 */
    public initialize() {
        /** 全部网格的稠密索引列表 */
        const validCellIndexList = new Array<number>(this._grid.cellCount);
        for (let index = 0; index < validCellIndexList.length; index++) {
            validCellIndexList[index] = index;
        }
        this._grid.rebuildValidCellIndexMap(validCellIndexList);

        this._staticWalkable = new Uint8Array(this._grid.validCellCount);
        this._staticWalkable.fill(1);
        this._staticBlockCount = new Uint16Array(this._grid.validCellCount);
        this._dynamicBlockCount = new Uint16Array(this._grid.validCellCount);
        this._staticSourceMap.clear();
        this._dynamicSourceMap.clear();
    }

    /** 设置静态阻塞 */
    public setStaticBlocked(gridX: number, gridY: number, blocked: boolean): void {
        const idx = this._grid.toIndex(gridX, gridY);
        this._staticWalkable[idx] = blocked ? 0 : 1;
    }

    /** 批量设置全部基础静态可走状态 */
    public fillStaticBlocked(blocked: boolean): void {
        this._staticWalkable.fill(blocked ? 0 : 1);
    }

    /** 按世界坐标多边形添加运行时静态阻塞 */
    public addStaticBlockByWorldPolygon(worldPoints: Vec2[], sourceId: string, normalizeFootprint: boolean = true): void {
        /** 该多边形覆盖到的格子索引列表 */
        const coveredCellIndexList = this.collectPolygonCellIndexes(worldPoints, normalizeFootprint);
        /** 旧占地格子列表 */
        const oldCellIndexList = this._staticSourceMap.get(sourceId);
        if (oldCellIndexList !== undefined) {
            this.removeStaticBlockIndexList(oldCellIndexList);
        }
        this._staticSourceMap.set(sourceId, coveredCellIndexList);
        for (let i = 0; i < coveredCellIndexList.length; i++) {
            /** 当前格子索引 */
            const cellIndex = coveredCellIndexList[i];
            this._staticBlockCount[cellIndex] = this._staticBlockCount[cellIndex] + 1;
        }
    }

    /** 按来源 ID 移除运行时静态阻塞 */
    public removeStaticBlockBySource(sourceId: string): void {
        /** 当前来源占地格子列表 */
        const cellIndexList = this._staticSourceMap.get(sourceId);
        if (cellIndexList === undefined) {
            return;
        }
        this.removeStaticBlockIndexList(cellIndexList);
        this._staticSourceMap.delete(sourceId);
    }

    /** 按世界坐标多边形批量设置静态阻塞 */
    public setStaticBlockedByWorldPolygon(worldPoints: Vec2[], blocked: boolean, normalizeFootprint: boolean = true): void {
        /** 该多边形覆盖到的格子索引列表 */
        const coveredCellIndexList = this.collectPolygonCellIndexes(worldPoints, normalizeFootprint);
        for (let i = 0; i < coveredCellIndexList.length; i++) {
            /** 当前格子索引 */
            const cellIndex = coveredCellIndexList[i];
            this._staticWalkable[cellIndex] = blocked ? 0 : 1;
        }
    }

    /** 添加动态阻塞（世界坐标） */
    public addDynamicBlockByWorld(worldPos: Vec3, sourceId: string): void {
        const grid = this._grid.worldToGrid(worldPos);
        this.addDynamicBlockByGrid(grid.x, grid.y, sourceId);
    }

    /** 添加动态阻塞（网格坐标） */
    public addDynamicBlockByGrid(gridX: number, gridY: number, sourceId: string): void {
        const idx = this._grid.toIndex(gridX, gridY);
        const oldIndex = this._dynamicSourceMap.get(sourceId);
        if (oldIndex !== undefined) {
            if (oldIndex === idx) {
                return;
            }
            this.decreaseDynamicBlockCount(oldIndex);
        }
        this._dynamicSourceMap.set(sourceId, idx);
        this._dynamicBlockCount[idx] = this._dynamicBlockCount[idx] + 1;
    }

    /** 移动动态阻塞来源（世界坐标） */
    public moveDynamicBlockByWorld(fromWorldPos: Vec3, toWorldPos: Vec3, sourceId: string): void {
        const fromGrid = this._grid.worldToGrid(fromWorldPos);
        const toGrid = this._grid.worldToGrid(toWorldPos);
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
        const fromIndex = this._grid.toIndex(fromGridX, fromGridY);
        const toIndex = this._grid.toIndex(toGridX, toGridY);
        const oldIndex = this._dynamicSourceMap.get(sourceId);
        if (oldIndex === undefined) {
            this._dynamicBlockCount[toIndex] = this._dynamicBlockCount[toIndex] + 1;
            this._dynamicSourceMap.set(sourceId, toIndex);
            return;
        }
        if (oldIndex !== fromIndex) {
            this.decreaseDynamicBlockCount(oldIndex);
            this._dynamicBlockCount[toIndex] = this._dynamicBlockCount[toIndex] + 1;
            this._dynamicSourceMap.set(sourceId, toIndex);
            return;
        }
        if (oldIndex === toIndex) {
            return;
        }
        this.decreaseDynamicBlockCount(oldIndex);
        this._dynamicBlockCount[toIndex] = this._dynamicBlockCount[toIndex] + 1;
        this._dynamicSourceMap.set(sourceId, toIndex);
    }

    /** 移除动态阻塞（来源 ID） */
    public removeDynamicBlockBySource(sourceId: string): void {
        const idx = this._dynamicSourceMap.get(sourceId);
        if (idx === undefined) {
            return;
        }
        this.decreaseDynamicBlockCount(idx);
        this._dynamicSourceMap.delete(sourceId);
    }

    /** 判断网格是否可走 */
    public isWalkableGrid(gridX: number, gridY: number): boolean {
        if (!this._grid.hasGridCell(gridX, gridY)) {
            return false;
        }
        const idx = this._grid.toIndex(gridX, gridY);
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

    /** 判断带体积的世界坐标是否可走 */
    public isWalkableWorldWithRadius(worldPos: Vec3, radius: number): boolean {
        if (worldPos.x - radius < -this._grid.halfMapWidth) {
            return false;
        }
        if (worldPos.x + radius > this._grid.halfMapWidth) {
            return false;
        }
        if (worldPos.y - radius < -this._grid.halfMapHeight) {
            return false;
        }
        if (worldPos.y + radius > this._grid.halfMapHeight) {
            return false;
        }

        if (radius <= 0) {
            /** 当前世界坐标所在格 */
            const grid = this._grid.worldToGrid(worldPos);
            return this.isWalkableGrid(grid.x, grid.y);
        }

        /** 当前中心格子 */
        const centerGrid = this._grid.worldToGrid(worldPos);
        /** 搜索半径格数 */
        const searchRange = Math.ceil((radius + Math.max(this._grid.cellWidth, this._grid.cellHeight)) / Math.min(this._grid.cellWidth, this._grid.cellHeight));
        for (let gridY = centerGrid.y - searchRange; gridY <= centerGrid.y + searchRange; gridY++) {
            for (let gridX = centerGrid.x - searchRange; gridX <= centerGrid.x + searchRange; gridX++) {
                if (!this._grid.isInsideGrid(gridX, gridY)) {
                    return false;
                }
                if (this.isWalkableGrid(gridX, gridY)) {
                    continue;
                }
                if (this._grid.doesCircleOverlapCell(worldPos, radius, gridX, gridY)) {
                    return false;
                }
            }
        }
        return true;
    }

    /** 判断带体积的网格中心点是否可走 */
    public isWalkableGridWithRadius(gridX: number, gridY: number, radius: number): boolean {
        if (!this._grid.hasGridCell(gridX, gridY)) {
            return false;
        }
        this._gridCenterWorldPosition.set(
            -this._grid.halfGridWidth + (gridX + 0.5) * this._grid.cellWidth,
            -this._grid.halfGridHeight + (gridY + 0.5) * this._grid.cellHeight,
            0,
        );
        return this.isWalkableWorldWithRadius(this._gridCenterWorldPosition, radius);
    }

    /** 判断两点之间是否存在可直线通过的通道 */
    public hasLineOfSightByWorldWithRadius(startWorldPos: Vec3, endWorldPos: Vec3, radius: number): boolean {
        if (!this.isWalkableWorldWithRadius(startWorldPos, radius)) {
            return false;
        }
        if (!this.isWalkableWorldWithRadius(endWorldPos, radius)) {
            return false;
        }

        /** 线段位移 X */
        const deltaX = endWorldPos.x - startWorldPos.x;
        /** 线段位移 Y */
        const deltaY = endWorldPos.y - startWorldPos.y;
        /** 线段长度 */
        const distance = Math.sqrt(deltaX * deltaX + deltaY * deltaY);
        if (distance <= 0.0001) {
            return true;
        }

        /** 单次采样的最大步长 */
        const maxStepDistance = Math.min(this._grid.cellWidth, this._grid.cellHeight) * 0.5;
        /** 采样总次数 */
        const sampleCount = Math.max(1, Math.ceil(distance / maxStepDistance));
        for (let i = 1; i < sampleCount; i++) {
            /** 当前采样插值 */
            const t = i / sampleCount;
            this._lineSampleWorldPosition.set(
                startWorldPos.x + deltaX * t,
                startWorldPos.y + deltaY * t,
                startWorldPos.z + (endWorldPos.z - startWorldPos.z) * t
            );
            if (!this.isWalkableWorldWithRadius(this._lineSampleWorldPosition, radius)) {
                return false;
            }
        }
        return true;
    }

    /** 当前格是否存在静态阻塞 */
    public isStaticBlocked(gridX: number, gridY: number): boolean {
        if (!this._grid.hasGridCell(gridX, gridY)) {
            return true;
        }
        const idx = this._grid.toIndex(gridX, gridY);
        if (this._staticWalkable[idx] === 0) {
            return true;
        }
        return this._staticBlockCount[idx] > 0;
    }

    /** 当前格是否存在动态阻塞 */
    public isDynamicBlocked(gridX: number, gridY: number): boolean {
        if (!this._grid.hasGridCell(gridX, gridY)) {
            return false;
        }
        const idx = this._grid.toIndex(gridX, gridY);
        return this._dynamicBlockCount[idx] > 0;
    }

    /** 收集世界坐标多边形覆盖到的全部格子索引 */
    private collectPolygonCellIndexes(worldPoints: Vec2[], normalizeFootprint: boolean): number[] {
        /** 多边形世界坐标最小 X */
        let minWorldX = 2147483647;
        /** 多边形世界坐标最大 X */
        let maxWorldX = -2147483647;
        /** 多边形世界坐标最小 Y */
        let minWorldY = 2147483647;
        /** 多边形世界坐标最大 Y */
        let maxWorldY = -2147483647;
        for (let i = 0; i < worldPoints.length; i++) {
            /** 当前顶点 */
            const point = worldPoints[i];
            if (point.x < minWorldX) {
                minWorldX = point.x;
            }
            if (point.x > maxWorldX) {
                maxWorldX = point.x;
            }
            if (point.y < minWorldY) {
                minWorldY = point.y;
            }
            if (point.y > maxWorldY) {
                maxWorldY = point.y;
            }
        }

        /** 起始列 */
        const startX = Math.max(0, Math.floor((minWorldX + this._grid.halfGridWidth) / this._grid.cellWidth));
        /** 结束列 */
        const endX = Math.min(this._grid.cols - 1, Math.ceil((maxWorldX + this._grid.halfGridWidth) / this._grid.cellWidth) - 1);
        /** 起始行 */
        const startY = Math.max(0, Math.floor((minWorldY + this._grid.halfGridHeight) / this._grid.cellHeight));
        /** 结束行 */
        const endY = Math.min(this._grid.rows - 1, Math.ceil((maxWorldY + this._grid.halfGridHeight) / this._grid.cellHeight) - 1);

        /** 原始覆盖格子列表 */
        const rawGridList: GridCoord[] = [];
        for (let gridY = startY; gridY <= endY; gridY++) {
            for (let gridX = startX; gridX <= endX; gridX++) {
                if (!this._grid.hasGridCell(gridX, gridY)) {
                    continue;
                }
                if (!this._grid.doesPolygonOverlapCell(worldPoints, gridX, gridY)) {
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
        if (!normalizeFootprint) {
            return this.collectRawCellIndexes(rawGridList);
        }
        return this.normalizeFootprintCellIndexes(rawGridList);
    }

    /** 原样保留多边形采样到的格子列表，不做补齐与裁边 */
    private collectRawCellIndexes(rawGridList: GridCoord[]): number[] {
        /** 原样采样后的格子索引列表 */
        const rawCellIndexList: number[] = new Array<number>(rawGridList.length);
        for (let i = 0; i < rawGridList.length; i++) {
            /** 当前格子 */
            const grid = rawGridList[i];
            rawCellIndexList[i] = this._grid.toIndex(grid.x, grid.y);
        }
        return rawCellIndexList;
    }

    /** 规则化占地草图，裁掉毛刺并补齐为完整矩形 */
    private normalizeFootprintCellIndexes(rawGridList: GridCoord[]): number[] {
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
            this.increaseCountMap(columnCountMap, grid.x);
            this.increaseCountMap(rowCountMap, grid.y);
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
            const leftCount = this.getCountMapValue(columnCountMap, minX);
            if (this.shouldTrimFootprintEdge(leftCount, height)) {
                minX += 1;
                hasTrimmed = true;
                continue;
            }

            /** 右边界命中数 */
            const rightCount = this.getCountMapValue(columnCountMap, maxX);
            if (this.shouldTrimFootprintEdge(rightCount, height)) {
                maxX -= 1;
                hasTrimmed = true;
                continue;
            }

            /** 下边界命中数 */
            const bottomCount = this.getCountMapValue(rowCountMap, minY);
            if (this.shouldTrimFootprintEdge(bottomCount, width)) {
                minY += 1;
                hasTrimmed = true;
                continue;
            }

            /** 上边界命中数 */
            const topCount = this.getCountMapValue(rowCountMap, maxY);
            if (this.shouldTrimFootprintEdge(topCount, width)) {
                maxY -= 1;
                hasTrimmed = true;
            }
        }

        /** 规则化后的格子索引列表 */
        const normalizedCellIndexList: number[] = [];
        for (let gridY = minY; gridY <= maxY; gridY++) {
            for (let gridX = minX; gridX <= maxX; gridX++) {
                normalizedCellIndexList.push(this._grid.toIndex(gridX, gridY));
            }
        }
        return normalizedCellIndexList;
    }

    /** 计数映射自增 */
    private increaseCountMap(countMap: Map<number, number>, key: number): void {
        const oldValue = countMap.get(key);
        if (oldValue === undefined) {
            countMap.set(key, 1);
            return;
        }
        countMap.set(key, oldValue + 1);
    }

    /** 读取计数映射值 */
    private getCountMapValue(countMap: Map<number, number>, key: number): number {
        const value = countMap.get(key);
        if (value === undefined) {
            return 0;
        }
        return value;
    }

    /** 判断当前边界是否应视为毛刺并裁掉 */
    private shouldTrimFootprintEdge(edgeCount: number, oppositeSpan: number): boolean {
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

    /** 减少动态阻塞计数，避免重复移除时出现负值 */
    private decreaseDynamicBlockCount(index: number): void {
        if (this._dynamicBlockCount[index] > 0) {
            this._dynamicBlockCount[index] = this._dynamicBlockCount[index] - 1;
        }
    }

    /** 减少一组运行时静态阻塞计数 */
    private removeStaticBlockIndexList(cellIndexList: number[]): void {
        for (let i = 0; i < cellIndexList.length; i++) {
            /** 当前格子索引 */
            const cellIndex = cellIndexList[i];
            if (this._staticBlockCount[cellIndex] > 0) {
                this._staticBlockCount[cellIndex] = this._staticBlockCount[cellIndex] - 1;
            }
        }
    }

}
