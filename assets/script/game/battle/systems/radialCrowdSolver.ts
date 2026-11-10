/** 一轮玩家中心避让使用的位置与速度快照 */
export interface RadialCrowdAgent {
    /** 本次出生的单位编号 */
    id: number;
    /** 避让组：零为普通敌人，一为狼，二为飞龙，三为玩家召唤物；仅同组互相避让。 */
    group: number;
    /** 快照世界横坐标 */
    x: number;
    /** 快照世界纵坐标 */
    y: number;
    /** 已乘间距倍率的代理半径 */
    radius: number;
    /** 单位正常移动速度 */
    speed: number;
    /** 承担分离的权重，零表示不可推动 */
    mobility: number;
    /** 期望横向速度 */
    preferredX: number;
    /** 期望纵向速度 */
    preferredY: number;
    /** 与本轮玩家位置的距离平方 */
    distanceSq: number;
    /** 所属距离圈层 */
    ring: number;
    /** 本轮累计横向速度修正 */
    correctionX: number;
    /** 本轮累计纵向速度修正 */
    correctionY: number;
    /** 已完成圈层的横向速度 */
    velocityX: number;
    /** 已完成圈层的纵向速度 */
    velocityY: number;
}

/** 由内向外计算普通怪避让；同圈配对一次，外圈承担对内圈的让行责任 */
export class RadialCrowdSolver {
    /** 玩家中心距离圈层宽度 */
    private readonly _ringWidth = 64;
    /** 邻居空间格边长 */
    private readonly _cellSize = 128;
    /** 短期碰撞预测时长 */
    private readonly _predictionSeconds = 0.25;
    /** 重叠分离的响应时长，避免一次弹开 */
    private readonly _separationSeconds = 0.2;
    /** 本轮按距离排序的单位快照 */
    private _agents: RadialCrowdAgent[] = [];
    /** 已处理单位的空间格 */
    private readonly _grid = new Map<string, RadialCrowdAgent[]>();
    /** 复用的空间格列表 */
    private readonly _bucketPool: RadialCrowdAgent[][] = [];
    /** 本轮已使用的空间格数量 */
    private _bucketCount = 0;
    /** 当前待处理单位下标 */
    private _cursor = 0;
    /** 已完成且不会再被后续圈层修改的单位数量 */
    private _readyCount = 0;
    /** 当前圈层的起始下标 */
    private _ringStart = 0;
    /** 当前单位是否已经开始扫描 */
    private _isScanning = false;
    /** 当前查询最左列 */
    private _minCellX = 0;
    /** 当前查询最右列 */
    private _maxCellX = 0;
    /** 当前查询最下行 */
    private _minCellY = 0;
    /** 当前查询最上行 */
    private _maxCellY = 0;
    /** 当前扫描列 */
    private _cellX = 0;
    /** 当前扫描行 */
    private _cellY = 0;
    /** 当前空间格内下一个配对的下标 */
    private _neighborIndex = 0;
    /** 当前空间格缓存，避免逐配对生成键和重复查表 */
    private _currentBucket: RadialCrowdAgent[] | undefined;
    /** 当前空间格是否已经完成查表 */
    private _isCellLoaded = false;
    /** 各避让组本轮最大的代理半径，复用固定四组缓存 */
    private readonly _maxRadiusByGroup = [0, 0, 0, 0];
    /** 各组本轮最大的单位速度，避免高速召唤物扩大敌群邻居扫描范围 */
    private readonly _maxSpeedByGroup = [0, 0, 0, 0];
    /** 本轮实际计算的无向配对数量，供验证与性能采样使用 */
    public pairCount = 0;

    /** 返回已完成的内圈范围 */
    public get readyCount() {
        return this._readyCount;
    }

    /** 当前一轮是否全部完成 */
    public get isComplete() {
        return this._cursor === this._agents.length;
    }

    /** 固定本轮玩家位置与单位快照，后续分帧不追改排序基准 */
    public begin(agents: RadialCrowdAgent[], heroX: number, heroY: number) {
        this.clear();
        this._agents = agents;
        for (const agent of agents) {
            /** 单位相对玩家的横向偏移 */
            const offsetX = agent.x - heroX;
            /** 单位相对玩家的纵向偏移 */
            const offsetY = agent.y - heroY;
            agent.distanceSq = offsetX * offsetX + offsetY * offsetY;
            agent.ring = Math.floor(Math.sqrt(agent.distanceSq) / this._ringWidth);
            agent.correctionX = 0;
            agent.correctionY = 0;
            agent.velocityX = agent.preferredX;
            agent.velocityY = agent.preferredY;
            this._maxRadiusByGroup[agent.group] = Math.max(this._maxRadiusByGroup[agent.group], agent.radius);
            this._maxSpeedByGroup[agent.group] = Math.max(this._maxSpeedByGroup[agent.group], agent.speed);
        }
        agents.sort((left, right) => left.distanceSq - right.distanceSq || left.id - right.id);
    }

    /** 按固定操作预算推进，空间格与邻居扫描都能跨帧续算 */
    public process(operationBudget: number) {
        /** 本次已经使用的操作额度 */
        let operations = 0;
        while (!this.isComplete && operations < operationBudget) {
            /** 当前外圈单位 */
            const outer = this._agents[this._cursor];
            if (!this._isScanning) {
                /** 包含两者代理半径与相向移动距离的保守查询范围 */
                const range = outer.radius + this._maxRadiusByGroup[outer.group]
                    + (outer.speed + this._maxSpeedByGroup[outer.group]) * this._predictionSeconds;
                this._minCellX = Math.floor((outer.x - range) / this._cellSize);
                this._maxCellX = Math.floor((outer.x + range) / this._cellSize);
                this._minCellY = Math.floor((outer.y - range) / this._cellSize);
                this._maxCellY = Math.floor((outer.y + range) / this._cellSize);
                this._cellX = this._minCellX;
                this._cellY = this._minCellY;
                this._neighborIndex = 0;
                this._isCellLoaded = false;
                this._isScanning = true;
            }
            if (!this._isCellLoaded) {
                this._currentBucket = this._grid.get(`${outer.group}:${this._cellX}:${this._cellY}`);
                this._isCellLoaded = true;
            }
            /** 仅含已处理单位的空间格，不会产生反向重复配对 */
            const bucket = this._currentBucket;
            if (bucket !== undefined && this._neighborIndex < bucket.length) {
                this.solvePair(bucket[this._neighborIndex], outer);
                this._neighborIndex += 1;
                this.pairCount += 1;
            } else {
                this._neighborIndex = 0;
                this._isCellLoaded = false;
                this._cellX += 1;
                if (this._cellX > this._maxCellX) {
                    this._cellX = this._minCellX;
                    this._cellY += 1;
                }
                if (this._cellY > this._maxCellY) {
                    this.insertAgent(outer);
                    this._cursor += 1;
                    this._isScanning = false;
                    if (this.isComplete || this._agents[this._cursor].ring !== outer.ring) {
                        this.finishRing();
                    }
                }
            }
            operations += 1;
        }
        return operations;
    }

    /** 清除跨帧引用，切局时不保留旧单位 */
    public clear() {
        this._agents = [];
        this._grid.clear();
        for (const bucket of this._bucketPool) bucket.length = 0;
        this._bucketCount = 0;
        this._cursor = 0;
        this._readyCount = 0;
        this._ringStart = 0;
        this._isScanning = false;
        this._currentBucket = undefined;
        this._isCellLoaded = false;
        this._maxRadiusByGroup.fill(0);
        this._maxSpeedByGroup.fill(0);
        this.pairCount = 0;
    }

    /** 将完成扫描的单位加入空间格，供后面的单位查询 */
    private insertAgent(agent: RadialCrowdAgent) {
        /** 单位所在空间格键 */
        const key = `${agent.group}:${Math.floor(agent.x / this._cellSize)}:${Math.floor(agent.y / this._cellSize)}`;
        /** 本轮复用的空间格 */
        let bucket = this._grid.get(key);
        if (bucket === undefined) {
            if (this._bucketCount === this._bucketPool.length) this._bucketPool.push([]);
            bucket = this._bucketPool[this._bucketCount];
            this._bucketCount += 1;
            this._grid.set(key, bucket);
        }
        bucket.push(agent);
    }

    /** 每对只做一次短期预测与分离，不再枚举候选速度 */
    private solvePair(inner: RadialCrowdAgent, outer: RadialCrowdAgent) {
        /** 外侧单位相对内侧单位的位置 */
        let offsetX = outer.x - inner.x;
        /** 外侧单位相对内侧单位的纵向位置 */
        let offsetY = outer.y - inner.y;
        /** 双方代理半径之和 */
        const radius = inner.radius + outer.radius;
        /** 当前中心距离平方 */
        const distanceSq = offsetX * offsetX + offsetY * offsetY;
        /** 当前配对是否属于同圈 */
        const sameRing = inner.ring === outer.ring;
        /** 内圈采用已经完成的速度，同圈采用同一份原始快照 */
        const relativeX = outer.preferredX - (sameRing ? inner.preferredX : inner.velocityX);
        /** 双方相对纵向速度 */
        const relativeY = outer.preferredY - (sameRing ? inner.preferredY : inner.velocityY);
        /** 分离响应时长 */
        let responseSeconds = this._separationSeconds;
        if (distanceSq >= radius * radius) {
            /** 双方相对速度平方 */
            const relativeSpeedSq = relativeX * relativeX + relativeY * relativeY;
            /** 双方正在接近时取最近相遇时刻 */
            const approach = -(offsetX * relativeX + offsetY * relativeY);
            if (relativeSpeedSq <= 0.0001 || approach <= 0) return;
            /** 预测范围内的最近时刻 */
            const closestTime = Math.min(this._predictionSeconds, approach / relativeSpeedSq);
            offsetX += relativeX * closestTime;
            offsetY += relativeY * closestTime;
            if (offsetX * offsetX + offsetY * offsetY >= radius * radius) return;
            responseSeconds = Math.max(this._separationSeconds, closestTime);
        }
        /** 用于分离的中心距离 */
        let distance = Math.sqrt(offsetX * offsetX + offsetY * offsetY);
        /** 当前或预测位置需要消解的重叠距离 */
        const penetration = radius - distance;
        if (distance < 0.0001) {
            offsetX = outer.x - inner.x;
            offsetY = outer.y - inner.y;
            distance = Math.sqrt(distanceSq);
            if (distance < 0.0001) {
                // 完全重叠时使用配对固定方向，避免对称零向量和逐帧随机抖动。
                /** 当前配对的固定方向角度 */
                const angle = ((inner.id * 73856093 ^ outer.id * 19349663) >>> 0) % 1024 / 1024 * Math.PI * 2;
                offsetX = Math.cos(angle);
                offsetY = Math.sin(angle);
                distance = 1;
            }
        }
        /** 同圈根据可移动权重分担，跨圈只修正外圈 */
        const totalMobility = sameRing ? inner.mobility + outer.mobility : outer.mobility;
        if (totalMobility <= 0) return;
        /** 当前配对产生的横向速度修正 */
        let correctionX = offsetX / distance * penetration / responseSeconds;
        /** 当前配对产生的纵向速度修正 */
        let correctionY = offsetY / distance * penetration / responseSeconds;
        if (outer.mobility > 0
            && -(outer.preferredX * offsetX + outer.preferredY * offsetY) / distance > outer.speed * 0.5) {
            /** 后排按固定侧向分流，避免只向后刹车而形成静止纵队 */
            const sideSpeed = penetration / responseSeconds * 0.5 * ((outer.id & 1) === 0 ? 1 : -1);
            correctionX -= offsetY / distance * sideSpeed;
            correctionY += offsetX / distance * sideSpeed;
        }
        outer.correctionX += correctionX * outer.mobility / totalMobility;
        outer.correctionY += correctionY * outer.mobility / totalMobility;
        if (sameRing) {
            inner.correctionX -= correctionX * inner.mobility / totalMobility;
            inner.correctionY -= correctionY * inner.mobility / totalMobility;
        }
    }

    /** 同圈全部算完才发布，避免双方分离量跨帧应用不一致 */
    private finishRing() {
        for (let index = this._ringStart; index < this._cursor; index++) {
            /** 当前已完成的圈内单位 */
            const agent = this._agents[index];
            /** 修正量上限，攻击与待机单位只允许缓慢分离 */
            const correctionLimit = agent.speed * Math.min(1, agent.mobility);
            /** 累计修正速度长度 */
            const correctionLength = Math.sqrt(agent.correctionX * agent.correctionX + agent.correctionY * agent.correctionY);
            if (correctionLength > correctionLimit) {
                agent.correctionX *= correctionLimit / correctionLength;
                agent.correctionY *= correctionLimit / correctionLength;
            }
            agent.velocityX = agent.preferredX + agent.correctionX;
            agent.velocityY = agent.preferredY + agent.correctionY;
            /** 合成速度长度，禁止后排压力加速前排 */
            const velocityLength = Math.sqrt(agent.velocityX * agent.velocityX + agent.velocityY * agent.velocityY);
            if (velocityLength > agent.speed) {
                agent.velocityX *= agent.speed / velocityLength;
                agent.velocityY *= agent.speed / velocityLength;
            }
            agent.correctionX = agent.velocityX - agent.preferredX;
            agent.correctionY = agent.velocityY - agent.preferredY;
        }
        this._ringStart = this._cursor;
        this._readyCount = this._cursor;
    }
}
