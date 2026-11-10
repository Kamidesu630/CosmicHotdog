import { _decorator } from 'cc';
import app from '../../../app';
import { UnitAttackBase } from './unitAttackBase';

const { ccclass } = _decorator;

/**
 * UnitMeleeAttack - 通用单位近战攻击脚本
 *
 * 用途
 * - 在攻击命中帧直接结算伤害；
 * - 保持近战逻辑脱离动画脚本，便于后续扩展。
 */
@ccclass('UnitMeleeAttack')
export class UnitMeleeAttack extends UnitAttackBase {
    public executeAttack() {
        /** 当前攻击目标 */
        const attackTarget = this.unitBrain.attackTarget;
        // 起手到命中帧之间目标可能死亡、回收或越界，取消本次攻击并解除行为锁。
        if (attackTarget === null) {
            this.unitController.forceAiIdleState();
            return;
        }
        /** 当前目标单位缓存 */
        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(attackTarget);
        if (targetRuntime === null) {
            this.unitController.forceAiIdleState();
            return;
        }
        if (this.unitController.campId === 2) {
            app.audioMgr.playEnemyAttackClip();
        }
        targetRuntime.stats.takeDamage(this.unitStats.attack, this.node);
    }
}
