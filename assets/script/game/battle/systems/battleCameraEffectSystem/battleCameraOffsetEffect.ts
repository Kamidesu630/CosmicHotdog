import { Vec3 } from 'cc';

/** 位移类镜头效果统一接口 */
export interface BattleCameraOffsetEffect {
    /** 当前效果是否已经结束 */
    readonly isFinished: boolean;

    /** 初始化或重置效果运行时 */
    reset(): void;

    /** 推进效果时间 */
    update(dt: number): void;

    /** 将本效果偏移量叠加到镜头偏移缓存 */
    accumulateOffset(outOffset: Vec3): void;
}
