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
    PROJECTILE = 'projectile',
    DASH = 'dash',
    AREA = 'area',
}

/** 技能触发运行时状态 */
export interface BattleSkillTriggerState {
    elapsedTime: number;
    killEnemyCount: number;
    readyCastCount: number;
    activeCooldownDuration: number;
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
