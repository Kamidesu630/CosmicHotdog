import { BoxCollider2D, Node, UITransform, Vec2, Vec3 } from 'cc';
import { ChunkGenerationProfile, ChunkType, SpawnItemConfig, SpawnRule } from './chunkGenerationProfile';
import type { ChunkObstacleBoundary } from './worldGenerationRules';
import { deriveSeed, SeededRandom } from './seededRandom';
import { isSpawnCircleIntersectReservedArea, ReservedArea } from './reservedArea';

/** Chunk 障碍注册接口 */
export interface ChunkObstacleRegistry {
    /** 注册世界坐标障碍 */
    register(sourceId: string, worldPoints: Vec2[]): void;
    /** 注销指定来源障碍 */
    unregister(sourceId: string): void;
}

/** Chunk 运行配置 */
export interface ChunkGeneratorConfig {
    /** Chunk 宽度 */
    width: number;
    /** Chunk 高度 */
    height: number;
    /** 连通性检测网格尺寸 */
    connectivityCellSize: number;
    /** 连通性检测通行余量 */
    connectivityClearance: number;
    /** 四侧障碍边界留白规则 */
    obstacleBoundary: ChunkObstacleBoundary;
    /** 障碍注册器 */
    obstacleRegistry: ChunkObstacleRegistry;
    /** 地块世界中心横坐标 */
    originX: number;
    /** 地块世界中心纵坐标 */
    originY: number;
    /** 地块本地保留区域列表 */
    reservedAreaList: readonly ReservedArea[];
    /** 连通性目标点列表 */
    connectivityTargetList: readonly Vec2[];
    /** 障碍来源编号前缀 */
    sourceKey: string;
    /** 同步取出池节点 */
    spawnPooledNode(poolKey: string, parent: Node): Node;
    /** 回收池节点 */
    recyclePooledNode(poolKey: string, node: Node): void;
    /** 单个地形节点生成完成 */
    onGeneratedNode(node: Node, occludesPlayer: boolean): void;
    /** 单个地形节点即将回收 */
    onBeforeRecycleNode(node: Node, occludesPlayer: boolean): void;
}

/** 缩放及翻转后的碰撞包围盒 */
interface ObstacleBounds {
    /** 最小横坐标 */
    minX: number;
    /** 最大横坐标 */
    maxX: number;
    /** 最小纵坐标 */
    minY: number;
    /** 最大纵坐标 */
    maxY: number;
}

/** 已生成障碍占用记录 */
interface SpawnedObstacle {
    /** 世界横坐标 */
    x: number;
    /** 世界纵坐标 */
    y: number;
    /** 程序生成占用半径 */
    spawnRadius: number;
    /** 是否为石头，用于预留额外通行间距 */
    isStone: boolean;
    /** 地块本地坐标中的实际碰撞包围盒 */
    bounds: ObstacleBounds;
}

/** 聚集区域记录 */
interface SpawnCluster {
    /** 聚集中心横坐标 */
    x: number;
    /** 聚集中心纵坐标 */
    y: number;
    /** 聚集区域半径 */
    radius: number;
}

/** 已生成池节点记录 */
interface GeneratedNodeRecord {
    /** 节点实例 */
    node: Node;
    /** 对象池键名 */
    poolKey: string;
    /** 节点注册的障碍编号列表 */
    obstacleSourceIdList: string[];
    /** 是否会遮挡玩家视线 */
    occludesPlayer: boolean;
    /** 是否占用障碍间距记录 */
    occupiesObstacleSpace: boolean;
}

/** 单类元素的分帧生成状态 */
interface GenerationRuleRuntime {
    /** 元素类型 */
    elementType: string;
    /** 生成规则 */
    rule: SpawnRule;
    /** 确定性随机数生成器 */
    random: SeededRandom;
    /** 聚集区域列表 */
    clusterList: SpawnCluster[];
    /** 聚集生成数量 */
    clusteredCount: number;
    /** 目标生成数量 */
    targetCount: number;
    /** 下一个生成编号 */
    nextIndex: number;
}

/** 单 Chunk 确定性地图生成器 */
export class ChunkGenerator {
    /** 非森林障碍碰撞边界之间的最小净空 */
    private readonly _obstacleClearance = 80;
    /** 当前地块是否使用实际碰撞净空规则 */
    private _useColliderSpacing = false;
    /** 石头与树木、石头与石头之间额外增加的间距 */
    private readonly _stoneSpacingPadding = 75;
    /** 实体层根节点 */
    private readonly _entityRoot: Node;
    /** 地图层根节点 */
    private readonly _mapRoot: Node;
    /** Chunk 运行配置 */
    private readonly _config: ChunkGeneratorConfig;
    /** 本生成器创建的节点列表 */
    private readonly _generatedNodeList: GeneratedNodeRecord[] = [];
    /** 已生成障碍占用列表 */
    private readonly _spawnedObstacleList: SpawnedObstacle[] = [];
    /** 单个目标最大尝试次数 */
    private readonly _maxSpawnAttemptCount: number = 30;
    /** 连通性访问标记复用缓存 */
    private _connectivityVisited: Uint8Array = null;
    /** 连通性队列复用缓存 */
    private _connectivityQueue: Int32Array = null;
    /** 已有障碍占用的连通网格缓存 */
    private _connectivityBlocked: Uint8Array = null;
    /** 已写入连通网格缓存的障碍数量 */
    private _connectivityObstacleCount: number = 0;
    /** 当前分帧生成任务列表 */
    private readonly _generationRuleList: GenerationRuleRuntime[] = [];
    /** 当前分帧生成规则下标 */
    private _generationRuleIndex: number = 0;
    /** 当前地块 Seed */
    private _generationSeed: number = 0;

    constructor(entityRoot: Node, mapRoot: Node, config: ChunkGeneratorConfig) {
        this._entityRoot = entityRoot;
        this._mapRoot = mapRoot;
        this._config = config;
    }

    /** 创建指定 Seed 的分帧生成任务 */
    public beginGenerate(seed: number, profile: ChunkGenerationProfile) {
        this.clear();
        this._generationSeed = seed;
        this._useColliderSpacing = profile.type !== ChunkType.Forest;
        this._generationRuleIndex = 0;
        this.pushGenerationRule(seed, profile, 'tree', profile.treeRule);
        this.pushGenerationRule(seed, profile, 'stone', profile.stoneRule);
        this.pushGenerationRule(seed, profile, 'grass', profile.grassRule);
    }

    /** 处理一个地形元素生成任务，返回当前 Chunk 是否完成 */
    public processGenerationItem() {
        if (this._generationRuleIndex >= this._generationRuleList.length) {
            return true;
        }
        /** 当前生成规则状态 */
        const runtime = this._generationRuleList[this._generationRuleIndex];
        this.trySpawnItem(
            this._generationSeed,
            runtime.elementType,
            runtime.nextIndex,
            this._entityRoot,
            runtime.rule,
            runtime.random,
            runtime.clusterList,
            runtime.nextIndex < runtime.clusteredCount,
        );
        runtime.nextIndex += 1;
        if (runtime.nextIndex >= runtime.targetCount) {
            this._generationRuleIndex += 1;
        }
        return this._generationRuleIndex >= this._generationRuleList.length;
    }

    /** 清理生成节点与障碍 */
    public clear() {
        this._generationRuleList.length = 0;
        this._generationRuleIndex = 0;
        while (!this.processClearItem()) {
        }
        this._connectivityObstacleCount = 0;
        if (this._connectivityBlocked !== null) {
            this._connectivityBlocked.fill(0);
        }
    }

    /** 遍历本生成器创建的全部地形节点 */
    public forEachGeneratedNode(callback: (node: Node, occludesPlayer: boolean) => void) {
        for (let index = 0; index < this._generatedNodeList.length; index++) {
            /** 当前生成节点记录 */
            const record = this._generatedNodeList[index];
            callback(record.node, record.occludesPlayer);
        }
    }

    /** 分帧回收一个生成节点，返回当前 Chunk 是否清理完成 */
    public processClearItem() {
        this._generationRuleList.length = 0;
        this._generationRuleIndex = 0;
        const record = this._generatedNodeList.pop();
        if (record === undefined) {
            this._spawnedObstacleList.length = 0;
            return true;
        }
        this._config.onBeforeRecycleNode(record.node, record.occludesPlayer);
        for (let index = 0; index < record.obstacleSourceIdList.length; index++) {
            this._config.obstacleRegistry.unregister(record.obstacleSourceIdList[index]);
        }
        this._config.recyclePooledNode(record.poolKey, record.node);
        if (record.occupiesObstacleSpace) {
            this._spawnedObstacleList.pop();
        }
        return this._generatedNodeList.length === 0;
    }

    /** 资源列表非空时添加对应生成任务 */
    private pushGenerationRule(seed: number, profile: ChunkGenerationProfile, elementType: string, rule: SpawnRule) {
        if (rule.itemList.length === 0) {
            return;
        }
        this._generationRuleList.push(this.createGenerationRuleRuntime(seed, profile, elementType, rule));
    }

    /** 创建单类元素的分帧生成状态 */
    private createGenerationRuleRuntime(seed: number, profile: ChunkGenerationProfile, elementType: string, rule: SpawnRule): GenerationRuleRuntime {
        /** 元素随机数生成器 */
        const random = new SeededRandom(deriveSeed(seed, `${profile.seedKey}_${elementType}`));
        /** 目标生成数量 */
        const targetCount = random.rangeInt(rule.minCount, rule.maxCount + 1);
        /** 聚集区域列表 */
        const clusterList = this.createClusterList(seed, profile, elementType, rule);
        /** 聚集目标数量 */
        const clusteredCount = rule.clusterRule === null ? 0 : Math.min(
            targetCount,
            random.rangeInt(rule.clusterRule.minClusteredCount, rule.clusterRule.maxClusteredCount + 1)
        );
        return {
            elementType: elementType,
            rule: rule,
            random: random,
            clusterList: clusterList,
            clusteredCount: clusteredCount,
            targetCount: targetCount,
            nextIndex: 0,
        };
    }

    /** 创建聚集区域 */
    private createClusterList(seed: number, profile: ChunkGenerationProfile, elementType: string, rule: SpawnRule) {
        if (rule.clusterRule === null) {
            return [];
        }
        /** 聚集区域随机数生成器 */
        const random = new SeededRandom(deriveSeed(seed, `${profile.seedKey}_${elementType}_cluster`));
        /** 聚集区域数量 */
        const count = random.rangeInt(rule.clusterRule.minClusterCount, rule.clusterRule.maxClusterCount + 1);
        /** 聚集区域列表 */
        const result: SpawnCluster[] = new Array<SpawnCluster>(count);
        for (let index = 0; index < count; index++) {
            /** 当前聚集半径 */
            const radius = random.range(rule.clusterRule.minRadius, rule.clusterRule.maxRadius);
            /** 聚集中心横向范围 */
            const rangeX = this._config.width * 0.5 - rule.mapPadding - radius;
            /** 聚集中心纵向范围 */
            const rangeY = this._config.height * 0.5 - rule.mapPadding - radius;
            if (rangeX <= 0 || rangeY <= 0) {
                throw new Error(`[ChunkGenerator] 聚集区域超出 Chunk 范围: element=${elementType}`);
            }
            result[index] = { x: random.range(-rangeX, rangeX), y: random.range(-rangeY, rangeY), radius };
        }
        return result;
    }

    /** 尝试生成单个元素 */
    private trySpawnItem(
        seed: number, elementType: string, spawnIndex: number, parent: Node, rule: SpawnRule,
        random: SeededRandom, clusterList: SpawnCluster[], useCluster: boolean
    ) {
        /** 当前资源配置 */
        const item = this.pickWeightedItem(random, rule.itemList);
        /** 当前相对缩放倍率 */
        const scaleFactor = random.range(1 - item.scaleVariance, 1 + item.scaleVariance);
        /** 当前水平翻转结果 */
        const flipX = random.next() < 0.5;
        /** 当前挂载根节点 */
        const targetParent = item.attachToMapRoot ? this._mapRoot : parent;
        /** 当前生成节点 */
        const node = this._config.spawnPooledNode(item.poolKey, targetParent);
        node.active = true;
        node.setScale(item.allowFlipX && flipX ? -scaleFactor : scaleFactor, scaleFactor, 1);
        /** 当前碰撞器列表 */
        const colliderList = item.obstacle ? node.getComponentsInChildren(BoxCollider2D) : [];
        if (item.obstacle && colliderList.length === 0) {
            throw new Error(`[ChunkGenerator] 阻挡元素缺少 BoxCollider2D: prefab=${item.prefab.name}`);
        }
        /** 当前实际生成占用半径 */
        const spawnRadius = item.spawnRadius * scaleFactor;
        /** 当前元素是否为石头 */
        const isStone = elementType === 'stone';
        /** 单次计算缩放和翻转后的碰撞轮廓，供本次全部候选点复用 */
        const bounds = item.obstacle ? this.collectObstacleBounds(node, colliderList) : null;
        if (!this.tryPlaceItem(node, colliderList, rule, random, clusterList, useCluster, spawnRadius, isStone, bounds)) {
            this._config.recyclePooledNode(item.poolKey, node);
            return;
        }
        /** 当前节点障碍编号列表 */
        const obstacleSourceIdList = this.registerObstacleList(seed, elementType, spawnIndex, colliderList);
        if (item.obstacle) {
            /** 成功放置后的地块本地横坐标 */
            const x = node.position.x - this._config.originX;
            /** 成功放置后的地块本地纵坐标 */
            const y = node.position.y - this._config.originY;
            bounds.minX += x;
            bounds.maxX += x;
            bounds.minY += y;
            bounds.maxY += y;
            this._spawnedObstacleList.push({ x, y, spawnRadius, isStone, bounds });
        }
        this._generatedNodeList.push({
            node: node,
            poolKey: item.poolKey,
            obstacleSourceIdList: obstacleSourceIdList,
            occludesPlayer: item.occludesPlayer,
            occupiesObstacleSpace: item.obstacle,
        });
        this._config.onGeneratedNode(node, item.occludesPlayer);
    }

    /** 尝试寻找合法且保持连通的位置 */
    private tryPlaceItem(
        node: Node, colliderList: BoxCollider2D[], rule: SpawnRule, random: SeededRandom,
        clusterList: SpawnCluster[], useCluster: boolean, spawnRadius: number, isStone: boolean, bounds: ObstacleBounds
    ) {
        /** 横向均匀生成范围 */
        const rangeX = this._config.width * 0.5 - rule.mapPadding;
        /** 纵向均匀生成范围 */
        const rangeY = this._config.height * 0.5 - rule.mapPadding;
        for (let attempt = 0; attempt < this._maxSpawnAttemptCount; attempt++) {
            /** 当前候选位置 */
            const candidate = useCluster ? this.getClusterCandidate(random, clusterList) : new Vec2(random.range(-rangeX, rangeX), random.range(-rangeY, rangeY));
            /** 当前节点是否直接挂在实体根节点 */
            const useWorldOffset = node.parent === this._entityRoot || node.parent === this._mapRoot;
            node.setPosition(
                useWorldOffset ? candidate.x + this._config.originX : candidate.x,
                useWorldOffset ? candidate.y + this._config.originY : candidate.y,
                0
            );
            if (colliderList.length > 0 && this.isInsideReservedArea(candidate.x, candidate.y, spawnRadius)) {
                continue;
            }
            if (colliderList.length > 0 && this.isColliderInsideOriginCircle(colliderList, rule.spawnExclusionRadius)) {
                continue;
            }
            if (colliderList.length > 0 && !this.isColliderClearanceValid(candidate.x, candidate.y, bounds)) {
                continue;
            }
            if (colliderList.length > 0 && !this._useColliderSpacing && !this.isSpacingValid(candidate.x, candidate.y, spawnRadius, isStone)) {
                continue;
            }
            if (colliderList.length > 0 && !this.isConnectivityPreserved(candidate.x, candidate.y, spawnRadius)) {
                continue;
            }
            return true;
        }
        return false;
    }

    /** 判断候选障碍是否侵入任一保留区域 */
    private isInsideReservedArea(x: number, y: number, radius: number) {
        for (let index = 0; index < this._config.reservedAreaList.length; index++) {
            if (isSpawnCircleIntersectReservedArea(x, y, radius, this._config.reservedAreaList[index])) {
                return true;
            }
        }
        return false;
    }

    /** 在聚集区域内生成均匀圆面候选点 */
    private getClusterCandidate(random: SeededRandom, clusterList: SpawnCluster[]) {
        /** 当前聚集区域 */
        const cluster = random.pick(clusterList);
        /** 当前极坐标角度 */
        const angle = random.range(0, Math.PI * 2);
        /** 当前极坐标半径 */
        const radius = Math.sqrt(random.next()) * cluster.radius;
        return new Vec2(cluster.x + Math.cos(angle) * radius, cluster.y + Math.sin(angle) * radius);
    }

    /** 检查实际碰撞净空，四侧各留一半间距保证跨地块通行 */
    private isColliderClearanceValid(x: number, y: number, bounds: ObstacleBounds) {
        /** 当前候选碰撞包围盒的最小横坐标 */
        const minX = x + bounds.minX;
        /** 当前候选碰撞包围盒的最大横坐标 */
        const maxX = x + bounds.maxX;
        /** 当前候选碰撞包围盒的最小纵坐标 */
        const minY = y + bounds.minY;
        /** 当前候选碰撞包围盒的最大纵坐标 */
        const maxY = y + bounds.maxY;
        /** 地块左右允许的碰撞边界范围 */
        const limitX = this._config.width * 0.5 - this._obstacleClearance * 0.5;
        /** 地块上下允许的碰撞边界范围 */
        const limitY = this._config.height * 0.5 - this._obstacleClearance * 0.5;
        /** 与非森林相邻的边及角需要保留的边界 */
        const boundary = this._config.obstacleBoundary;
        if ((boundary.left && minX < -limitX) || (boundary.right && maxX > limitX)
            || (boundary.bottom && minY < -limitY) || (boundary.top && maxY > limitY)) {
            return false;
        }
        if (this._useColliderSpacing) {
            for (let index = 0; index < this._spawnedObstacleList.length; index++) {
                /** 已生成障碍的实际碰撞包围盒 */
                const other = this._spawnedObstacleList[index].bounds;
                /** 两包围盒横向净空 */
                const gapX = Math.max(0, minX - other.maxX, other.minX - maxX);
                /** 两包围盒纵向净空 */
                const gapY = Math.max(0, minY - other.maxY, other.minY - maxY);
                if (gapX * gapX + gapY * gapY < this._obstacleClearance * this._obstacleClearance) {
                    return false;
                }
            }
        }
        return true;
    }

    /** 每个生成元素仅计算一次相对节点原点的实际碰撞包围盒 */
    private collectObstacleBounds(node: Node, colliderList: BoxCollider2D[]): ObstacleBounds {
        /** 节点世界坐标，用于消除对象池上次位置的影响 */
        const origin = node.worldPosition;
        /** 合并所有子碰撞器后的相对包围盒 */
        const bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
        for (let index = 0; index < colliderList.length; index++) {
            /** 当前碰撞器的实际世界顶点 */
            const points = this.collectBoxWorldPoints(colliderList[index]);
            for (let pointIndex = 0; pointIndex < points.length; pointIndex++) {
                bounds.minX = Math.min(bounds.minX, points[pointIndex].x - origin.x);
                bounds.maxX = Math.max(bounds.maxX, points[pointIndex].x - origin.x);
                bounds.minY = Math.min(bounds.minY, points[pointIndex].y - origin.y);
                bounds.maxY = Math.max(bounds.maxY, points[pointIndex].y - origin.y);
            }
        }
        return bounds;
    }

    /** 森林保留原有占用圆和石头额外间距规则 */
    private isSpacingValid(x: number, y: number, radius: number, isStone: boolean) {
        for (let index = 0; index < this._spawnedObstacleList.length; index++) {
            /** 当前已有障碍 */
            const obstacle = this._spawnedObstacleList[index];
            /** 横向距离 */
            const dx = x - obstacle.x;
            /** 纵向距离 */
            const dy = y - obstacle.y;
            /** 最小中心距离 */
            const minimum = radius + obstacle.spawnRadius + (isStone || obstacle.isStone ? this._stoneSpacingPadding : 0);
            if (dx * dx + dy * dy < minimum * minimum) {
                return false;
            }
        }
        return true;
    }

    /** 检查中心到地块四侧的连通性 */
    private isConnectivityPreserved(candidateX: number, candidateY: number, candidateRadius: number) {
        /** 网格列数 */
        const columns = Math.ceil(this._config.width / this._config.connectivityCellSize);
        /** 网格行数 */
        const rows = Math.ceil(this._config.height / this._config.connectivityCellSize);
        /** 连通网格总数 */
        const cellCount = columns * rows;
        if (this._connectivityVisited === null || this._connectivityVisited.length !== cellCount) {
            this._connectivityVisited = new Uint8Array(cellCount);
            this._connectivityQueue = new Int32Array(cellCount);
            this._connectivityBlocked = new Uint8Array(cellCount);
            this._connectivityObstacleCount = 0;
        } else {
            this._connectivityVisited.fill(0);
        }
        this.refreshConnectivityBlockedCells(columns, rows);
        /** 访问标记 */
        const visited = this._connectivityVisited;
        /** 广度优先队列 */
        const queue = this._connectivityQueue;
        /** 中心网格横坐标 */
        const centerX = Math.floor(columns * 0.5);
        /** 中心网格纵坐标 */
        const centerY = Math.floor(rows * 0.5);
        /** 中心网格下标 */
        const centerIndex = centerY * columns + centerX;
        if (this.isCellBlocked(centerX, centerY, columns, rows, candidateX, candidateY, candidateRadius)) {
            return false;
        }
        /** 队列读取位置 */
        let read = 0;
        /** 队列写入位置 */
        let write = 1;
        queue[0] = centerIndex;
        visited[centerIndex] = 1;
        while (read < write) {
            /** 当前网格下标 */
            const index = queue[read++];
            /** 当前网格横坐标 */
            const x = index % columns;
            /** 当前网格纵坐标 */
            const y = Math.floor(index / columns);
            write = this.visitCell(x - 1, y, columns, rows, candidateX, candidateY, candidateRadius, visited, queue, write);
            write = this.visitCell(x + 1, y, columns, rows, candidateX, candidateY, candidateRadius, visited, queue, write);
            write = this.visitCell(x, y - 1, columns, rows, candidateX, candidateY, candidateRadius, visited, queue, write);
            write = this.visitCell(x, y + 1, columns, rows, candidateX, candidateY, candidateRadius, visited, queue, write);
        }
        for (let index = 0; index < this._config.connectivityTargetList.length; index++) {
            /** 当前连接目标 */
            const target = this._config.connectivityTargetList[index];
            /** 当前目标网格横坐标 */
            const targetX = Math.max(0, Math.min(columns - 1, Math.floor((target.x + this._config.width * 0.5) / this._config.width * columns)));
            /** 当前目标网格纵坐标 */
            const targetY = Math.max(0, Math.min(rows - 1, Math.floor((target.y + this._config.height * 0.5) / this._config.height * rows)));
            if (visited[targetY * columns + targetX] === 0) {
                return false;
            }
        }
        return true;
    }

    /** 尝试访问连通网格 */
    private visitCell(
        x: number, y: number, columns: number, rows: number,
        candidateX: number, candidateY: number, candidateRadius: number,
        visited: Uint8Array, queue: Int32Array, write: number
    ) {
        if (x < 0 || x >= columns || y < 0 || y >= rows) {
            return write;
        }
        /** 当前网格下标 */
        const index = y * columns + x;
        if (visited[index] !== 0 || this.isCellBlocked(x, y, columns, rows, candidateX, candidateY, candidateRadius)) {
            return write;
        }
        visited[index] = 1;
        queue[write] = index;
        return write + 1;
    }

    /** 增量缓存已有障碍占用，避免每次寻路逐格扫描全部障碍 */
    private refreshConnectivityBlockedCells(columns: number, rows: number) {
        if (this._connectivityObstacleCount > this._spawnedObstacleList.length) {
            this._connectivityBlocked.fill(0);
            this._connectivityObstacleCount = 0;
        }
        for (; this._connectivityObstacleCount < this._spawnedObstacleList.length; this._connectivityObstacleCount++) {
            /** 当前尚未写入网格的障碍 */
            const obstacle = this._spawnedObstacleList[this._connectivityObstacleCount];
            for (let y = 0; y < rows; y++) {
                /** 当前网格中心纵坐标，与连通性检查保持相同计算顺序 */
                const worldY = (y + 0.5) * this._config.height / rows - this._config.height * 0.5;
                for (let x = 0; x < columns; x++) {
                    /** 当前网格下标 */
                    const index = y * columns + x;
                    if (this._connectivityBlocked[index] !== 0) {
                        continue;
                    }
                    /** 当前网格中心横坐标 */
                    const worldX = (x + 0.5) * this._config.width / columns - this._config.width * 0.5;
                    if (this.isPointBlocked(worldX, worldY, obstacle.x, obstacle.y, obstacle.spawnRadius)) {
                        this._connectivityBlocked[index] = 1;
                    }
                }
            }
        }
    }

    /** 复用已有障碍占用，仅计算当前候选障碍 */
    private isCellBlocked(x: number, y: number, columns: number, rows: number, candidateX: number, candidateY: number, candidateRadius: number) {
        if (this._connectivityBlocked[y * columns + x] !== 0) {
            return true;
        }
        /** 网格中心世界横坐标 */
        const worldX = (x + 0.5) * this._config.width / columns - this._config.width * 0.5;
        /** 网格中心世界纵坐标 */
        const worldY = (y + 0.5) * this._config.height / rows - this._config.height * 0.5;
        return this.isPointBlocked(worldX, worldY, candidateX, candidateY, candidateRadius);
    }

    /** 判断点是否落入带通行余量的障碍圆 */
    private isPointBlocked(pointX: number, pointY: number, obstacleX: number, obstacleY: number, obstacleRadius: number) {
        /** 横向距离 */
        const dx = pointX - obstacleX;
        /** 纵向距离 */
        const dy = pointY - obstacleY;
        /** 实际阻挡半径 */
        const radius = obstacleRadius + this._config.connectivityClearance;
        return dx * dx + dy * dy <= radius * radius;
    }

    /** 按权重选择资源 */
    private pickWeightedItem(random: SeededRandom, itemList: readonly SpawnItemConfig[]) {
        /** 总权重 */
        let totalWeight = 0;
        for (let index = 0; index < itemList.length; index++) {
            if (itemList[index].weight <= 0) {
                throw new Error(`[ChunkGenerator] 资源权重必须大于 0: prefab=${itemList[index].prefab.name}`);
            }
            totalWeight += itemList[index].weight;
        }
        if (totalWeight <= 0) {
            throw new Error('[ChunkGenerator] 资源总权重必须大于 0');
        }
        /** 权重落点 */
        let point = random.range(0, totalWeight);
        for (let index = 0; index < itemList.length; index++) {
            point -= itemList[index].weight;
            if (point < 0) {
                return itemList[index];
            }
        }
        throw new Error('[ChunkGenerator] 权重选择结果越界');
    }

    /** 注册实例障碍 */
    private registerObstacleList(seed: number, type: string, spawnIndex: number, colliderList: BoxCollider2D[]) {
        /** 当前节点注册的障碍编号列表 */
        const sourceIdList: string[] = new Array<string>(colliderList.length);
        for (let index = 0; index < colliderList.length; index++) {
            /** 当前障碍编号 */
            const sourceId = `chunk_${this._config.sourceKey}_${seed >>> 0}_${type}_${spawnIndex}_${index}`;
            this._config.obstacleRegistry.register(sourceId, this.collectBoxWorldPoints(colliderList[index]));
            sourceIdList[index] = sourceId;
        }
        return sourceIdList;
    }

    /** 判断碰撞器是否侵入出生圆 */
    private isColliderInsideOriginCircle(colliderList: BoxCollider2D[], radius: number) {
        /** 出生圆半径平方 */
        const radiusSquared = radius * radius;
        for (let index = 0; index < colliderList.length; index++) {
            /** 当前矩形世界顶点 */
            const points = this.collectBoxWorldPoints(colliderList[index]);
            for (let pointIndex = 0; pointIndex < points.length; pointIndex++) {
                /** 当前线段起点 */
                const start = points[pointIndex];
                /** 当前线段终点 */
                const end = points[(pointIndex + 1) % points.length];
                /** 线段横向长度 */
                const edgeX = end.x - start.x;
                /** 线段纵向长度 */
                const edgeY = end.y - start.y;
                /** 投影比例 */
                const projection = Math.max(0, Math.min(1, -(start.x * edgeX + start.y * edgeY) / (edgeX * edgeX + edgeY * edgeY)));
                /** 最近点横坐标 */
                const closestX = start.x + edgeX * projection;
                /** 最近点纵坐标 */
                const closestY = start.y + edgeY * projection;
                if (closestX * closestX + closestY * closestY <= radiusSquared) {
                    return true;
                }
            }
        }
        return false;
    }

    /** 采集矩形碰撞器世界顶点 */
    private collectBoxWorldPoints(collider: BoxCollider2D) {
        /** 节点变换组件 */
        const transform = collider.node.getComponent(UITransform);
        /** 横向半尺寸 */
        const halfWidth = collider.size.width * 0.5;
        /** 纵向半尺寸 */
        const halfHeight = collider.size.height * 0.5;
        /** 局部顶点 */
        const localPoints = [
            new Vec3(collider.offset.x - halfWidth, collider.offset.y - halfHeight),
            new Vec3(collider.offset.x + halfWidth, collider.offset.y - halfHeight),
            new Vec3(collider.offset.x + halfWidth, collider.offset.y + halfHeight),
            new Vec3(collider.offset.x - halfWidth, collider.offset.y + halfHeight),
        ];
        /** 世界顶点 */
        const worldPoints: Vec2[] = new Array<Vec2>(4);
        for (let index = 0; index < 4; index++) {
            /** 当前世界点 */
            const point = transform.convertToWorldSpaceAR(localPoints[index]);
            worldPoints[index] = new Vec2(point.x, point.y);
        }
        return worldPoints;
    }
}
