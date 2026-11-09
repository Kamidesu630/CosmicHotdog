import { Vec3 } from 'cc';
import type { PlayerCollisionSystem } from './playerCollisionSystem';
import type { BattleDangerZones } from './battleDangerZones';

/** 单轮脱困预测中的敌人快照 */
interface EscapeEnemy {
    /** 世界位置 */
    x: number;
    y: number;
    /** 实际移动速度 */
    velocityX: number;
    velocityY: number;
    /** 碰撞半径 */
    radius: number;
}

/** 按决策间隔检测受困，仅在需要突围时进行有限路径预测 */
export class AutoPlayEscape {
    /** 当前承诺的突围方向 */
    public readonly direction = new Vec3();
    /** 当前轮次的位置、速度及体积 */
    private readonly _position = new Vec3();
    private _speed = 0;
    private _radius = 0;
    /** 可复用的附近敌人快照 */
    private readonly _enemies: EscapeEnemy[] = [];
    private _enemyCount = 0;
    /** 近身敌人数与被占据的上下左右方向 */
    private _pressureCount = 0;
    private _pressureSides = 0;
    /** 实际位移的观测起点和窗口 */
    private readonly _anchor = new Vec3();
    private _hasAnchor = false;
    private _anchorElapsed = 0;
    private _wantedMoveElapsed = 0;
    private _stalled = false;
    /** 最近一次有效输出及反向统计 */
    private readonly _lastDirection = new Vec3();
    /** 上轮是否真正输出了移动，正常停留不计为移动受阻 */
    private _wasMoving = false;
    private _reversalElapsed = 0;
    private _reversalCount = 0;
    /** 近身受压时原地等待的时间 */
    private _idleElapsed = 0;
    /** 突围有效期、方向承诺时间和脱离敌群的稳定时间 */
    private _escapeRemaining = 0;
    private _commitRemaining = 0;
    private _safeElapsed = 0;
    /** 本轮实际经过的决策时间 */
    private _deltaTime = 0;
    /** 路径预测复用坐标 */
    private readonly _current = new Vec3();
    private readonly _start = new Vec3();
    private readonly _candidate = new Vec3();
    /** 本次路径的真实技能危险分，与敌群接触评分分层比较 */
    private _pathDangerScore = 0;

    /** 暂停、手动接管和退出时不沿用旧的受困判定 */
    public reset() {
        this.direction.set(0, 0, 0);
        this._lastDirection.set(0, 0, 0);
        this._wasMoving = false;
        this._hasAnchor = false;
        this._anchorElapsed = 0;
        this._wantedMoveElapsed = 0;
        this._stalled = false;
        this._reversalElapsed = 0;
        this._reversalCount = 0;
        this._idleElapsed = 0;
        this._escapeRemaining = 0;
        this._commitRemaining = 0;
        this._safeElapsed = 0;
        this._enemyCount = 0;
    }

    /** 每轮只采样一次真实位移，使用累计决策时间而非单帧时间 */
    public begin(position: Vec3, speed: number, radius: number, deltaTime: number) {
        this._position.set(position);
        this._speed = speed;
        this._radius = radius;
        this._deltaTime = deltaTime;
        this._enemyCount = 0;
        this._pressureCount = 0;
        this._pressureSides = 0;
        this._escapeRemaining = Math.max(0, this._escapeRemaining - deltaTime);
        this._commitRemaining = Math.max(0, this._commitRemaining - deltaTime);
        if (!this._hasAnchor) {
            this._hasAnchor = true;
            this._anchor.set(position);
        }
        this._anchorElapsed += deltaTime;
        if (this._wasMoving) this._wantedMoveElapsed += deltaTime;
        if (this._anchorElapsed >= 0.6) {
            /** 低于预期移动量的一小部分时判为实际受阻 */
            const minimumProgress = Math.max(8, speed * this._anchorElapsed * 0.15);
            this._stalled = this._wantedMoveElapsed >= 0.3
                && Vec3.squaredDistance(position, this._anchor) < minimumProgress * minimumProgress;
            this._anchor.set(position);
            this._anchorElapsed = 0;
            this._wantedMoveElapsed = 0;
        }
        this._reversalElapsed += deltaTime;
        if (this._reversalElapsed >= 0.8) {
            this._reversalElapsed = 0;
            this._reversalCount = 0;
        }
    }

    /** 只保留短期可接近的敌人，预测使用真实速度 */
    public addEnemy(position: Vec3, radius: number, velocity: Vec3) {
        /** 敌我相对位置及可能接近范围 */
        const dx = position.x - this._position.x;
        const dy = position.y - this._position.y;
        const reach = (this._speed + Math.hypot(velocity.x, velocity.y)) * 0.75 + radius + this._radius + 96;
        if (dx * dx + dy * dy > reach * reach) return;
        if (this._enemyCount === this._enemies.length) this._enemies.push({ x: 0, y: 0, radius: 0, velocityX: 0, velocityY: 0 });
        /** 本轮复用的敌人记录 */
        const enemy = this._enemies[this._enemyCount++];
        enemy.x = position.x;
        enemy.y = position.y;
        enemy.radius = radius;
        enemy.velocityX = velocity.x;
        enemy.velocityY = velocity.y;
        /** 只有近身压力才触发脱困，远处索敌不会误触发 */
        const pressureDistance = radius + this._radius + Math.max(96, this._speed * 0.6);
        if (dx * dx + dy * dy <= pressureDistance * pressureDistance) {
            this._pressureCount++;
            if (dx > Math.abs(dy) * 0.5) this._pressureSides |= 1;
            if (-dx > Math.abs(dy) * 0.5) this._pressureSides |= 2;
            if (dy > Math.abs(dx) * 0.5) this._pressureSides |= 4;
            if (-dy > Math.abs(dx) * 0.5) this._pressureSides |= 8;
        }
    }

    /** 三面受压立即突围，反复掉头或停滞则在短窗口后触发 */
    public shouldEscape(proposedX: number, proposedY: number) {
        if (this._escapeRemaining > 0) {
            this._safeElapsed = this._pressureCount === 0 ? this._safeElapsed + this._deltaTime : 0;
            if (this._safeElapsed < 0.3) return true;
            this._escapeRemaining = 0;
            this._commitRemaining = 0;
        }
        if (this._pressureCount === 0) {
            this._idleElapsed = 0;
            this._reversalCount = 0;
            return false;
        }
        this._idleElapsed = proposedX === 0 && proposedY === 0 ? this._idleElapsed + this._deltaTime : 0;
        if (proposedX * this._lastDirection.x + proposedY * this._lastDirection.y < -0.25) this._reversalCount++;
        /** 上下左右实际受压方向数 */
        let sides = this._pressureSides;
        let sideCount = 0;
        while (sides !== 0) {
            sides &= sides - 1;
            sideCount++;
        }
        if ((this._pressureCount >= 3 && sideCount >= 3) || this._stalled || this._reversalCount >= 2 || this._idleElapsed >= 0.4) {
            this._escapeRemaining = 1.2;
            this._safeElapsed = 0;
            this._reversalCount = 0;
            return true;
        }
        return false;
    }

    /** 比较十六条三段路径，脱困时不再扣追敌或拾取目标距离分 */
    public choose(directions: readonly Vec3[], collision: PlayerCollisionSystem, dangers: BattleDangerZones) {
        /** 本轮最优方向与上一承诺方向的评分 */
        let bestScore = -Infinity;
        let committedScore = -Infinity;
        /** 技能危险优先比较，不能用更宽的出口抵消技能命中 */
        let bestDangerScore = -Infinity;
        let committedDangerScore = -Infinity;
        let bestIndex = -1;
        let committedIndex = -1;
        for (let index = 0; index < directions.length; index++) {
            /** 候选完整路径评分 */
            const score = this.scorePath(directions[index], collision, dangers);
            if (score === -Infinity) continue;
            if (this._pathDangerScore > bestDangerScore
                || (this._pathDangerScore === bestDangerScore && score > bestScore)) {
                bestScore = score;
                bestDangerScore = this._pathDangerScore;
                bestIndex = index;
            }
            if (directions[index].x * this.direction.x + directions[index].y * this.direction.y > 0.999) {
                committedScore = score;
                committedDangerScore = this._pathDangerScore;
                committedIndex = index;
            }
        }
        // 承诺期只容忍很小的收益差，明显出现新危险或出口受阻时立即重选。
        if (this._commitRemaining > 0 && committedIndex !== -1
            && bestDangerScore - committedDangerScore <= 8 && bestScore - committedScore <= 20) bestIndex = committedIndex;
        if (bestIndex === -1) {
            this.direction.set(0, 0, 0);
        } else {
            if (directions[bestIndex].x * this.direction.x + directions[bestIndex].y * this.direction.y < 0.999) this._commitRemaining = 0.6;
            this.direction.set(directions[bestIndex]);
        }
    }

    /** 保存真正输出的方向，不把尚未执行的候选计入反向次数 */
    public recordDirection(direction: Vec3) {
        this._wasMoving = direction.x !== 0 || direction.y !== 0;
        if (this._wasMoving) this._lastDirection.set(direction);
    }

    /** 预测四分之三秒路径，检查沿途敌人相对运动和出口后的空间 */
    private scorePath(direction: Vec3, collision: PlayerCollisionSystem, dangers: BattleDangerZones) {
        this._current.set(this._position);
        /** 预测路径累计接触风险及终点空间 */
        let contactRisk = 0;
        let exitClearance = 160;
        let exitDensity = 0;
        /** 每段预测时长与角色碰撞分步 */
        const segmentTime = 0.25;
        const steps = Math.max(1, Math.ceil(this._speed * segmentTime / 8));
        for (let segment = 0; segment < 3; segment++) {
            this._start.set(this._current);
            this._candidate.set(this._current.x + direction.x * this._speed * segmentTime,
                this._current.y + direction.y * this._speed * segmentTime, this._current.z);
            if (collision.isDirectPathClear(this._current, this._candidate, this._radius)) this._current.set(this._candidate);
            else {
                for (let step = 0; step < steps; step++) {
                    this._candidate.set(this._current.x + direction.x * this._speed * segmentTime / steps,
                        this._current.y + direction.y * this._speed * segmentTime / steps, this._current.z);
                    collision.resolveWorldMovement(this._current, this._candidate, this._radius, this._current);
                }
            }
            /** 当前段碰撞修正后的实际速度 */
            const velocityX = (this._current.x - this._start.x) / segmentTime;
            const velocityY = (this._current.y - this._start.y) / segmentTime;
            for (let index = 0; index < this._enemyCount; index++) {
                /** 敌人在该段起点相对玩家的位置和速度 */
                const enemy = this._enemies[index];
                const dx = enemy.x + enemy.velocityX * segment * segmentTime - this._start.x;
                const dy = enemy.y + enemy.velocityY * segment * segmentTime - this._start.y;
                const vx = enemy.velocityX - velocityX;
                const vy = enemy.velocityY - velocityY;
                const speedSq = vx * vx + vy * vy;
                /** 连续线段上的最近接触时刻，避免跳过窄缝中的敌人 */
                const time = speedSq === 0 ? 0 : Math.max(0, Math.min(segmentTime, -(dx * vx + dy * vy) / speedSq));
                const clearance = Math.hypot(dx + vx * time, dy + vy * time) - enemy.radius - this._radius;
                contactRisk += Math.max(0, 8 - clearance);
                if (segment === 2) {
                    /** 路径终点的可活动空间和敌人密度 */
                    const finalClearance = Math.hypot(dx + vx * segmentTime, dy + vy * segmentTime) - enemy.radius - this._radius;
                    exitClearance = Math.min(exitClearance, finalClearance);
                    exitDensity += 1 / (1 + Math.max(0, finalClearance) / 80);
                }
            }
        }
        /** 没有实际位移的方向不作为突围出口 */
        const displacement = Vec3.distance(this._position, this._current);
        if (displacement < Math.max(2, this._speed * 0.05)) return -Infinity;
        /** 先比较真实技能风险，再比较通道；身体接触使用上面的相对运动预测 */
        this._pathDangerScore = dangers.score(this._position.x, this._position.y,
            (this._current.x - this._position.x) / 0.75, (this._current.y - this._position.y) / 0.75, this._radius, false);
        return -contactRisk * 40 + exitClearance * 2 - exitDensity * 8 + displacement * 0.3;
    }
}
