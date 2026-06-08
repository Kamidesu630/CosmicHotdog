import { Node, Vec3 } from 'cc';
import { SkillRuntime } from '../../../../cfg/skillRuntimeData';

/** 技能目标关系 */
export enum BattleSkillTargetRelation {
    /** 友方 */
    ALLY = 'ally',
    /** 敌方 */
    ENEMY = 'enemy',
}

/** 技能施法模式 */
export enum BattleSkillCastMode {
    /** 自动施法 */
    AUTO = 'auto',
    /** 手动施法 */
    MANUAL = 'manual',
}

/** 技能触发运行时状态 */
export interface BattleSkillTriggerState {
    /** 冷却累计时间 */
    elapsedTime: number;
    /** 击杀累计数量 */
    killEnemyCount: number;
    /** 当前可释放次数 */
    readyCastCount: number;
}

/** 技能来源注册参数 */
export interface BattleSkillSourceConfig {
    /** 施法者节点 */
    casterNode: Node;
    /** 施法者阵营 */
    campId: number;
    /** 技能运行时数据 */
    skillRuntime: SkillRuntime;
}

/** 技能来源运行时 */
export interface BattleSkillSourceRuntime {
    /** 技能来源唯一键 */
    sourceKey: string;
    /** 施法者节点 */
    casterNode: Node;
    /** 施法者阵营 */
    campId: number;
    /** 技能运行时数据 */
    skillRuntime: SkillRuntime;
    /** 技能触发状态 */
    triggerState: BattleSkillTriggerState;
}

/** 技能施法结果 */
export interface BattleSkillCastResult {
    /** 施法中心节点 */
    centerNode: Node;
    /** 施法中心世界坐标 */
    centerWorldPosition: Vec3;
    /** 主目标节点 */
    targetNode: Node;
}
