import { _decorator, Animation, Vec3 } from 'cc';
import app from '../../../app';
import { BattleUnitRuntime } from '../../battle/systems/unitRegistrySystem';
import { bulletBase } from '../base/bulletBase';

const { ccclass } = _decorator;

@ccclass('PiercingBullet')
export class PiercingBullet extends bulletBase {
    /** 弹丸当前飞行方向 */
    private _direction: Vec3 = new Vec3();

    /** 弹丸当前世界坐标缓存 */
    private _worldPosition: Vec3 = new Vec3();

    /** 弹丸上一帧世界坐标缓存 */
    private _previousWorldPosition: Vec3 = new Vec3();

    /** 弹丸本帧位移缓存 */
    private _movement: Vec3 = new Vec3();

    /** 弹丸本次累计命中扫描长度 */
    private _frameHitLength: number = 0;

    /** 上次命中检测世界坐标缓存 */
    private _lastHitCheckWorldPosition: Vec3 = new Vec3();

    /** 是否已到达终点并等待命中检测 */
    private _isWaitingFinishCheck: boolean = false;

    /** 已累计飞行距离 */
    private _travelDistance: number = 0;

    /** 当前弹丸是否已经开始飞行 */
    private _isFlying: boolean = false;

    /** 当前弹丸是否已经进入回收阶段 */
    private _isEnding: boolean = false;

    /** 已命中的单位编号集合，保证同一目标只受击一次 */
    private _hitUnitIdSet: Set<number> = new Set<number>();

    /** 线段命中结果复用列表 */
    private _segmentHitRuntimeList: BattleUnitRuntime[] = [];

    /** 线段扫描候选单位复用列表 */
    private _nearbyRuntimeList: BattleUnitRuntime[] = [];

    /** 线段扫描目标坐标复用缓存 */
    private _segmentTargetPosition: Vec3 = new Vec3();

    /** 线段扫描目标缩放复用缓存 */
    private _segmentTargetScale: Vec3 = new Vec3();

    /** 是否启用技能 rect 命中扫描 */
    private _useSkillRectHit: boolean = false;

    /** 技能 rect 命中宽度 */
    private _skillHitWidth: number = 0;

    /** 弹丸所属阵营 */
    public campId: number = 0;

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
        this._frameHitLength = 0;
        this._isFlying = false;
        this._isEnding = false;
        this._isWaitingFinishCheck = false;
        this._hitUnitIdSet.clear();
        this._segmentHitRuntimeList.length = 0;
        this._nearbyRuntimeList.length = 0;
        this._useSkillRectHit = false;
        this._skillHitWidth = 0;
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
     * 初始化 2D 穿透弹运行时数据
     * @param direction 发射方向
     * @param campId 弹丸所属阵营
     */
    public initBullet(direction: Vec3, campId: number) {
        this._direction.set(direction);
        this._direction.normalize();
        this._travelDistance = 0;
        this._frameHitLength = 0;
        this._isEnding = false;
        this._isFlying = true;
        this._isWaitingFinishCheck = false;
        this.campId = campId;
        this._hitUnitIdSet.clear();
        this.node.getWorldPosition(this._worldPosition);
        this._previousWorldPosition.set(this._worldPosition);
        this._lastHitCheckWorldPosition.set(this._worldPosition);
        this._applySkillHitProfileIfNeeded();
        this.registerProjectileFrameTask(this);
        this.node.setScale(this.projectileVisualScale, this.projectileVisualScale, this.projectileVisualScale);
        this.views['img'].active = true;
        if(this.flyAnim){
            this.flyAnim.play();
        }
        this._syncBulletAnimationPauseState();
    }

    /** 每帧推进穿透弹视觉位置 */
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

        this._move(dt);
        if (this._travelDistance >= this.flyDistance) {
            this._isWaitingFinishCheck = true;
        }
    }

    /** 执行一次分帧累计线段命中检测 */
    public processFrameTask(deltaTime: number) {

        if (this._isPaused || !this._isFlying || this._isEnding) {
            return;
        }

        this._previousWorldPosition.set(this._lastHitCheckWorldPosition);
        this._frameHitLength = Vec3.distance(this._lastHitCheckWorldPosition, this._worldPosition);
        this._checkHit();
        this._lastHitCheckWorldPosition.set(this._worldPosition);
        if (this._isWaitingFinishCheck && !this._isEnding) {
            this._finishAtEndPoint();
        }
    }

    /** 执行 2D 直线飞行 */
    private _move(dt: number) {
        const remainDistance = this.flyDistance - this._travelDistance;
        if (remainDistance <= 0) {
            this._frameHitLength = 0;
            return;
        }

        const moveDistance = Math.min(this.flySpeed * dt, remainDistance);
        this._travelDistance += moveDistance;
        this._frameHitLength = moveDistance;

        this.node.getWorldPosition(this._worldPosition);
        this._movement.set(
            this._direction.x * moveDistance,
            this._direction.y * moveDistance,
            0,
        );
        this._worldPosition.add(this._movement);
        this.node.setWorldPosition(this._worldPosition);
    }

    /** 检查本帧穿透命中的全部敌方单位 */
    private _checkHit() {
        if (this._useSkillRectHit) {
            this._checkSkillRectHit();
            return;
        }

        const hitRuntimeList = app.combatData.unitRegistrySystem.findTargetsInBulletSegment(
            this._previousWorldPosition,
            this._worldPosition,
            this.campId,
            this.hitRadius,
            this._segmentHitRuntimeList,
            this._nearbyRuntimeList,
            this._segmentTargetPosition,
            this._segmentTargetScale,
        );

        for (let i = 0; i < hitRuntimeList.length; i++) {
            const runtime = hitRuntimeList[i];
            if (this._hitUnitIdSet.has(runtime.unitId)) {
                continue;
            }
            this._hitUnitIdSet.add(runtime.unitId);
            this.applyDamageToRuntime(runtime);
        }
    }

    /** 按技能 rect 命中配置扫描沿途目标 */
    private _checkSkillRectHit() {
        if (this._frameHitLength <= 0) {
            return;
        }

        const hitRuntimeList = app.combatData.unitRegistrySystem.findTargetsInForwardRectByWorldPosition(
            this._previousWorldPosition,
            this.campId,
            this._direction,
            this._frameHitLength,
            this._skillHitWidth,
        );

        for (let i = 0; i < hitRuntimeList.length; i++) {
            const runtime = hitRuntimeList[i];
            if (this._hitUnitIdSet.has(runtime.unitId)) {
                continue;
            }
            this._hitUnitIdSet.add(runtime.unitId);
            this.applyDamageToRuntime(runtime);
        }
    }

    /** 到达终点后播放爆炸并回收 */
    private _finishAtEndPoint() {
        this._isEnding = true;
        this._isFlying = false;
        this._isWaitingFinishCheck = false;
        this.playHitEffectAtCurrentPosition();
        this._recycle();
    }

    /** 根据技能命中配置决定是否启用 rect 扫描 */
    private _applySkillHitProfileIfNeeded() {
        if (this.skillHitLength <= 0) {
            return;
        }
        if (this.skillHitWidth <= 0) {
            throw new Error(`[PiercingBullet] rect 命中宽度必须大于0: length=${this.skillHitLength}, width=${this.skillHitWidth}`);
        }

        this._useSkillRectHit = true;
        this.flyDistance = Math.min(this.flyDistance, this.skillHitLength);
        this._skillHitWidth = this.skillHitWidth;
    }

    /** 回收当前弹丸 */
    private _recycle() {
        this._isEnding = true;
        this._isFlying = false;
        this._isWaitingFinishCheck = false;
        this._travelDistance = 0;
        this._frameHitLength = 0;
        this._hitUnitIdSet.clear();
        this._segmentHitRuntimeList.length = 0;
        this._nearbyRuntimeList.length = 0;
        this._useSkillRectHit = false;
        this._skillHitWidth = 0;
        this.skillEffectList = null;
        this.skillEffectContext = null;
        this.casterNode = null;
        this.hitEffectKey = '';
        this.views['img'].active = false;
        this.unregisterProjectileFrameTask();
        app.objectPoolManager.recycle(this.poolKey, this.node);
    }
}
