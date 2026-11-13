/** 最后一个常规波开始后保留的挑战秒数，与关卡倒计时共用。 */
export const BATTLE_CLEAR_EXTEND_SECOND = 30;

/** 单位出生时锁定的半场属性倍率，存档恢复时直接复用。 */
export interface EnemySpawnScaling {
    /** 生命倍率 */
    health: number;
    /** 攻击倍率 */
    attack: number;
    /** 护甲倍率 */
    armor: number;
    /** 移速倍率 */
    speed: number;
    /** 经验倍率 */
    experience: number;
}

/** 旧配置、旧存档及上半场沿用原属性。 */
export const BASE_ENEMY_SPAWN_SCALING: Readonly<EnemySpawnScaling> = Object.freeze({
    health: 1, attack: 1, armor: 1, speed: 1, experience: 1,
});

/** 校验配置或存档中的半场倍率，非法输入直接暴露。 */
export function validateEnemySpawnScaling(scaling: EnemySpawnScaling) {
    for (const key of ['health', 'attack', 'armor', 'speed', 'experience'] as const) {
        if (!Number.isFinite(scaling[key]) || scaling[key] <= 0) {
            throw new Error(`[EnemyStageBalance] 半场倍率非法: ${key}=${scaling[key]}`);
        }
    }
    return scaling;
}

/** 加载边界兼容未配置的旧关卡，数组顺序为生命、攻击、护甲、移速、经验。 */
export function readEnemySpawnScaling(values: number[] | undefined): Readonly<EnemySpawnScaling> {
    if (values === undefined) return BASE_ENEMY_SPAWN_SCALING;
    if (!Array.isArray(values) || values.length !== 5) {
        throw new Error('[EnemyStageBalance] 半场倍率必须包含生命、攻击、护甲、移速、经验五项');
    }
    return Object.freeze(validateEnemySpawnScaling({
        health: values[0], attack: values[1], armor: values[2], speed: values[3], experience: values[4],
    }));
}

/** 主线默认差四百封顶三倍，无尽传入差值上限和生命封顶；达标不额外减弱怪物。 */
export function buildCombatPowerCorrection(recommendedPower: number, heroPower: number, maxDeficit = 400, maxHealthMultiplier = 3) {
    if (!Number.isFinite(recommendedPower) || recommendedPower < 0 || !Number.isFinite(heroPower) || heroPower < 0) {
        throw new Error('[EnemyStageBalance] 推荐战力和角色战力必须为非负有限数值');
    }
    /** 固定差值避免高关卡推荐值稀释养成反馈。 */
    const progress = Math.min(maxDeficit, Math.max(0, recommendedPower - heroPower)) / maxDeficit * (maxHealthMultiplier - 1);
    return Object.freeze({ health: 1 + progress, attack: 1 + progress * 0.5 });
}

/** 仅在开局合成倍率，出生阶段直接复用，存档中的既有出生倍率不再叠加。 */
export function applyCombatPowerCorrection(scaling: Readonly<EnemySpawnScaling>, correction: Readonly<{ health: number; attack: number }>): Readonly<EnemySpawnScaling> {
    return Object.freeze({ ...scaling, health: scaling.health * correction.health, attack: scaling.attack * correction.attack });
}
