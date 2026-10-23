import { _decorator, Node, Vec3 } from 'cc';
import app from '../../../app';
import type { EnemyAiScheduler } from '../../battle/systems/enemyAiScheduler';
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
    /** 玩家节点缓存 */
    private _heroNode: Node = null;
    /** 是否启用玩家兜底目标 */
    private _useHeroFallback: boolean = false;
    /** 攻击行为的计时器 */
    private _attackTimer: number = 0;
    /** 目标世界坐标复用缓存 */
    private _attackTargetWorldPosition: Vec3 = new Vec3();
    /** 当前怪物世界坐标复用缓存 */
    private _selfWorldPosition: Vec3 = new Vec3();
    /** 当前绑定的普通怪 AI 调度器 */
    private _registeredEnemyAiScheduler: EnemyAiScheduler = null;

    /**
     * @description: 初始化，由框架自动调用
     */
    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }

    public addListener() {
        /** 通过全局数据获取玩家节点 */
        this._heroNode = app.combatData.heroData.node;
        this._useHeroFallback = this.readUseHeroFallback();
        this._attackTarget = null;
        this._attackTimer = this.unitStats.attackInterval;
        this.unitController.unitMove.setLocalFlowNavigationEnabled(this.unitController.unitData.flying !== true);
        this.registerToCurrentEnemyAiScheduler();
    }

    /** 单位回收到对象池时注销普通怪 AI 调度 */
    public onRecycle() {
        this.unitController.unitMove.setLocalFlowNavigationEnabled(false);
        if (this._registeredEnemyAiScheduler === null) {
            return;
        }
        this._registeredEnemyAiScheduler.unregisterEnemyBrain(this);
        this._registeredEnemyAiScheduler = null;
    }

    /** 执行一次普通怪物 AI 决策 */
    public processFrameTask(deltaTime: number) {
        if (!this.node.activeInHierarchy) {
            return;
        }
        /** 单位已死亡或战斗已暂停时，不再继续决策 */
        if (this.unitController.getCurrentStatus() === UnitStatus.DIE || !app.commonModel.gameStatus) {
            return;
        }
        if (app.combatData.battleEffectSystem.isUnitHardControlled(this.node)) {
            this.unitController.forceStunIdleState();
            return;
        }

        /** 攻击与待机期间仍按现有分帧频率消解重叠，不切换攻击状态 */
        this.unitController.unitMove.processStationarySeparation(deltaTime);

        /** 攻击动作等不可打断状态期间，暂停大脑决策 */
        if (this.unitController.isBusy()) {
            return;
        }

        this._attackTimer += deltaTime;
        this.refreshAttackTarget();
        this.unitController.unitMove.setPlayerFlowTargetActive(this._attackTarget === this._heroNode);
        if (this._attackTarget === null) {
            this.unitController.setStatus(UnitStatus.IDLE);
            return;
        }

        const targetWorldPosition = this._getAttackTargetWorldPosition();
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(this.node, this._selfWorldPosition);
        const offsetX = targetWorldPosition.x - this._selfWorldPosition.x;
        const offsetY = targetWorldPosition.y - this._selfWorldPosition.y;
        const offsetZ = targetWorldPosition.z - this._selfWorldPosition.z;
        const distanceSq = offsetX * offsetX + offsetY * offsetY + offsetZ * offsetZ;
        const attackRangeSq = this.unitStats.attackRange * this.unitStats.attackRange;
        
        /** 目标进入攻击范围且冷却结束时，立即进入攻击状态 */
        if (distanceSq <= attackRangeSq) {
            if (this._attackTimer >= this.unitStats.attackInterval) {
                this.unitController.setStatus(UnitStatus.ATTACK);
                this._attackTimer = 0;
            } else {
                /** 目标虽在攻击范围内，但冷却未结束时原地待机 */
                this.unitController.setStatus(UnitStatus.IDLE);
            }
        }
        /** 目标不在攻击范围但仍在追击范围内时，进入追击状态 */
        else if (this.shouldChaseCurrentTarget(distanceSq)) {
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
        const targetRuntime = this._readCurrentAttackTargetRuntime();
        if (targetRuntime === null) {
            this._attackTarget = null;
            return this.node.getWorldPosition(this._attackTargetWorldPosition);
        }

        if (this._attackTarget === this._heroNode) {
            /** 玩家攻击距离判定锚点 */
            return targetRuntime.hitAreaNode.getWorldPosition(this._attackTargetWorldPosition);
        }

        /** 目标身体锚点 */
        const body = targetRuntime.body;
        if (body !== null) {
            return body.getWorldPosition(this._attackTargetWorldPosition);
        }
        return app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(targetRuntime.node, this._attackTargetWorldPosition);
    }

    /** 刷新当前攻击目标 */
    private refreshAttackTarget() {
        const nearestTarget = app.combatData.unitRegistrySystem.findNearestEnemyNode(
            this.node,
            this.unitStats.chaseRange,
        );
        if (nearestTarget !== null) {
            this._attackTarget = nearestTarget;
            return;
        }

        if (this.canUseHeroFallback()) {
            this._attackTarget = this._heroNode;
            return;
        }

        this._attackTarget = null;
    }

    /** 判断当前目标是否应继续追击 */
    private shouldChaseCurrentTarget(distanceSq: number) {
        if (this._attackTarget === this._heroNode) {
            return this.canUseHeroFallback();
        }
        return distanceSq <= this.unitStats.chaseRange * this.unitStats.chaseRange;
    }

    /** 判断是否可使用玩家兜底目标 */
    private canUseHeroFallback() {
        if (!this._useHeroFallback) {
            return false;
        }
        if (!this._heroNode) {
            return false;
        }

        const heroRuntime = app.combatData.unitRegistrySystem.getUnitByNode(this._heroNode);
        if (heroRuntime === null) {
            return false;
        }
        if (heroRuntime.campId === this.unitController.campId) {
            return false;
        }
        return this._heroNode.active;
    }

    /** 读取是否启用玩家兜底目标 */
    private readUseHeroFallback() {
        return this.unitController.unitData.useHeroFallback === true;
    }

    /** 绑定当前战斗的普通怪 AI 调度器 */
    private registerToCurrentEnemyAiScheduler() {
        /** 当前战斗的普通怪 AI 调度器 */
        const currentEnemyAiScheduler = app.combatData.enemyAiScheduler;
        if (this._registeredEnemyAiScheduler === currentEnemyAiScheduler) {
            return;
        }
        if (this._registeredEnemyAiScheduler !== null && this._registeredEnemyAiScheduler.isValid) {
            this._registeredEnemyAiScheduler.unregisterEnemyBrain(this);
        }
        currentEnemyAiScheduler.registerEnemyBrain(this);
        this._registeredEnemyAiScheduler = currentEnemyAiScheduler;
    }

    /** 读取当前攻击目标运行时缓存，兼容目标在攻击命中前已被注销的竞态 */
    private _readCurrentAttackTargetRuntime() {
        if (this._attackTarget === null) {
            return null;
        }
        return app.combatData.unitRegistrySystem.getUnitByNode(this._attackTarget);
    }

} 
