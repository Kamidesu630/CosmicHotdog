import { _decorator, Node } from 'cc';
import app from '../../../app';
import { EffectRuntime } from '../../../cfg/effectRuntimeData';
import { BaseWindow } from '../../../framework/base/baseWindow';

const { ccclass } = _decorator;

/** 效果执行来源上下文 */
export interface EffectApplyContext {
    /** 来源类型 */
    sourceType: string;
    /** 来源编号 */
    sourceId: number;
    /** 施法者节点 */
    casterNode: Node;
}

@ccclass('BattleEffectSystem')
export class BattleEffectSystem extends BaseWindow {
    constructor() {
        super();
    }

    public initUI(data?: any): void {
        super.initUI();
    }

    /**
     * 执行效果列表
     * @param effectList 效果运行时列表
     * - 每一项都是单条 EffectRuntime 效果结构
     * @param context 效果来源上下文，用于报错定位当前效果来源
     * @param targetNode 生效目标节点，表示这批效果作用到谁
     */
    public applyEffectList(
        /** 效果列表 */
        effectList: EffectRuntime[],
        /** 来源上下文 */
        context: EffectApplyContext,
        /** 生效目标节点 */
        targetNode: Node,
    ) {
        this.ensureTargetNode(targetNode);
        for (let i = 0; i < effectList.length; i++) {
            /** 当前效果运行时数据 */
            const effectRuntime = effectList[i];
            this.applySingleEffect(effectRuntime, context, targetNode);
        }
    }

    /** 执行单条效果 */
    private applySingleEffect(
        /** 当前效果运行时数据 */
        effectRuntime: EffectRuntime,
        /** 来源上下文 */
        context: EffectApplyContext,
        /** 生效目标节点 */
        targetNode: Node,
    ) {
        if (effectRuntime.duration > 0) {
            throw new Error(`[BattleEffectSystem] 暂未实现持续效果: effectKey=${effectRuntime.effectKey}, duration=${effectRuntime.duration}`);
        }

        if (effectRuntime.effectKey === 'addGold') {
            this.applyAddGold(effectRuntime,targetNode);
            return;
        }

        if (effectRuntime.effectKey === 'addExp') {
            this.applyAddExp(effectRuntime,targetNode);
            return;
        }

        if (effectRuntime.effectKey === 'areaHeal') {
            this.applyAreaHeal(effectRuntime, targetNode);
            return;
        }

        throw new Error(`[BattleEffectSystem] 未处理的效果类型: effectKey=${effectRuntime.effectKey}, sourceType=${context.sourceType}, sourceId=${context.sourceId}`);
    }

    /** 执行加金币效果 */
    private applyAddGold(
        /** 当前效果运行时数据 */
        effectRuntime: EffectRuntime,
        /** 生效目标节点 */
        targetNode: Node,
    ) {
        const nextGold = app.userModel.gold + effectRuntime.value;
        app.userModel.gold = nextGold;
    }

    /** 执行加经验效果 */
    private applyAddExp(
        /** 当前效果运行时数据 */
        effectRuntime: EffectRuntime,
        /** 生效目标节点 */
        targetNode: Node,
    ) {
        const unitRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        unitRuntime.stats.updateExperience(effectRuntime.value);
    }

    /** 执行回血效果 */
    private applyAreaHeal(
        /** 当前效果运行时数据 */
        effectRuntime: EffectRuntime,
        /** 生效目标节点 */
        targetNode: Node,
    ) {
        const unitRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        unitRuntime.stats.heal(effectRuntime.value);
    }

    /** 检查生效目标节点 */
    private ensureTargetNode(targetNode: Node) {
        if (!targetNode) {
            throw new Error('[BattleEffectSystem] targetNode 为空');
        }
    }

}
