import { BoxCollider2D, instantiate, Node, Prefab, UITransform, Vec2, Vec3 } from 'cc';
import { deriveSeed, SeededRandom } from './seededRandom';

/** Chunk 障碍注册接口 */
export interface ChunkObstacleRegistry {
    /** 注册世界坐标障碍多边形 */
    register(sourceId: string, worldPoints: Vec2[]): void;
    /** 按来源编号注销障碍 */
    unregister(sourceId: string): void;
}

/** 单类地图元素生成规则 */
export interface SpawnRule {
    /** 可随机选择的预制体列表 */
    prefabList: readonly Prefab[];
    /** 生成数量 */
    count: number;
    /** 基于预制体原始尺寸的缩放浮动比例 */
    scaleVariance: number;
    /** 是否允许水平翻转 */
    allowFlipX: boolean;
    /** 地图边缘安全距离 */
    padding: number;
    /** 是否阻挡移动 */
    blocksMovement: boolean;
    /** 出生点圆形排除半径 */
    spawnExclusionRadius: number;
}

/** 单 Chunk 生成配置 */
export interface ChunkGenerationConfig {
    /** Chunk 宽度 */
    width: number;
    /** Chunk 高度 */
    height: number;
    /** 草地生成规则 */
    grassRule: SpawnRule;
    /** 树木生成规则 */
    treeRule: SpawnRule;
    /** 石头生成规则 */
    stoneRule: SpawnRule;
    /** Chunk 障碍注册器 */
    obstacleRegistry: ChunkObstacleRegistry;
}

/** 单 Chunk 确定性地图生成器 */
export class ChunkGenerator {
    /** 基础地图节点 */
    private readonly _mapNode: Node;
    /** 实体层根节点 */
    private readonly _entityRoot: Node;
    /** Chunk 生成配置 */
    private readonly _config: ChunkGenerationConfig;
    /** 本生成器创建的全部节点 */
    private readonly _generatedNodeList: Node[] = [];
    /** 本生成器注册的障碍来源编号列表 */
    private readonly _obstacleSourceIdList: string[] = [];
    /** 单个实例寻找合法位置的最大次数 */
    private readonly _maxPositionAttemptCount: number = 100;

    constructor(mapNode: Node, entityRoot: Node, config: ChunkGenerationConfig) {
        this._mapNode = mapNode;
        this._entityRoot = entityRoot;
        this._config = config;
    }

    /** 使用指定 Seed 生成完整单 Chunk */
    public generate(seed: number) {
        this.clear();
        /** 草地挂载节点 */
        const grassRoot = this._mapNode.getChildByName('grass');
        this.spawnByRule(seed, 'grass', new SeededRandom(deriveSeed(seed, 'grass')), grassRoot, this._config.grassRule);
        this.spawnByRule(seed, 'tree', new SeededRandom(deriveSeed(seed, 'tree')), this._entityRoot, this._config.treeRule);
        this.spawnByRule(seed, 'stone', new SeededRandom(deriveSeed(seed, 'stone')), this._entityRoot, this._config.stoneRule);
    }

    /** 清理本生成器创建的全部节点 */
    public clear() {
        for (let sourceIndex = 0; sourceIndex < this._obstacleSourceIdList.length; sourceIndex++) {
            this._config.obstacleRegistry.unregister(this._obstacleSourceIdList[sourceIndex]);
        }
        this._obstacleSourceIdList.length = 0;
        for (let nodeIndex = 0; nodeIndex < this._generatedNodeList.length; nodeIndex++) {
            /** 当前待销毁节点 */
            const generatedNode = this._generatedNodeList[nodeIndex];
            generatedNode.removeFromParent();
            generatedNode.destroy();
        }
        this._generatedNodeList.length = 0;
    }

    /** 根据单类规则生成地图元素 */
    private spawnByRule(seed: number, elementType: string, random: SeededRandom, parent: Node, rule: SpawnRule) {
        /** 横向生成半径 */
        const halfSpawnWidth = this._config.width * 0.5 - rule.padding;
        /** 纵向生成半径 */
        const halfSpawnHeight = this._config.height * 0.5 - rule.padding;
        if (halfSpawnWidth <= 0 || halfSpawnHeight <= 0) {
            throw new Error(`[ChunkGenerator] 地图边距超出 Chunk 范围: padding=${rule.padding}`);
        }

        for (let spawnIndex = 0; spawnIndex < rule.count; spawnIndex++) {
            /** 当前实例使用的预制体 */
            const prefab = random.pick(rule.prefabList);
            /** 当前实例相对预制体尺寸的缩放倍率 */
            const scaleFactor = random.range(1 - rule.scaleVariance, 1 + rule.scaleVariance);
            /** 当前实例的水平翻转随机结果 */
            const randomFlipX = random.next() < 0.5;
            /** 当前生成节点 */
            const generatedNode = instantiate(prefab);
            parent.addChild(generatedNode);
            /** 预制体原始横向缩放 */
            const prefabScaleX = generatedNode.scale.x;
            /** 预制体原始纵向缩放 */
            const prefabScaleY = generatedNode.scale.y;
            /** 预制体原始深度缩放 */
            const prefabScaleZ = generatedNode.scale.z;
            /** 浮动后的横向缩放 */
            const scaledX = prefabScaleX * scaleFactor;
            generatedNode.setScale(
                rule.allowFlipX && randomFlipX ? -scaledX : scaledX,
                prefabScaleY * scaleFactor,
                prefabScaleZ
            );
            /** 当前实例包含的阻挡碰撞器列表 */
            const colliderList = rule.blocksMovement
                ? generatedNode.getComponentsInChildren(BoxCollider2D)
                : [];
            if (rule.blocksMovement && colliderList.length === 0) {
                throw new Error(`[ChunkGenerator] 阻挡元素缺少 BoxCollider2D: prefab=${prefab.name}`);
            }
            this.placeAtValidPosition(generatedNode, colliderList, random, halfSpawnWidth, halfSpawnHeight, rule);
            this.registerObstacleList(seed, elementType, spawnIndex, colliderList);
            this._generatedNodeList.push(generatedNode);
        }
    }

    /** 为实例寻找不侵入出生安全区的位置 */
    private placeAtValidPosition(
        generatedNode: Node,
        colliderList: BoxCollider2D[],
        random: SeededRandom,
        halfSpawnWidth: number,
        halfSpawnHeight: number,
        rule: SpawnRule
    ) {
        for (let attemptIndex = 0; attemptIndex < this._maxPositionAttemptCount; attemptIndex++) {
            /** 当前候选位置横坐标 */
            const positionX = random.range(-halfSpawnWidth, halfSpawnWidth);
            /** 当前候选位置纵坐标 */
            const positionY = random.range(-halfSpawnHeight, halfSpawnHeight);
            generatedNode.setPosition(positionX, positionY, 0);
            if (!rule.blocksMovement || !this.isColliderListInsideExclusionCircle(colliderList, rule.spawnExclusionRadius)) {
                return;
            }
        }
        throw new Error(`[ChunkGenerator] 无法在最大尝试次数内找到合法位置: node=${generatedNode.name}`);
    }

    /** 注册实例的全部移动阻挡区域 */
    private registerObstacleList(seed: number, elementType: string, spawnIndex: number, colliderList: BoxCollider2D[]) {
        for (let colliderIndex = 0; colliderIndex < colliderList.length; colliderIndex++) {
            /** 当前阻挡碰撞器 */
            const collider = colliderList[colliderIndex];
            /** 当前障碍来源编号 */
            const sourceId = `chunk_${seed >>> 0}_${elementType}_${spawnIndex}_${colliderIndex}`;
            /** 当前碰撞器的世界坐标多边形 */
            const worldPoints = this.collectBoxColliderWorldPoints(collider);
            this._config.obstacleRegistry.register(sourceId, worldPoints);
            this._obstacleSourceIdList.push(sourceId);
        }
    }

    /** 判断任一碰撞器是否侵入出生安全圆 */
    private isColliderListInsideExclusionCircle(colliderList: BoxCollider2D[], radius: number) {
        /** 出生安全圆半径平方 */
        const radiusSquared = radius * radius;
        for (let colliderIndex = 0; colliderIndex < colliderList.length; colliderIndex++) {
            /** 当前碰撞器世界坐标多边形 */
            const worldPoints = this.collectBoxColliderWorldPoints(colliderList[colliderIndex]);
            if (this.isPolygonIntersectOriginCircle(worldPoints, radiusSquared)) {
                return true;
            }
        }
        return false;
    }

    /** 判断多边形是否与以世界原点为圆心的圆相交 */
    private isPolygonIntersectOriginCircle(worldPoints: Vec2[], radiusSquared: number) {
        /** 世界原点是否位于多边形内部 */
        let originInside = false;
        for (let pointIndex = 0, previousIndex = worldPoints.length - 1; pointIndex < worldPoints.length; previousIndex = pointIndex++) {
            /** 当前多边形顶点 */
            const currentPoint = worldPoints[pointIndex];
            /** 上一个多边形顶点 */
            const previousPoint = worldPoints[previousIndex];
            if ((currentPoint.y > 0) !== (previousPoint.y > 0)
                && 0 < (previousPoint.x - currentPoint.x) * -currentPoint.y / (previousPoint.y - currentPoint.y) + currentPoint.x) {
                originInside = !originInside;
            }
            if (this.getOriginToSegmentDistanceSquared(previousPoint, currentPoint) <= radiusSquared) {
                return true;
            }
        }
        return originInside;
    }

    /** 计算世界原点到线段的距离平方 */
    private getOriginToSegmentDistanceSquared(start: Vec2, end: Vec2) {
        /** 线段横向长度 */
        const edgeX = end.x - start.x;
        /** 线段纵向长度 */
        const edgeY = end.y - start.y;
        /** 线段长度平方 */
        const edgeLengthSquared = edgeX * edgeX + edgeY * edgeY;
        /** 原点在线段上的投影比例 */
        const projection = Math.max(0, Math.min(1, -(start.x * edgeX + start.y * edgeY) / edgeLengthSquared));
        /** 线段最近点横坐标 */
        const closestX = start.x + edgeX * projection;
        /** 线段最近点纵坐标 */
        const closestY = start.y + edgeY * projection;
        return closestX * closestX + closestY * closestY;
    }

    /** 采集矩形碰撞器的世界坐标顶点 */
    private collectBoxColliderWorldPoints(collider: BoxCollider2D) {
        /** 碰撞器节点变换组件 */
        const uiTransform = collider.node.getComponent(UITransform);
        /** 碰撞器横向半尺寸 */
        const halfWidth = collider.size.width * 0.5;
        /** 碰撞器纵向半尺寸 */
        const halfHeight = collider.size.height * 0.5;
        /** 碰撞器局部中心横坐标 */
        const centerX = collider.offset.x;
        /** 碰撞器局部中心纵坐标 */
        const centerY = collider.offset.y;
        /** 碰撞器局部顶点列表 */
        const localPoints = [
            new Vec3(centerX - halfWidth, centerY - halfHeight, 0),
            new Vec3(centerX + halfWidth, centerY - halfHeight, 0),
            new Vec3(centerX + halfWidth, centerY + halfHeight, 0),
            new Vec3(centerX - halfWidth, centerY + halfHeight, 0),
        ];
        /** 碰撞器世界坐标顶点列表 */
        const worldPoints: Vec2[] = new Array<Vec2>(localPoints.length);
        for (let pointIndex = 0; pointIndex < localPoints.length; pointIndex++) {
            /** 当前世界坐标顶点 */
            const worldPoint = uiTransform.convertToWorldSpaceAR(localPoints[pointIndex]);
            worldPoints[pointIndex] = new Vec2(worldPoint.x, worldPoint.y);
        }
        return worldPoints;
    }
}
