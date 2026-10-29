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

    /** 上次命中检测世界坐标缓存 */
    private _lastHitCheckWorldPosition: Vec3 = new Vec3();

    /** 本帧归一化位移方向缓存 */
    private _movementDirection: Vec3 = new Vec3();

    /** 回程时指向施法者的方向缓存 */
    private _returnDirection: Vec3 = new Vec3();

    /** 施法者世界坐标缓存 */
    private _casterWorldPosition: Vec3 = new Vec3();

    /** 本次累计命中扫描长度 */
    private _frameHitLength: number = 0;

    /** 去程累计飞行距离 */
    private _outboundTravelDistance: number = 0;

    /** 回程累计飞行距离 */
    private _returnTravelDistance: number = 0;

    /** 回程开始时的总路径长度快照 */
    private _returnTotalDistance: number = 0;

    /** 当前阶段实时飞行速度 */
    private _currentFlySpeed: number = 0;

    /** 当前是否正在飞行 */
    private _isFlying: boolean = false;

    /** 当前是否正在结束回收 */
    private _isEnding: boolean = false;

    /** 是否已到达去程终点并等待命中检测 */
    private _isWaitingReturn: boolean = false;

    /** 是否已回到施法者附近并等待命中检测 */
    private _isWaitingRecover: boolean = false;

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

    /** 首个目标命中回调 */
    public onFirstTargetHit: ((runtime: BattleUnitRuntime) => void) | null = null;

    /** 本次飞行是否已处理首个目标命中 */
    private _hasTriggeredFirstTargetHit: boolean = false;

    constructor() {
        super();
        this.views['img'] = null;
    }

    public initUI(data?: unknown) {
        super.initUI(data);
        this.addListener();
    }

    public addListener() {
        this._frameHitLength = 0;
        this._outboundTravelDistance = 0;
        this._returnTravelDistance = 0;
        this._returnTotalDistance = 0;
        this._currentFlySpeed = 0;
        this._isFlying = false;
        this._isEnding = false;
        this._isWaitingReturn = false;
        this._isWaitingRecover = false;
        this._flightPhase = BoomerangFlightPhase.OUTBOUND;
        this._outboundHitUnitIdSet.clear();
        this._returnHitUnitIdSet.clear();
        this.campId = 0;
        this.lockedTargetUnitId = 0;
        this.onRecovered = null;
        this.onFirstTargetHit = null;
        this._hasTriggeredFirstTargetHit = false;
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
        this._returnTravelDistance = 0;
        this._returnTotalDistance = 0;
        this._currentFlySpeed = 0;
        this._isEnding = false;
        this._isFlying = true;
        this._isWaitingReturn = false;
        this._isWaitingRecover = false;
        this._flightPhase = BoomerangFlightPhase.OUTBOUND;
        this.campId = campId;
        this._outboundHitUnitIdSet.clear();
        this._returnHitUnitIdSet.clear();
        this._hasTriggeredFirstTargetHit = false;
        this.node.getWorldPosition(this._worldPosition);
        this._previousWorldPosition.set(this._worldPosition);
        this._lastHitCheckWorldPosition.set(this._worldPosition);
        this.registerProjectileFrameTask(this);
        this.node.setScale(this.projectileVisualScale, this.projectileVisualScale, this.projectileVisualScale);
        this.views['img'].active = true;
        if (this.flyAnim) {
            this.flyAnim.play();
        }
        this._syncBulletAnimationPauseState();
    }

    /** 每帧推进回旋镖飞行位置 */
    protected update(dt: number) {
        if (this._isPaused) {
            return;
        }
        if (!this._isFlying) {
            return;
        }
        if (this._isEnding || this._isWaitingReturn || this._isWaitingRecover) {
            return;
        }

        if (this._flightPhase === BoomerangFlightPhase.OUTBOUND) {
            this._moveOutbound(dt);
            if (this._outboundTravelDistance >= this.flyDistance) {
                this._isWaitingReturn = true;
            }
            return;
        }

        this._moveReturning(dt);
        this._checkRecoverCaster();
    }

    /** 执行一次分帧累计线段命中检测 */
    public processFrameTask(deltaTime: number) {

        if (this._isPaused || !this._isFlying || this._isEnding) {
            return;
        }

        this._previousWorldPosition.set(this._lastHitCheckWorldPosition);
        this._frameHitLength = Vec3.distance(this._lastHitCheckWorldPosition, this._worldPosition);
        if (this._flightPhase === BoomerangFlightPhase.OUTBOUND) {
            this._checkHit(this._outboundHitUnitIdSet);
        } else {
            this._checkHit(this._returnHitUnitIdSet);
        }
        this._lastHitCheckWorldPosition.set(this._worldPosition);

        if (this._isWaitingReturn) {
            this._startReturning();
            return;
        }
        if (this._isWaitingRecover) {
            this._recycle();
        }
    }

    /** 推进去程飞行 */
    private _moveOutbound(dt: number) {
        const remainDistance = this.flyDistance - this._outboundTravelDistance;
        if (remainDistance <= 0) {
            this._frameHitLength = 0;
            return;
        }

        const moveDistance = Math.min(
            this.buildAcceleratedMoveDistance(
                dt,
                this._outboundTravelDistance,
                this.flyDistance,
            ),
            remainDistance,
        );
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
        const moveDistance = this.buildAcceleratedMoveDistance(
            dt,
            this._returnTravelDistance,
            this._returnTotalDistance,
        );
        this._returnTravelDistance += moveDistance;
        this._moveByDirection(this._returnDirection, moveDistance);
    }

    /** 按指定方向推进一帧位移 */
    private _moveByDirection(direction: Vec3, moveDistance: number) {
        this._frameHitLength = moveDistance;
        this.node.getWorldPosition(this._worldPosition);
        this._worldPosition.set(
            this._worldPosition.x + direction.x * moveDistance,
            this._worldPosition.y + direction.y * moveDistance,
            this._worldPosition.z,
        );
        this.node.setWorldPosition(this._worldPosition);
        this.node.angle = Math.atan2(direction.y, direction.x) * 180 / Math.PI;
    }

    /** 检查当前阶段的沿途命中 */
    private _checkHit(hitUnitIdSet: Set<number>) {
        if (this._frameHitLength <= 0) {
            return;
        }

        Vec3.subtract(this._movementDirection, this._worldPosition, this._previousWorldPosition);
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
            // 先让散射回调记录命中位置，避免本次伤害击杀回收目标后再读取坐标。
            if (!this._hasTriggeredFirstTargetHit && this.onFirstTargetHit !== null) {
                this._hasTriggeredFirstTargetHit = true;
                this.onFirstTargetHit(runtime);
            }
            this.applyDamageToRuntime(runtime);
            this.playHitEffectAtCurrentPosition();
        }
    }

    /** 开始回程 */
    private _startReturning() {
        this._isWaitingReturn = false;
        this.readCasterWorldPosition(this._casterWorldPosition);
        this.node.getWorldPosition(this._worldPosition);
        this._returnTotalDistance = Vec3.distance(this._worldPosition, this._casterWorldPosition);
        this._returnTravelDistance = 0;
        this._currentFlySpeed = 0;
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
        this._isWaitingRecover = true;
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

        if (casterRuntime.body !== null) {
            if (!casterRuntime.body.isValid) {
                app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(casterRuntime.node, out);
                return;
            }
            casterRuntime.body.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(casterRuntime.node, out);
    }

    /** 构建单帧线性加速度位移 */
    private buildAcceleratedMoveDistance(
        dt: number,
        travelledDistance: number,
        totalDistance: number,
    ) {
        if (this.flySpeed <= 0) {
            throw new Error(`[BoomerangBullet] 飞行速度必须大于0: flySpeed=${this.flySpeed}`);
        }
        if (totalDistance <= 0) {
            return this.flySpeed * dt;
        }

        const accelerateDistance = totalDistance / 2;
        if (accelerateDistance <= 0) {
            return this.flySpeed * dt;
        }

        const previousSpeed = this._currentFlySpeed;
        if (travelledDistance < accelerateDistance) {
            const accelerateValue = this.flySpeed * this.flySpeed / (2 * accelerateDistance);
            const nextSpeed = Math.min(previousSpeed + accelerateValue * dt, this.flySpeed);
            this._currentFlySpeed = nextSpeed;
            return (previousSpeed + nextSpeed) * 0.5 * dt;
        }

        this._currentFlySpeed = this.flySpeed;
        return this.flySpeed * dt;
    }

    /** 回收当前回旋镖弹丸 */
    private _recycle() {
        if (this._isEnding) {
            return;
        }

        this._isEnding = true;
        this._isFlying = false;
        this._isWaitingReturn = false;
        this._isWaitingRecover = false;
        if (this.onRecovered !== null) {
            this.onRecovered(this.lockedTargetUnitId);
        }
        this._frameHitLength = 0;
        this._outboundTravelDistance = 0;
        this._returnTravelDistance = 0;
        this._returnTotalDistance = 0;
        this._currentFlySpeed = 0;
        this._flightPhase = BoomerangFlightPhase.OUTBOUND;
        this._outboundHitUnitIdSet.clear();
        this._returnHitUnitIdSet.clear();
        this.skillEffectList = null;
        this.skillEffectContext = null;
        this.casterNode = null;
        this.hitEffectKey = '';
        this.lockedTargetUnitId = 0;
        this.onRecovered = null;
        this.onFirstTargetHit = null;
        this._hasTriggeredFirstTargetHit = false;
        this.views['img'].active = false;
        this.unregisterProjectileFrameTask();
        app.objectPoolManager.recycle(this.poolKey, this.node);
    }
}
