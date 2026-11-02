import { Prefab } from 'cc';

/** 地块类型 */
export enum ChunkType {
    Open,
    Forest,
    Ruins,
}

/** 地图生成资源集合 */
export interface ChunkPrefabSet {
    /** 当前地图对象池键前缀 */
    poolKeyPrefix: string;
    /** 树木预制体列表 */
    treePrefabList: readonly Prefab[];
    /** 石头预制体列表 */
    stonePrefabList: readonly Prefab[];
    /** 草丛预制体列表 */
    grassPrefabList: readonly Prefab[];
}

/** 单个生成资源配置 */
export interface SpawnItemConfig {
    /** 生成预制体 */
    prefab: Prefab;
    /** 对象池键名 */
    poolKey: string;
    /** 随机选择权重 */
    weight: number;
    /** 程序生成占用半径 */
    spawnRadius: number;
    /** 是否阻挡移动 */
    obstacle: boolean;
    /** 基于预制体原始尺寸的缩放浮动比例 */
    scaleVariance: number;
    /** 是否允许水平翻转 */
    allowFlipX: boolean;
    /** 是否会遮挡玩家视线 */
    occludesPlayer: boolean;
    /** 是否挂载到地图根节点 */
    attachToMapRoot: boolean;
}

/** 聚集区域生成规则 */
export interface ClusterRule {
    /** 最少聚集区域数量 */
    minClusterCount: number;
    /** 最多聚集区域数量 */
    maxClusterCount: number;
    /** 最小聚集区域半径 */
    minRadius: number;
    /** 最大聚集区域半径 */
    maxRadius: number;
    /** 最少进入聚集区域的元素数量 */
    minClusteredCount: number;
    /** 最多进入聚集区域的元素数量 */
    maxClusteredCount: number;
}

/** 单类元素生成规则 */
export interface SpawnRule {
    /** 可供选择的资源配置列表 */
    itemList: readonly SpawnItemConfig[];
    /** 最少生成数量 */
    minCount: number;
    /** 最多生成数量 */
    maxCount: number;
    /** 地图边缘安全距离 */
    mapPadding: number;
    /** 出生点碰撞排除半径 */
    spawnExclusionRadius: number;
    /** 可选聚集规则 */
    clusterRule: ClusterRule | null;
}

/** 地块生成方案 */
export interface ChunkGenerationProfile {
    /** 地块类型 */
    type: ChunkType;
    /** 派生 Seed 使用的稳定标签 */
    seedKey: string;
    /** 树木规则 */
    treeRule: SpawnRule;
    /** 石头规则 */
    stoneRule: SpawnRule;
    /** 草丛规则 */
    grassRule: SpawnRule;
}

/** 根据地块类型创建生成方案 */
export function createChunkGenerationProfile(type: ChunkType, prefabSet: ChunkPrefabSet): ChunkGenerationProfile {
    /** 非森林地块扩大障碍占用半径，减少障碍之间的狭窄缝隙 */
    const obstacleRadiusScale = type === ChunkType.Forest ? 1 : 2;
    /** 树木资源配置 */
    const treeItemList = createItemList(prefabSet.treePrefabList, prefabSet.poolKeyPrefix, 25 * obstacleRadiusScale, true, 0.25, true, false);
    /** 石头资源配置 */
    const stoneItemList = createItemList(prefabSet.stonePrefabList, prefabSet.poolKeyPrefix, 40 * obstacleRadiusScale, true, 0.25, false, false);
    /** 草丛资源配置 */
    const grassItemList = createItemList(prefabSet.grassPrefabList, prefabSet.poolKeyPrefix, 0, false, 0.25, false, true);

    if (type === ChunkType.Open) {
        return {
            type: type,
            seedKey: 'open',
            treeRule: createSpawnRule(treeItemList, 4, 7, 100, 100, createClusterRule(1, 1, 220, 320, 3, 5)),
            stoneRule: createSpawnRule(stoneItemList, 3, 5, 100, 100, null),
            grassRule: createSpawnRule(grassItemList, 1, 3, 60, 0, null),
        };
    }
    if (type === ChunkType.Forest) {
        return {
            type: type,
            seedKey: 'forest',
            treeRule: createSpawnRule(treeItemList, 30, 50, 100, 100, createClusterRule(2, 3, 300, 430, 30, 50)),
            stoneRule: createSpawnRule(stoneItemList, 5, 15, 100, 100, null),
            grassRule: createSpawnRule(grassItemList, 1, 3, 60, 0, null),
        };
    }
    if (type === ChunkType.Ruins) {
        return {
            type: type,
            seedKey: 'ruins',
            treeRule: createSpawnRule(treeItemList, 3, 10, 100, 100, null),
            stoneRule: createSpawnRule(stoneItemList, 15, 40, 100, 100, createClusterRule(1, 3, 180, 280, 6, 12)),
            grassRule: createSpawnRule(grassItemList, 1, 3, 60, 0, null),
        };
    }
    throw new Error(`[ChunkGenerationProfile] 不支持的地块类型: ${type}`);
}

/** 创建同类资源配置列表 */
function createItemList(
    prefabList: readonly Prefab[],
    poolKeyPrefix: string,
    spawnRadius: number,
    obstacle: boolean,
    scaleVariance: number,
    occludesPlayer: boolean,
    attachToMapRoot: boolean,
) {
    /** 资源配置列表 */
    const itemList: SpawnItemConfig[] = new Array<SpawnItemConfig>(prefabList.length);
    for (let itemIndex = 0; itemIndex < prefabList.length; itemIndex++) {
        itemList[itemIndex] = {
            prefab: prefabList[itemIndex],
            poolKey: `${poolKeyPrefix}_${prefabList[itemIndex].name}`,
            weight: 1,
            spawnRadius: spawnRadius,
            obstacle: obstacle,
            scaleVariance: scaleVariance,
            allowFlipX: true,
            occludesPlayer: occludesPlayer,
            attachToMapRoot: attachToMapRoot,
        };
    }
    return itemList;
}

/** 创建元素生成规则 */
function createSpawnRule(
    itemList: readonly SpawnItemConfig[],
    minCount: number,
    maxCount: number,
    mapPadding: number,
    spawnExclusionRadius: number,
    clusterRule: ClusterRule | null
): SpawnRule {
    return { itemList, minCount, maxCount, mapPadding, spawnExclusionRadius, clusterRule };
}

/** 创建聚集区域规则 */
function createClusterRule(
    minClusterCount: number,
    maxClusterCount: number,
    minRadius: number,
    maxRadius: number,
    minClusteredCount: number,
    maxClusteredCount: number
): ClusterRule {
    return { minClusterCount, maxClusterCount, minRadius, maxRadius, minClusteredCount, maxClusteredCount };
}
