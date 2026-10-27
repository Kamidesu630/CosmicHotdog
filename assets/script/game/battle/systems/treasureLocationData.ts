/** 同一种来源的完整定位配置，不拼接不同来源的范围与精度 */
export interface TreasureLocationProfile {
    /** 是否按固定周期探测，无目标也消耗本轮间隔；宝图不启用 */
    periodic?: boolean;
    /** 首次提示前等待的战斗秒数 */
    initialDelay: number;
    /** 成功提示后的冷却秒数 */
    cooldown: number;
    /** 达到最高精度的距离 */
    nearDistance: number;
    /** 最大探测距离 */
    maxDistance: number;
    /** 单次按距离排序提示的宝箱数量 */
    maxTargets: number;
    /** 近距离背景横向缩放 */
    minBgScaleX: number;
    /** 最远距离背景横向缩放 */
    maxBgScaleX: number;
    /** 最宽弧线允许的最大偏差角度 */
    maxErrorDeg: number;
    /** 宽度收窄时偏差衰减的指数 */
    errorScalePower: number;
    /** 配置冲突时的精度优先级，越大越优先 */
    priority: number;
}

/** 定位目标只依赖宝箱记录，地块卸载不会使其失效 */
export interface TreasureLocationTarget {
    /** 宝箱所在的地块键 */
    chunkKey: string;
    /** 追加宝箱编号，零表示普通地块宝箱 */
    extraBoxId: number;
    /** 宝箱世界横坐标 */
    x: number;
    /** 宝箱世界纵坐标 */
    y: number;
    /** 与查询时玩家位置的距离平方 */
    distanceSquared: number;
}

/** 定位来源存档，剩余冷却不受退出时长影响 */
export interface TreasureLocationSourceSave {
    /** 来源业务键 */
    key: string;
    /** 本局完整配置快照 */
    profile: TreasureLocationProfile;
    /** 剩余战斗冷却秒数 */
    remaining: number;
}

/** 本局寻宝状态 */
export interface TreasureLocationSaveData {
    /** 已绑定本局的局外宝图批次，空字符串表示没有宝图 */
    mapToken: string;
    /** 各来源的精度与冷却快照 */
    sources: TreasureLocationSourceSave[];
}

/** 配置进入系统时校验一次，错误配置直接暴露 */
export function validateTreasureLocationProfile(profile: TreasureLocationProfile) {
    for (const key of ['initialDelay', 'cooldown', 'nearDistance', 'maxDistance', 'maxTargets',
        'minBgScaleX', 'maxBgScaleX', 'maxErrorDeg', 'errorScalePower', 'priority']) {
        /** 当前待校验的配置数值 */
        const value = profile[key as keyof TreasureLocationProfile];
        if (typeof value !== 'number' || !Number.isFinite(value)) {
            throw new Error(`[TreasureLocation] 定位配置必须为有限数值: ${key}=${value}`);
        }
    }
    if (profile.initialDelay < 0 || profile.cooldown <= 0 || profile.nearDistance < 0
        || profile.maxDistance <= profile.nearDistance || !Number.isSafeInteger(profile.maxTargets)
        || profile.maxTargets <= 0 || profile.minBgScaleX <= 0 || profile.maxBgScaleX < profile.minBgScaleX
        || profile.maxErrorDeg < 0 || profile.maxErrorDeg >= 90 || profile.errorScalePower <= 0) {
        throw new Error('[TreasureLocation] 定位距离、冷却、数量或精度配置非法');
    }
}

/** 距离越远弧线越宽，宽度越小允许偏差连续趋近零 */
export function evaluateTreasureLocation(distance: number, profile: TreasureLocationProfile) {
    /** 近远距离之间的归一化位置 */
    const ratio = Math.max(0, Math.min(1, (distance - profile.nearDistance) / (profile.maxDistance - profile.nearDistance)));
    /** 平滑后的距离比例 */
    const smoothRatio = ratio * ratio * (3 - 2 * ratio);
    /** 本次动画固定的背景横向缩放 */
    const bgScaleX = profile.minBgScaleX + (profile.maxBgScaleX - profile.minBgScaleX) * smoothRatio;
    return { bgScaleX, maxErrorDeg: profile.maxErrorDeg * Math.pow(bgScaleX / profile.maxBgScaleX, profile.errorScalePower) };
}
