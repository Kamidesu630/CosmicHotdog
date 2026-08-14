import { _decorator, Vec3 } from 'cc';
import app from '../../../app';
import { UnitAttackBase } from './unitAttackBase';

const { ccclass } = _decorator;

/**
 * UnitMeleeAttack - 通用单位近战攻击脚本
 *
 * 用途
 * - 在攻击命中帧执行近战距离判定；
 * - 命中后直接结算伤害；
 * - 保持近战逻辑脱离动画脚本，便于后续扩展。
 */
@ccclass('UnitMeleeAttack')
export class UnitMeleeAttack extends UnitAttackBase {
    /** 近战距离计算缓存 */
    private _distanceVector: Vec3 = new Vec3();

    public executeAttack() {
        /** 当前攻击目标 */
        const attackTarget = this.unitBrain.attackTarget;
        /** 当前目标单位缓存 */
        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(attackTarget);
        if (targetRuntime === null) {
            return;
        }
        /** 当前目标受击坐标 */
        const attackTargetPosition = this.unitBrain.attackTargetPosition;
        /** 当前单位世界坐标 */
        const unitWorldPosition = this.node.getWorldPosition();
        /** 当前近战判定距离 */
        const attackRange = this.unitStats.attackRange;

        Vec3.subtract(this._distanceVector, attackTargetPosition, unitWorldPosition);
        const distance = this._distanceVector.length();
        if (distance > attackRange) {
            return;
        }

        if (this.unitController.campId === 2) {
            app.audioMgr.playEnemyAttackClip();
        }
        targetRuntime.stats.takeDamage(this.unitStats.attack, this.node);
    }
}
