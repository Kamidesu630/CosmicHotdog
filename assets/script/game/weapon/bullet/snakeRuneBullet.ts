import { _decorator, Animation, Vec3 } from 'cc';
import app from '../../../app';
import { BattleUnitRuntime, BulletSegmentHitResult } from '../../battle/systems/unitRegistrySystem';
import { bulletBase } from '../base/bulletBase';

const { ccclass } = _decorator;
const FULL_CIRCLE_RADIAN = Math.PI * 2;
const RADIAN_TO_DEGREE = 180 / Math.PI;

/** 蛇形符文弹 */
@ccclass('SnakeRuneBullet')
export class SnakeRuneBullet extends bulletBase {
    /** 起点世界坐标缓存 */
    private _startWorldPosition: Vec3 = new Vec3();

    /** 当前世界坐标缓存 */
    private _worldPosition: Vec3 = new Vec3();

    /** 当前中心线方向缓存 */
    private _baseDirection: Vec3 = new Vec3();

    /** 当前法线方向缓存 */
    private _normalDirection: Vec3 = new Vec3();

    /** 当前切线方向缓存 */
    private _tangentDirection: Vec3 = new Vec3();

    /** 命中位置缓存 */
    private _hitWorldPosition: Vec3 = new Vec3();

    /** 弹丸线段命中结果缓存 */
    private _hitResult: BulletSegmentHitResult = {
        runtime: null,
        progress: 0,
        impactWorldPosition: new Vec3(),
    };

    /** 已累计沿中心线前进距离 */
    private _travelDistance: number = 0;

    /** 本次飞行总路程 */
    private _totalDistance: number = 0;

    /** 上次命中检测时的中心线累计距离 */
    private _lastHitCheckTravelDistance: number = 0;

    /** 蛇形轨迹分段扫描起点缓存 */
    private _segmentStartWorldPosition: Vec3 = new Vec3();

    /** 蛇形轨迹分段扫描终点缓存 */
    private _segmentEndWorldPosition: Vec3 = new Vec3();

    /** 当前是否正在飞行 */
    private _isFlying: boolean = false;

    /** 当前是否已经进入结束阶段 */
    private _isEnding: boolean = false;

    /** 是否已抵达终点并等待命中检测 */
    private _isWaitingFinishCheck: boolean = false;

    /** 弹丸所属阵营 */
    public campId: number = 0;

    /** 蛇形摆动振幅 */
    public snakeAmplitude: number = 45;

    /** 蛇形摆动总波次数 */
    public snakeWaveCount: number = 2;

    /** 到达终点判定距离 */
    public arriveThreshold: number = 10;

    /** 是否跟随切线方向旋转 */
    public rotateByTangent: boolean = true;

    constructor() {
        super();
        this.views['img'] = null;
    }

    public initUI(data?: unknown) {
        super.initUI();
        this.addListener();
    }

    /** 初始化弹丸状态 */
    public addListener() {
        this._travelDistance = 0;
        this._totalDistance = 0;
        this._lastHitCheckTravelDistance = 0;
        this._isFlying = false;
        this._isEnding = false;
        this._isWaitingFinishCheck = false;
        this.campId = 0;
        this.skillEffectList = null;
        this.skillEffectContext = null;
        this.casterNode = null;
        this.hitEffectKey = '';
        this.playHero1AttackHitSound = false;
        this.targetNode = null;
        this.targetWorldPosition.set(0, 0, 0);
        this.projectileVisualScale = 1;
        this.hitEffectScale = 1;
        this.damageRange = 0;
        this.snakeAmplitude = 45;
        this.snakeWaveCount = 2;
        this.arriveThreshold = 10;
        this.rotateByTangent = true;

        if (!this.isInit) {
            this.flyAnim = this.node.getComponent(Animation);
            this.isInit = true;
        }

        this.node.setScale(1, 1, 1);
        this.views['img'].active = false;
        this._syncBulletAnimationPauseState();
    }

    /**
     * 初始化蛇形符文弹
     * @param direction 初始发射方向
     * @param campId 弹丸所属阵营
     */
    public initBullet(direction: Vec3, campId: number) {
        if (direction.lengthSqr() <= 0) {
            throw new Error('[SnakeRuneBullet] 初始化方向不能为空');
        }
        if (this.hitRadius <= 0) {
            throw new Error(`[SnakeRuneBullet] 命中半径必须大于0: hitRadius=${this.hitRadius}`);
        }
        if (this.flySpeed <= 0) {
            throw new Error(`[SnakeRuneBullet] 飞行速度必须大于0: flySpeed=${this.flySpeed}`);
        }
        if (this.arriveThreshold <= 0) {
            throw new Error(`[SnakeRuneBullet] 到达阈值必须大于0: arriveThreshold=${this.arriveThreshold}`);
        }
        if (this.snakeAmplitude < 0) {
            throw new Error(`[SnakeRuneBullet] 蛇形振幅不能小于0: snakeAmplitude=${this.snakeAmplitude}`);
        }
        if (this.snakeWaveCount < 0) {
            throw new Error(`[SnakeRuneBullet] 蛇形波次数不能小于0: snakeWaveCount=${this.snakeWaveCount}`);
        }

        this.node.getWorldPosition(this._startWorldPosition);
        this._worldPosition.set(this._startWorldPosition);
        this._travelDistance = 0;
        this._lastHitCheckTravelDistance = 0;
        this._isEnding = false;
        this._isFlying = true;
        this._isWaitingFinishCheck = false;
        this.campId = campId;

        Vec3.subtract(this._baseDirection, this.targetWorldPosition, this._startWorldPosition);
        if (this._baseDirection.lengthSqr() <= 0) {
            this._baseDirection.set(direction);
            this._baseDirection.normalize();
            this._totalDistance = this.flyDistance;
            this.targetWorldPosition.set(
                this._startWorldPosition.x + this._baseDirection.x * this.flyDistance,
                this._startWorldPosition.y + this._baseDirection.y * this.flyDistance,
                this._startWorldPosition.z,
            );
        }
        else {
            this._totalDistance = this._baseDirection.length();
            this._baseDirection.normalize();
        }

        if (this._totalDistance <= 0) {
            throw new Error(`[SnakeRuneBullet] 飞行总路程必须大于0: totalDistance=${this._totalDistance}`);
        }

        this._normalDirection.set(-this._baseDirection.y, this._baseDirection.x, 0);
        this.node.setScale(this.projectileVisualScale, this.projectileVisualScale, this.projectileVisualScale);
        this.views['img'].active = true;
        if (this.flyAnim !== null) {
            this.flyAnim.play();
        }
        this.registerProjectileFrameTask(this);
        this.refreshNodeAngle(0);
        this._syncBulletAnimationPauseState();
    }

    /** 每帧推进蛇形弹道视觉位置 */
    protected update(dt: number) {
        if (this._isPaused) {
            return;
        }
        if (!this._isFlying) {
            return;
        }
        if (this._isEnding || this._isWaitingFinishCheck) {
            return;
        }

        this.moveSnake(dt);
        this.checkArriveTarget();
    }

    /** 执行一次分帧蛇形轨迹命中检测 */
    public processFrameTask(deltaTime: number) {

        if (this._isPaused || !this._isFlying || this._isEnding) {
            return;
        }

        this.checkHitOnFlight();
        if (this._isEnding) {
            return;
        }
        this._lastHitCheckTravelDistance = this._travelDistance;
        if (this._isWaitingFinishCheck) {
            this.explodeAtTargetPosition();
        }
    }

    /** 按蛇形轨迹推进弹丸 */
    private moveSnake(dt: number) {
        const remainDistance = this._totalDistance - this._travelDistance;
        if (remainDistance <= 0) {
            return;
        }

        const moveDistance = Math.min(this.flySpeed * dt, remainDistance);
        this._travelDistance += moveDistance;

        const progress = this._travelDistance / this._totalDistance;
        const lateralOffset = this.buildLateralOffset(progress);
        this._worldPosition.set(
            this._startWorldPosition.x + this._baseDirection.x * this._travelDistance + this._normalDirection.x * lateralOffset,
            this._startWorldPosition.y + this._baseDirection.y * this._travelDistance + this._normalDirection.y * lateralOffset,
            this._startWorldPosition.z,
        );
        this.node.setWorldPosition(this._worldPosition);
        this.refreshNodeAngle(progress);
    }

    /** 检查飞行途中是否命中 */
    private checkHitOnFlight() {
        const hitCheckMoveDistance = this._travelDistance - this._lastHitCheckTravelDistance;
        if (hitCheckMoveDistance <= 0) {
            return;
        }

        const maxSegmentLength = Math.max(this.hitRadius, 1);
        const progressDelta = hitCheckMoveDistance / this._totalDistance;
        const lateralTravelDistance = progressDelta * this.snakeWaveCount * FULL_CIRCLE_RADIAN * this.snakeAmplitude;
        const segmentCount = Math.max(1, Math.ceil((hitCheckMoveDistance + lateralTravelDistance) / maxSegmentLength));
        this.buildWorldPositionByTravelDistance(this._lastHitCheckTravelDistance, this._segmentStartWorldPosition);

        for (let segmentIndex = 1; segmentIndex <= segmentCount; segmentIndex++) {
            const segmentTravelDistance = this._lastHitCheckTravelDistance
                + hitCheckMoveDistance * segmentIndex / segmentCount;
            this.buildWorldPositionByTravelDistance(segmentTravelDistance, this._segmentEndWorldPosition);
            const hitRuntime = app.combatData.unitRegistrySystem.findFirstHitTargetByBulletSegment(
                this._segmentStartWorldPosition,
                this._segmentEndWorldPosition,
                this.campId,
                this.hitRadius,
                0,
                this._hitResult,
            );
            if (hitRuntime !== null && this.canApplyDamageToRuntime(hitRuntime)) {
                this.explodeAtRuntime(hitRuntime, this._hitResult.impactWorldPosition);
                return;
            }
            this._segmentStartWorldPosition.set(this._segmentEndWorldPosition);
        }
    }

    /** 检查是否已经到达终点 */
    private checkArriveTarget() {
        const distance = Vec3.distance(this._worldPosition, this.targetWorldPosition);
        if (distance > this.arriveThreshold && this._travelDistance < this._totalDistance) {
            return;
        }

        this.node.setWorldPosition(this.targetWorldPosition);
        this._worldPosition.set(this.targetWorldPosition);
        this._isWaitingFinishCheck = true;
    }

    /** 在实际命中位置爆炸 */
    private explodeAtRuntime(targetRuntime: BattleUnitRuntime, impactWorldPosition: Vec3) {
        if (this._isEnding) {
            return;
        }

        this._hitWorldPosition.set(impactWorldPosition);
        this.node.setWorldPosition(this._hitWorldPosition);
        this.applyDamageToRuntime(targetRuntime);
        this.playHero1AttackHitSoundIfNeeded();
        this.playHitEffectAtWorldPosition(this._hitWorldPosition);
        this.recycleBullet();
    }

    /** 在终点位置爆炸 */
    private explodeAtTargetPosition() {
        if (this._isEnding) {
            return;
        }

        this.playHitEffectAtWorldPosition(this.targetWorldPosition);
        this.recycleBullet();
    }

    /** 刷新子弹朝向 */
    private refreshNodeAngle(progress: number) {
        if (!this.rotateByTangent) {
            this.node.angle = Math.atan2(this._baseDirection.y, this._baseDirection.x) * RADIAN_TO_DEGREE;
            return;
        }

        const tangentScale = this.buildLateralDerivative(progress);
        this._tangentDirection.set(
            this._baseDirection.x + this._normalDirection.x * tangentScale,
            this._baseDirection.y + this._normalDirection.y * tangentScale,
            0,
        );
        if (this._tangentDirection.lengthSqr() <= 0) {
            this.node.angle = Math.atan2(this._baseDirection.y, this._baseDirection.x) * RADIAN_TO_DEGREE;
            return;
        }
        this._tangentDirection.normalize();
        this.node.angle = Math.atan2(this._tangentDirection.y, this._tangentDirection.x) * RADIAN_TO_DEGREE;
    }

    /** 构建当前横向偏移 */
    private buildLateralOffset(progress: number) {
        if (this.snakeAmplitude <= 0) {
            return 0;
        }
        if (this.snakeWaveCount <= 0) {
            return 0;
        }
        return Math.sin(progress * this.snakeWaveCount * FULL_CIRCLE_RADIAN) * this.snakeAmplitude;
    }

    /** 按中心线累计距离计算蛇形轨迹世界坐标 */
    private buildWorldPositionByTravelDistance(travelDistance: number, out: Vec3) {
        const progress = travelDistance / this._totalDistance;
        const lateralOffset = this.buildLateralOffset(progress);
        out.set(
            this._startWorldPosition.x + this._baseDirection.x * travelDistance + this._normalDirection.x * lateralOffset,
            this._startWorldPosition.y + this._baseDirection.y * travelDistance + this._normalDirection.y * lateralOffset,
            this._startWorldPosition.z,
        );
    }

    /** 构建当前横向偏移导数 */
    private buildLateralDerivative(progress: number) {
        if (this.snakeAmplitude <= 0) {
            return 0;
        }
        if (this.snakeWaveCount <= 0) {
            return 0;
        }
        return Math.cos(progress * this.snakeWaveCount * FULL_CIRCLE_RADIAN)
            * this.snakeAmplitude
            * this.snakeWaveCount
            * FULL_CIRCLE_RADIAN
            / this._totalDistance;
    }

    /** 读取单位世界坐标 */
    private readRuntimeWorldPosition(runtime: BattleUnitRuntime, out: Vec3) {
        if (runtime.body !== null) {
            if (!runtime.body.isValid) {
                app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(runtime.node, out);
                return;
            }
            runtime.body.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(runtime.node, out);
    }

    /** 回收当前弹丸 */
    private recycleBullet() {
        if (this._isEnding) {
            return;
        }

        this._isEnding = true;
        this._isFlying = false;
        this._isWaitingFinishCheck = false;
        this._travelDistance = 0;
        this._totalDistance = 0;
        this._lastHitCheckTravelDistance = 0;
        this.campId = 0;
        this.skillEffectList = null;
        this.skillEffectContext = null;
        this.casterNode = null;
        this.hitEffectKey = '';
        this.targetNode = null;
        this.targetWorldPosition.set(0, 0, 0);
        this.views['img'].active = false;
        this.unregisterProjectileFrameTask();
        app.objectPoolManager.recycle(this.poolKey, this.node);
    }
}
