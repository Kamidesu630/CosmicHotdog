import { Node, Vec3 } from 'cc';
import { SkillRuntime } from '../../../../cfg/skillRuntimeData';

/** 技能目标关系 */
export enum BattleSkillTargetRelation {
    SELF = 'self',
    ALLY = 'ally',
    ALLY_EXCEPT_SELF = 'allyExceptSelf',
    ENEMY = 'enemy',
}

/** 技能施法模式 */
export enum BattleSkillCastMode {
    AUTO = 'auto',
    MANUAL = 'manual',
    PASSIVE = 'passive',
}

/** 技能执行类型 */
export enum BattleSkillCastTypeKey {
    INSTANT = 'instant',
    DOT = 'dot',
    PROJECTILE = 'projectile',
    DASH = 'dash',
    AREA = 'area',
}

/** 技能投射物出生模式 */
export enum BattleSkillProjectileSpawnMode {
    SINGLE = 'single',
    RANDOM_IN_CIRCLE = 'randomInCircle',
}

/** 技能投射物出生中心类型 */
export enum BattleSkillProjectileCenterType {
    SELF = 'self',
    TARGET = 'target',
}

/** 技能投射物初始方向模式 */
export enum BattleSkillProjectileDirectionMode {
    CAST_DIRECTION = 'castDirection',
    RANDOM = 'random',
    TO_CENTER = 'toCenter',
    TO_LANDING_POINT = 'toLandingPoint',
}

/** 技能投射物落点模式 */
export enum BattleSkillProjectileLandingPointMode {
    NONE = '',
    RANDOM_IN_CIRCLE = 'randomInCircle',
    TARGET_POSITION = 'targetPosition',
}

/** 无目标时的发射模式 */
export enum BattleSkillProjectileNoneSpawnPattern {
    NONE = '',
    ORBIT_SELF = 'self',
}

/** 技能触发运行时状态 */
export interface BattleSkillTriggerState {
    elapsedTime: number;
    killEnemyCount: number;
    readyCastCount: number;
    activeCooldownDuration: number;
    isCasting: boolean;
}

/** 技能来源注册参数 */
export interface BattleSkillSourceConfig {
    casterNode: Node;
    campId: number;
    skillRuntime: SkillRuntime;
}

/** 技能来源运行时 */
export interface BattleSkillSourceRuntime {
    sourceKey: string;
    casterNode: Node;
    campId: number;
    skillRuntime: SkillRuntime;
    skillLevel: number;
    manualAimDirection: Vec3 | null;
    triggerState: BattleSkillTriggerState;
}

/** 技能目标解析结果 */
export interface BattleSkillCastResult {
    centerNode: Node;
    centerWorldPosition: Vec3;
    targetNode: Node | null;
    targetWorldPosition: Vec3;
    castDirection: Vec3;
}

/** 特殊投射物单发几何结果 */
export interface BattleSkillSpecialProjectileResult {
    spawnWorldPosition: Vec3;
    landingWorldPosition: Vec3;
    direction: Vec3;
    hasLandingPoint: boolean;
}
