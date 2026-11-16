import { ChunkType } from './chunkGenerationProfile';
import { ReservedArea } from './reservedArea';
import { deriveSeed, deriveSeedFromNumbers, SeededRandom } from './seededRandom';

/** 单边连接数据 */
export interface EdgeConnectionData {
    /** 相对地块中心的连接中心 */
    center: number;
    /** 连接宽度 */
    width: number;
}

/** 地块四边连接集合 */
export interface ChunkConnectionSet {
    left: EdgeConnectionData;
    right: EdgeConnectionData;
    bottom: EdgeConnectionData;
    top: EdgeConnectionData;
}

/** 地块各侧是否需要预留障碍边界净空 */
export interface ChunkObstacleBoundary {
    /** 左侧存在非森林交界 */
    left: boolean;
    /** 右侧存在非森林交界 */
    right: boolean;
    /** 下侧存在非森林交界 */
    bottom: boolean;
    /** 上侧存在非森林交界 */
    top: boolean;
}

/** 地块类型权重 */
interface ChunkTypeWeight {
    type: ChunkType;
    weight: number;
}

/** 单地块固定尺寸 */
export const CHUNK_SIZE = 2048;
/** 固定世界单轴地块数量 */
export const FIXED_WORLD_CHUNK_COUNT = 3;
/** 连接区域向地块内部延伸深度 */
export const CONNECTION_DEPTH = 300;
/** 连接区域最小宽度 */
export const CONNECTION_MIN_WIDTH = 300;
/** 连接区域最大宽度 */
export const CONNECTION_MAX_WIDTH = 500;
/** 连接中心相对地块中心的最大偏移 */
export const CONNECTION_CENTER_RANGE = 500;
/** 中心地块出生安全半径 */
export const SPAWN_SAFE_RADIUS = 350;
/** 无限流送地图的新局出生候选地块半径，横纵坐标均含边界 */
export const SPAWN_CHUNK_RANGE = 10;
/** 普通地块类型权重 */
const CHUNK_TYPE_WEIGHT_LIST: readonly ChunkTypeWeight[] = [
    { type: ChunkType.Open, weight: 70 },
    { type: ChunkType.Forest, weight: 20 },
    // 石头林暂时停用，保留配置便于恢复。
    { type: ChunkType.Ruins, weight: 0 },
];

/** 计算指定坐标的稳定地块 Seed */
export function getChunkSeed(worldSeed: number, chunkX: number, chunkY: number) {
    return deriveSeedFromNumbers(worldSeed, chunkX, chunkY);
}

/** 根据地块 Seed 和坐标选择类型 */
export function getChunkType(chunkSeed: number, chunkX: number, chunkY: number, spawnChunkX = 0, spawnChunkY = 0, openChunksOnly = false) {
    // 无尽地图只生成空地，直接跳过地块类型随机。
    if (openChunksOnly || (chunkX === spawnChunkX && chunkY === spawnChunkY)) {
        return ChunkType.Open;
    }
    /** 类型随机数生成器 */
    const random = new SeededRandom(deriveSeed(chunkSeed, 'type'));
    /** 类型总权重 */
    let totalWeight = 0;
    for (let index = 0; index < CHUNK_TYPE_WEIGHT_LIST.length; index++) {
        totalWeight += CHUNK_TYPE_WEIGHT_LIST[index].weight;
    }
    /** 当前权重落点 */
    let weightPoint = random.range(0, totalWeight);
    for (let index = 0; index < CHUNK_TYPE_WEIGHT_LIST.length; index++) {
        weightPoint -= CHUNK_TYPE_WEIGHT_LIST[index].weight;
        if (weightPoint < 0) {
            return CHUNK_TYPE_WEIGHT_LIST[index].type;
        }
    }
    throw new Error('[WorldGenerationRules] 地块类型权重选择结果越界');
}

/** 根据相邻八块地形确定边界留白，包含斜角且不依赖加载顺序 */
export function getChunkObstacleBoundary(worldSeed: number, chunkX: number, chunkY: number, spawnChunkX = 0, spawnChunkY = 0, openChunksOnly = false): ChunkObstacleBoundary {
    /** 当前地块是否需要实际碰撞净空 */
    const requiresClearance = getChunkType(getChunkSeed(worldSeed, chunkX, chunkY), chunkX, chunkY, spawnChunkX, spawnChunkY, openChunksOnly) !== ChunkType.Forest;
    /** 非森林地块四侧都留白，森林仅处理与非森林相邻的边及角 */
    const boundary = { left: requiresClearance, right: requiresClearance, bottom: requiresClearance, top: requiresClearance };
    if (requiresClearance) {
        return boundary;
    }
    for (let offsetY = -1; offsetY <= 1; offsetY++) {
        for (let offsetX = -1; offsetX <= 1; offsetX++) {
            /** 相邻地块横坐标 */
            const neighborX = chunkX + offsetX;
            /** 相邻地块纵坐标 */
            const neighborY = chunkY + offsetY;
            if (getChunkType(getChunkSeed(worldSeed, neighborX, neighborY), neighborX, neighborY, spawnChunkX, spawnChunkY, openChunksOnly) !== ChunkType.Forest) {
                if (offsetX < 0) boundary.left = true;
                if (offsetX > 0) boundary.right = true;
                if (offsetY < 0) boundary.bottom = true;
                if (offsetY > 0) boundary.top = true;
            }
        }
    }
    return boundary;
}

/** 获取地块四边的共享连接数据 */
export function getChunkConnectionSet(worldSeed: number, chunkX: number, chunkY: number): ChunkConnectionSet {
    return {
        left: getEdgeConnection(worldSeed, 0, chunkX - 1, chunkY),
        right: getEdgeConnection(worldSeed, 0, chunkX, chunkY),
        bottom: getEdgeConnection(worldSeed, 1, chunkX, chunkY - 1),
        top: getEdgeConnection(worldSeed, 1, chunkX, chunkY),
    };
}

/** 将四边连接转换为本地坐标保留区域 */
export function createConnectionReservedAreaList(connectionSet: ChunkConnectionSet) {
    /** 地块半尺寸 */
    const halfSize = CHUNK_SIZE * 0.5;
    /** 保留区域列表 */
    const areaList: ReservedArea[] = [
        { shape: 'rect', minX: -halfSize, maxX: -halfSize + CONNECTION_DEPTH, minY: connectionSet.left.center - connectionSet.left.width * 0.5, maxY: connectionSet.left.center + connectionSet.left.width * 0.5 },
        { shape: 'rect', minX: halfSize - CONNECTION_DEPTH, maxX: halfSize, minY: connectionSet.right.center - connectionSet.right.width * 0.5, maxY: connectionSet.right.center + connectionSet.right.width * 0.5 },
        { shape: 'rect', minX: connectionSet.bottom.center - connectionSet.bottom.width * 0.5, maxX: connectionSet.bottom.center + connectionSet.bottom.width * 0.5, minY: -halfSize, maxY: -halfSize + CONNECTION_DEPTH },
        { shape: 'rect', minX: connectionSet.top.center - connectionSet.top.width * 0.5, maxX: connectionSet.top.center + connectionSet.top.width * 0.5, minY: halfSize - CONNECTION_DEPTH, maxY: halfSize },
    ];
    return areaList;
}

/** 获取共享边连接数据，方向 0 为左右边，1 为上下边 */
function getEdgeConnection(worldSeed: number, orientation: number, edgeX: number, edgeY: number): EdgeConnectionData {
    /** 共享边 Seed */
    const edgeSeed = deriveSeedFromNumbers(worldSeed, orientation, edgeX, edgeY);
    /** 共享边随机数生成器 */
    const random = new SeededRandom(edgeSeed);
    return {
        center: random.range(-CONNECTION_CENTER_RANGE, CONNECTION_CENTER_RANGE),
        width: random.range(CONNECTION_MIN_WIDTH, CONNECTION_MAX_WIDTH),
    };
}
