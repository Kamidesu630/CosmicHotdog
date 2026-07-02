import { Node, Vec3 } from 'cc';
import { BaseSkillConfig } from './skill/baseSkillConfig';

/** 技能目标阵营关系 */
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

/** 技能触发状态 */
export interface BattleSkillTriggerState {
    /** 已累计经过时间 */
    elapsedTime: number;
    /** 已击杀数量 */
    killEnemyCount: number;
    /** 就绪施法次数 */
    readyCastCount: number;
    /** 当前主动冷却时长 */
    activeCooldownDuration: number;
    /** 当前是否正在施法 */
    isCasting: boolean;
}

/** 技能预制体预览配置 */
export interface BattleSkillPrefabConfigPreview {
    /** 技能编号 */
    skillId: number;
    /** 技能名称 */
    skillName: string;
    /** 技能图标路径 */
    iconPath: string;
    /** 技能描述 */
    desc: string;
    /** 是否可升级 */
    isUpgrade: boolean;
    /** 施法模式 */
    castMode: string;
    /** 资源分包名 */
    bundleName: string;
    /** 目标关系 */
    targetRelation?: string;
    /** 额外配置字段 */
    [key: string]: unknown;
}

/** 技能运行时来源配置 */
export interface BattleSkillSourceRuntime {
    /** 来源唯一键 */
    sourceKey: string;
    /** 施法者节点 */
    casterNode: Node;
    /** 阵营编号 */
    campId: number;
    /** 技能编号 */
    skillId: number;
    /** 技能预览配置 */
    skillPreview: BattleSkillPrefabConfigPreview;
    /** 技能脚本实例 */
    skillConfig: BaseSkillConfig;
    /** 技能等级 */
    skillLevel: number;
    /** 当前瞄准方向 */
    manualAimDirection: Vec3;
    /** 触发状态 */
    triggerState: BattleSkillTriggerState;
}

/** 技能施法几何结果 */
export interface BattleSkillCastResult {
    /** 施法中心节点 */
    centerNode: Node;
    /** 施法中心世界坐标 */
    centerWorldPosition: Vec3;
    /** 目标节点 */
    targetNode: Node | null;
    /** 目标世界坐标 */
    targetWorldPosition: Vec3;
    /** 施法方向 */
    castDirection: Vec3;
}

/** 单发投射物几何结果 */
export interface BattleSkillScriptProjectileResult {
    /** 出生世界坐标 */
    spawnWorldPosition: Vec3;
    /** 落点世界坐标 */
    landingWorldPosition: Vec3;
    /** 朝向方向 */
    direction: Vec3;
    /** 是否存在落点 */
    hasLandingPoint: boolean;
}
