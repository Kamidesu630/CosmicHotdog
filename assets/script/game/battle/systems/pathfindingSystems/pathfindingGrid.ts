import { Vec2, Vec3 } from 'cc';
import { GridCoord, GridRect, PathfindingGridInfo } from './pathfindingTypes';

/** 棱形网格定义与几何计算 */
export class PathfindingGrid {
    /** 棱形格横向对角线长度 */
    private readonly _cellWidth: number = 32;
    /** 棱形格纵向对角线长度 */
    private readonly _cellHeight: number = 32;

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
    /** 有效格总数 */
    private _validCellCount: number = 0;
    /** 稠密索引到稀疏索引映射，-1 表示该格已被剔除 */
    private _denseToSparseIndexMap: Int32Array = new Int32Array(0);
    /** 稀疏索引到网格坐标映射 */
    private _sparseIndexToGridList: GridCoord[] = [];

    /** 根据地图尺寸初始化棱形网格 */
    public initialize(mapWidth: number, mapHeight: number) {
        this._mapSize.width = mapWidth;
        this._mapSize.height = mapHeight;
        this._halfCellWidth = this._cellWidth * 0.5;
        this._halfCellHeight = this._cellHeight * 0.5;

        /** 地图半宽 */
        const halfMapWidth = mapWidth * 0.5;
        /** 地图半高 */
        const halfMapHeight = mapHeight * 0.5;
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
            const diamondCoord = this.worldToDiamondCoord(corner.x, corner.y);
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
        this._validCellCount = 0;
        this._denseToSparseIndexMap = new Int32Array(this._cellCount);
        this._denseToSparseIndexMap.fill(-1);
        this._sparseIndexToGridList = [];
    }

    /** 获取网格尺寸信息 */
    public getGridInfo(): PathfindingGridInfo {
        return {
            cellSize: this._cellWidth,
            cols: this._cols,
            rows: this._rows,
            mapWidth: this._mapSize.width,
            mapHeight: this._mapSize.height,
        };
    }

    /** 世界坐标转网格坐标 */
    public worldToGrid(worldPos: Vec3): GridCoord {
        /** 当前棱形浮点坐标 */
        const diamondCoord = this.worldToDiamondCoord(worldPos.x, worldPos.y);
        return {
            x: Math.floor(diamondCoord.x - this._originCoordX),
            y: Math.floor(diamondCoord.y - this._originCoordY),
        };
    }

    /** 网格坐标转世界坐标 */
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

    /** 判断圆形是否与指定棱形格发生重叠 */
    public doesCircleOverlapCell(worldPos: Vec3, radius: number, gridX: number, gridY: number): boolean {
        /** 当前棱形四个角点 */
        const diamondCornerList = this.buildDiamondCornerList(gridX, gridY);
        /** 当前圆心二维坐标 */
        const circleCenter = new Vec2(worldPos.x, worldPos.y);
        if (this.isPointInsidePolygon(circleCenter, diamondCornerList)) {
            return true;
        }

        /** 半径平方 */
        const radiusSq = radius * radius;
        for (let i = 0; i < diamondCornerList.length; i++) {
            /** 当前角点 */
            const point = diamondCornerList[i];
            /** 角点到圆心的 X 偏移 */
            const deltaX = point.x - worldPos.x;
            /** 角点到圆心的 Y 偏移 */
            const deltaY = point.y - worldPos.y;
            if (deltaX * deltaX + deltaY * deltaY <= radiusSq) {
                return true;
            }
        }

        for (let i = 0; i < diamondCornerList.length; i++) {
            /** 当前边起点 */
            const pointA = diamondCornerList[i];
            /** 当前边终点 */
            const pointB = diamondCornerList[(i + 1) % diamondCornerList.length];
            if (this.getPointToSegmentDistanceSq(circleCenter, pointA, pointB) <= radiusSq) {
                return true;
            }
        }
        return false;
    }

    /** 将世界坐标夹到地图边界内，保留贴边时的切向位移 */
    public clampWorldPosInsideMapBounds(worldPos: Vec3, radius: number, out: Vec3): Vec3 {
        /** 左边界允许的最小圆心 X */
        const minX = -this.halfMapWidth + radius;
        /** 右边界允许的最大圆心 X */
        const maxX = this.halfMapWidth - radius;
        /** 下边界允许的最小圆心 Y */
        const minY = -this.halfMapHeight + radius;
        /** 上边界允许的最大圆心 Y */
        const maxY = this.halfMapHeight - radius;

        let clampedX = worldPos.x;
        if (minX <= maxX) {
            if (clampedX < minX) {
                clampedX = minX;
            } else if (clampedX > maxX) {
                clampedX = maxX;
            }
        } else {
            clampedX = 0;
        }

        let clampedY = worldPos.y;
        if (minY <= maxY) {
            if (clampedY < minY) {
                clampedY = minY;
            } else if (clampedY > maxY) {
                clampedY = maxY;
            }
        } else {
            clampedY = 0;
        }

        out.set(clampedX, clampedY, worldPos.z);
        return out;
    }

    /** 获取离世界坐标最近的可走格 */
    public getNearestWalkableGridByWorld(
        worldPos: Vec3,
        isWalkableGrid: (gridX: number, gridY: number) => boolean,
        maxSearchRadius: number = 6
    ): GridCoord | null {
        const grid = this.worldToGrid(worldPos);
        return this.findNearestWalkableGrid(grid.x, grid.y, isWalkableGrid, maxSearchRadius);
    }

    /** 查找离指定网格最近的可走格 */
    public findNearestWalkableGrid(
        gridX: number,
        gridY: number,
        isWalkableGrid: (gridX: number, gridY: number) => boolean,
        maxSearchRadius: number
    ): GridCoord | null {
        /** 起始列，越界时先夹到地图范围内 */
        const clampedX = this.clampGridX(gridX);
        /** 起始行，越界时先夹到地图范围内 */
        const clampedY = this.clampGridY(gridY);
        if (isWalkableGrid(clampedX, clampedY)) {
            return {
                x: clampedX,
                y: clampedY,
            };
        }

        for (let radius = 1; radius <= maxSearchRadius; radius++) {
            const rect = this.buildSearchRect(clampedX, clampedY, radius);
            const nearestGrid = this.scanWalkableOnRectBorder(rect, clampedX, clampedY, isWalkableGrid);
            if (nearestGrid !== null) {
                return nearestGrid;
            }
        }
        return null;
    }

    /** 判断多边形是否与指定棱形格发生重叠 */
    public doesPolygonOverlapCell(worldPoints: Vec2[], gridX: number, gridY: number): boolean {
        /** 当前棱形四个角点 */
        const diamondCornerList = this.buildDiamondCornerList(gridX, gridY);
        for (let i = 0; i < diamondCornerList.length; i++) {
            if (this.isPointInsidePolygon(diamondCornerList[i], worldPoints)) {
                return true;
            }
        }

        for (let i = 0; i < worldPoints.length; i++) {
            if (this.isPointInsidePolygon(worldPoints[i], diamondCornerList)) {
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
                if (this.isSegmentIntersect(pointA, pointB, pointC, pointD)) {
                    return true;
                }
            }
        }
        return false;
    }

    /** 构建棱形格四个角点 */
    public buildDiamondCornerList(gridX: number, gridY: number): Vec2[] {
        /** 当前格中心点 */
        const center = this.gridToWorld(gridX, gridY);
        return [
            new Vec2(center.x, center.y + this._halfCellHeight),
            new Vec2(center.x + this._halfCellWidth, center.y),
            new Vec2(center.x, center.y - this._halfCellHeight),
            new Vec2(center.x - this._halfCellWidth, center.y),
        ];
    }

    /** 收集与地图矩形覆盖比例达到阈值的有效格子索引 */
    public collectMapCoveredCellIndexes(minOverlapRatio: number): number[] {
        /** 有效格子索引列表 */
        const validCellIndexList: number[] = [];
        /** 单格总面积 */
        const diamondArea = this._cellWidth * this._cellHeight * 0.5;
        /** 地图左边界 */
        const minX = -this.halfMapWidth;
        /** 地图右边界 */
        const maxX = this.halfMapWidth;
        /** 地图下边界 */
        const minY = -this.halfMapHeight;
        /** 地图上边界 */
        const maxY = this.halfMapHeight;

        for (let gridY = 0; gridY < this._rows; gridY++) {
            for (let gridX = 0; gridX < this._cols; gridX++) {
                /** 当前棱形格四个角点 */
                const diamondCornerList = this.buildDiamondCornerList(gridX, gridY);
                /** 当前格与地图矩形的裁剪结果 */
                const clippedPolygon = this.clipPolygonByRect(diamondCornerList, minX, maxX, minY, maxY);
                if (clippedPolygon.length < 3) {
                    continue;
                }

                /** 当前重叠面积 */
                const overlapArea = this.getPolygonArea(clippedPolygon);
                if (overlapArea / diamondArea < minOverlapRatio) {
                    continue;
                }
                validCellIndexList.push(this.toIndexUnchecked(gridX, gridY));
            }
        }
        return validCellIndexList;
    }

    /** 根据有效格列表建立运行时稀疏索引 */
    public rebuildValidCellIndexMap(validDenseIndexList: number[]) {
        this._denseToSparseIndexMap.fill(-1);
        this._sparseIndexToGridList = new Array<GridCoord>(validDenseIndexList.length);
        for (let i = 0; i < validDenseIndexList.length; i++) {
            /** 当前稠密索引 */
            const denseIndex = validDenseIndexList[i];
            /** 当前网格列号 */
            const gridX = denseIndex % this._cols;
            /** 当前网格行号 */
            const gridY = Math.floor(denseIndex / this._cols);
            this._denseToSparseIndexMap[denseIndex] = i;
            this._sparseIndexToGridList[i] = {
                x: gridX,
                y: gridY,
            };
        }
        this._validCellCount = validDenseIndexList.length;
    }

    /** 判断网格坐标是否在范围内 */
    public isInsideGrid(gridX: number, gridY: number): boolean {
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

    /** 判断网格是否为保留下来的有效格 */
    public hasGridCell(gridX: number, gridY: number): boolean {
        if (!this.isInsideGrid(gridX, gridY)) {
            return false;
        }
        return this._denseToSparseIndexMap[this.toIndexUnchecked(gridX, gridY)] >= 0;
    }

    /** 网格坐标转一维索引，带范围检查 */
    public toDenseIndex(gridX: number, gridY: number): number {
        if (!this.isInsideGrid(gridX, gridY)) {
            throw new Error(`[PathfindingSystems] 网格坐标越界: (${gridX}, ${gridY})`);
        }
        return this.toIndexUnchecked(gridX, gridY);
    }

    /** 网格坐标转稀疏索引，若该格已被剔除则抛错 */
    public toIndex(gridX: number, gridY: number): number {
        if (!this.hasGridCell(gridX, gridY)) {
            throw new Error(`[PathfindingSystems] 无效网格坐标: (${gridX}, ${gridY})`);
        }
        return this._denseToSparseIndexMap[this.toIndexUnchecked(gridX, gridY)];
    }

    /** 网格坐标转一维索引，无范围检查 */
    public toIndexUnchecked(gridX: number, gridY: number): number {
        return gridY * this._cols + gridX;
    }

    /** 世界坐标转棱形浮点坐标 */
    public worldToDiamondCoord(worldX: number, worldY: number): Vec2 {
        return new Vec2(
            (worldX / this._halfCellWidth + worldY / this._halfCellHeight) * 0.5,
            (worldY / this._halfCellHeight - worldX / this._halfCellWidth) * 0.5,
        );
    }

    /** 网格总数 */
    public get cellCount(): number {
        return this._cellCount;
    }

    /** 有效格总数 */
    public get validCellCount(): number {
        return this._validCellCount;
    }

    /** 网格列数 */
    public get cols(): number {
        return this._cols;
    }

    /** 网格行数 */
    public get rows(): number {
        return this._rows;
    }

    /** 地图宽度 */
    public get mapWidth(): number {
        return this._mapSize.width;
    }

    /** 地图高度 */
    public get mapHeight(): number {
        return this._mapSize.height;
    }

    /** 地图半宽 */
    public get halfMapWidth(): number {
        return this._mapSize.width * 0.5;
    }

    /** 地图半高 */
    public get halfMapHeight(): number {
        return this._mapSize.height * 0.5;
    }

    /** 单格宽度 */
    public get cellWidth(): number {
        return this._cellWidth;
    }

    /** 单格高度 */
    public get cellHeight(): number {
        return this._cellHeight;
    }

    /** 棱形坐标原点 X */
    public get originCoordX(): number {
        return this._originCoordX;
    }

    /** 棱形坐标原点 Y */
    public get originCoordY(): number {
        return this._originCoordY;
    }

    /** 按稀疏索引读取网格坐标 */
    public getGridCoordBySparseIndex(sparseIndex: number): GridCoord {
        return this._sparseIndexToGridList[sparseIndex];
    }

    /** 获取全部有效格坐标列表 */
    public get allValidGridList(): GridCoord[] {
        return this._sparseIndexToGridList;
    }

    /** 将列号夹到合法范围 */
    private clampGridX(gridX: number): number {
        if (gridX < 0) {
            return 0;
        }
        if (gridX >= this._cols) {
            return this._cols - 1;
        }
        return gridX;
    }

    /** 将行号夹到合法范围 */
    private clampGridY(gridY: number): number {
        if (gridY < 0) {
            return 0;
        }
        if (gridY >= this._rows) {
            return this._rows - 1;
        }
        return gridY;
    }

    /** 构建指定半径的搜索边界矩形 */
    private buildSearchRect(centerX: number, centerY: number, radius: number): GridRect {
        return {
            minX: Math.max(0, centerX - radius),
            maxX: Math.min(this._cols - 1, centerX + radius),
            minY: Math.max(0, centerY - radius),
            maxY: Math.min(this._rows - 1, centerY + radius),
        };
    }

    /** 扫描矩形边框上的可走格，返回最近的一个 */
    private scanWalkableOnRectBorder(
        rect: GridRect,
        centerX: number,
        centerY: number,
        isWalkableGrid: (gridX: number, gridY: number) => boolean
    ): GridCoord | null {
        /** 当前命中的最佳格子 */
        let bestGrid: GridCoord = null;
        /** 当前最佳距离平方 */
        let bestDistanceSq = 2147483647;

        for (let gridX = rect.minX; gridX <= rect.maxX; gridX++) {
            bestGrid = this.tryUpdateNearestWalkable(rect.minY, gridX, centerX, centerY, bestGrid, bestDistanceSq, isWalkableGrid);
            if (bestGrid !== null) {
                bestDistanceSq = this.getGridDistanceSq(bestGrid.x, bestGrid.y, centerX, centerY);
            }
            if (rect.maxY !== rect.minY) {
                bestGrid = this.tryUpdateNearestWalkable(rect.maxY, gridX, centerX, centerY, bestGrid, bestDistanceSq, isWalkableGrid);
                if (bestGrid !== null) {
                    bestDistanceSq = this.getGridDistanceSq(bestGrid.x, bestGrid.y, centerX, centerY);
                }
            }
        }

        for (let gridY = rect.minY + 1; gridY <= rect.maxY - 1; gridY++) {
            bestGrid = this.tryUpdateNearestWalkable(gridY, rect.minX, centerX, centerY, bestGrid, bestDistanceSq, isWalkableGrid);
            if (bestGrid !== null) {
                bestDistanceSq = this.getGridDistanceSq(bestGrid.x, bestGrid.y, centerX, centerY);
            }
            if (rect.maxX !== rect.minX) {
                bestGrid = this.tryUpdateNearestWalkable(gridY, rect.maxX, centerX, centerY, bestGrid, bestDistanceSq, isWalkableGrid);
                if (bestGrid !== null) {
                    bestDistanceSq = this.getGridDistanceSq(bestGrid.x, bestGrid.y, centerX, centerY);
                }
            }
        }

        return bestGrid;
    }

    /** 尝试用当前格子刷新最近可走格结果 */
    private tryUpdateNearestWalkable(
        gridY: number,
        gridX: number,
        centerX: number,
        centerY: number,
        bestGrid: GridCoord | null,
        bestDistanceSq: number,
        isWalkableGrid: (gridX: number, gridY: number) => boolean
    ): GridCoord | null {
        if (!isWalkableGrid(gridX, gridY)) {
            return bestGrid;
        }

        /** 当前格子到中心的距离平方 */
        const currentDistanceSq = this.getGridDistanceSq(gridX, gridY, centerX, centerY);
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
    private getGridDistanceSq(gridX: number, gridY: number, centerX: number, centerY: number): number {
        const deltaX = gridX - centerX;
        const deltaY = gridY - centerY;
        return deltaX * deltaX + deltaY * deltaY;
    }

    /** 射线法判断点是否位于多边形内 */
    private isPointInsidePolygon(point: Vec2, polygonPoints: Vec2[]): boolean {
        /** 是否在多边形内部 */
        let inside = false;
        for (let i = 0, j = polygonPoints.length - 1; i < polygonPoints.length; j = i++) {
            /** 当前顶点 */
            const pointI = polygonPoints[i];
            /** 上一个顶点 */
            const pointJ = polygonPoints[j];
            if (this.isPointOnSegment(point, pointJ, pointI)) {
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
    private isSegmentIntersect(pointA: Vec2, pointB: Vec2, pointC: Vec2, pointD: Vec2): boolean {
        /** AB 对 C 的叉积 */
        const abCrossC = this.cross(pointA, pointB, pointC);
        /** AB 对 D 的叉积 */
        const abCrossD = this.cross(pointA, pointB, pointD);
        /** CD 对 A 的叉积 */
        const cdCrossA = this.cross(pointC, pointD, pointA);
        /** CD 对 B 的叉积 */
        const cdCrossB = this.cross(pointC, pointD, pointB);

        if (abCrossC === 0) {
            if (this.isPointOnSegment(pointC, pointA, pointB)) {
                return true;
            }
        }
        if (abCrossD === 0) {
            if (this.isPointOnSegment(pointD, pointA, pointB)) {
                return true;
            }
        }
        if (cdCrossA === 0) {
            if (this.isPointOnSegment(pointA, pointC, pointD)) {
                return true;
            }
        }
        if (cdCrossB === 0) {
            if (this.isPointOnSegment(pointB, pointC, pointD)) {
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
    private cross(pointA: Vec2, pointB: Vec2, pointC: Vec2): number {
        return (pointB.x - pointA.x) * (pointC.y - pointA.y) - (pointB.y - pointA.y) * (pointC.x - pointA.x);
    }

    /** 判断点是否在线段上 */
    private isPointOnSegment(point: Vec2, segmentStart: Vec2, segmentEnd: Vec2): boolean {
        /** 叉积结果 */
        const cross = this.cross(segmentStart, segmentEnd, point);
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

    /** 计算点到线段的最短距离平方 */
    private getPointToSegmentDistanceSq(point: Vec2, segmentStart: Vec2, segmentEnd: Vec2): number {
        /** 线段向量 X */
        const segmentX = segmentEnd.x - segmentStart.x;
        /** 线段向量 Y */
        const segmentY = segmentEnd.y - segmentStart.y;
        /** 点相对起点的向量 X */
        const pointX = point.x - segmentStart.x;
        /** 点相对起点的向量 Y */
        const pointY = point.y - segmentStart.y;
        /** 线段长度平方 */
        const segmentLengthSq = segmentX * segmentX + segmentY * segmentY;
        if (segmentLengthSq <= 0.000001) {
            return pointX * pointX + pointY * pointY;
        }

        /** 投影参数 */
        let projection = (pointX * segmentX + pointY * segmentY) / segmentLengthSq;
        if (projection < 0) {
            projection = 0;
        } else if (projection > 1) {
            projection = 1;
        }

        /** 投影点 X */
        const closestX = segmentStart.x + segmentX * projection;
        /** 投影点 Y */
        const closestY = segmentStart.y + segmentY * projection;
        /** 点到投影点的 X 偏移 */
        const deltaX = point.x - closestX;
        /** 点到投影点的 Y 偏移 */
        const deltaY = point.y - closestY;
        return deltaX * deltaX + deltaY * deltaY;
    }

    /** 用矩形边界裁剪多边形，返回裁剪后的顶点列表 */
    private clipPolygonByRect(polygon: Vec2[], minX: number, maxX: number, minY: number, maxY: number): Vec2[] {
        let clippedPolygon = polygon.slice();
        clippedPolygon = this.clipPolygonByBoundary(
            clippedPolygon,
            (point: Vec2) => point.x >= minX,
            (pointA: Vec2, pointB: Vec2) => this.getBoundaryIntersectionByX(pointA, pointB, minX)
        );
        clippedPolygon = this.clipPolygonByBoundary(
            clippedPolygon,
            (point: Vec2) => point.x <= maxX,
            (pointA: Vec2, pointB: Vec2) => this.getBoundaryIntersectionByX(pointA, pointB, maxX)
        );
        clippedPolygon = this.clipPolygonByBoundary(
            clippedPolygon,
            (point: Vec2) => point.y >= minY,
            (pointA: Vec2, pointB: Vec2) => this.getBoundaryIntersectionByY(pointA, pointB, minY)
        );
        clippedPolygon = this.clipPolygonByBoundary(
            clippedPolygon,
            (point: Vec2) => point.y <= maxY,
            (pointA: Vec2, pointB: Vec2) => this.getBoundaryIntersectionByY(pointA, pointB, maxY)
        );
        return clippedPolygon;
    }

    /** 按单条边界裁剪多边形 */
    private clipPolygonByBoundary(
        polygon: Vec2[],
        isInside: (point: Vec2) => boolean,
        getIntersection: (pointA: Vec2, pointB: Vec2) => Vec2
    ): Vec2[] {
        if (polygon.length <= 0) {
            return [];
        }

        /** 裁剪后的结果 */
        const result: Vec2[] = [];
        for (let i = 0; i < polygon.length; i++) {
            /** 当前边起点 */
            const currentPoint = polygon[i];
            /** 当前边终点 */
            const nextPoint = polygon[(i + 1) % polygon.length];
            /** 起点是否在边界内 */
            const currentInside = isInside(currentPoint);
            /** 终点是否在边界内 */
            const nextInside = isInside(nextPoint);

            if (currentInside && nextInside) {
                result.push(new Vec2(nextPoint.x, nextPoint.y));
                continue;
            }
            if (currentInside && !nextInside) {
                result.push(getIntersection(currentPoint, nextPoint));
                continue;
            }
            if (!currentInside && nextInside) {
                result.push(getIntersection(currentPoint, nextPoint));
                result.push(new Vec2(nextPoint.x, nextPoint.y));
            }
        }
        return result;
    }

    /** 计算线段与垂直边界的交点 */
    private getBoundaryIntersectionByX(pointA: Vec2, pointB: Vec2, boundaryX: number): Vec2 {
        /** 线段 X 方向长度 */
        const deltaX = pointB.x - pointA.x;
        if (Math.abs(deltaX) <= 0.000001) {
            return new Vec2(boundaryX, pointA.y);
        }

        /** 边界在线段上的插值参数 */
        const t = (boundaryX - pointA.x) / deltaX;
        return new Vec2(
            boundaryX,
            pointA.y + (pointB.y - pointA.y) * t,
        );
    }

    /** 计算线段与水平边界的交点 */
    private getBoundaryIntersectionByY(pointA: Vec2, pointB: Vec2, boundaryY: number): Vec2 {
        /** 线段 Y 方向长度 */
        const deltaY = pointB.y - pointA.y;
        if (Math.abs(deltaY) <= 0.000001) {
            return new Vec2(pointA.x, boundaryY);
        }

        /** 边界在线段上的插值参数 */
        const t = (boundaryY - pointA.y) / deltaY;
        return new Vec2(
            pointA.x + (pointB.x - pointA.x) * t,
            boundaryY,
        );
    }

    /** 计算多边形面积，返回正值 */
    private getPolygonArea(polygon: Vec2[]): number {
        let area = 0;
        for (let i = 0; i < polygon.length; i++) {
            /** 当前顶点 */
            const currentPoint = polygon[i];
            /** 下一个顶点 */
            const nextPoint = polygon[(i + 1) % polygon.length];
            area += currentPoint.x * nextPoint.y - nextPoint.x * currentPoint.y;
        }
        return Math.abs(area) * 0.5;
    }
}
