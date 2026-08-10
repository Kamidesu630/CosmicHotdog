import { _decorator } from 'cc';
import app from '../../../../../app';
import { AppEventType } from '../../../../../appEventType';
import { BattleSkillCastResult, BattleSkillSourceRuntime } from './baseSkillConfig';
import { BaseAutoSkillConfig } from './baseAutoSkillConfig';

const { ccclass } = _decorator;

/** 武器技能基类，统一武器施放事件与实际施放入口 */
@ccclass('BaseWeaponSkillConfig')
export abstract class BaseWeaponSkillConfig extends BaseAutoSkillConfig {
    /** 统一执行一次武器技能施放 */
    public async cast(skillSource: BattleSkillSourceRuntime, castResult?: BattleSkillCastResult) {
        this.onBeforeWeaponSkillCast(skillSource, castResult);
        app.notification.emit(AppEventType.HERO_WEAPON_SKILL_CAST_EVENT, skillSource.skillId, skillSource.casterNode);
        await this.castWeaponSkill(skillSource, castResult);
    }

    /** 武器技能施放通知前的专属准备入口 */
    protected onBeforeWeaponSkillCast(_skillSource: BattleSkillSourceRuntime, _castResult?: BattleSkillCastResult) {
    }

    /** 执行武器技能自身的实际施放逻辑 */
    protected abstract castWeaponSkill(skillSource: BattleSkillSourceRuntime, castResult?: BattleSkillCastResult): Promise<void>;
}
