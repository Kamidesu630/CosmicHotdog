import { _decorator, Animation, Vec3 } from 'cc';
import app from '../../../app';
import { BattleUnitRuntime } from '../../battle/systems/unitRegistrySystem';
import { bulletBase } from '../base/bulletBase';

const { ccclass } = _decorator;

/** 符文打击单波共享命中结果 */
export interface RuneStrikeWaveImpactRuntime {
    /** 当前波次是否已经产生命中点 */
    hasImpact: boolean;
    /** 当前波次共享命中坐标 */
    impactWorldPosition: Vec3;
}

@ccclass('RuneStrikeBullet')
export class RuneStrikeBullet extends bulletBase {
    /** 弹丸飞行方向 */
    private _direction: Vec3 = new Vec3();

    /** 弹丸当前世界坐标缓存 */
    private _worldPosition: Vec3 = new Vec3();

    /** 弹丸上一帧世界坐标缓存 */
    private _previousWorldPosition: Vec3 = new Vec3();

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

    /** 本发是否参与碰撞与伤害结算 */
    public shouldDealDamage: boolean = false;

    /** 当前波次共享命中结果 */
    public waveImpactRuntime: RuneStrikeWaveImpactRuntime = null;

    /** 共享命中点抵达判定距离 */
    private _sharedImpactArriveThreshold: number = 16;

    constructor() {
        super();
        this.views['img'] = null;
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
        this.waveImpactRuntime = null;
        this.skillEffectList = null;
        this.skillEffectContext = null;
        this.casterNode = null;
        this.hitEffectKey = '';
        this.targetNode = null;
        this.targetWorldPosition.set(0, 0, 0);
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
        this.node.getWorldPosition(this._previousWorldPosition);
        this.node.setScale(this.projectileVisualScale, this.projectileVisualScale, this.projectileVisualScale);
        this.views['img'].active = true;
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
        this._checkSharedImpactArrive();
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
        this._previousWorldPosition.set(this._worldPosition);
        this._movement.set(
            this._direction.x * moveDistance,
            this._direction.y * moveDistance,
            0,
        );
        this._worldPosition.add(this._movement);
        this.node.setWorldPosition(this._worldPosition);
    }

    /** 检查飞行途中是否命中目标 */
    private _checkHitOnFlight() {
        if (!this.shouldDealDamage) {
            return;
        }

        const hitRuntime = app.combatData.unitRegistrySystem.findFirstHitTargetByBulletSegment(
            this._previousWorldPosition,
            this._worldPosition,
            this.campId,
            this.hitRadius,
        );
        if (hitRuntime === null) {
            return;
        }
        if (!this.canApplyDamageToRuntime(hitRuntime)) {
            return;
        }

        this._explodeAtRuntime(hitRuntime);
    }

    /** 检查是否已抵达同波共享命中点 */
    private _checkSharedImpactArrive() {
        if (this.shouldDealDamage) {
            return;
        }
        if (this.waveImpactRuntime === null) {
            return;
        }
        if (!this.waveImpactRuntime.hasImpact) {
            return;
        }

        this.node.getWorldPosition(this._worldPosition);
        const distance = Vec3.distance(this._worldPosition, this.waveImpactRuntime.impactWorldPosition);
        if (distance > this._sharedImpactArriveThreshold) {
            return;
        }

        this.node.setWorldPosition(this.waveImpactRuntime.impactWorldPosition);
        this._explode();
    }

    /** 检查最大飞行距离 */
    private _checkFlyDistance() {
        if (this._travelDistance < this.flyDistance) {
            return;
        }

        this._explode();
    }

    /** 在当前飞行位置完成爆炸 */
    private _explode() {
        if (this._isEnding) {
            return;
        }

        this._isEnding = true;
        this._isFlying = false;
        this.playHitEffectAtCurrentPosition();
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
        if (this.waveImpactRuntime !== null) {
            this.waveImpactRuntime.hasImpact = true;
            this.waveImpactRuntime.impactWorldPosition.set(this.targetWorldPosition);
        }
        this.node.setWorldPosition(this.targetWorldPosition);
        if (this.shouldDealDamage) {
            this.applyDamageToRuntime(targetRuntime);
        }
        this._explode();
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
        this.views['img'].active = false;
        app.objectPoolManager.recycle(this.poolKey, this.node);
    }
}
