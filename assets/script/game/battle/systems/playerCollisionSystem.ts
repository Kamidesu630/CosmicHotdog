import { _decorator, Vec2, Vec3 } from 'cc';
import type { CityRoadLayout } from './mapGeneration/cityRoadLayout';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { NavigationChangeVisitor } from './localFlowField/localFlowFieldTypes';

const { ccclass } = _decorator;

/** 多边形边缓存 */
interface PlayerCollisionEdge {
    /** 边起点 X */
    startX: number;
    /** 边起点 Y */
    startY: number;
    /** 边终点 X */
    endX: number;
    /** 边终点 Y */
    endY: number;
    /** 外法线 X */
    normalX: number;
    /** 外法线 Y */
    normalY: number;
}

/** 障碍缓存 */
interface PlayerCollisionObstacle {
    /** 障碍来源 ID */
    sourceId: string;
    /** 世界坐标多边形点列表 */
    worldPoints: Vec2[];
    /** 边缓存 */
    edgeList: PlayerCollisionEdge[];
    /** 包围盒最小 X */
    minX: number;
    /** 包围盒最大 X */
    maxX: number;
    /** 包围盒最小 Y */
    minY: number;
    /** 包围盒最大 Y */
    maxY: number;
    /** 当前占用的空间哈希网格列表 */
    gridCellList: PlayerCollisionGridCell[];
    /** 最近一次候选查询代次 */
    queryGeneration: number;
}

/** 玩家碰撞空间哈希网格 */
interface PlayerCollisionGridCell {
    /** 网格横坐标 */
    cellX: number;
    /** 网格纵坐标 */
    cellY: number;
    /** 网格内障碍列表 */
    obstacleList: PlayerCollisionObstacle[];
}

/** 碰撞结果缓存 */
interface PlayerCollisionHitResult {
    /** 是否命中 */
    hit: boolean;
    /** 碰撞法线 X */
    normalX: number;
    /** 碰撞法线 Y */
    normalY: number;
    /** 穿透深度 */
    penetration: number;
}

@ccclass('PlayerCollisionSystem')
export class PlayerCollisionSystem extends BaseWindow {
    /** 障碍或地图边界变化版本，供局部流场按需刷新 */
    private _navigationRevision: number = 0;
    /** 城市通行规则，森林与原地形仍走原障碍碰撞。 */
    private _cityRoads: CityRoadLayout | null = null;
    /** 是否存在尚未消费的导航变化 */
    private _hasNavigationChange: boolean = false;
    /** 尚未消费的导航变化是否影响全部范围 */
    private _navigationChangeFull: boolean = false;
    /** 尚未消费的导航变化范围最小 X 列表 */
    private readonly _navigationChangeMinXList: number[] = [];
    /** 尚未消费的导航变化范围最大 X 列表 */
    private readonly _navigationChangeMaxXList: number[] = [];
    /** 尚未消费的导航变化范围最小 Y 列表 */
    private readonly _navigationChangeMinYList: number[] = [];
    /** 尚未消费的导航变化范围最大 Y 列表 */
    private readonly _navigationChangeMaxYList: number[] = [];
    /** 玩家障碍缓存表 */
    private _obstacleMap: Map<string, PlayerCollisionObstacle> = new Map<string, PlayerCollisionObstacle>();
    /** 空间哈希网格尺寸 */
    private readonly _spatialHashCellSize: number = 256;
    /** 按横纵坐标组织的障碍空间哈希 */
    private _spatialHashColumnMap: Map<number, Map<number, PlayerCollisionGridCell>> = new Map<number, Map<number, PlayerCollisionGridCell>>();
    /** 当前查询候选障碍复用列表 */
    private _queryObstacleList: PlayerCollisionObstacle[] = [];
    /** 当前候选查询代次 */
    private _queryGeneration: number = 0;

    /** 单次解算最大迭代次数 */
    private _maxResolveIteration: number = 3;
    /** 命中结果缓存 */
    private _hitResult: PlayerCollisionHitResult = { hit: false, normalX: 0, normalY: 0, penetration: 0 };
    /** 剩余位移缓存 */
    private _remainingOffset: Vec3 = new Vec3();
    /** 候选位置缓存 */
    private _candidatePosition: Vec3 = new Vec3();
    /** 修正位置缓存 */
    private _resolvedPosition: Vec3 = new Vec3();
    /** 最近点缓存 */
    private _closestPointCache: Vec2 = new Vec2();

    constructor() {
        super();
    }

    public initUI(data?: unknown) {
        super.initUI();
        this.addListener();
    }

    public addListener() {
    }

    /** 注册或更新玩家碰撞障碍 */
    public registerObstacle(sourceId: string, worldPoints: Vec2[]) {
        const obstacle = this._buildObstacle(sourceId, worldPoints);
        const oldObstacle = this._obstacleMap.get(sourceId);
        if (oldObstacle !== undefined) {
            this._markNavigationChangeByObstacle(oldObstacle);
            this._removeObstacleFromSpatialHash(oldObstacle);
        }

        this._obstacleMap.set(sourceId, obstacle);
        this._insertObstacleIntoSpatialHash(obstacle);
        this._markNavigationChangeByObstacle(obstacle);
    }

    /** 移除玩家碰撞障碍 */
    public unregisterObstacle(sourceId: string) {
        const obstacle = this._obstacleMap.get(sourceId);
        if (obstacle === undefined) {
            return;
        }

        this._removeObstacleFromSpatialHash(obstacle);
        this._obstacleMap.delete(sourceId);
        this._markNavigationChangeByObstacle(obstacle);
    }

    /** 清空全部玩家碰撞障碍 */
    public clearObstacle() {
        if (this._obstacleMap.size > 0) {
            this._markFullNavigationChange();
        }
        this._obstacleMap.clear();
        this._spatialHashColumnMap.clear();
        this._queryObstacleList.length = 0;
    }

    /** 当前静态导航数据版本 */
    public get navigationRevision() {
        return this._navigationRevision;
    }

    /** 访问并清空自上次消费以来累计的导航变化范围 */
    public consumeNavigationChanges(visitor: NavigationChangeVisitor) {
        if (!this._hasNavigationChange) {
            return false;
        }
        if (this._navigationChangeFull) {
            visitor(true, 0, 0, 0, 0);
        } else {
            for (let index = 0; index < this._navigationChangeMinXList.length; index++) {
                visitor(
                    false,
                    this._navigationChangeMinXList[index],
                    this._navigationChangeMaxXList[index],
                    this._navigationChangeMinYList[index],
                    this._navigationChangeMaxYList[index],
                );
            }
        }
        this._navigationChangeMinXList.length = 0;
        this._navigationChangeMaxXList.length = 0;
        this._navigationChangeMinYList.length = 0;
        this._navigationChangeMaxYList.length = 0;
        this._hasNavigationChange = false;
        this._navigationChangeFull = false;
        return true;
    }

    /** 标记整个导航范围发生变化 */
    private _markFullNavigationChange() {
        this._navigationRevision += 1;
        this._hasNavigationChange = true;
        this._navigationChangeFull = true;
        this._navigationChangeMinXList.length = 0;
        this._navigationChangeMaxXList.length = 0;
        this._navigationChangeMinYList.length = 0;
        this._navigationChangeMaxYList.length = 0;
    }

    /** 合并一个障碍的导航变化范围 */
    private _markNavigationChangeByObstacle(obstacle: PlayerCollisionObstacle) {
        this._navigationRevision += 1;
        this._hasNavigationChange = true;
        if (this._navigationChangeFull) {
            return;
        }
        this._navigationChangeMinXList.push(obstacle.minX);
        this._navigationChangeMaxXList.push(obstacle.maxX);
        this._navigationChangeMinYList.push(obstacle.minY);
        this._navigationChangeMaxYList.push(obstacle.maxY);
    }

    /** 地图初始化时绑定城市路网。 */
    public setCityRoads(roads: CityRoadLayout) {
        this._cityRoads = roads;
        this._markFullNavigationChange();
    }

    /** 渲染、敌人和玩家复用同一个城市路网。 */
    public get cityRoads() {
        return this._cityRoads;
    }

    /** 判断标准圆形导航体能否安全占据指定世界坐标 */
    public isWorldPositionWalkable(worldPosition: Vec3, radius: number) {
        if (this._cityRoads !== null) {
            return this._cityRoads.isWalkable(worldPosition.x, worldPosition.y, radius);
        }
        const minX = worldPosition.x - radius;
        const maxX = worldPosition.x + radius;
        const minY = worldPosition.y - radius;
        const maxY = worldPosition.y + radius;
        const obstacleList = this._collectObstacleCandidates(minX, maxX, minY, maxY);
        for (let i = 0; i < obstacleList.length; i++) {
            const obstacle = obstacleList[i];
            if (!this._isAabbOverlap(minX, maxX, minY, maxY, obstacle)) {
                continue;
            }
            this._hitResult.hit = false;
            this._hitResult.penetration = 0;
            this._tryResolveCircleVsPolygon(worldPosition.x, worldPosition.y, radius, obstacle, this._hitResult);
            if (this._hitResult.hit) {
                return false;
            }
        }
        return true;
    }

    /** 判断带半径的直线路径是否避开所有障碍包围盒 */
    public isDirectPathClear(startWorldPos: Vec3, endWorldPos: Vec3, radius: number) {
        if (this._cityRoads !== null) {
            return this._cityRoads.travelFraction(startWorldPos.x, startWorldPos.y, endWorldPos.x, endWorldPos.y, radius) === 1;
        }
        if (this._obstacleMap.size === 0) {
            return true;
        }
        /** 直线路径覆盖的最小横坐标 */
        const minX = Math.min(startWorldPos.x, endWorldPos.x) - radius;
        /** 直线路径覆盖的最大横坐标 */
        const maxX = Math.max(startWorldPos.x, endWorldPos.x) + radius;
        /** 直线路径覆盖的最小纵坐标 */
        const minY = Math.min(startWorldPos.y, endWorldPos.y) - radius;
        /** 直线路径覆盖的最大纵坐标 */
        const maxY = Math.max(startWorldPos.y, endWorldPos.y) + radius;
        /** 空间哈希筛出的障碍列表 */
        const obstacleList = this._collectObstacleCandidates(minX, maxX, minY, maxY);
        /** 路径横向位移 */
        const deltaX = endWorldPos.x - startWorldPos.x;
        /** 路径纵向位移 */
        const deltaY = endWorldPos.y - startWorldPos.y;
        for (let i = 0; i < obstacleList.length; i++) {
            /** 当前障碍 */
            const obstacle = obstacleList[i];
            /** 障碍横向扩张后的最小坐标 */
            const obstacleMinX = obstacle.minX - radius;
            /** 障碍横向扩张后的最大坐标 */
            const obstacleMaxX = obstacle.maxX + radius;
            /** 障碍纵向扩张后的最小坐标 */
            const obstacleMinY = obstacle.minY - radius;
            /** 障碍纵向扩张后的最大坐标 */
            const obstacleMaxY = obstacle.maxY + radius;
            /** 线段进入扩张包围盒的比例 */
            let enter = 0;
            /** 线段离开扩张包围盒的比例 */
            let exit = 1;
            if (deltaX === 0) {
                if (startWorldPos.x < obstacleMinX || startWorldPos.x > obstacleMaxX) {
                    continue;
                }
            } else {
                /** 横向进入比例 */
                const firstX = (obstacleMinX - startWorldPos.x) / deltaX;
                /** 横向离开比例 */
                const secondX = (obstacleMaxX - startWorldPos.x) / deltaX;
                enter = Math.max(enter, Math.min(firstX, secondX));
                exit = Math.min(exit, Math.max(firstX, secondX));
            }
            if (enter > exit) {
                continue;
            }
            if (deltaY === 0) {
                if (startWorldPos.y < obstacleMinY || startWorldPos.y > obstacleMaxY) {
                    continue;
                }
            } else {
                /** 纵向进入比例 */
                const firstY = (obstacleMinY - startWorldPos.y) / deltaY;
                /** 纵向离开比例 */
                const secondY = (obstacleMaxY - startWorldPos.y) / deltaY;
                enter = Math.max(enter, Math.min(firstY, secondY));
                exit = Math.min(exit, Math.max(firstY, secondY));
            }
            if (enter <= exit) {
                return false;
            }
        }
        return true;
    }

    /** 解析玩家世界坐标移动并保留切向速度 */
    public resolveWorldMovement(currentWorldPos: Vec3, desiredWorldPos: Vec3, radius: number, outWorldPos: Vec3): Vec3 {
        if (this._cityRoads !== null) {
            this._cityRoads.constrainMovement(currentWorldPos.x, currentWorldPos.y, desiredWorldPos.x, desiredWorldPos.y, radius, outWorldPos);
            outWorldPos.z = currentWorldPos.z;
            return outWorldPos;
        }
        this._remainingOffset.set(
            desiredWorldPos.x - currentWorldPos.x,
            desiredWorldPos.y - currentWorldPos.y,
            0
        );
        this._resolvedPosition.set(currentWorldPos);

        for (let i = 0; i < this._maxResolveIteration; i++) {
            if (this._remainingOffset.lengthSqr() <= 0.000001) {
                break;
            }

            this._candidatePosition.set(
                this._resolvedPosition.x + this._remainingOffset.x,
                this._resolvedPosition.y + this._remainingOffset.y,
                currentWorldPos.z
            );
            this._findCollision(this._resolvedPosition, this._candidatePosition, radius, this._hitResult);
            if (!this._hitResult.hit) {
                this._resolvedPosition.set(this._candidatePosition);
                break;
            }

            this._candidatePosition.x += this._hitResult.normalX * this._hitResult.penetration;
            this._candidatePosition.y += this._hitResult.normalY * this._hitResult.penetration;
            this._resolvedPosition.set(this._candidatePosition);

            this._remainingOffset.set(
                desiredWorldPos.x - this._resolvedPosition.x,
                desiredWorldPos.y - this._resolvedPosition.y,
                0
            );

            /** 剩余位移在法线方向上的速度分量 */
            const normalVelocity = this._remainingOffset.x * this._hitResult.normalX + this._remainingOffset.y * this._hitResult.normalY;
            if (normalVelocity >= 0) {
                continue;
            }

            this._remainingOffset.x -= this._hitResult.normalX * normalVelocity;
            this._remainingOffset.y -= this._hitResult.normalY * normalVelocity;
        }

        outWorldPos.set(this._resolvedPosition);
        outWorldPos.z = currentWorldPos.z;
        return outWorldPos;
    }

    /** 构建障碍缓存 */
    private _buildObstacle(sourceId: string, worldPoints: Vec2[]): PlayerCollisionObstacle {
        /** 顶点拷贝列表 */
        const pointList: Vec2[] = new Array<Vec2>(worldPoints.length);
        /** 包围盒最小 X */
        let minX = worldPoints[0].x;
        /** 包围盒最大 X */
        let maxX = worldPoints[0].x;
        /** 包围盒最小 Y */
        let minY = worldPoints[0].y;
        /** 包围盒最大 Y */
        let maxY = worldPoints[0].y;
        /** 多边形有向面积 */
        let signedArea = 0;
        for (let i = 0; i < worldPoints.length; i++) {
            /** 当前顶点 */
            const point = worldPoints[i];
            pointList[i] = new Vec2(point.x, point.y);
            if (point.x < minX) {
                minX = point.x;
            }
            if (point.x > maxX) {
                maxX = point.x;
            }
            if (point.y < minY) {
                minY = point.y;
            }
            if (point.y > maxY) {
                maxY = point.y;
            }

            /** 下一个顶点 */
            const nextPoint = worldPoints[(i + 1) % worldPoints.length];
            signedArea += point.x * nextPoint.y - nextPoint.x * point.y;
        }

        /** 是否为逆时针顶点序 */
        const isCounterClockwise = signedArea > 0;
        /** 边缓存列表 */
        const edgeList: PlayerCollisionEdge[] = new Array<PlayerCollisionEdge>(worldPoints.length);
        for (let i = 0; i < worldPoints.length; i++) {
            /** 当前顶点 */
            const start = pointList[i];
            /** 下一顶点 */
            const end = pointList[(i + 1) % pointList.length];
            /** 边向量 X */
            const edgeX = end.x - start.x;
            /** 边向量 Y */
            const edgeY = end.y - start.y;
            /** 外法线原始 X */
            let normalX = isCounterClockwise ? edgeY : -edgeY;
            /** 外法线原始 Y */
            let normalY = isCounterClockwise ? -edgeX : edgeX;
            /** 外法线长度 */
            const normalLength = Math.sqrt(normalX * normalX + normalY * normalY);
            if (normalLength > 0.000001) {
                normalX /= normalLength;
                normalY /= normalLength;
            } else {
                normalX = 0;
                normalY = 0;
            }

            edgeList[i] = {
                startX: start.x,
                startY: start.y,
                endX: end.x,
                endY: end.y,
                normalX: normalX,
                normalY: normalY,
            };
        }

        return {
            sourceId: sourceId,
            worldPoints: pointList,
            edgeList: edgeList,
            minX: minX,
            maxX: maxX,
            minY: minY,
            maxY: maxY,
            gridCellList: [],
            queryGeneration: 0,
        };
    }

    /** 将障碍写入覆盖到的空间哈希网格 */
    private _insertObstacleIntoSpatialHash(obstacle: PlayerCollisionObstacle) {
        const minCellX = Math.floor(obstacle.minX / this._spatialHashCellSize);
        const maxCellX = Math.floor(obstacle.maxX / this._spatialHashCellSize);
        const minCellY = Math.floor(obstacle.minY / this._spatialHashCellSize);
        const maxCellY = Math.floor(obstacle.maxY / this._spatialHashCellSize);
        for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
            let rowMap = this._spatialHashColumnMap.get(cellX);
            if (rowMap === undefined) {
                rowMap = new Map<number, PlayerCollisionGridCell>();
                this._spatialHashColumnMap.set(cellX, rowMap);
            }
            for (let cellY = minCellY; cellY <= maxCellY; cellY++) {
                let gridCell = rowMap.get(cellY);
                if (gridCell === undefined) {
                    gridCell = { cellX: cellX, cellY: cellY, obstacleList: [] };
                    rowMap.set(cellY, gridCell);
                }
                gridCell.obstacleList.push(obstacle);
                obstacle.gridCellList.push(gridCell);
            }
        }
    }

    /** 从空间哈希网格移除障碍 */
    private _removeObstacleFromSpatialHash(obstacle: PlayerCollisionObstacle) {
        for (let cellIndex = 0; cellIndex < obstacle.gridCellList.length; cellIndex++) {
            const gridCell = obstacle.gridCellList[cellIndex];
            const obstacleIndex = gridCell.obstacleList.indexOf(obstacle);
            if (obstacleIndex < 0) {
                throw new Error(`[PlayerCollisionSystem] 空间哈希缺少待移除障碍: sourceId=${obstacle.sourceId}`);
            }
            const lastObstacle = gridCell.obstacleList[gridCell.obstacleList.length - 1];
            gridCell.obstacleList[obstacleIndex] = lastObstacle;
            gridCell.obstacleList.pop();
            if (gridCell.obstacleList.length > 0) {
                continue;
            }
            const rowMap = this._spatialHashColumnMap.get(gridCell.cellX);
            if (rowMap === undefined) {
                throw new Error(`[PlayerCollisionSystem] 空间哈希缺少待移除列: cellX=${gridCell.cellX}`);
            }
            rowMap.delete(gridCell.cellY);
            if (rowMap.size === 0) {
                this._spatialHashColumnMap.delete(gridCell.cellX);
            }
        }
        obstacle.gridCellList.length = 0;
    }

    /** 收集查询包围盒覆盖网格内的去重障碍 */
    private _collectObstacleCandidates(minX: number, maxX: number, minY: number, maxY: number) {
        this._queryGeneration += 1;
        this._queryObstacleList.length = 0;
        const minCellX = Math.floor(minX / this._spatialHashCellSize);
        const maxCellX = Math.floor(maxX / this._spatialHashCellSize);
        const minCellY = Math.floor(minY / this._spatialHashCellSize);
        const maxCellY = Math.floor(maxY / this._spatialHashCellSize);
        for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
            const rowMap = this._spatialHashColumnMap.get(cellX);
            if (rowMap === undefined) {
                continue;
            }
            for (let cellY = minCellY; cellY <= maxCellY; cellY++) {
                const gridCell = rowMap.get(cellY);
                if (gridCell === undefined) {
                    continue;
                }
                for (let obstacleIndex = 0; obstacleIndex < gridCell.obstacleList.length; obstacleIndex++) {
                    const obstacle = gridCell.obstacleList[obstacleIndex];
                    if (obstacle.queryGeneration === this._queryGeneration) {
                        continue;
                    }
                    obstacle.queryGeneration = this._queryGeneration;
                    this._queryObstacleList.push(obstacle);
                }
            }
        }
        return this._queryObstacleList;
    }

    /** 查找候选位置是否压入障碍 */
    private _findCollision(fromWorldPos: Vec3, candidateWorldPos: Vec3, radius: number, outHitResult: PlayerCollisionHitResult) {
        outHitResult.hit = false;
        outHitResult.normalX = 0;
        outHitResult.normalY = 0;
        outHitResult.penetration = 0;

        /** 扫掠包围盒最小 X */
        const sweepMinX = Math.min(fromWorldPos.x, candidateWorldPos.x) - radius;
        /** 扫掠包围盒最大 X */
        const sweepMaxX = Math.max(fromWorldPos.x, candidateWorldPos.x) + radius;
        /** 扫掠包围盒最小 Y */
        const sweepMinY = Math.min(fromWorldPos.y, candidateWorldPos.y) - radius;
        /** 扫掠包围盒最大 Y */
        const sweepMaxY = Math.max(fromWorldPos.y, candidateWorldPos.y) + radius;

        const obstacleList = this._collectObstacleCandidates(sweepMinX, sweepMaxX, sweepMinY, sweepMaxY);
        for (let i = 0; i < obstacleList.length; i++) {
            /** 当前障碍 */
            const obstacle = obstacleList[i];
            if (!this._isAabbOverlap(sweepMinX, sweepMaxX, sweepMinY, sweepMaxY, obstacle)) {
                continue;
            }

            this._tryResolveCircleVsPolygon(candidateWorldPos.x, candidateWorldPos.y, radius, obstacle, outHitResult);
        }
    }

    /** 判断扫掠包围盒是否和障碍包围盒相交 */
    private _isAabbOverlap(
        minX: number,
        maxX: number,
        minY: number,
        maxY: number,
        obstacle: PlayerCollisionObstacle
    ): boolean {
        if (maxX < obstacle.minX) {
            return false;
        }
        if (minX > obstacle.maxX) {
            return false;
        }
        if (maxY < obstacle.minY) {
            return false;
        }
        if (minY > obstacle.maxY) {
            return false;
        }
        return true;
    }

    /** 计算圆形与多边形的穿透信息 */
    private _tryResolveCircleVsPolygon(
        centerX: number,
        centerY: number,
        radius: number,
        obstacle: PlayerCollisionObstacle,
        outHitResult: PlayerCollisionHitResult
    ) {
        /** 是否在多边形内部 */
        const insidePolygon = this._isPointInsidePolygon(centerX, centerY, obstacle.worldPoints);
        /** 最近边距离平方 */
        let nearestDistanceSq = 2147483647;
        /** 最近边索引 */
        let nearestEdgeIndex = -1;
        /** 最近点 X */
        let nearestPointX = 0;
        /** 最近点 Y */
        let nearestPointY = 0;

        for (let i = 0; i < obstacle.edgeList.length; i++) {
            /** 当前边 */
            const edge = obstacle.edgeList[i];
            this._getClosestPointOnSegment(centerX, centerY, edge.startX, edge.startY, edge.endX, edge.endY, this._closestPointCache);
            /** 与当前边最近点的 X 偏移 */
            const deltaX = centerX - this._closestPointCache.x;
            /** 与当前边最近点的 Y 偏移 */
            const deltaY = centerY - this._closestPointCache.y;
            /** 当前距离平方 */
            const distanceSq = deltaX * deltaX + deltaY * deltaY;
            if (distanceSq >= nearestDistanceSq) {
                continue;
            }

            nearestDistanceSq = distanceSq;
            nearestEdgeIndex = i;
            nearestPointX = this._closestPointCache.x;
            nearestPointY = this._closestPointCache.y;
        }

        if (nearestEdgeIndex < 0) {
            return;
        }

        /** 最近边 */
        const nearestEdge = obstacle.edgeList[nearestEdgeIndex];
        /** 最近距离 */
        const nearestDistance = Math.sqrt(nearestDistanceSq);
        /** 当前法线 X */
        let normalX = nearestEdge.normalX;
        /** 当前法线 Y */
        let normalY = nearestEdge.normalY;
        /** 当前穿透深度 */
        let penetration = 0;

        if (insidePolygon) {
            penetration = radius + nearestDistance;
        } else {
            if (nearestDistance >= radius) {
                return;
            }
            penetration = radius - nearestDistance;
            if (nearestDistance > 0.000001) {
                normalX = (centerX - nearestPointX) / nearestDistance;
                normalY = (centerY - nearestPointY) / nearestDistance;
            }
        }

        if (!outHitResult.hit || penetration > outHitResult.penetration) {
            outHitResult.hit = true;
            outHitResult.normalX = normalX;
            outHitResult.normalY = normalY;
            outHitResult.penetration = penetration + 0.001;
        }
    }

    /** 计算点到线段的最近点 */
    private _getClosestPointOnSegment(
        pointX: number,
        pointY: number,
        startX: number,
        startY: number,
        endX: number,
        endY: number,
        outPoint: Vec2
    ) {
        /** 线段向量 X */
        const segmentX = endX - startX;
        /** 线段向量 Y */
        const segmentY = endY - startY;
        /** 点相对起点向量 X */
        const pointOffsetX = pointX - startX;
        /** 点相对起点向量 Y */
        const pointOffsetY = pointY - startY;
        /** 线段长度平方 */
        const segmentLengthSq = segmentX * segmentX + segmentY * segmentY;
        if (segmentLengthSq <= 0.000001) {
            outPoint.set(startX, startY);
            return;
        }

        /** 在线段上的投影参数 */
        let projection = (pointOffsetX * segmentX + pointOffsetY * segmentY) / segmentLengthSq;
        if (projection < 0) {
            projection = 0;
        } else if (projection > 1) {
            projection = 1;
        }

        outPoint.set(
            startX + segmentX * projection,
            startY + segmentY * projection
        );
    }

    /** 射线法判断点是否位于多边形内 */
    private _isPointInsidePolygon(pointX: number, pointY: number, polygonPoints: Vec2[]): boolean {
        /** 是否位于多边形内部 */
        let inside = false;
        for (let i = 0, j = polygonPoints.length - 1; i < polygonPoints.length; j = i++) {
            /** 当前顶点 */
            const pointI = polygonPoints[i];
            /** 上一个顶点 */
            const pointJ = polygonPoints[j];
            if (this._isPointOnSegment(pointX, pointY, pointJ.x, pointJ.y, pointI.x, pointI.y)) {
                return true;
            }

            const hasCross = (pointI.y > pointY) !== (pointJ.y > pointY);
            if (!hasCross) {
                continue;
            }

            const crossX = (pointJ.x - pointI.x) * (pointY - pointI.y) / (pointJ.y - pointI.y) + pointI.x;
            if (pointX < crossX) {
                inside = !inside;
            }
        }
        return inside;
    }

    /** 判断点是否在线段上 */
    private _isPointOnSegment(
        pointX: number,
        pointY: number,
        startX: number,
        startY: number,
        endX: number,
        endY: number
    ): boolean {
        /** 叉积结果 */
        const cross = (endX - startX) * (pointY - startY) - (endY - startY) * (pointX - startX);
        if (Math.abs(cross) > 0.0001) {
            return false;
        }

        /** 线段最小 X */
        const minX = Math.min(startX, endX);
        /** 线段最大 X */
        const maxX = Math.max(startX, endX);
        /** 线段最小 Y */
        const minY = Math.min(startY, endY);
        /** 线段最大 Y */
        const maxY = Math.max(startY, endY);
        if (pointX < minX || pointX > maxX) {
            return false;
        }
        if (pointY < minY || pointY > maxY) {
            return false;
        }
        return true;
    }
}
