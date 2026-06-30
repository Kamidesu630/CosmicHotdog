/**
 * 单位状态枚举
 */
export enum UnitStatus {
    /** 待机 */
    IDLE = 0,
    /** 追击 */
    CHASE = 1,
    /** 攻击 */
    ATTACK = 2,
    /** 死亡 */
    DIE = 3,
}
