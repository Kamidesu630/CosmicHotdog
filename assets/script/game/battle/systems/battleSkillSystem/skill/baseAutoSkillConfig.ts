import { _decorator, CCFloat } from 'cc';
import { BaseSkillConfig, BattleSkillCastMode } from './baseSkillConfig';

const { ccclass, property } = _decorator;

/** 自动技能基类，统一自动触发与可升级约定 */
@ccclass('BaseAutoSkillConfig')
export abstract class BaseAutoSkillConfig extends BaseSkillConfig {
    /** 自动索敌范围 */
    @property({
        type: CCFloat,
        displayName: '索敌范围',
        tooltip: '自动技能优先锁定目标时使用的最大搜索半径；无需索敌的自动技能可保留为0',
    })
    public configSearchRange: number = 0;

    /** 自动技能固定返回自动施法 */
    protected getSkillCastMode() {
        return BattleSkillCastMode.AUTO;
    }

    /** 自动技能默认可升级 */
    protected getSkillIsUpgrade() {
        return true;
    }
}
