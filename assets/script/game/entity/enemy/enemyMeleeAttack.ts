import { _decorator, Vec3 } from 'cc';
import app from '../../../app';
import { EnemyAttackBase } from './enemyAttackBase';

const { ccclass } = _decorator;

/**
 * EnemyMeleeAttack - 敌人近战攻击脚本
 *
 * 用途
 * - 在攻击命中帧执行近战距离判定；
 * - 命中后直接结算伤害；
 * - 保持近战逻辑脱离动画脚本，便于后续扩展。
 */
@ccclass('EnemyMeleeAttack')
export class EnemyMeleeAttack extends EnemyAttackBase {
    /** 近战距离计算缓存 */
    private _distanceVector: Vec3 = new Vec3();

    public executeAttack() {
        /** 当前攻击目标 */
        const attackTarget = this.enemyBrain.attackTarget;
        /** 当前目标受击坐标 */
        const attackTargetPosition = this.enemyBrain.attackTargetPosition;
        /** 当前怪物世界坐标 */
        const enemyWorldPosition = this.node.getWorldPosition();
        /** 当前近战判定距离 */
        const attackRange = this.enemyStats.attackRange;

        Vec3.subtract(this._distanceVector, attackTargetPosition, enemyWorldPosition);
        const distance = this._distanceVector.length();
        if (distance > attackRange) {
            return;
        }

        /** 当前目标单位缓存 */
        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(attackTarget);
        targetRuntime.stats.takeDamage(this.enemyStats.attack);
    }
}
