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

        switch (effectRuntime.effectKey) {
            case 'addGold':
                this.battleEffect.applyAddGold(effectRuntime);
                return;
            case 'addExp':
                this.battleEffect.applyAddExp(effectRuntime, targetNode);
                return;
            case 'addHeal':
                this.battleEffect.applyAreaHeal(effectRuntime, targetNode);
                return;
            case 'damage':
                this.battleEffect.applyDamage(effectRuntime, targetNode);
                return;
            case 'addAttack':
                this.battleEffect.applyAttack(effectRuntime, targetNode);
                return;
            case 'addCritRate':
                this.battleEffect.applyCritRate(effectRuntime, targetNode);
                return;
            case 'addCritDamage':
                this.battleEffect.applyCritDamage(effectRuntime, targetNode);
                return;
            case 'addMaxHp':
                this.battleEffect.applyMaxHp(effectRuntime, targetNode);
                return;
            case 'addArmor':
                this.battleEffect.applyArmor(effectRuntime, targetNode);
                return;
            case 'addMoveSpeed':
                this.battleEffect.applyMoveSpeed(effectRuntime, targetNode);
                return;
            case 'addAttackSpeed':
                this.battleEffect.applyAttackSpeed(effectRuntime, targetNode);
                return;
            case 'addAttackRange':
                this.battleEffect.applyAttackRange(effectRuntime, targetNode);
                return;
            case 'addSkillRange':
                this.battleEffect.applySkillRange(effectRuntime, targetNode);
                return;
            case 'addDuration':
                this.battleEffect.applyDuration(effectRuntime, targetNode);
                return;
            case 'addCooldownReduce':
                this.battleEffect.applyCooldownReduce(effectRuntime, targetNode);
                return;
            case 'addProjectileCount':
                this.battleEffect.applyProjectileCount(effectRuntime, targetNode);
                return;
            case 'addProjectileSpeed':
                this.battleEffect.applyProjectileSpeed(effectRuntime, targetNode);
                return;
            case 'addExpGain':
                this.battleEffect.applyExpGain(effectRuntime, targetNode);
                return;
            case 'addPickupRange':
                this.battleEffect.applyPickupRange(effectRuntime, targetNode);
                return;
            case 'addAttackPct':
                this.battleEffect.applyAttackPercent(effectRuntime, targetNode);
                return;
            case 'addCritRatePct':
                this.battleEffect.applyCritRatePercent(effectRuntime, targetNode);
                return;
            case 'addCritDamagePct':
                this.battleEffect.applyCritDamagePercent(effectRuntime, targetNode);
                return;
            case 'addMaxHpPct':
                this.battleEffect.applyMaxHpPercent(effectRuntime, targetNode);
                return;
            case 'addArmorPct':
                this.battleEffect.applyArmorPercent(effectRuntime, targetNode);
                return;
            case 'addMoveSpeedPct':
                this.battleEffect.applyMoveSpeedPercent(effectRuntime, targetNode);
                return;
            case 'addAttackSpeedPct':
                this.battleEffect.applyAttackSpeedPercent(effectRuntime, targetNode);
                return;
            case 'addAttackRangePct':
                this.battleEffect.applyAttackRangePercent(effectRuntime, targetNode);
                return;
            case 'addSkillRangePct':
                this.battleEffect.applySkillRangePercent(effectRuntime, targetNode);
                return;
            case 'addDurationPct':
                this.battleEffect.applyDurationPercent(effectRuntime, targetNode);
                return;
            case 'addCooldownReducePct':
                this.battleEffect.applyCooldownReducePercent(effectRuntime, targetNode);
                return;
            case 'addProjectileCountPct':
                this.battleEffect.applyProjectileCountPercent(effectRuntime, targetNode);
                return;
            case 'addProjectileSpeedPct':
                this.battleEffect.applyProjectileSpeedPercent(effectRuntime, targetNode);
                return;
            case 'addExpGainPct':
                this.battleEffect.applyExpGainPercent(effectRuntime, targetNode);
                return;
            case 'addPickupRangePct':
                this.battleEffect.applyPickupRangePercent(effectRuntime, targetNode);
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
