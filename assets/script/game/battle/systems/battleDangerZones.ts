/** 提供当前有效伤害区域的技能或弹丸 */
export interface BattleDangerSource {
    /** 将当前危险区域写入复用缓冲 */
    collectAutoPlayDangers(zones: BattleDangerZones): void;
}

/** 托管使用的逻辑危险区域，与表现节点生命周期无关 */
interface DangerZone {
    /** 区域类型 */
    shape: 'circle' | 'ring' | 'box' | 'projectile' | 'avoidance' | 'unit';
    /** 中心横坐标 */
    x: number;
    /** 中心纵坐标 */
    y: number;
    /** 外半径或矩形半宽 */
    radius: number;
    /** 内半径或矩形半高 */
    inner: number;
    /** 矩形局部横轴的世界横向分量 */
    axisX: number;
    /** 矩形局部横轴的世界纵向分量 */
    axisY: number;
    /** 生效前剩余秒数，弹丸表示剩余飞行时间 */
    remaining: number;
    /** 弹丸横向速度 */
    velocityX: number;
    /** 弹丸纵向速度 */
    velocityY: number;
}

/** 每轮复用区域记录，候选方向评分时不分配对象 */
export class BattleDangerZones {
    /** 技能和弹丸在玩家碰撞边缘之外额外预留的安全距离 */
    private readonly _skillSafetyMargin = 16;
    /** 已分配的区域对象池 */
    private readonly _zones: DangerZone[] = [];
    /** 本轮有效区域数量 */
    private _count = 0;
    /** 本轮角色坐标与可达范围，用于排除远处技能 */
    private _centerX = 0;
    private _centerY = 0;
    private _reach = Infinity;

    /** 只保留本轮候选移动可能接触的区域 */
    public begin(x: number, y: number, reach: number) {
        this._count = 0;
        this._centerX = x;
        this._centerY = y;
        this._reach = reach;
    }

    /** 开始下一轮收集 */
    public clear() {
        this._count = 0;
        this._reach = Infinity;
    }

    /** 添加圆形或圆环预警 */
    public circle(x: number, y: number, radius: number, remaining: number, inner = 0) {
        if (Math.hypot(x - this._centerX, y - this._centerY) > radius + this._reach + this._skillSafetyMargin) return;
        /** 本轮复用区域 */
        const zone = this.next();
        zone.shape = inner > 0 ? 'ring' : 'circle';
        zone.x = x;
        zone.y = y;
        zone.radius = radius;
        zone.inner = inner;
        zone.remaining = remaining;
    }

    /** 精英和首领的近身避让区，评分低于真实伤害区域 */
    public avoidanceCircle(x: number, y: number, radius: number) {
        if (Math.hypot(x - this._centerX, y - this._centerY) > radius + this._reach) return;
        /** 本轮复用的持续避让区域 */
        const zone = this.next();
        zone.shape = 'avoidance';
        zone.x = x;
        zone.y = y;
        zone.radius = radius;
        zone.remaining = 0.3;
    }

    /** 单位身体与技能伤害分开记录，脱困时身体接触由动态路径预测负责 */
    public unitCircle(x: number, y: number, radius: number) {
        if (Math.hypot(x - this._centerX, y - this._centerY) > radius + this._reach) return;
        /** 本轮复用的单位身体区域 */
        const zone = this.next();
        zone.shape = 'unit';
        zone.x = x;
        zone.y = y;
        zone.radius = radius;
        zone.remaining = 0;
    }

    /** 添加有向矩形，方向为矩形长轴 */
    public box(x: number, y: number, directionX: number, directionY: number, length: number, width: number, remaining: number) {
        if (Math.hypot(x - this._centerX, y - this._centerY) > Math.hypot(length, width) * 0.5 + this._reach + this._skillSafetyMargin) return;
        /** 本轮复用区域 */
        const zone = this.next();
        zone.shape = 'box';
        zone.x = x;
        zone.y = y;
        zone.radius = length * 0.5;
        zone.inner = width * 0.5;
        zone.axisX = directionX;
        zone.axisY = directionY;
        zone.remaining = remaining;
    }

    /** 添加移动弹丸，评分时计算相对运动的最近接触 */
    public projectile(x: number, y: number, radius: number, velocityX: number, velocityY: number, remaining: number) {
        /** 本轮复用区域 */
        const zone = this.next();
        zone.shape = 'projectile';
        zone.x = x;
        zone.y = y;
        zone.radius = radius;
        zone.velocityX = velocityX;
        zone.velocityY = velocityY;
        zone.remaining = remaining;
    }

    /** 计算候选速度造成的危险分值，负值越大越危险 */
    public score(x: number, y: number, velocityX: number, velocityY: number, heroRadius: number, includeProximity = true) {
        /** 所有危险区域的累计惩罚 */
        let score = 0;
        for (let index = 0; index < this._count; index++) {
            /** 当前危险区域 */
            const zone = this._zones[index];
            if (!includeProximity && (zone.shape === 'avoidance' || zone.shape === 'unit')) continue;
            /** 候选轨迹与区域之间的安全余量 */
            let clearance: number;
            if (zone.shape === 'projectile') {
                /** 弹丸相对角色的位置 */
                const dx = zone.x - x;
                const dy = zone.y - y;
                /** 弹丸相对候选移动的速度 */
                const vx = zone.velocityX - velocityX;
                const vy = zone.velocityY - velocityY;
                /** 相对速度平方 */
                const speedSq = vx * vx + vy * vy;
                /** 未来半秒内的最近接触时刻，不能超过弹丸寿命 */
                const time = speedSq === 0 ? 0 : Math.max(0, Math.min(0.5, zone.remaining, -(dx * vx + dy * vy) / speedSq));
                clearance = Math.hypot(dx + vx * time, dy + vy * time) - zone.radius - heroRadius;
            } else {
                /** 提前朝安全边界移动，宽范围技能也能获得逃离梯度 */
                const time = Math.min(0.5, Math.max(0.1, zone.remaining));
                /** 预测位置相对区域中心的偏移 */
                const dx = x + velocityX * time - zone.x;
                const dy = y + velocityY * time - zone.y;
                if (zone.shape === 'box') {
                    /** 矩形两条轴上的有符号距离 */
                    const qx = Math.abs(dx * zone.axisX + dy * zone.axisY) - zone.radius;
                    const qy = Math.abs(-dx * zone.axisY + dy * zone.axisX) - zone.inner;
                    clearance = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - heroRadius;
                } else {
                    /** 圆心距离 */
                    const distance = Math.hypot(dx, dy);
                    clearance = zone.shape === 'ring'
                        ? Math.max(zone.inner - distance, distance - zone.radius) - heroRadius
                        : distance - zone.radius - heroRadius;
                }
            }
            /** 怪物本体沿用原有余量，技能和弹丸提前避让 */
            const safetyMargin = zone.shape === 'avoidance' || zone.shape === 'unit' ? 8 : this._skillSafetyMargin;
            // 临近生效的技能优先级更高。
            if (clearance < safetyMargin) score += (clearance - safetyMargin) * (zone.shape === 'avoidance' ? 4
                : zone.shape === 'projectile' ? 40 : 8 + 8 / Math.max(0.2, zone.remaining));
        }
        return score;
    }

    /** 获取下一条复用记录 */
    private next() {
        if (this._count === this._zones.length) {
            this._zones.push({ shape: 'circle', x: 0, y: 0, radius: 0, inner: 0,
                axisX: 1, axisY: 0, remaining: 0, velocityX: 0, velocityY: 0 });
        }
        return this._zones[this._count++];
    }
}
