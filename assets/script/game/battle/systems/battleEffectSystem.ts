import { _decorator, Node } from 'cc';
import app from '../../../app';
import { EffectRuntime } from '../../../cfg/effectRuntimeData';
import { BaseWindow } from '../../../framework/base/baseWindow';

const { ccclass } = _decorator;

/** 效果执行来源上下文 */
export interface EffectApplyContext {
    sourceType: string;
    sourceId: number;
    casterNode: Node;
}

@ccclass('BattleEffectSystem')
export class BattleEffectSystem extends BaseWindow {
    constructor() {
        super();
    }

    public initUI(data?: unknown): void {
        super.initUI();
    }

    /** 执行效果列表 */
    public applyEffectList(
        effectList: EffectRuntime[],
        context: EffectApplyContext,
        targetNode: Node,
    ) {
        this.ensureTargetNode(targetNode);
        for (let i = 0; i < effectList.length; i++) {
            const effectRuntime = effectList[i];
            this.applySingleEffect(effectRuntime, context, targetNode);
        }
    }

    /** 执行单条效果 */
    private applySingleEffect(
        effectRuntime: EffectRuntime,
        context: EffectApplyContext,
        targetNode: Node,
    ) {
        if (effectRuntime.duration > 0) {
            throw new Error(`[BattleEffectSystem] 暂未实现持续效果: effectKey=${effectRuntime.effectKey}, duration=${effectRuntime.duration}`);
        }

        if (effectRuntime.effectKey === 'addGold') {
            this.applyAddGold(effectRuntime);
            return;
        }

        if (effectRuntime.effectKey === 'addExp') {
            this.applyAddExp(effectRuntime, targetNode);
            return;
        }

        if (effectRuntime.effectKey === 'addHeal') {
            this.applyAreaHeal(effectRuntime, targetNode);
            return;
        }

        if (effectRuntime.effectKey === 'damage') {
            this.applyDamage(effectRuntime, targetNode);
            return;
        }

        throw new Error(`[BattleEffectSystem] 未处理的效果类型: effectKey=${effectRuntime.effectKey}, sourceType=${context.sourceType}, sourceId=${context.sourceId}`);
    }

    /** 执行加金币效果 */
    private applyAddGold(effectRuntime: EffectRuntime) {
        app.userModel.gold = app.userModel.gold + effectRuntime.value;
    }

    /** 执行加经验效果 */
    private applyAddExp(effectRuntime: EffectRuntime, targetNode: Node) {
        const unitRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (unitRuntime === null) {
            throw new Error(`[BattleEffectSystem] 经验效果目标未注册: node=${targetNode.name}`);
        }
        unitRuntime.stats.updateExperience(effectRuntime.value);
    }

    /** 执行回血效果 */
    private applyAreaHeal(effectRuntime: EffectRuntime, targetNode: Node) {
        const unitRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (unitRuntime === null) {
            throw new Error(`[BattleEffectSystem] 回血效果目标未注册: node=${targetNode.name}`);
        }
        unitRuntime.stats.heal(effectRuntime.value);
    }

    /** 执行直接伤害效果 */
    private applyDamage(effectRuntime: EffectRuntime, targetNode: Node) {
        const unitRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (unitRuntime === null) {
            throw new Error(`[BattleEffectSystem] 伤害效果目标未注册: node=${targetNode.name}`);
        }
        unitRuntime.stats.takeDamage(effectRuntime.value);
    }

    /** 检查生效目标节点 */
    private ensureTargetNode(targetNode: Node) {
        if (!targetNode) {
            throw new Error('[BattleEffectSystem] targetNode 为空');
        }
    }
}
