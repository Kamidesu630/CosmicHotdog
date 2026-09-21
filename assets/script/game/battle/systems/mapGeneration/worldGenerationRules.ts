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
/** 普通地块类型权重 */
const CHUNK_TYPE_WEIGHT_LIST: readonly ChunkTypeWeight[] = [
    { type: ChunkType.Open, weight: 70 },
    { type: ChunkType.Forest, weight: 20 },
    { type: ChunkType.Ruins, weight: 10 },
];

/** 计算指定坐标的稳定地块 Seed */
export function getChunkSeed(worldSeed: number, chunkX: number, chunkY: number) {
    return deriveSeedFromNumbers(worldSeed, chunkX, chunkY);
}

/** 根据地块 Seed 和坐标选择类型 */
export function getChunkType(chunkSeed: number, chunkX: number, chunkY: number) {
    if (chunkX === 0 && chunkY === 0) {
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

/** 统计大量坐标的地块类型权重结果 */
export function sampleChunkTypeWeight(worldSeed: number, sampleCount: number) {
    /** 各类型统计数量 */
    const result = { open: 0, forest: 0, ruins: 0 };
    for (let index = 1; index <= sampleCount; index++) {
        /** 当前测试横坐标 */
        const chunkX = index;
        /** 当前测试纵坐标 */
        const chunkY = -index;
        /** 当前测试类型 */
        const type = getChunkType(getChunkSeed(worldSeed, chunkX, chunkY), chunkX, chunkY);
        if (type === ChunkType.Open) {
            result.open++;
        } else if (type === ChunkType.Forest) {
            result.forest++;
        } else {
            result.ruins++;
        }
    }
    return result;
}
