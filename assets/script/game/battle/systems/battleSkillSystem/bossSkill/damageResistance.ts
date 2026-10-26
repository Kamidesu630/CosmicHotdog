import { _decorator, Node } from 'cc';
import { BaseEnemySkill } from './baseEnemySkill';

/** 引擎组件注册装饰器 */
const { ccclass } = _decorator;

/** 伤害减免被动技能：出生注册、死亡或回收撤销，不参与主动技能轮询。 */
@ccclass('DamageResistance')
export class DamageResistance extends BaseEnemySkill {
    /** 被减免的伤害类型 */
    public configDamageType: 'MELEE' | 'RANGED' = 'MELEE';
    /** 对应类型的伤害减免百分比 */
    public configReductionPercent = 0;
    /** 当前是否已向所属单位注册修正 */
    private _isApplied = false;

    public initializeEnemySkillConfig(skillId: number) {
        this.configSkillId = skillId;
    }

    protected addListener() {
        super.addListener();
        if ((this.configDamageType !== 'MELEE' && this.configDamageType !== 'RANGED')
            || !Number.isFinite(this.configReductionPercent) || this.configReductionPercent < 0 || this.configReductionPercent > 100) {
            throw new Error('[DamageResistance] 被动减伤配置非法: skillId=' + this.configSkillId);
        }
        this.caster.unitStats.setDamageTypeMultiplier(this, this.configDamageType, 1 - this.configReductionPercent / 100);
        this._isApplied = true;
        this.enabled = false;
    }

    public triggerByTargetNode(targetNode: Node): Promise<boolean> {
        throw new Error('[DamageResistance] 被动技能不能主动施放: skillId=' + this.configSkillId);
    }

    public cancelSkill() {
        if (this._isApplied) {
            this.caster.unitStats.removeDamageTypeMultiplier(this);
            this._isApplied = false;
        }
        this.enabled = false;
    }
}
