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

    /** 导弹到达目标的判定阈值 */
    private _arriveThreshold: number = 20;

    /** 导弹每秒最大转向角速度 */
    private _turnSpeed: number = 540;

    constructor() {
        super();
        this.views['fly'] = null;
        this.views['boom'] = null;
    }

    public initUI(data?: unknown): void {
        super.initUI();
        this.addListener();
    }

    public addListener() {
        this._travelDistance = 0;
        this._isFlying = false;
        this._isEnding = false;
        this.campId = 0;
        this.skillEffectList = null;
        this.skillEffectContext = null;
        this.casterNode = null;
        this.targetNode = null;
        this.targetWorldPosition.set(0, 0, 0);

        if (!this.isInit) {
            this.flyAnim = this.views['fly'].getComponent(Animation);
            this.boomAnim = this.views['boom'].getComponent(Animation);
            this.isInit = true;
        }

        this.views['fly'].active = true;
        this.views['boom'].active = false;
        if (this.flyAnim) {
            this.flyAnim.play();
        }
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
    }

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

        this._turnTowardsTarget(dt);
        this._move(dt);
        this._checkArriveTarget();
        this._checkFlyDistance();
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

        const maxTurnRadian = this._turnSpeed * dt * DEGREE_TO_RADIAN;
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

        this._explodeAtCurrentPosition();
    }

    /** 在当前位置立即爆炸 */
    private _explodeAtCurrentPosition() {
        this.node.getWorldPosition(this.targetWorldPosition);
        this._explode();
    }

    /** 播放爆炸并结算范围伤害 */
    private _explode() {
        if (this._isEnding) {
            return;
        }

        this._isEnding = true;
        this._isFlying = false;
        this._applyExplosionDamage();
        this.views['fly'].active = false;
        this.views['boom'].active = true;
        this.boomAnim.play();
        this._syncBulletAnimationPauseState();

        this.boomAnim.once(Animation.EventType.FINISHED, () => {
            this._recycle();
        });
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
            this._dealDamageToRuntime(targetList[i]);
        }
    }

    /** 对单个单位结算伤害 */
    private _dealDamageToRuntime(runtime: BattleUnitRuntime) {
        if (!this.canApplyDamageToRuntime(runtime)) {
            return;
        }

        if (this.skillEffectList !== null) {
            if (this.skillEffectContext === null) {
                throw new Error('[MissileBullet] skillEffectList 已设置但 skillEffectContext 为空');
            }
            app.combatData.battleEffectSystem.applyEffectList(this.skillEffectList, this.skillEffectContext, runtime.node);
            return;
        }

        runtime.stats.takeDamage(this._buildDamageValue(), this.casterNode || undefined);
    }

    /** 计算最终伤害值 */
    private _buildDamageValue() {
        const isCritical = Math.random() * 100 < this.critRate;
        if (!isCritical) {
            return this.attack;
        }
        return this.attack * (100 + this.critDamage) / 100;
    }

    /** 回收当前导弹 */
    private _recycle() {
        this._isEnding = true;
        this._isFlying = false;
        this._travelDistance = 0;
        this.campId = 0;
        this.skillEffectList = null;
        this.skillEffectContext = null;
        this.casterNode = null;
        this.targetNode = null;
        this.targetWorldPosition.set(0, 0, 0);
        this.views['fly'].active = false;
        this.views['boom'].active = false;
        app.objectPoolManager.recycle(this.poolKey, this.node);
    }
}
