import { EntryLevelRuntime, EntryRuntime } from '../../../../cfg/entryRuntimeData';
import { WeaponEntryLevelRuntime, WeaponEntryRuntime } from '../../../../cfg/weaponEntryRuntimeData';
import { ColorAffixRuntime } from '../../../../cfg/colorAffixRuntimeData';

/** 属性词条候选数据 */
export interface StatsEntryCandidate {
    /** 词条运行时数据 */
    entryRuntime: EntryRuntime;
    /** 词条等级运行时数据 */
    entryLevelRuntime: EntryLevelRuntime;
    /** 当前已拥有等级 */
    currentLevel: number;
    /** 即将展示等级 */
    nextLevel: number;
}

/** 武器词条候选数据 */
export interface WeaponEntryCandidate {
    /** 武器词条运行时数据 */
    weaponEntryRuntime: WeaponEntryRuntime;
    /** 武器词条等级运行时数据 */
    weaponEntryLevelRuntime: WeaponEntryLevelRuntime;
    /** 当前已拥有等级 */
    currentLevel: number;
    /** 即将展示等级 */
    nextLevel: number;
    /** 进化来源武器技能编号 */
    sourceWeaponSkillId: number;
}

/** 混合词条候选类型 */
export enum MixedEntryCandidateType {
    /** 属性词条 */
    stats = 1,
    /** 武器词条 */
    weapon = 2,
    /** 彩词条 */
    colorAffix = 3,
}

/** 混合词条候选数据 */
export interface MixedEntryCandidate {
    /** 候选类型 */
    type: MixedEntryCandidateType;
    /** 抽取权重 */
    weight: number;
    /** 属性词条候选 */
    statsEntryCandidate: StatsEntryCandidate | null;
    /** 武器词条候选 */
    weaponEntryCandidate: WeaponEntryCandidate | null;
    /** 彩词条候选 */
    colorAffixRuntime: ColorAffixRuntime | null;
}

/** 奖励窗口初始化参数 */
export interface EntrySelectWindowInitData {
    /** 奖励窗口模式 */
    mode: entryWindowModel;
    /** 奖励窗口标题 */
    titleText?: string;
    /** 窗口关闭完成回调 */
    onClosed?: () => void;
    /** 点击任意卡牌时是否发放当前展示的全部奖励 */
    grantAllOnCardSelect?: boolean;
}

/** 窗口模式 */
export enum entryWindowModel {
    weapon = 1,
    stats = 2,
    mixing = 3,
    /** 彩词条专用选择 */
    colorAffix = 4,
    /** 无条件进化武器专用选择 */
    advanceWeapon = 5,
}
