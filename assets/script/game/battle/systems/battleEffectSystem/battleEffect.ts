import { _decorator, Node } from 'cc';
import app from '../../../../app';
import { EffectRuntime } from '../../../../cfg/effectRuntimeData';

const { ccclass } = _decorator;

/** 效果执行来源上下文 */
export interface EffectApplyContext {
    sourceType: string;
    sourceId: number;
    casterNode: Node;
}

@ccclass('BattleEffect')
export class BattleEffect {
    /** 执行加金币效果 */
    public applyAddGold(effectRuntime: EffectRuntime) {
        app.userModel.gold = app.userModel.gold + effectRuntime.value;
    }

    /** 执行加经验效果 */
    public applyAddExp(effectRuntime: EffectRuntime, targetNode: Node) {
        const unitRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        unitRuntime.stats.updateExperience(effectRuntime.value);
    }

    /** 执行回血效果 */
    public applyAreaHeal(effectRuntime: EffectRuntime, targetNode: Node) {
        const unitRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        unitRuntime.stats.heal(effectRuntime.value);
    }

    /** 执行直接伤害效果 */
    public applyDamage(effectRuntime: EffectRuntime, targetNode: Node) {
        const unitRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        unitRuntime.stats.takeDamage(effectRuntime.value);
    }

}
