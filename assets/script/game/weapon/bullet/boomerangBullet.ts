import { _decorator, Animation, Vec3 } from 'cc';
import app from '../../../app';
import { BattleUnitRuntime } from '../../battle/systems/unitRegistrySystem';
import { bulletBase } from '../base/bulletBase';

const { ccclass } = _decorator;

/** 回旋镖飞行阶段 */
enum BoomerangFlightPhase {
    /** 去程 */
    OUTBOUND = 1,
    /** 回程 */
    RETURNING = 2,
}

/** 回收判定半径 */
const RECOVER_DISTANCE_THRESHOLD = 30;

@ccclass('BoomerangBullet')
export class BoomerangBullet extends bulletBase {
    /** 当前飞行方向缓存 */
    private _direction: Vec3 = new Vec3();

    /** 当前世界坐标缓存 */
    private _worldPosition: Vec3 = new Vec3();

    /** 上一帧世界坐标缓存 */
    private _previousWorldPosition: Vec3 = new Vec3();

    /** 本帧位移缓存 */
    private _movement: Vec3 = new Vec3();

    /** 本帧归一化位移方向缓存 */
    private _movementDirection: Vec3 = new Vec3();

    /** 回程时指向施法者的方向缓存 */
    private _returnDirection: Vec3 = new Vec3();

    /** 施法者世界坐标缓存 */
    private _casterWorldPosition: Vec3 = new Vec3();

    /** 命中位置缓存 */
    private _hitWorldPosition: Vec3 = new Vec3();

    /** 本帧连续扫描长度 */
    private _frameHitLength: number = 0;

    /** 去程累计飞行距离 */
    private _outboundTravelDistance: number = 0;

    /** 当前是否正在飞行 */
    private _isFlying: boolean = false;

    /** 当前是否正在结束回收 */
    private _isEnding: boolean = false;

    /** 当前飞行阶段 */
    private _flightPhase: BoomerangFlightPhase = BoomerangFlightPhase.OUTBOUND;

    /** 去程已命中的目标编号集合 */
    private _outboundHitUnitIdSet: Set<number> = new Set<number>();

    /** 回程已命中的目标编号集合 */
    private _returnHitUnitIdSet: Set<number> = new Set<number>();

    /** 当前弹丸所属阵营 */
    public campId: number = 0;

    /** 当前锁定目标编号 */
    public lockedTargetUnitId: number = 0;

    /** 回收完成回调 */
    public onRecovered: ((targetUnitId: number) => void) | null = null;

    constructor() {
        super();
        this.views['img'] = null;
    }

    public initUI(data?: unknown): void {
        super.initUI(data);
        this.addListener();
    }

    public addListener() {
        this._frameHitLength = 0;
        this._outboundTravelDistance = 0;
        this._isFlying = false;
        this._isEnding = false;
        this._flightPhase = BoomerangFlightPhase.OUTBOUND;
        this._outboundHitUnitIdSet.clear();
        this._returnHitUnitIdSet.clear();
        this.campId = 0;
        this.lockedTargetUnitId = 0;
        this.onRecovered = null;
        this.skillEffectList = null;
        this.skillEffectContext = null;
        this.casterNode = null;
        this.hitEffectKey = '';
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
     * 初始化回旋镖弹丸
     * @param direction 初始发射方向
     * @param campId 弹丸所属阵营
     */
    public initBullet(direction: Vec3, campId: number) {
        this._direction.set(direction);
        this._direction.normalize();
        this._frameHitLength = 0;
        this._outboundTravelDistance = 0;
        this._isEnding = false;
        this._isFlying = true;
        this._flightPhase = BoomerangFlightPhase.OUTBOUND;
        this.campId = campId;
        this._outboundHitUnitIdSet.clear();
        this._returnHitUnitIdSet.clear();
        this.node.getWorldPosition(this._previousWorldPosition);
        this.node.setScale(this.projectileVisualScale, this.projectileVisualScale, this.projectileVisualScale);
        this.views['img'].active = true;
        if (this.flyAnim) {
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

        if (this._flightPhase === BoomerangFlightPhase.OUTBOUND) {
            this._moveOutbound(dt);
            this._checkHit(this._outboundHitUnitIdSet);
            this._checkOutboundFinish();
            return;
        }

        this._moveReturning(dt);
        this._checkHit(this._returnHitUnitIdSet);
        this._checkRecoverCaster();
    }

    /** 推进去程飞行 */
    private _moveOutbound(dt: number) {
        const remainDistance = this.flyDistance - this._outboundTravelDistance;
        if (remainDistance <= 0) {
            this._frameHitLength = 0;
            return;
        }

        const moveDistance = Math.min(this.flySpeed * dt, remainDistance);
        this._outboundTravelDistance += moveDistance;
        this._moveByDirection(this._direction, moveDistance);
    }

    /** 推进回程飞行 */
    private _moveReturning(dt: number) {
        this.readCasterWorldPosition(this._casterWorldPosition);
        this.node.getWorldPosition(this._worldPosition);
        Vec3.subtract(this._returnDirection, this._casterWorldPosition, this._worldPosition);
        if (this._returnDirection.lengthSqr() <= 0) {
            this._frameHitLength = 0;
            return;
        }

        this._returnDirection.normalize();
        const moveDistance = this.flySpeed * dt;
        this._moveByDirection(this._returnDirection, moveDistance);
    }

    /** 按指定方向推进一帧位移 */
    private _moveByDirection(direction: Vec3, moveDistance: number) {
        this._frameHitLength = moveDistance;
        this.node.getWorldPosition(this._worldPosition);
        this._previousWorldPosition.set(this._worldPosition);
        this._movement.set(
            direction.x * moveDistance,
            direction.y * moveDistance,
            0,
        );
        this._worldPosition.add(this._movement);
        this.node.setWorldPosition(this._worldPosition);
        this.node.angle = Math.atan2(direction.y, direction.x) * 180 / Math.PI;
    }

    /** 检查当前阶段的沿途命中 */
    private _checkHit(hitUnitIdSet: Set<number>) {
        if (this._frameHitLength <= 0) {
            return;
        }

        this._movementDirection.set(this._movement);
        this._movementDirection.normalize();
        const hitRuntimeList = app.combatData.unitRegistrySystem.findTargetsInForwardRectByWorldPosition(
            this._previousWorldPosition,
            this.campId,
            this._movementDirection,
            this._frameHitLength,
            this.hitRadius * 2,
        );

        for (let i = 0; i < hitRuntimeList.length; i++) {
            const runtime = hitRuntimeList[i];
            if (hitUnitIdSet.has(runtime.unitId)) {
                continue;
            }
            hitUnitIdSet.add(runtime.unitId);
            this.applyDamageToRuntime(runtime);
            this.playHitEffectAtUnit(runtime);
        }
    }

    /** 检查去程是否到达最大距离 */
    private _checkOutboundFinish() {
        if (this._outboundTravelDistance < this.flyDistance) {
            return;
        }
        this._flightPhase = BoomerangFlightPhase.RETURNING;
    }

    /** 检查是否已经回收到施法者 */
    private _checkRecoverCaster() {
        this.readCasterWorldPosition(this._casterWorldPosition);
        this.node.getWorldPosition(this._worldPosition);
        const distance = Vec3.distance(this._worldPosition, this._casterWorldPosition);
        if (distance > RECOVER_DISTANCE_THRESHOLD) {
            return;
        }
        this._recycle();
    }

    /** 在受击单位位置播放命中特效 */
    private playHitEffectAtUnit(runtime: BattleUnitRuntime) {
        if (runtime.damagePos !== null) {
            if (!runtime.damagePos.isValid) {
                app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(runtime.node, this._hitWorldPosition);
            }
            else {
                runtime.damagePos.getWorldPosition(this._hitWorldPosition);
            }
        }
        else {
            app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(runtime.node, this._hitWorldPosition);
        }
        this.playHitEffectAtWorldPosition(this._hitWorldPosition);
    }

    /** 读取施法者当前世界坐标 */
    private readCasterWorldPosition(out: Vec3) {
        if (this.casterNode === null) {
            throw new Error(`[BoomerangBullet] 施法者节点为空: node=${this.node.name}`);
        }
        if (!this.casterNode.isValid) {
            throw new Error(`[BoomerangBullet] 施法者节点已失效: node=${this.node.name}`);
        }

        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(this.casterNode);
        if (casterRuntime === null || casterRuntime === undefined) {
            this.casterNode.getWorldPosition(out);
            return;
        }

        if (casterRuntime.damagePos !== null) {
            if (!casterRuntime.damagePos.isValid) {
                app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(casterRuntime.node, out);
                return;
            }
            casterRuntime.damagePos.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(casterRuntime.node, out);
    }

    /** 回收当前回旋镖弹丸 */
    private _recycle() {
        if (this._isEnding) {
            return;
        }

        this._isEnding = true;
        this._isFlying = false;
        if (this.onRecovered !== null) {
            this.onRecovered(this.lockedTargetUnitId);
        }
        this._frameHitLength = 0;
        this._outboundTravelDistance = 0;
        this._flightPhase = BoomerangFlightPhase.OUTBOUND;
        this._outboundHitUnitIdSet.clear();
        this._returnHitUnitIdSet.clear();
        this.skillEffectList = null;
        this.skillEffectContext = null;
        this.casterNode = null;
        this.hitEffectKey = '';
        this.lockedTargetUnitId = 0;
        this.onRecovered = null;
        this.views['img'].active = false;
        app.objectPoolManager.recycle(this.poolKey, this.node);
    }
}
