import { Vec3 } from 'cc';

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
    /** 世界坐标路径点 */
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
export interface GridRect {
    /** 最小列 */
    minX: number;
    /** 最大列 */
    maxX: number;
    /** 最小行 */
    minY: number;
    /** 最大行 */
    maxY: number;
}

/** 网格信息 */
export interface PathfindingGridInfo {
    /** 单格尺寸 */
    cellSize: number;
    /** 列数 */
    cols: number;
    /** 行数 */
    rows: number;
    /** 地图宽度 */
    mapWidth: number;
    /** 地图高度 */
    mapHeight: number;
}
