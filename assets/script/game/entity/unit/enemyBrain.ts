import { _decorator, Node, Vec3 } from 'cc';
import app from '../../../app';
import { UnitBrainBase } from './unitBrainBase';
import { UnitStatus } from './unitStatus';

const { ccclass } = _decorator;

/**
 * EnemyBrain - 敌对单位大脑
 *
 * 用途
 * - 负责敌对单位的基础索敌、追击与攻击决策；
 * - 当前默认将玩家作为兜底目标；
 * - 后续可继续拆成波次敌人脑、召唤敌人脑等更细分实现。
 */
@ccclass('EnemyBrain')
export class EnemyBrain extends UnitBrainBase {

    /** AI 的仇恨目标 */
    private _attackTarget: Node = null;
    /** 攻击行为的计时器 */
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

    public addListener() {
        /** 通过全局数据获取玩家节点 */
        this._attackTarget = app.combatData.heroData.node;
        this._attackTimer = this.unitStats.attackInterval;
    }

    update(dt: number) {
        /** 玩家目标不存在、单位已死亡或战斗已暂停时，不再继续决策 */
        if (!this._attackTarget || this.unitController.getCurrentStatus() === UnitStatus.DIE || !app.commonModel.gameStatus) {
            return;
        }

        /** 攻击动作等不可打断状态期间，暂停大脑决策 */
        if (this.unitController.isBusy()) {
            return;
        }

        this._attackTimer += dt;
        const targetWorldPosition = this._getAttackTargetWorldPosition();
        const distanceToPlayer = Vec3.distance(this.node.worldPosition, targetWorldPosition);
        
        /** 目标进入攻击范围且冷却结束时，立即进入攻击状态 */
        if (distanceToPlayer <= this.unitStats.attackRange) {
            if (this._attackTimer >= this.unitStats.attackInterval) {
                this.unitController.setStatus(UnitStatus.ATTACK);
                this._attackTimer = 0;
            } else {
                /** 目标虽在攻击范围内，但冷却未结束时原地待机 */
                this.unitController.setStatus(UnitStatus.IDLE);
            }
        }
        /** 目标不在攻击范围但仍在追击范围内时，进入追击状态 */
        else if (distanceToPlayer <= this.unitStats.chaseRange) {
            this.unitController.setStatus(UnitStatus.CHASE);
            return;
        }

        /** 目标超出追击范围后，回到待机状态 */
        this.unitController.setStatus(UnitStatus.IDLE);
    }

    /** 获取当前锁定目标 */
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
