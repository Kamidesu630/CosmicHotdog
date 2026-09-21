import { instantiate, Node, Prefab, Vec2 } from 'cc';
import { ChunkPrefabSet, ChunkType, createChunkGenerationProfile } from './chunkGenerationProfile';
import { ChunkGenerator, ChunkObstacleRegistry } from './chunkGenerator';
import { ReservedArea } from './reservedArea';
import {
    CHUNK_SIZE, CONNECTION_DEPTH, createConnectionReservedAreaList, FIXED_WORLD_CHUNK_COUNT,
    getChunkConnectionSet, getChunkSeed, getChunkType, SPAWN_SAFE_RADIUS
} from './worldGenerationRules';

/** 固定九宫格世界生成配置 */
export interface FixedGridWorldConfig {
    /** 地图根节点 */
    mapRoot: Node;
    /** 实体根节点 */
    entityRoot: Node;
    /** 单块基础地图预制体 */
    mapPrefab: Prefab;
    /** 地图装饰资源集合 */
    prefabSet: ChunkPrefabSet;
    /** 障碍注册器 */
    obstacleRegistry: ChunkObstacleRegistry;
    /** 是否输出世界生成调试信息 */
    showDebug: boolean;
}

/** 固定九宫格世界生成器 */
export class FixedGridWorldGenerator {
    /** 世界生成配置 */
    private readonly _config: FixedGridWorldConfig;
    /** 各地块生成器列表 */
    private readonly _chunkGeneratorList: ChunkGenerator[] = [];
    /** 各地块地图节点列表 */
    private readonly _mapNodeList: Node[] = [];

    constructor(config: FixedGridWorldConfig) {
        this._config = config;
    }

    /** 生成固定 3×3 世界 */
    public generate(worldSeed: number) {
        this.clear();
        for (let chunkY = 1; chunkY >= -1; chunkY--) {
            for (let chunkX = -1; chunkX <= 1; chunkX++) {
                this.generateChunk(worldSeed, chunkX, chunkY);
            }
        }
    }

    /** 清理完整固定世界 */
    public clear() {
        for (let index = 0; index < this._chunkGeneratorList.length; index++) {
            this._chunkGeneratorList[index].clear();
        }
        this._chunkGeneratorList.length = 0;
        for (let index = 0; index < this._mapNodeList.length; index++) {
            this._mapNodeList[index].removeFromParent();
            this._mapNodeList[index].destroy();
        }
        this._mapNodeList.length = 0;
    }

    /** 获取全部地块地图节点 */
    public getMapNodeList() {
        return this._mapNodeList;
    }

    /** 生成单个坐标地块 */
    private generateChunk(worldSeed: number, chunkX: number, chunkY: number) {
        /** 地块世界中心横坐标 */
        const originX = chunkX * CHUNK_SIZE;
        /** 地块世界中心纵坐标 */
        const originY = chunkY * CHUNK_SIZE;
        /** 当前地块 Seed */
        const chunkSeed = getChunkSeed(worldSeed, chunkX, chunkY);
        /** 当前地块类型 */
        const chunkType = getChunkType(chunkSeed, chunkX, chunkY);
        if (this._config.showDebug) {
            console.log(`[FixedGridWorldGenerator] Chunk=(${chunkX},${chunkY}) Type=${ChunkType[chunkType]} Seed=${chunkSeed}`);
        }
        /** 当前地块四边连接 */
        const connectionSet = getChunkConnectionSet(worldSeed, chunkX, chunkY);
        /** 当前地块保留区域列表 */
        const reservedAreaList: ReservedArea[] = createConnectionReservedAreaList(connectionSet);
        if (chunkX === 0 && chunkY === 0) {
            reservedAreaList.push({ shape: 'circle', x: 0, y: 0, radius: SPAWN_SAFE_RADIUS });
        }
        /** 地块半尺寸 */
        const halfSize = CHUNK_SIZE * 0.5;
        /** 连通性目标点列表 */
        const connectivityTargetList = [
            new Vec2(-halfSize + CONNECTION_DEPTH * 0.5, connectionSet.left.center),
            new Vec2(halfSize - CONNECTION_DEPTH * 0.5, connectionSet.right.center),
            new Vec2(connectionSet.bottom.center, -halfSize + CONNECTION_DEPTH * 0.5),
            new Vec2(connectionSet.top.center, halfSize - CONNECTION_DEPTH * 0.5),
        ];
        /** 当前基础地图节点 */
        const mapNode = instantiate(this._config.mapPrefab);
        mapNode.name = `Chunk_${chunkX}_${chunkY}`;
        this._config.mapRoot.addChild(mapNode);
        mapNode.setPosition(originX, originY, 0);
        this._mapNodeList.push(mapNode);
        /** 当前地块生成器 */
        const generator = new ChunkGenerator(mapNode, this._config.entityRoot, {
            width: CHUNK_SIZE,
            height: CHUNK_SIZE,
            connectivityCellSize: 64,
            connectivityClearance: 25,
            obstacleRegistry: this._config.obstacleRegistry,
            originX: originX,
            originY: originY,
            reservedAreaList: reservedAreaList,
            connectivityTargetList: connectivityTargetList,
            sourceKey: `${chunkX}_${chunkY}`,
        });
        /** 当前地块生成方案 */
        const profile = createChunkGenerationProfile(chunkType, this._config.prefabSet);
        generator.generate(chunkSeed, profile);
        this._chunkGeneratorList.push(generator);
    }
}

/** 固定世界宽高 */
export const FIXED_WORLD_SIZE = CHUNK_SIZE * FIXED_WORLD_CHUNK_COUNT;
