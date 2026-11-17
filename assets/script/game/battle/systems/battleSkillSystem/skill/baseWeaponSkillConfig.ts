import type { WeaponFeatureKey } from '../../../../../model/weaponEquipmentFeatures';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { _decorator } from 'cc';
import app from '../../../../../app';
import { BattleSkillCastResult, BattleSkillSourceRuntime } from './baseSkillConfig';
import { BaseAutoSkillConfig } from './baseAutoSkillConfig';

const { ccclass } = _decorator;

/** 武器技能基类，统一武器施放事件与实际施放入口 */
@ccclass('BaseWeaponSkillConfig')
export abstract class BaseWeaponSkillConfig extends BaseAutoSkillConfig {
    /** 统一执行一次武器技能施放 */
    public async cast(skillSource: BattleSkillSourceRuntime, castResult?: BattleSkillCastResult) {
        this.onBeforeWeaponSkillCast(skillSource, castResult);
        app.combatData.battleSkillSystem.notifyHeroWeaponSkillCast(skillSource, castResult);
        await this.castWeaponSkill(skillSource, castResult);
    }

    /** 从当前施法者读取本技能装备特性，不读取其他技能的修正 */
    protected readEquipmentFeature(source: BattleSkillSourceRuntime, key: WeaponFeatureKey) {
        /** 已注册的施法者运行时 */
        const unit = app.combatData.unitRegistrySystem.getUnitByNode(source.casterNode);
        if (unit === null || !(unit.stats instanceof BattleAttributeStats)) throw new Error('[武器特性] 施法者属性组件缺失');
        return unit.stats.readWeaponEquipmentEffect(source.skillId, key);
    }

    /** 武器技能施放通知前的专属准备入口 */
    protected onBeforeWeaponSkillCast(_skillSource: BattleSkillSourceRuntime, _castResult?: BattleSkillCastResult) {
    }

    /** 执行武器技能自身的实际施放逻辑 */
    protected abstract castWeaponSkill(skillSource: BattleSkillSourceRuntime, castResult?: BattleSkillCastResult): Promise<void>;
}
