/** 圆形保留区域 */
export interface CircleReservedArea {
    /** 区域类型 */
    shape: 'circle';
    /** 圆心横坐标 */
    x: number;
    /** 圆心纵坐标 */
    y: number;
    /** 圆形半径 */
    radius: number;
}

/** 矩形保留区域 */
export interface RectReservedArea {
    /** 区域类型 */
    shape: 'rect';
    /** 最小横坐标 */
    minX: number;
    /** 最大横坐标 */
    maxX: number;
    /** 最小纵坐标 */
    minY: number;
    /** 最大纵坐标 */
    maxY: number;
}

/** 地块本地坐标保留区域 */
export type ReservedArea = CircleReservedArea | RectReservedArea;

/** 判断候选占用圆是否与保留区域相交 */
export function isSpawnCircleIntersectReservedArea(x: number, y: number, radius: number, area: ReservedArea) {
    if (area.shape === 'circle') {
        /** 圆心横向距离 */
        const distanceX = x - area.x;
        /** 圆心纵向距离 */
        const distanceY = y - area.y;
        /** 两圆最小合法距离 */
        const minimumDistance = radius + area.radius;
        return distanceX * distanceX + distanceY * distanceY < minimumDistance * minimumDistance;
    }
    /** 矩形内离候选点最近的横坐标 */
    const closestX = Math.max(area.minX, Math.min(x, area.maxX));
    /** 矩形内离候选点最近的纵坐标 */
    const closestY = Math.max(area.minY, Math.min(y, area.maxY));
    /** 最近点横向距离 */
    const distanceX = x - closestX;
    /** 最近点纵向距离 */
    const distanceY = y - closestY;
    return distanceX * distanceX + distanceY * distanceY < radius * radius;
}
