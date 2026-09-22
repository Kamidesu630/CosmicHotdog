import { Vec3 } from 'cc';

/** 性能测试期间强制怪物直线追击，并暂停局部流场更新 */
export const MONSTER_DIRECT_CHASE_PERFORMANCE_TEST = false;

/** 导航障碍变化范围访问器 */
export type NavigationChangeVisitor = (
    full: boolean,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
) => void;

/** 局部流场构建状态 */
export enum FlowFieldState {
    UNINITIALIZED,
    BUILDING,
    READY,
    INVALID_TARGET,
    BUILD_FAILED,
}

/** 当前局部方向修补状态 */
export enum FlowPatchState {
    NONE,
    BUILDING,
    READY,
    FAILED,
}

/** 单次流场方向查询结果 */
export enum FlowQueryStatus {
    VALID_DIRECTION,
    AT_TARGET,
    BLOCKED,
    UNREACHABLE,
    OUTSIDE,
    FLOW_NOT_READY,
    INVALID,
}

/** 普通怪物导航模式 */
export enum MonsterNavigationMode {
    DIRECT,
    FLOW,
    RECOVER,
    RECOVER_FAILED,
}

/** 局部流场对怪物移动层暴露的只读能力 */
export interface ILocalFlowField {
    readonly state: FlowFieldState;
    shouldEnter(worldPosition: Vec3): boolean;
    shouldExit(worldPosition: Vec3): boolean;
    isCurrentTarget(targetWorldPosition: Vec3): boolean;
    isWalkableAndReachable(worldPosition: Vec3): boolean;
    queryDirection(worldPosition: Vec3, outDirection: Vec3): FlowQueryStatus;
    findNearestValidPosition(worldPosition: Vec3, outPosition: Vec3): boolean;
}
