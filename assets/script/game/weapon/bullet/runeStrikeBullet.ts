import { _decorator, Animation, Vec3 } from 'cc';
import app from '../../../app';
import { BattleUnitRuntime } from '../../battle/systems/unitRegistrySystem';
import { bulletBase } from '../base/bulletBase';

const { ccclass } = _decorator;

@ccclass('RuneStrikeBullet')
export class RuneStrikeBullet extends bulletBase {
    /** 弹丸飞行方向 */
    private _direction: Vec3 = new Vec3();

    /** 弹丸当前世界坐标缓存 */
    private _worldPosition: Vec3 = new Vec3();

    /** 弹丸本帧位移缓存 */
    private _movement: Vec3 = new Vec3();

    /** 已累计飞行距离 */
    private _travelDistance: number = 0;

    /** 当前是否正在飞行 */
    private _isFlying: boolean = false;

    /** 当前是否已经进入结束阶段 */
    private _isEnding: boolean = false;

    /** 当前弹丸所属阵营 */
    public campId: number = 0;

    /** 本发是否在爆点结算一次伤害 */
    public shouldDealDamage: boolean = false;

    /** 爆点抵达判定距离 */
    private _arriveThreshold: number = 16;

    constructor() {
        super();
        this.views['fly'] = null;
        this.views['boom'] = null;
    }

    public initUI(data?: unknown): void {
        super.initUI();
        this.addListener();
    }

    /** 初始化弹丸状态 */
    public addListener() {
        this._travelDistance = 0;
        this._isFlying = false;
        this._isEnding = false;
        this.campId = 0;
        this.shouldDealDamage = false;
        this.skillEffectList = null;
        this.skillEffectContext = null;
        this.casterNode = null;
        this.hitEffectKey = '';
        this.targetNode = null;
        this.targetWorldPosition.set(0, 0, 0);

        if (!this.isInit) {
            this.flyAnim = this.views['fly'].getComponent(Animation);
            this.isInit = true;
        }

        this.views['fly'].active = false;
        this.views['boom'].active = false;
        this._syncBulletAnimationPauseState();
    }

    /** 初始化符文打击弹丸 */
    public initBullet(direction: Vec3, campId: number) {
        if (direction.lengthSqr() <= 0) {
            throw new Error('[RuneStrikeBullet] 初始化方向不能为空');
        }
        this._direction.set(direction);
        this._direction.normalize();
        this._travelDistance = 0;
        this._isEnding = false;
        this._isFlying = true;
        this.campId = campId;
        this.views['fly'].active = true;
        if (this.flyAnim !== null) {
            this.flyAnim.play();
        }
        this._syncBulletAnimationPauseState();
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

        this._move(dt);
        this._checkHitOnFlight();
        this._checkArriveTarget();
        this._checkFlyDistance();
    }

    /** 按固定方向推进弹丸 */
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

    /** 检查是否已抵达锁定爆点 */
    private _checkArriveTarget() {
        this.node.getWorldPosition(this._worldPosition);
        const distance = Vec3.distance(this._worldPosition, this.targetWorldPosition);
        if (distance > this._arriveThreshold) {
            return;
        }

        this.node.setWorldPosition(this.targetWorldPosition);
        this._explode();
    }

    /** 检查飞行途中是否命中目标 */
    private _checkHitOnFlight() {
        if (!this.shouldDealDamage) {
            return;
        }

        const hitRuntime = app.combatData.unitRegistrySystem.findFirstHitTargetByBullet(
            this.node,
            this.campId,
            this.hitRadius,
        );
        if (hitRuntime === null) {
            return;
        }

        this._explodeAtRuntime(hitRuntime);
    }

    /** 检查最大飞行距离 */
    private _checkFlyDistance() {
        if (this._travelDistance < this.flyDistance) {
            return;
        }

        this.node.setWorldPosition(this.targetWorldPosition);
        this._explode();
    }

    /** 在锁定爆点完成爆炸 */
    private _explode() {
        if (this._isEnding) {
            return;
        }

        this._isEnding = true;
        this._isFlying = false;
        this._applyRuneStrikeDamage();
        this.playHitEffectAtWorldPosition(this.targetWorldPosition);
        this._recycle();
    }

    /** 在命中单位位置完成爆炸 */
    private _explodeAtRuntime(targetRuntime: BattleUnitRuntime) {
        if (this._isEnding) {
            return;
        }

        if (targetRuntime.damagePos !== null) {
            targetRuntime.damagePos.getWorldPosition(this.targetWorldPosition);
        }
        else {
            app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(targetRuntime.node, this.targetWorldPosition);
        }
        this.node.setWorldPosition(this.targetWorldPosition);
        this._explode();
    }

    /** 仅首发在爆点附近命中目标时结算伤害 */
    private _applyRuneStrikeDamage() {
        if (!this.shouldDealDamage) {
            return;
        }
        if (this.targetNode === null) {
            return;
        }
        if (this.skillEffectList === null) {
            return;
        }
        if (this.skillEffectContext === null) {
            throw new Error('[RuneStrikeBullet] 首发伤害效果上下文为空');
        }

        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(this.targetNode);
        if (targetRuntime === null) {
            return;
        }
        if (!this.canApplyDamageToRuntime(targetRuntime)) {
            return;
        }

        if (targetRuntime.damagePos !== null) {
            targetRuntime.damagePos.getWorldPosition(this._worldPosition);
        }
        else {
            app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(targetRuntime.node, this._worldPosition);
        }

        const distance = Vec3.distance(this._worldPosition, this.targetWorldPosition);
        if (distance > this.hitRadius) {
            return;
        }

        app.combatData.battleEffectSystem.applyEffectList(
            this.skillEffectList,
            this.skillEffectContext,
            targetRuntime.node,
        );
    }

    /** 回收当前弹丸 */
    private _recycle() {
        this._isEnding = true;
        this._isFlying = false;
        this._travelDistance = 0;
        this.campId = 0;
        this.shouldDealDamage = false;
        this.skillEffectList = null;
        this.skillEffectContext = null;
        this.casterNode = null;
        this.hitEffectKey = '';
        this.targetNode = null;
        this.targetWorldPosition.set(0, 0, 0);
        this.views['fly'].active = false;
        this.views['boom'].active = false;
        app.objectPoolManager.recycle(this.poolKey, this.node);
    }
}
