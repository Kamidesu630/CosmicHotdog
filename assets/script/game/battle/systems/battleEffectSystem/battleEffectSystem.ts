import { _decorator, Node } from 'cc';
import app from '../../../../app';
import { EffectRuntime } from '../../../../cfg/effectRuntimeData';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import { BattleEffect } from './battleEffect';

const { ccclass } = _decorator;

/** 效果执行来源上下文 */
export interface EffectApplyContext {
    sourceType: string;
    sourceId: number;
    casterNode: Node;
}

@ccclass('BattleEffectSystem')
export class BattleEffectSystem extends BaseWindow {
    /**战斗效果脚本*/
    public battleEffect: BattleEffect = null;
    constructor() {
        super();
    }

    public initUI(data?: unknown): void {
        super.initUI();
        this.battleEffect = new BattleEffect();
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
            this.battleEffect.applyAddGold(effectRuntime);
            return;
        }

        if (effectRuntime.effectKey === 'addExp') {
            this.battleEffect.applyAddExp(effectRuntime, targetNode);
            return;
        }

        if (effectRuntime.effectKey === 'addHeal') {
            this.battleEffect.applyAreaHeal(effectRuntime, targetNode);
            return;
        }

        if (effectRuntime.effectKey === 'damage') {
            this.battleEffect.applyDamage(effectRuntime, targetNode);
            return;
        }

        throw new Error(`[BattleEffectSystem] 未处理的效果类型: effectKey=${effectRuntime.effectKey}, sourceType=${context.sourceType}, sourceId=${context.sourceId}`);
    }

    /** 检查生效目标节点 */
    private ensureTargetNode(targetNode: Node) {
        if (!targetNode) {
            throw new Error('[BattleEffectSystem] targetNode 为空');
        }
    }
}
