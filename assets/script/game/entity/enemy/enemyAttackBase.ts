import { _decorator } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { EnemyBrain } from './enemyBrain';
import { EnemyController } from './enemyController';
import { EnemyStats } from './enemyStats';

const { ccclass } = _decorator;

/**
 * EnemyAttackBase - 敌人攻击行为基类
 *
 * 用途
 * - 统一承接动画命中帧触发后的实际攻击逻辑；
 * - 为近战/远程攻击脚本提供公共上下文；
 * - 避免把战斗逻辑继续堆进动画脚本。
 */
@ccclass('EnemyAttackBase')
export abstract class EnemyAttackBase extends BaseWindow {
    /** 怪物控制器 */
    public enemyController: EnemyController = null;

    /** 怪物数值脚本 */
    public enemyStats: EnemyStats = null;

    /** 怪物决策脚本 */
    public enemyBrain: EnemyBrain = null;

    /** 注入攻击运行时上下文 */
    public setupAttackContext(enemyController: EnemyController, enemyStats: EnemyStats, enemyBrain: EnemyBrain) {
        this.enemyController = enemyController;
        this.enemyStats = enemyStats;
        this.enemyBrain = enemyBrain;
    }

    /** 执行一次攻击 */
    public abstract executeAttack(): void | Promise<void>;
}
