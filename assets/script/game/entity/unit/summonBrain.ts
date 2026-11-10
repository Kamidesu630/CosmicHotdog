import { _decorator, Node, Vec3 } from 'cc';
import app from '../../../app';
import type { BattleUnitRuntime } from '../../battle/systems/unitRegistrySystem';
import { UnitBrainBase } from './unitBrainBase';
import { UnitStatus } from './unitStatus';

/** 组件类注册装饰器 */
const { ccclass } = _decorator;

/** 玩家召唤物决策：活动范围内自主攻击，越界后优先返回玩家附近。 */
@ccclass('SummonBrain')
export class SummonBrain extends UnitBrainBase {
    /** 以玩家为中心的最大活动距离平方 */
    private readonly _activityRadiusSq = 700 * 700;
    /** 无目标时开始跟随的距离平方 */
    private readonly _followStartDistanceSq = 150 * 150;
    /** 返回玩家附近后的停止距离 */
    private readonly _followStopDistance = 100;
    /** 附近敌人的重新选择间隔 */
    private readonly _targetCheckInterval = 0.3;
    /** 玩家节点 */
    private _heroNode: Node = null;
    /** 当前目标的出生实例，避免对象池复用后误认旧目标 */
    private _target: BattleUnitRuntime = null;
    /** 是否正在执行越界返回 */
    private _isReturning = false;
    /** 距离下一次选敌的剩余时间 */
    private _targetCheckTimer = 0;
    /** 普通攻击累计冷却 */
    private _attackTimer = 0;
    /** 上次结算自然回血的战斗整秒数，回池和转化后重新初始化 */
    private _lastNaturalHpRegenSecond = 0;
    /** 目标受击位置缓存 */
    private readonly _targetPosition = new Vec3();

    public initUI(data?: any) {
        super.initUI(data);
        this.addListener();
    }

    private addListener() {
        this._heroNode = app.combatData.heroData.node;
        this._target = null;
        this._isReturning = false;
        this._targetCheckTimer = 0;
        this._attackTimer = this.unitStats.attackInterval;
        this._lastNaturalHpRegenSecond = Math.floor(app.combatData.battleTimeSystem.elapsedSeconds);
        this.unitController.unitMove.setLocalFlowNavigationEnabled(false);
        this.enabled = true;
    }

    /** 每帧仅检查活动边界和当前目标，范围查询按间隔执行。 */
    update(dt: number) {
        if (!app.commonModel.gameStatus || this.unitStats.isDead
            || this.unitController.getCurrentStatus() === UnitStatus.DIE) return;
        this.updateNaturalHpRegen();
        if (app.combatData.battleEffectSystem.isUnitHardControlled(this.node)) {
            this.unitController.forceStunIdleState();
            return;
        }
        // 跟随中的分离由移动调度执行，待机和攻击时仅应用已有修正，不重复搜索邻居。
        this.unitController.unitMove.processStationarySeparation(dt);
        this._attackTimer += dt;
        this._targetCheckTimer -= dt;
        /** 召唤物距玩家的距离平方 */
        const heroDistanceSq = Vec3.squaredDistance(this.node.worldPosition, this._heroNode.worldPosition);
        if (heroDistanceSq > this._activityRadiusSq && !this._isReturning) {
            this._isReturning = true;
            this._target = null;
            this.unitController.forceAiIdleState();
        }
        if (this._isReturning) {
            if (heroDistanceSq > this._followStopDistance * this._followStopDistance) {
                this.followPlayer();
                return;
            }
            this._isReturning = false;
            this._targetCheckTimer = 0;
            this.unitController.setStatus(UnitStatus.IDLE);
        }

        // 目标可能死亡、回收或离开玩家活动范围，取消尚未命中的攻击。
        if (this._target !== null && !this.isTargetAvailable()) {
            this._target = null;
            this._targetCheckTimer = 0;
            this.unitController.forceAiIdleState();
        }
        if (this.unitController.isBusy()) return;
        if (this._targetCheckTimer <= 0) {
            this._targetCheckTimer = this._targetCheckInterval;
            this.findNearestTarget();
        }
        if (this._target === null) {
            if (heroDistanceSq > this._followStartDistanceSq
                || (this.unitController.getCurrentStatus() === UnitStatus.CHASE
                    && heroDistanceSq > this._followStopDistance * this._followStopDistance)) {
                this.followPlayer();
            } else {
                this.unitController.setStatus(UnitStatus.IDLE);
            }
            return;
        }

        /** 到敌人受击位置的距离平方 */
        const targetDistanceSq = Vec3.squaredDistance(this.node.worldPosition, this.attackTargetPosition);
        if (targetDistanceSq > this.unitStats.attackRange * this.unitStats.attackRange) {
            this.unitController.setStatus(UnitStatus.CHASE);
        } else if (this._attackTimer >= this.unitStats.attackInterval) {
            this._attackTimer = 0;
            this.unitController.setStatus(UnitStatus.ATTACK);
        } else {
            this.unitController.setStatus(UnitStatus.IDLE);
        }
    }

    /** 沿用玩家的战斗整秒结算方式，暂停不计时，硬控期间仍正常回血 */
    private updateNaturalHpRegen() {
        /** 本轮战斗整秒与尚未结算的秒数 */
        const currentSecond = Math.floor(app.combatData.battleTimeSystem.elapsedSeconds);
        const elapsedSeconds = currentSecond - this._lastNaturalHpRegenSecond;
        if (elapsedSeconds <= 0) return;
        this._lastNaturalHpRegenSecond = currentSecond;
        /** 骷髅兵实际生成时继承的每秒回血量 */
        const naturalHpRegen = this.unitController.unitData.naturalHpRegen;
        if (naturalHpRegen > 0) this.unitStats.heal(naturalHpRegen * elapsedSeconds);
    }

    /** 跟随和追敌共用现有移动组件，同一时刻只保留一个移动目标。 */
    private followPlayer() {
        this.unitController.moveToPosition(this._heroNode.worldPosition, this._followStopDistance);
    }

    /** 通过空间索引选择附近敌人，排除玩家活动范围之外的单位。 */
    private findNearestTarget() {
        /** 附近可攻击的候选单位 */
        const candidates = app.combatData.unitRegistrySystem.findTargetsInRangeByWorldPosition(
            this.node.worldPosition, this.unitController.campId, this.unitStats.chaseRange,
        );
        /** 当前最近距离平方 */
        let nearestDistanceSq = this.unitStats.chaseRange * this.unitStats.chaseRange;
        this._target = null;
        for (const candidate of candidates) {
            if (candidate.campId !== 2 || candidate.stats.isDead || !candidate.node.activeInHierarchy
                || Vec3.squaredDistance(candidate.node.worldPosition, this._heroNode.worldPosition) > this._activityRadiusSq) continue;
            /** 候选敌人与召唤物的距离平方 */
            const distanceSq = Vec3.squaredDistance(candidate.node.worldPosition, this.node.worldPosition);
            if (distanceSq <= nearestDistanceSq) {
                nearestDistanceSq = distanceSq;
                this._target = candidate;
            }
        }
    }

    /** 动画命中前也检查生命周期和活动边界，避免跨帧攻击失效目标。 */
    private isTargetAvailable() {
        return this._target !== null
            && app.combatData.unitRegistrySystem.hasUnit(this._target.unitId)
            && this._target.node.activeInHierarchy && !this._target.stats.isDead
            && this._target.campId === 2
            && Vec3.squaredDistance(this.node.worldPosition, this._heroNode.worldPosition) <= this._activityRadiusSq
            && Vec3.squaredDistance(this._target.node.worldPosition, this._heroNode.worldPosition) <= this._activityRadiusSq;
    }

    public get attackTarget(): Node {
        return !this._isReturning && this.isTargetAvailable() ? this._target.node : null;
    }

    public get attackTargetPosition(): Vec3 {
        if (this.attackTarget === null) return this.node.getWorldPosition(this._targetPosition);
        if (this._target.body !== null) return this._target.body.getWorldPosition(this._targetPosition);
        return app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(this._target.node, this._targetPosition);
    }

    /** 对象池回收后停止决策，下次出生重新初始化。 */
    public onRecycle() {
        this.enabled = false;
        this._target = null;
        this._isReturning = false;
    }
}
