/** 网格坐标 */
export interface GridCoord {
    /** 网格 X */
    x: number;
    /** 网格 Y */
    y: number;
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
