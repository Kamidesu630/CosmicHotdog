import { _decorator } from 'cc';
import { BaseWindow } from '../../../../../framework/base/baseWindow';
import {
    BattleSkillCastResult,
    BattleSkillPrefabConfigPreview,
    BattleSkillSourceRuntime,
    BattleSkillScriptProjectileResult,
} from '../battleSkillTypes';
import { BattleFrameTimer } from '../battleFrameTimer';

const { ccclass } = _decorator;

/** 技能预制体配置基类 */
@ccclass('BaseSkillConfig')
export abstract class BaseSkillConfig extends BaseWindow {
    /** 构建当前预制体配置快照 */
    public abstract buildPrefabConfigPreview(): BattleSkillPrefabConfigPreview;

    /** 绑定战斗帧计时器 */
    public bindBattleFrameTimer?(timer: BattleFrameTimer): void;

    /** 当前技能是否完全由脚本自身管理自动释放循环 */
    public isSelfManagedAutoSkill?(): boolean;

    /** 技能来源注册后的常驻表现入口 */
    public onSkillSourceRegistered?(
        skillSource: BattleSkillSourceRuntime,
    ): Promise<void>;

    /** 技能来源注销前的常驻表现清理入口 */
    public onSkillSourceUnregistered?(
        skillSource: BattleSkillSourceRuntime,
    ): void;

    /** 技能来源所属单位击杀敌人后的回调 */
    public onKillEnemy?(
        skillSource: BattleSkillSourceRuntime,
        killCount: number,
    ): Promise<void> | void;

    /** 是否在注册后立刻进入冷却，而不是直接获得一次可释放次数 */
    public shouldStartCooldownOnRegister?(
        skillSource: BattleSkillSourceRuntime,
    ): boolean;

    /** 无目标时是否允许本次投射物技能继续释放 */
    public canCastWithoutTarget?(
        skillSource: BattleSkillSourceRuntime,
    ): boolean;

    /** 技能整体开始前的表现入口 */
    public onCastStart?(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
    ): Promise<void>;

    /** 技能整体结束后的表现入口 */
    public onCastEnd?(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
    ): Promise<void>;

    /** 执行一次技能脚本自定义释放 */
    public cast?(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
    ): Promise<void>;

    /** 构建单发投射物几何结果 */
    public buildProjectileResult?(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        projectileIndex: number,
        waveIndex: number,
    ): BattleSkillScriptProjectileResult;
}
