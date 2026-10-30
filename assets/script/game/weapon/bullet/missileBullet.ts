import { _decorator, Animation, Vec3 } from 'cc';
import app from '../../../app';
import { BattleUnitRuntime } from '../../battle/systems/unitRegistrySystem';
import { bulletBase } from '../base/bulletBase';

const { ccclass } = _decorator;
const RADIAN_TO_DEGREE = 180 / Math.PI;
const DEGREE_TO_RADIAN = Math.PI / 180;

@ccclass('MissileBullet')
export class MissileBullet extends bulletBase {
    /** 导弹当前飞行方向 */
    private _direction: Vec3 = new Vec3();

    /** 导弹当前世界坐标缓存 */
    private _worldPosition: Vec3 = new Vec3();

    /** 导弹当前移动向量缓存 */
    private _movement: Vec3 = new Vec3();

    /** 导弹指向目标的方向缓存 */
    private _targetDirection: Vec3 = new Vec3();

    /** 已累计飞行距离 */
    private _travelDistance: number = 0;

    /** 当前导弹是否正在飞行 */
    private _isFlying: boolean = false;

    /** 当前导弹是否正在结束 */
    private _isEnding: boolean = false;

    /** 导弹所属阵营 */
    public campId: number = 0;

    /** 是否播放火箭风暴命中音效 */
    public playRocketStormHitSound: boolean = false;

    /** 导弹到达目标的判定阈值 */
    private _arriveThreshold: number = 20;

    /** 导弹每秒最大转向角速度 */
    public turnSpeed: number = 720;

    /** 是否启用实时追踪 */
    private _isTracking: boolean = false;

    /** 追踪目标时使用的玩家索敌范围 */
    private _trackingSearchRange: number = 0;
    /** 当前追踪目标的注册编号，区分对象池复用后的同一节点 */
    private _trackingTargetUnitId: number = 0;

    constructor() {
        super();
        this.views['img'] = null;
    }

    public initUI(data?: unknown) {
        super.initUI();
        this.addListener();
    }

    public addListener() {
        this._travelDistance = 0;
        this._isFlying = false;
        this._isEnding = false;
        this.campId = 0;
        this.playRocketStormHitSound = false;
        this.turnSpeed = 720;
        this.skillEffectList = null;
        this.skillEffectContext = null;
        this.casterNode = null;
        this.hitEffectKey = '';
        this.targetNode = null;
        this.targetWorldPosition.set(0, 0, 0);
        this._isTracking = false;
        this._trackingSearchRange = 0;
        this._trackingTargetUnitId = 0;
        this.projectileVisualScale = 1;
        this.hitEffectScale = 1;

        if (!this.isInit) {
            this.flyAnim = this.node.getComponent(Animation);
            this.isInit = true;
        }

        this.node.setScale(1, 1, 1);
        this.views['img'].active = false;
        this._syncBulletAnimationPauseState();
    }

    /**
     * 初始化导弹弹丸
     * @param direction 发射初始方向
     * @param campId 弹丸所属阵营
     */
    public initBullet(direction: Vec3, campId: number) {
        this._direction.set(direction);
        this._direction.normalize();
        this._travelDistance = 0;
        this._isEnding = false;
        this._isFlying = true;
        this.campId = campId;
        this.node.setScale(this.projectileVisualScale, this.projectileVisualScale, this.projectileVisualScale);
        this.views['img'].active = true;
        if (this.flyAnim) {
            this.flyAnim.play();
        }
        this._syncBulletAnimationPauseState();
    }

    /** 启用导弹实时追踪 */
    public enableTracking(searchRange: number) {
        if (searchRange <= 0) {
            throw new Error(`[MissileBullet] 追踪索敌范围必须大于0: searchRange=${searchRange}`);
        }
        this._isTracking = true;
        this._trackingSearchRange = searchRange;
        this._trackingTargetUnitId = this.targetNode === null ? 0
            : app.combatData.unitRegistrySystem.getUnitByNode(this.targetNode).unitId;
    }

    /** 每帧执行导弹飞行、追踪与命中检测 */
    protected update(dt: number) {
        if (this._isPaused) {
            return;
        }

        if (!this._isFlying) {
            return;
        }

        if (this._isEnding) {
            return;
        }

        if (this._isTracking && !this._refreshTrackingTarget()) {
            this._explodeAtCurrentPosition();
            return;
        }

        this._turnTowardsTarget(dt);
        this._move(dt);
        this._checkArriveTarget();
        this._checkFlyDistance();
    }

    /** 刷新追踪目标的实时坐标，并在目标失效后重新索敌 */
    private _refreshTrackingTarget() {
        if (this.targetNode !== null && this.targetNode.isValid) {
            const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(this.targetNode);
            if (targetRuntime !== null && targetRuntime.unitId === this._trackingTargetUnitId
                && !targetRuntime.stats.isDead && targetRuntime.stats.currentHp > 0) {
                app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(
                    targetRuntime.node,
                    this.targetWorldPosition,
                );
                return true;
            }
        }

        if (this.casterNode === null || !this.casterNode.isValid) {
            return false;
        }

        this.casterNode.getWorldPosition(this._worldPosition);
        const nextTargetNode = app.combatData.unitRegistrySystem.findNearestEnemyNodeByPosition(
            this._worldPosition,
            this.campId,
            this._trackingSearchRange,
        );
        if (nextTargetNode === null) {
            return false;
        }

        this.targetNode = nextTargetNode;
        this._trackingTargetUnitId = app.combatData.unitRegistrySystem.getUnitByNode(nextTargetNode).unitId;
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(
            nextTargetNode,
            this.targetWorldPosition,
        );
        return true;
    }

    /** 让导弹朝初始化时写入的目标坐标逐步转向 */
    private _turnTowardsTarget(dt: number) {
        this.node.getWorldPosition(this._worldPosition);
        Vec3.subtract(this._targetDirection, this.targetWorldPosition, this._worldPosition);
        if (this._targetDirection.lengthSqr() <= 0) {
            return;
        }

        this._targetDirection.normalize();

        const currentAngle = Math.atan2(this._direction.y, this._direction.x);
        const targetAngle = Math.atan2(this._targetDirection.y, this._targetDirection.x);
        let angleDelta = targetAngle - currentAngle;

        while (angleDelta > Math.PI) {
            angleDelta -= Math.PI * 2;
        }

        while (angleDelta < -Math.PI) {
            angleDelta += Math.PI * 2;
        }

        const maxTurnRadian = this.turnSpeed * dt * DEGREE_TO_RADIAN;
        if (angleDelta > maxTurnRadian) {
            angleDelta = maxTurnRadian;
        } else if (angleDelta < -maxTurnRadian) {
            angleDelta = -maxTurnRadian;
        }

        const nextAngle = currentAngle + angleDelta;
        this._direction.set(Math.cos(nextAngle), Math.sin(nextAngle), 0);
        this.node.angle = nextAngle * RADIAN_TO_DEGREE;
    }

    /** 按当前朝向推进导弹 */
    private _move(dt: number) {
        const remainDistance = this.flyDistance - this._travelDistance;
        if (remainDistance <= 0) {
            return;
        }

        const moveDistance = Math.min(this.flySpeed * dt, remainDistance);
        this._travelDistance += moveDistance;

        this.node.getWorldPosition(this._worldPosition);
        this._movement.set(
            this._direction.x * moveDistance,
            this._direction.y * moveDistance,
            0,
        );
        this._worldPosition.add(this._movement);
        this.node.setWorldPosition(this._worldPosition);
    }

    /** 检查是否已经抵达目标点 */
    private _checkArriveTarget() {
        this.node.getWorldPosition(this._worldPosition);
        const distance = Vec3.distance(this._worldPosition, this.targetWorldPosition);
        if (distance > this._arriveThreshold) {
            return;
        }

        this.node.setWorldPosition(this.targetWorldPosition);
        this._explode();
    }

    /** 检查最大飞行距离 */
    private _checkFlyDistance() {
        if (this._travelDistance < this.flyDistance) {
            return;
        }

        this.node.setWorldPosition(this.targetWorldPosition);
        this._explode();
    }

    /** 播放爆炸并结算范围伤害 */
    private _explode() {
        if (this._isEnding) {
            return;
        }

        this._isEnding = true;
        this._isFlying = false;
        if (this.playRocketStormHitSound) {
            app.audioMgr.playRocketStormHitClip();
        }
        this._applyExplosionDamage();
        this.playHitEffectAtWorldPosition(this.targetWorldPosition);
        this._recycle();
    }

    /** 在导弹当前位置自爆 */
    private _explodeAtCurrentPosition() {
        this.node.getWorldPosition(this.targetWorldPosition);
        this._explode();
    }

    /** 对爆炸范围内全部敌人结算伤害 */
    private _applyExplosionDamage() {
        let explosionRadius = this.damageRange;
        if (explosionRadius <= 0) {
            explosionRadius = this.hitRadius;
        }

        if (explosionRadius <= 0) {
            return;
        }

        const targetList = app.combatData.unitRegistrySystem.findTargetsInRangeByBullet(
            this.node,
            this.campId,
            explosionRadius,
        );

        for (let i = 0; i < targetList.length; i++) {
            this.applyDamageToRuntime(targetList[i]);
        }
    }

    /** 回收当前导弹 */
    private _recycle() {
        this._isEnding = true;
        this._isFlying = false;
        this._travelDistance = 0;
        this.campId = 0;
        this.playRocketStormHitSound = false;
        this.skillEffectList = null;
        this.skillEffectContext = null;
        this.casterNode = null;
        this.hitEffectKey = '';
        this.targetNode = null;
        this.targetWorldPosition.set(0, 0, 0);
        this._isTracking = false;
        this._trackingSearchRange = 0;
        this.views['img'].active = false;
        app.objectPoolManager.recycle(this.poolKey, this.node);
    }
}
