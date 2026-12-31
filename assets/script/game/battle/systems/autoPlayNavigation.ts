import { Vec3 } from 'cc';
import type { PlayerCollisionSystem } from './playerCollisionSystem';

/** 托管玩家在城市沿路口绕行，其他地图使用有界局部寻路 */
export class AutoPlayNavigation {
    /** 局部网格边长，覆盖玩家周围九百六十像素 */
    private readonly _width = 21;
    /** 单格世界尺寸 */
    private readonly _cellSize = 48;
    /** 已访问和待访问格子状态 */
    private readonly _states = new Uint8Array(441);
    /** 到达每格的累计距离 */
    private readonly _costs = new Float64Array(441);
    /** 每格的父节点编号 */
    private readonly _parents = new Int16Array(441);
    /** 当前格子世界坐标缓存 */
    private readonly _current = new Vec3();
    /** 邻居世界坐标缓存 */
    private readonly _neighbor = new Vec3();
    /** 下一处移动路点 */
    public readonly waypoint = new Vec3();
    /** 是否正在绕行 */
    public active = false;
    /** 路点刷新剩余时间 */
    private _remaining = 0;

    /** 目标切换、暂停和退出时丢弃旧路点 */
    public reset() {
        this.active = false;
        this._remaining = 0;
    }

    /** 直达受阻时按需规划，最多每半秒刷新；到达路点可立即继续 */
    public update(deltaTime: number, start: Vec3, goal: Vec3, radius: number, navigation: PlayerCollisionSystem) {
        this._remaining -= deltaTime;
        if (this._remaining > 0 && (!this.active || Vec3.squaredDistance(start, this.waypoint) > 256)) return;
        this._remaining = 0.5;
        this.active = false;
        if (navigation.isDirectPathClear(start, goal, radius)) return;
        /** 城市街坊宽于局部搜索范围，先沿道路前往可达路口。 */
        const roads = navigation.cityRoads;
        if (roads) {
            roads.nextWaypoint(start.x, start.y, goal.x, goal.y, radius, this.waypoint);
            this.waypoint.z = start.z;
            this.active = true;
            return;
        }
        this._states.fill(0);
        this._costs.fill(Infinity);
        this._parents.fill(-1);
        /** 玩家所在中心格编号 */
        const origin = 220;
        this._states[origin] = 1;
        this._costs[origin] = 0;
        /** 局部网格起点 */
        const originX = start.x - 10 * this._cellSize;
        const originY = start.y - 10 * this._cellSize;
        /** 目标相对网格坐标，允许超出局部范围 */
        const goalX = (goal.x - originX) / this._cellSize;
        const goalY = (goal.y - originY) / this._cellSize;
        /** 当前最接近目标的已连通格子 */
        let best = origin;
        let bestDistance = Math.hypot(10 - goalX, 10 - goalY);
        for (let expansion = 0; expansion < 192; expansion++) {
            /** 本次选择的待展开格子 */
            let current = -1;
            /** 当前最小估算总成本 */
            let lowest = Infinity;
            for (let index = 0; index < this._states.length; index++) {
                if (this._states[index] !== 1) continue;
                /** 累计成本加到目标的直线距离 */
                const score = this._costs[index] + Math.hypot(index % this._width - goalX, Math.floor(index / this._width) - goalY);
                if (score < lowest) {
                    lowest = score;
                    current = index;
                }
            }
            if (current === -1) break;
            this._states[current] = 2;
            /** 当前格坐标 */
            const x = current % this._width;
            const y = Math.floor(current / this._width);
            /** 当前格距离目标的距离 */
            const distance = Math.hypot(x - goalX, y - goalY);
            if (distance < bestDistance) {
                bestDistance = distance;
                best = current;
            }
            if (distance < 1) break;
            this._current.set(originX + x * this._cellSize, originY + y * this._cellSize, start.z);
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    if (dx === 0 && dy === 0 || x + dx < 0 || x + dx >= this._width || y + dy < 0 || y + dy >= this._width) continue;
                    /** 邻格编号及累计成本 */
                    const neighbor = (y + dy) * this._width + x + dx;
                    const cost = this._costs[current] + Math.hypot(dx, dy);
                    if (this._states[neighbor] === 2 || cost >= this._costs[neighbor]) continue;
                    this._neighbor.set(this._current.x + dx * this._cellSize, this._current.y + dy * this._cellSize, start.z);
                    if (!navigation.isDirectPathClear(this._current, this._neighbor, radius)) continue;
                    this._states[neighbor] = 1;
                    this._costs[neighbor] = cost;
                    this._parents[neighbor] = current;
                }
            }
        }
        if (best === origin) return;
        // 只发布第一处路点，后续按角色真实位置重新规划，动态地形不会沿用旧路径。
        while (this._parents[best] !== origin) best = this._parents[best];
        this.waypoint.set(originX + best % this._width * this._cellSize,
            originY + Math.floor(best / this._width) * this._cellSize, start.z);
        this.active = true;
    }
}
