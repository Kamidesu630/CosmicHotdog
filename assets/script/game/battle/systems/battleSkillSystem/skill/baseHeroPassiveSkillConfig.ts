import { _decorator } from 'cc';
import app from '../../../../../app';
import { AppEventType } from '../../../../../appEventType';
import { BattleSkillSourceRuntime } from './baseSkillConfig';
import { BaseAutoSkillConfig } from './baseAutoSkillConfig';

const { ccclass, property } = _decorator;

/** 英雄被动技能基类，统一 HUD 展示配置 */
@ccclass('BaseHeroPassiveSkillConfig')
export abstract class BaseHeroPassiveSkillConfig extends BaseAutoSkillConfig {
    /** 是否显示被动技能进度条 */
    @property({
        displayName: '显示进度条',
        tooltip: '勾选后，HUD 被动技能按钮显示该技能的自定义进度',
    })
    public configEnablePassiveSkillProgress: boolean = false;

    /** 是否显示被动技能进度文本 */
    @property({
        displayName: '显示进度文本',
        tooltip: '勾选后，HUD 被动技能按钮显示当前充能数值与目标数值',
    })
    public configEnablePassiveSkillProgressText: boolean = false;

    /** 当前充能数值 */
    private _passiveSkillProgressValue: number = 0;

    /** 充能满盈所需数值 */
    private _passiveSkillProgressTargetValue: number = 0;

    /** 当前是否处于满盈持续状态 */
    private _isPassiveSkillProgressFull: boolean = false;

    /** 获取 HUD 被动技能进度 */
    public getPassiveSkillHudProgress() {
        if (!this.configEnablePassiveSkillProgress) {
            return 0;
        }
        if (this._isPassiveSkillProgressFull) {
            return 1;
        }
        if (this._passiveSkillProgressTargetValue <= 0) {
            return 0;
        }
        return this._passiveSkillProgressValue / this._passiveSkillProgressTargetValue;
    }

    /** 获取 HUD 被动技能进度文本 */
    public getPassiveSkillHudProgressText() {
        return `进度:${this.getPassiveSkillHudProgressValueText()}`;
    }

    /** 获取 HUD 被动技能当前值与目标值文本 */
    protected getPassiveSkillHudProgressValueText() {
        return `${this._passiveSkillProgressValue}/${this._passiveSkillProgressTargetValue}`;
    }

    /** 初始化被动技能充能状态 */
    protected initPassiveSkillProgress(skillSource: BattleSkillSourceRuntime, targetValue: number) {
        if (!this.configEnablePassiveSkillProgress) {
            return;
        }
        const safeTargetValue = targetValue | 0;
        if (safeTargetValue <= 0) {
            throw new Error(`[BaseHeroPassiveSkillConfig] 被动技能充能目标非法: skillId=${skillSource.skillId}, targetValue=${targetValue}`);
        }
        this._passiveSkillProgressValue = 0;
        this._passiveSkillProgressTargetValue = safeTargetValue;
        this._isPassiveSkillProgressFull = false;
        this.notifyPassiveSkillHudProgressChanged(skillSource);
    }

    /** 累积被动技能充能，并返回本次是否首次满盈 */
    protected accumulatePassiveSkillProgress(skillSource: BattleSkillSourceRuntime, addValue: number) {
        if (!this.configEnablePassiveSkillProgress || this._isPassiveSkillProgressFull) {
            return false;
        }
        const safeAddValue = addValue | 0;
        if (safeAddValue <= 0) {
            throw new Error(`[BaseHeroPassiveSkillConfig] 被动技能充能增量非法: skillId=${skillSource.skillId}, addValue=${addValue}`);
        }
        this._passiveSkillProgressValue += safeAddValue;
        if (this._passiveSkillProgressValue >= this._passiveSkillProgressTargetValue) {
            this._passiveSkillProgressValue = this._passiveSkillProgressTargetValue;
            this._isPassiveSkillProgressFull = true;
            this.notifyPassiveSkillHudProgressChanged(skillSource);
            return true;
        }
        this.notifyPassiveSkillHudProgressChanged(skillSource);
        return false;
    }

    /** 重置被动技能充能与满盈状态 */
    protected resetPassiveSkillProgress(skillSource: BattleSkillSourceRuntime) {
        if (!this.configEnablePassiveSkillProgress) {
            return;
        }
        this._passiveSkillProgressValue = 0;
        this._isPassiveSkillProgressFull = false;
        this.notifyPassiveSkillHudProgressChanged(skillSource);
    }

    /** 通知 HUD 刷新被动技能进度 */
    protected notifyPassiveSkillHudProgressChanged(skillSource: BattleSkillSourceRuntime) {
        app.notification.emit(AppEventType.UPDATE_HERO_PASSIVE_SKILL_PROGRESS_EVENT, skillSource.skillId);
    }

    /** 通知 HUD 播放被动技能触发反馈 */
    protected notifyPassiveSkillTriggered(skillSource: BattleSkillSourceRuntime) {
        app.notification.emit(AppEventType.PLAY_HERO_PASSIVE_SKILL_TRIGGER_EFFECT_EVENT, skillSource.skillId);
    }
}
