import { Vec3 } from 'cc';

/** 判断世界坐标是否位于多边形区域内 */
export function isWorldPositionInsidePolygon(worldPosition: Vec3, polygonWorldPointList: Vec3[]) {
    if (polygonWorldPointList.length < 3) {
        throw new Error('[bossArenaUtils] 多边形顶点数量不足，无法执行区域判定');
    }

    let inside = false;
    for (let i = 0, j = polygonWorldPointList.length - 1; i < polygonWorldPointList.length; j = i++) {
        const currentPoint = polygonWorldPointList[i];
        const prevPoint = polygonWorldPointList[j];
        if (isPointOnSegment(worldPosition.x, worldPosition.y, prevPoint.x, prevPoint.y, currentPoint.x, currentPoint.y)) {
            return true;
        }

        const hasCross = (currentPoint.y > worldPosition.y) !== (prevPoint.y > worldPosition.y);
        if (!hasCross) {
            continue;
        }

        const crossX = (prevPoint.x - currentPoint.x) * (worldPosition.y - currentPoint.y) / (prevPoint.y - currentPoint.y) + currentPoint.x;
        if (worldPosition.x < crossX) {
            inside = !inside;
        }
    }
    return inside;
}

/** 将世界坐标裁到多边形边界内 */
export function clampWorldPositionInsidePolygon(worldPosition: Vec3, polygonWorldPointList: Vec3[], outWorldPosition: Vec3) {
    if (polygonWorldPointList.length < 3) {
        throw new Error('[bossArenaUtils] 多边形顶点数量不足，无法执行区域裁剪');
    }
    if (isWorldPositionInsidePolygon(worldPosition, polygonWorldPointList)) {
        outWorldPosition.set(worldPosition);
        return outWorldPosition;
    }

    let nearestDistanceSq = 2147483647;
    let nearestX = worldPosition.x;
    let nearestY = worldPosition.y;
    for (let i = 0; i < polygonWorldPointList.length; i++) {
        const startPoint = polygonWorldPointList[i];
        const endPoint = polygonWorldPointList[(i + 1) % polygonWorldPointList.length];
        const closestPoint = getClosestPointOnSegment(
            worldPosition.x,
            worldPosition.y,
            startPoint.x,
            startPoint.y,
            endPoint.x,
            endPoint.y,
        );
        const deltaX = worldPosition.x - closestPoint.x;
        const deltaY = worldPosition.y - closestPoint.y;
        const distanceSq = deltaX * deltaX + deltaY * deltaY;
        if (distanceSq >= nearestDistanceSq) {
            continue;
        }

        nearestDistanceSq = distanceSq;
        nearestX = closestPoint.x;
        nearestY = closestPoint.y;
    }

    outWorldPosition.set(nearestX, nearestY, worldPosition.z);
    return outWorldPosition;
}

/** 计算点到线段的最近点 */
function getClosestPointOnSegment(
    pointX: number,
    pointY: number,
    startX: number,
    startY: number,
    endX: number,
    endY: number,
) {
    const segmentX = endX - startX;
    const segmentY = endY - startY;
    const segmentLengthSq = segmentX * segmentX + segmentY * segmentY;
    if (segmentLengthSq <= 0.000001) {
        return { x: startX, y: startY };
    }

    let projection = ((pointX - startX) * segmentX + (pointY - startY) * segmentY) / segmentLengthSq;
    if (projection < 0) {
        projection = 0;
    } else if (projection > 1) {
        projection = 1;
    }

    return {
        x: startX + segmentX * projection,
        y: startY + segmentY * projection,
    };
}

/** 判断点是否在线段上 */
function isPointOnSegment(
    pointX: number,
    pointY: number,
    startX: number,
    startY: number,
    endX: number,
    endY: number,
) {
    const cross = (endX - startX) * (pointY - startY) - (endY - startY) * (pointX - startX);
    if (Math.abs(cross) > 0.0001) {
        return false;
    }

    const minX = Math.min(startX, endX);
    const maxX = Math.max(startX, endX);
    const minY = Math.min(startY, endY);
    const maxY = Math.max(startY, endY);
    if (pointX < minX || pointX > maxX) {
        return false;
    }
    if (pointY < minY || pointY > maxY) {
        return false;
    }
    return true;
}
