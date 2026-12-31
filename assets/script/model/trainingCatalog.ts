import type { TalentType } from './talentData';

/** 四线永久标识。 */
export type TrainingRoute = 'fire' | 'guard' | 'vital' | 'mobility';

/** 版本一的冻结定义。暴击率与暴伤使用百分点，其他属性使用固定值。 */
export interface TrainingPoint {
    readonly id: string;
    readonly route: TrainingRoute;
    readonly rank: number;
    readonly sourceLevel: number;
    readonly stat: TalentType;
    readonly delta: number;
    readonly threshold: number;
    /** 仅核对原表该行价格，实际报价始终按总训练次数。 */
    readonly sourcePrice: number;
}

/** 按 L1-02 验收清单冻结。不可按当前数组位置重新编号或复用旧 ID。 */
const points: TrainingPoint[] = [
    { id: 'fire.001', route: 'fire', rank: 1, sourceLevel: 1, stat: 'attack', delta: 4, threshold: 0, sourcePrice: 130 },
    { id: 'fire.002', route: 'fire', rank: 2, sourceLevel: 4, stat: 'attack', delta: 4, threshold: 0, sourcePrice: 215 },
    { id: 'fire.003', route: 'fire', rank: 3, sourceLevel: 8, stat: 'attack', delta: 4, threshold: 0, sourcePrice: 417 },
    { id: 'fire.004', route: 'fire', rank: 4, sourceLevel: 11, stat: 'attack', delta: 4, threshold: 0, sourcePrice: 622 },
    { id: 'fire.005', route: 'fire', rank: 5, sourceLevel: 16, stat: 'attack', delta: 4, threshold: 0, sourcePrice: 1052 },
    { id: 'fire.006', route: 'fire', rank: 6, sourceLevel: 19, stat: 'attack', delta: 4, threshold: 0, sourcePrice: 1356 },
    { id: 'fire.007', route: 'fire', rank: 7, sourceLevel: 22, stat: 'monsterDamageBonus', delta: 6, threshold: 21, sourcePrice: 1695 },
    { id: 'fire.008', route: 'fire', rank: 8, sourceLevel: 23, stat: 'attack', delta: 4, threshold: 0, sourcePrice: 1815 },
    { id: 'fire.009', route: 'fire', rank: 9, sourceLevel: 26, stat: 'attack', delta: 4, threshold: 0, sourcePrice: 2195 },
    { id: 'fire.010', route: 'fire', rank: 10, sourceLevel: 29, stat: 'bossDamageBonus', delta: 12, threshold: 28, sourcePrice: 2604 },
    { id: 'fire.011', route: 'fire', rank: 11, sourceLevel: 31, stat: 'critRate', delta: 0.5, threshold: 30, sourcePrice: 2894 },
    { id: 'fire.012', route: 'fire', rank: 12, sourceLevel: 32, stat: 'critDamage', delta: 10, threshold: 31, sourcePrice: 3042 },
    { id: 'fire.013', route: 'fire', rank: 13, sourceLevel: 34, stat: 'attack', delta: 4, threshold: 0, sourcePrice: 3351 },
    { id: 'fire.014', route: 'fire', rank: 14, sourceLevel: 37, stat: 'attack', delta: 8, threshold: 0, sourcePrice: 3834 },
    { id: 'fire.015', route: 'fire', rank: 15, sourceLevel: 41, stat: 'attack', delta: 8, threshold: 0, sourcePrice: 4520 },
    { id: 'fire.016', route: 'fire', rank: 16, sourceLevel: 44, stat: 'attack', delta: 8, threshold: 0, sourcePrice: 5063 },
    { id: 'fire.017', route: 'fire', rank: 17, sourceLevel: 49, stat: 'attack', delta: 8, threshold: 0, sourcePrice: 6023 },
    { id: 'fire.018', route: 'fire', rank: 18, sourceLevel: 52, stat: 'attack', delta: 8, threshold: 0, sourcePrice: 6632 },
    { id: 'fire.019', route: 'fire', rank: 19, sourceLevel: 55, stat: 'monsterDamageBonus', delta: 12, threshold: 54, sourcePrice: 7263 },
    { id: 'fire.020', route: 'fire', rank: 20, sourceLevel: 56, stat: 'attack', delta: 8, threshold: 0, sourcePrice: 7479 },
    { id: 'fire.021', route: 'fire', rank: 21, sourceLevel: 59, stat: 'attack', delta: 8, threshold: 0, sourcePrice: 8140 },
    { id: 'fire.022', route: 'fire', rank: 22, sourceLevel: 62, stat: 'bossDamageBonus', delta: 21, threshold: 61, sourcePrice: 8824 },
    { id: 'fire.023', route: 'fire', rank: 23, sourceLevel: 64, stat: 'critRate', delta: 1.5, threshold: 63, sourcePrice: 9292 },
    { id: 'fire.024', route: 'fire', rank: 24, sourceLevel: 65, stat: 'critDamage', delta: 10, threshold: 64, sourcePrice: 9530 },
    { id: 'fire.025', route: 'fire', rank: 25, sourceLevel: 67, stat: 'attack', delta: 8, threshold: 0, sourcePrice: 10013 },
    { id: 'fire.026', route: 'fire', rank: 26, sourceLevel: 70, stat: 'attack', delta: 8, threshold: 0, sourcePrice: 10754 },
    { id: 'fire.027', route: 'fire', rank: 27, sourceLevel: 74, stat: 'attack', delta: 12, threshold: 0, sourcePrice: 11775 },
    { id: 'fire.028', route: 'fire', rank: 28, sourceLevel: 77, stat: 'attack', delta: 12, threshold: 0, sourcePrice: 12564 },
    { id: 'fire.029', route: 'fire', rank: 29, sourceLevel: 82, stat: 'attack', delta: 12, threshold: 0, sourcePrice: 13926 },
    { id: 'fire.030', route: 'fire', rank: 30, sourceLevel: 85, stat: 'attack', delta: 12, threshold: 0, sourcePrice: 14770 },
    { id: 'fire.031', route: 'fire', rank: 31, sourceLevel: 88, stat: 'monsterDamageBonus', delta: 18, threshold: 87, sourcePrice: 15633 },
    { id: 'fire.032', route: 'fire', rank: 32, sourceLevel: 89, stat: 'attack', delta: 12, threshold: 0, sourcePrice: 15924 },
    { id: 'fire.033', route: 'fire', rank: 33, sourceLevel: 92, stat: 'attack', delta: 12, threshold: 0, sourcePrice: 16812 },
    { id: 'fire.034', route: 'fire', rank: 34, sourceLevel: 95, stat: 'bossDamageBonus', delta: 30, threshold: 94, sourcePrice: 17721 },
    { id: 'fire.035', route: 'fire', rank: 35, sourceLevel: 97, stat: 'critRate', delta: 2, threshold: 96, sourcePrice: 18336 },
    { id: 'fire.036', route: 'fire', rank: 36, sourceLevel: 98, stat: 'critDamage', delta: 10, threshold: 97, sourcePrice: 18647 },
    { id: 'guard.001', route: 'guard', rank: 1, sourceLevel: 3, stat: 'armor', delta: 10, threshold: 0, sourcePrice: 179 },
    { id: 'guard.002', route: 'guard', rank: 2, sourceLevel: 6, stat: 'armor', delta: 10, threshold: 0, sourcePrice: 305 },
    { id: 'guard.003', route: 'guard', rank: 3, sourceLevel: 7, stat: 'monsterDamageReduction', delta: 10, threshold: 6, sourcePrice: 358 },
    { id: 'guard.004', route: 'guard', rank: 4, sourceLevel: 10, stat: 'armor', delta: 10, threshold: 0, sourcePrice: 549 },
    { id: 'guard.005', route: 'guard', rank: 5, sourceLevel: 13, stat: 'armor', delta: 10, threshold: 0, sourcePrice: 782 },
    { id: 'guard.006', route: 'guard', rank: 6, sourceLevel: 14, stat: 'bossDamageReduction', delta: 20, threshold: 13, sourcePrice: 868 },
    { id: 'guard.007', route: 'guard', rank: 7, sourceLevel: 18, stat: 'armor', delta: 10, threshold: 0, sourcePrice: 1252 },
    { id: 'guard.008', route: 'guard', rank: 8, sourceLevel: 21, stat: 'armor', delta: 10, threshold: 0, sourcePrice: 1578 },
    { id: 'guard.009', route: 'guard', rank: 9, sourceLevel: 25, stat: 'armor', delta: 10, threshold: 0, sourcePrice: 2066 },
    { id: 'guard.010', route: 'guard', rank: 10, sourceLevel: 28, stat: 'armor', delta: 10, threshold: 0, sourcePrice: 2465 },
    { id: 'guard.011', route: 'guard', rank: 11, sourceLevel: 36, stat: 'armor', delta: 20, threshold: 0, sourcePrice: 3670 },
    { id: 'guard.012', route: 'guard', rank: 12, sourceLevel: 39, stat: 'armor', delta: 20, threshold: 0, sourcePrice: 4172 },
    { id: 'guard.013', route: 'guard', rank: 13, sourceLevel: 40, stat: 'monsterDamageReduction', delta: 20, threshold: 39, sourcePrice: 4344 },
    { id: 'guard.014', route: 'guard', rank: 14, sourceLevel: 43, stat: 'armor', delta: 20, threshold: 0, sourcePrice: 4880 },
    { id: 'guard.015', route: 'guard', rank: 15, sourceLevel: 46, stat: 'armor', delta: 20, threshold: 0, sourcePrice: 5439 },
    { id: 'guard.016', route: 'guard', rank: 16, sourceLevel: 47, stat: 'bossDamageReduction', delta: 30, threshold: 46, sourcePrice: 5632 },
    { id: 'guard.017', route: 'guard', rank: 17, sourceLevel: 51, stat: 'armor', delta: 20, threshold: 0, sourcePrice: 6426 },
    { id: 'guard.018', route: 'guard', rank: 18, sourceLevel: 54, stat: 'armor', delta: 20, threshold: 0, sourcePrice: 7050 },
    { id: 'guard.019', route: 'guard', rank: 19, sourceLevel: 58, stat: 'armor', delta: 20, threshold: 0, sourcePrice: 7917 },
    { id: 'guard.020', route: 'guard', rank: 20, sourceLevel: 61, stat: 'armor', delta: 20, threshold: 0, sourcePrice: 8594 },
    { id: 'guard.021', route: 'guard', rank: 21, sourceLevel: 69, stat: 'armor', delta: 20, threshold: 0, sourcePrice: 10504 },
    { id: 'guard.022', route: 'guard', rank: 22, sourceLevel: 72, stat: 'armor', delta: 30, threshold: 0, sourcePrice: 11260 },
    { id: 'guard.023', route: 'guard', rank: 23, sourceLevel: 73, stat: 'monsterDamageReduction', delta: 30, threshold: 72, sourcePrice: 11517 },
    { id: 'guard.024', route: 'guard', rank: 24, sourceLevel: 76, stat: 'armor', delta: 30, threshold: 0, sourcePrice: 12299 },
    { id: 'guard.025', route: 'guard', rank: 25, sourceLevel: 79, stat: 'armor', delta: 30, threshold: 0, sourcePrice: 13103 },
    { id: 'guard.026', route: 'guard', rank: 26, sourceLevel: 80, stat: 'bossDamageReduction', delta: 40, threshold: 79, sourcePrice: 13376 },
    { id: 'guard.027', route: 'guard', rank: 27, sourceLevel: 84, stat: 'armor', delta: 30, threshold: 0, sourcePrice: 14487 },
    { id: 'guard.028', route: 'guard', rank: 28, sourceLevel: 87, stat: 'armor', delta: 30, threshold: 0, sourcePrice: 15342 },
    { id: 'guard.029', route: 'guard', rank: 29, sourceLevel: 91, stat: 'armor', delta: 30, threshold: 0, sourcePrice: 16515 },
    { id: 'guard.030', route: 'guard', rank: 30, sourceLevel: 94, stat: 'armor', delta: 30, threshold: 0, sourcePrice: 17416 },
    { id: 'vital.001', route: 'vital', rank: 1, sourceLevel: 2, stat: 'maxHp', delta: 100, threshold: 0, sourcePrice: 150 },
    { id: 'vital.002', route: 'vital', rank: 2, sourceLevel: 5, stat: 'maxHp', delta: 100, threshold: 0, sourcePrice: 257 },
    { id: 'vital.003', route: 'vital', rank: 3, sourceLevel: 9, stat: 'maxHp', delta: 100, threshold: 0, sourcePrice: 480 },
    { id: 'vital.004', route: 'vital', rank: 4, sourceLevel: 12, stat: 'maxHp', delta: 100, threshold: 0, sourcePrice: 700 },
    { id: 'vital.005', route: 'vital', rank: 5, sourceLevel: 15, stat: 'healthRegen', delta: 2, threshold: 14, sourcePrice: 958 },
    { id: 'vital.006', route: 'vital', rank: 6, sourceLevel: 17, stat: 'maxHp', delta: 100, threshold: 0, sourcePrice: 1150 },
    { id: 'vital.007', route: 'vital', rank: 7, sourceLevel: 20, stat: 'maxHp', delta: 100, threshold: 0, sourcePrice: 1466 },
    { id: 'vital.008', route: 'vital', rank: 8, sourceLevel: 24, stat: 'maxHp', delta: 100, threshold: 0, sourcePrice: 1938 },
    { id: 'vital.009', route: 'vital', rank: 9, sourceLevel: 27, stat: 'maxHp', delta: 100, threshold: 0, sourcePrice: 2328 },
    { id: 'vital.010', route: 'vital', rank: 10, sourceLevel: 30, stat: 'healthRegen', delta: 2, threshold: 29, sourcePrice: 2747 },
    { id: 'vital.011', route: 'vital', rank: 11, sourceLevel: 35, stat: 'maxHp', delta: 100, threshold: 0, sourcePrice: 3509 },
    { id: 'vital.012', route: 'vital', rank: 12, sourceLevel: 38, stat: 'maxHp', delta: 150, threshold: 0, sourcePrice: 4001 },
    { id: 'vital.013', route: 'vital', rank: 13, sourceLevel: 42, stat: 'maxHp', delta: 150, threshold: 0, sourcePrice: 4698 },
    { id: 'vital.014', route: 'vital', rank: 14, sourceLevel: 45, stat: 'maxHp', delta: 150, threshold: 0, sourcePrice: 5250 },
    { id: 'vital.015', route: 'vital', rank: 15, sourceLevel: 48, stat: 'healthRegen', delta: 3, threshold: 47, sourcePrice: 5826 },
    { id: 'vital.016', route: 'vital', rank: 16, sourceLevel: 50, stat: 'maxHp', delta: 150, threshold: 0, sourcePrice: 6224 },
    { id: 'vital.017', route: 'vital', rank: 17, sourceLevel: 53, stat: 'maxHp', delta: 150, threshold: 0, sourcePrice: 6839 },
    { id: 'vital.018', route: 'vital', rank: 18, sourceLevel: 57, stat: 'maxHp', delta: 150, threshold: 0, sourcePrice: 7697 },
    { id: 'vital.019', route: 'vital', rank: 19, sourceLevel: 60, stat: 'maxHp', delta: 150, threshold: 0, sourcePrice: 8366 },
    { id: 'vital.020', route: 'vital', rank: 20, sourceLevel: 63, stat: 'healthRegen', delta: 3, threshold: 62, sourcePrice: 9057 },
    { id: 'vital.021', route: 'vital', rank: 21, sourceLevel: 68, stat: 'maxHp', delta: 150, threshold: 0, sourcePrice: 10258 },
    { id: 'vital.022', route: 'vital', rank: 22, sourceLevel: 71, stat: 'maxHp', delta: 200, threshold: 0, sourcePrice: 11006 },
    { id: 'vital.023', route: 'vital', rank: 23, sourceLevel: 75, stat: 'maxHp', delta: 200, threshold: 0, sourcePrice: 12036 },
    { id: 'vital.024', route: 'vital', rank: 24, sourceLevel: 78, stat: 'maxHp', delta: 200, threshold: 0, sourcePrice: 12833 },
    { id: 'vital.025', route: 'vital', rank: 25, sourceLevel: 81, stat: 'healthRegen', delta: 4, threshold: 80, sourcePrice: 13649 },
    { id: 'vital.026', route: 'vital', rank: 26, sourceLevel: 83, stat: 'maxHp', delta: 200, threshold: 0, sourcePrice: 14205 },
    { id: 'vital.027', route: 'vital', rank: 27, sourceLevel: 86, stat: 'maxHp', delta: 200, threshold: 0, sourcePrice: 15056 },
    { id: 'vital.028', route: 'vital', rank: 28, sourceLevel: 90, stat: 'maxHp', delta: 200, threshold: 0, sourcePrice: 16218 },
    { id: 'vital.029', route: 'vital', rank: 29, sourceLevel: 93, stat: 'maxHp', delta: 200, threshold: 0, sourcePrice: 17114 },
    { id: 'vital.030', route: 'vital', rank: 30, sourceLevel: 96, stat: 'healthRegen', delta: 4, threshold: 95, sourcePrice: 18027 },
    { id: 'vital.031', route: 'vital', rank: 31, sourceLevel: 100, stat: 'healthRegen', delta: 4, threshold: 99, sourcePrice: 19275 },
    { id: 'mobility.001', route: 'mobility', rank: 1, sourceLevel: 33, stat: 'moveSpeed', delta: 5, threshold: 32, sourcePrice: 3195 },
    { id: 'mobility.002', route: 'mobility', rank: 2, sourceLevel: 66, stat: 'moveSpeed', delta: 5, threshold: 65, sourcePrice: 9771 },
    { id: 'mobility.003', route: 'mobility', rank: 3, sourceLevel: 99, stat: 'moveSpeed', delta: 5, threshold: 98, sourcePrice: 18960 },
];

/** 对外提供只读清单，加载时不生成 ID 或推导等级。 */
export const TRAINING_V1 = Object.freeze(points.map(point => Object.freeze(point)));
