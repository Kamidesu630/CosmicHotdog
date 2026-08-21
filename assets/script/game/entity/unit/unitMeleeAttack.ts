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
        /** 当前目标单位缓存 */
        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(attackTarget);
        if (targetRuntime === null) {
            return;
        }
        if (this.unitController.campId === 2) {
            app.audioMgr.playEnemyAttackClip();
        }
        targetRuntime.stats.takeDamage(this.unitStats.attack, this.node);
    }
}
