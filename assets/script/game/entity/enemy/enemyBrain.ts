import { _decorator, Component, Node, Vec3 } from 'cc';
import app from '../../../app';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { EnemyController, EnemyStatus } from './enemyController';
import { EnemyStats } from './enemyStats';

const { ccclass, property } = _decorator;

/**
 * @description: 怪物AI决策中心，负责根据环境和自身状态决定怪物的行为，并命令Controller切换状态。
 * @author: YourName
 * @date: 2024-07-26 10:00:00
 */
@ccclass('EnemyBrain')
export class EnemyBrain extends BaseWindow {

    /**关联控制器*/
    public enemyController: EnemyController = null;

    /**关联的怪物数值*/
    public enemyStats: EnemyStats = null;

    /**AI的仇恨目标*/
    private _attackTarget: Node = null;
    /**攻击行为的计时器*/
    private _attackTimer: number = 0;
    /** 目标世界坐标复用缓存 */
    private _attackTargetWorldPosition: Vec3 = new Vec3();

    /**
     * @description: 初始化，由框架自动调用
     */
    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }

    public addListener(){
        // 通过全局数据获取玩家节点
        this._attackTarget = app.combatData.heroData.node;
        this._attackTimer = this.enemyStats.attackInterval;

    }

    update(dt: number) {
        if (!this._attackTarget || this.enemyController.getCurrentStatus() === EnemyStatus.DIE || !app.commonModel.gameStatus) {
            return;
        }

        // 如果控制器正忙于一个不可打断的动作（如攻击），则大脑暂停决策
        if (this.enemyController.isBusy()) {
            
            return;
        }

        this._attackTimer += dt;
        const targetWorldPosition = this._getAttackTargetWorldPosition();
        const distanceToPlayer = Vec3.distance(this.node.worldPosition, targetWorldPosition);
        
        // --- AI决策的优先级逻辑 ---

        // 1. 最高优先级：攻击
        // 如果玩家在攻击范围内，并且攻击已冷却完毕
        if (distanceToPlayer <= this.enemyStats.attackRange) {
            if (this._attackTimer >= this.enemyStats.attackInterval) {
                this.enemyController.setStatus(EnemyStatus.ATTACK);
                this._attackTimer = 0; // 重置攻击计时器
            } else {
                // 在攻击范围内，但正在冷却中，则原地待命
                this.enemyController.setStatus(EnemyStatus.IDLE);
            }
        }
        // 2. 第二优先级：追击
        // 如果玩家在追击范围内（但不在攻击范围内）
        else if (distanceToPlayer <= this.enemyStats.chaseRange) {
            this.enemyController.setStatus(EnemyStatus.CHASE);
        }
    }

    /**
     * @description: 获取AI当前锁定的玩家目标
     * @returns {Node} 节点
     */
    public get attackTarget(): Node {
        return this._attackTarget;
    }

    /**
     * 获取AI当前锁定的目标坐标
     */
    public get attackTargetPosition(): Vec3 {
        return this._getAttackTargetWorldPosition();
    }

    /** 获取当前攻击目标的受击点世界坐标 */
    private _getAttackTargetWorldPosition() {
        const damagePos = app.combatData.unitRegistrySystem.getDamagePosByNode(this._attackTarget);
        return damagePos.getWorldPosition(this._attackTargetWorldPosition);
    }

} 
