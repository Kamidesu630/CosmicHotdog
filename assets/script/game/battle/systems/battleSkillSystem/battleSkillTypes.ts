import { Node, Vec3 } from 'cc';
import type { BaseSkillConfig } from './skill/baseSkillConfig';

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
    skillId: number;
    skillPreview: BattleSkillPrefabConfigPreview;
    skillConfig: BaseSkillConfig;
}

/** 技能预制体配置预览 */
export interface BattleSkillPrefabConfigPreview {
    skillId: number;
    skillName: string;
    iconPath: string;
    desc: string;
    isUpgrade: boolean;
    castMode: string;
    bundleName: string;
    targetRelation?: string;
    [key: string]: unknown;
}

/** 技能来源运行时 */
export interface BattleSkillSourceRuntime {
    sourceKey: string;
    casterNode: Node;
    campId: number;
    skillId: number;
    skillPreview: BattleSkillPrefabConfigPreview;
    skillConfig: BaseSkillConfig;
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

/** 技能脚本定制的单发投射物几何结果 */
export interface BattleSkillScriptProjectileResult {
    spawnWorldPosition: Vec3;
    landingWorldPosition: Vec3;
    direction: Vec3;
    hasLandingPoint: boolean;
}
