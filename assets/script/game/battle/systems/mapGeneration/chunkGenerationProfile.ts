import { Prefab } from 'cc';

/** 地块类型 */
export enum ChunkType {
    Open,
    Forest,
    Ruins,
}

/** 地图生成资源集合 */
export interface ChunkPrefabSet {
    /** 草地预制体列表 */
    grassPrefabList: readonly Prefab[];
    /** 树木预制体列表 */
    treePrefabList: readonly Prefab[];
    /** 石头预制体列表 */
    stonePrefabList: readonly Prefab[];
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
    /** 草地规则 */
    grassRule: SpawnRule;
    /** 树木规则 */
    treeRule: SpawnRule;
    /** 石头规则 */
    stoneRule: SpawnRule;
}

/** 根据地块类型创建生成方案 */
export function createChunkGenerationProfile(type: ChunkType, prefabSet: ChunkPrefabSet): ChunkGenerationProfile {
    /** 草地资源配置 */
    const grassItemList = createItemList(prefabSet.grassPrefabList, [0, 0].slice(0, prefabSet.grassPrefabList.length), false, 0.2);
    /** 树木资源配置 */
    const treeItemList = createItemList(prefabSet.treePrefabList, [25, 30].slice(0, prefabSet.treePrefabList.length), true, 0.3);
    /** 石头资源配置 */
    const stoneItemList = createItemList(prefabSet.stonePrefabList, [40, 50, 45].slice(0, prefabSet.stonePrefabList.length), true, 0.3);

    if (type === ChunkType.Open) {
        return {
            type: type,
            seedKey: 'open',
            grassRule: createSpawnRule(grassItemList, 40, 60, 100, 0, null),
            treeRule: createSpawnRule(treeItemList, 4, 7, 100, 100, createClusterRule(1, 1, 220, 320, 3, 5)),
            stoneRule: createSpawnRule(stoneItemList, 3, 5, 100, 100, null),
        };
    }
    if (type === ChunkType.Forest) {
        return {
            type: type,
            seedKey: 'forest',
            grassRule: createSpawnRule(grassItemList, 30, 50, 100, 0, null),
            treeRule: createSpawnRule(treeItemList, 30, 50, 100, 100, createClusterRule(2, 3, 300, 430, 30, 50)),
            stoneRule: createSpawnRule(stoneItemList, 5, 15, 100, 100, null),
        };
    }
    if (type === ChunkType.Ruins) {
        return {
            type: type,
            seedKey: 'ruins',
            grassRule: createSpawnRule(grassItemList, 30, 50, 100, 0, null),
            treeRule: createSpawnRule(treeItemList, 3, 10, 100, 100, null),
            stoneRule: createSpawnRule(stoneItemList, 20, 40, 100, 100, createClusterRule(1, 3, 180, 280, 6, 12)),
        };
    }
    throw new Error(`[ChunkGenerationProfile] 不支持的地块类型: ${type}`);
}

/** 创建同类资源配置列表 */
function createItemList(prefabList: readonly Prefab[], spawnRadiusList: readonly number[], obstacle: boolean, scaleVariance: number) {
    if (prefabList.length !== spawnRadiusList.length) {
        throw new Error('[ChunkGenerationProfile] 预制体与生成半径数量不一致');
    }
    /** 资源配置列表 */
    const itemList: SpawnItemConfig[] = new Array<SpawnItemConfig>(prefabList.length);
    for (let itemIndex = 0; itemIndex < prefabList.length; itemIndex++) {
        itemList[itemIndex] = {
            prefab: prefabList[itemIndex],
            poolKey: `pcg_${prefabList[itemIndex].name}`,
            weight: 1,
            spawnRadius: spawnRadiusList[itemIndex],
            obstacle: obstacle,
            scaleVariance: scaleVariance,
            allowFlipX: true,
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
