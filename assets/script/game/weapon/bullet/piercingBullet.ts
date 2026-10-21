import { _decorator, Animation, Node, Tween, tween, UIOpacity, Vec3 } from 'cc';
import app from '../../../app';
import { BattleUnitRuntime } from '../../battle/systems/unitRegistrySystem';
import { bulletBase } from '../base/bulletBase';

const { ccclass } = _decorator;

@ccclass('PiercingBullet')
export class PiercingBullet extends bulletBase {
    /** 弹丸当前飞行方向 */
    private _direction: Vec3 = new Vec3();

    /** 弹丸视觉节点初始缩放 */
    private _imgBaseScale: Vec3 = new Vec3();

    /** 弹丸根节点透明度组件 */
    private _uiOpacity: UIOpacity = null;

    /** 是否已缓存弹丸视觉节点初始缩放 */
    private _isImgBaseScaleCached: boolean = false;

    /** 弹丸当前世界坐标缓存 */
    private _worldPosition: Vec3 = new Vec3();

    /** 弹丸上一帧世界坐标缓存 */
    private _previousWorldPosition: Vec3 = new Vec3();

    /** 弹丸本帧位移缓存 */
    private _movement: Vec3 = new Vec3();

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

    /** 是否已开始播放退场淡出 */
    private _isFadeOutPlaying: boolean = false;

    /** 退场淡出是否已播放完成 */
    private _isFadeOutFinished: boolean = false;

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

    /** 帧事件特效世界坐标缓存 */
    private _animationEventEffectWorldPosition: Vec3 = new Vec3();

    /** 弹丸所属阵营 */
    public campId: number = 0;

    /** 命中目标时是否播放特效 */
    public playHitEffectOnTarget: boolean = false;

    /** 帧事件特效对象池键 */
    public animationEventEffectPoolKey: string = '';

    /** 帧事件特效坐标挂点名称 */
    public animationEventEffectAnchorNodeName: string = '';

    /** 帧事件特效父节点 */
    public animationEventEffectParentNode: Node | null = null;

    /** 入场淡入时长 */
    public fadeInSeconds: number = 0;

    /** 退场淡出时长 */
    public fadeOutSeconds: number = 0;

    /** 提前开始退场淡出的秒数 */
    public fadeOutLeadSeconds: number = 0;

    /** 抵达终点时是否播放命中特效 */
    public playEndHitEffect: boolean = true;

    /** 抵达终点后的业务回调 */
    public onReachEndCallback: ((worldPosition: Vec3) => void) | null = null;

    constructor() {
        super();
        this.views['img'] = null;
    }

    public initUI(data?: unknown) {
        super.initUI();
        this.addListener();
    }

    public addListener() {
        /** 当前弹丸视觉节点 */
        const imgNode = this.views['img'];
        if (!this._isImgBaseScaleCached) {
            this._imgBaseScale.set(imgNode.scale);
            this._isImgBaseScaleCached = true;
        }
        imgNode.setScale(this._imgBaseScale);
        this._travelDistance = 0;
        this._isFlying = false;
        this._isEnding = false;
        this._isFadeOutPlaying = false;
        this._isFadeOutFinished = false;
        this._isWaitingFinishCheck = false;
        this._hitUnitIdSet.clear();
        this._segmentHitRuntimeList.length = 0;
        this._nearbyRuntimeList.length = 0;
        this.skillEffectList = null;
        this.onSkillHit = null;
        this.skillEffectContext = null;
        this.casterNode = null;
        this.hitEffectKey = '';
        this.projectileVisualScale = 1;
        this.hitEffectScale = 1;
        this.playHitEffectOnTarget = false;
        this.animationEventEffectPoolKey = '';
        this.animationEventEffectAnchorNodeName = '';
        this.animationEventEffectParentNode = null;
        this.fadeInSeconds = 0;
        this.fadeOutSeconds = 0;
        this.fadeOutLeadSeconds = 0;
        this.playEndHitEffect = true;
        this.onReachEndCallback = null;
        if (this._uiOpacity !== null) {
            Tween.stopAllByTarget(this._uiOpacity);
            this._uiOpacity.opacity = 255;
        }

        if (!this.isInit) {
            this.flyAnim = this.node.getComponent(Animation);
            this.isInit = true;
        }

        this.node.setScale(1, 1, 1);
        imgNode.active = false;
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
        this._isEnding = false;
        this._isFlying = true;
        this._isFadeOutPlaying = false;
        this._isFadeOutFinished = false;
        this._isWaitingFinishCheck = false;
        this.campId = campId;
        this._hitUnitIdSet.clear();
        this.node.getWorldPosition(this._worldPosition);
        this._previousWorldPosition.set(this._worldPosition);
        this._lastHitCheckWorldPosition.set(this._worldPosition);
        this.registerProjectileFrameTask(this);
        this.node.setScale(this.projectileVisualScale, this.projectileVisualScale, this.projectileVisualScale);
        this.views['img'].active = true;
        this.playFadeIn();
        if(this.flyAnim){
            this.flyAnim.play();
        }
        this._syncBulletAnimationPauseState();
    }

    /** 播放入场淡入 */
    private playFadeIn() {
        if (this.fadeInSeconds <= 0) {
            return;
        }
        this._uiOpacity = this.node.getComponent(UIOpacity);
        Tween.stopAllByTarget(this._uiOpacity);
        this._uiOpacity.opacity = 0;
        tween(this._uiOpacity)
            .to(this.fadeInSeconds, { opacity: 255 })
            .start();
    }

    /** 设置弹丸视觉节点的垂直翻转状态 */
    public setVisualVerticalFlip(shouldFlip: boolean) {
        /** 当前视觉缩放Y轴值 */
        const scaleY = shouldFlip ? -this._imgBaseScale.y : this._imgBaseScale.y;
        this.views['img'].setScale(this._imgBaseScale.x, scaleY, this._imgBaseScale.z);
    }

    /** 动画帧事件触发特效 */
    public async triggerEffect() {
        if (this.animationEventEffectPoolKey === '') {
            throw new Error('[PiercingBullet] 帧事件特效对象池键未配置');
        }
        if (this.animationEventEffectParentNode === null) {
            throw new Error('[PiercingBullet] 帧事件特效父节点未配置');
        }
        const anchorNode = this.node.getChildByName(this.animationEventEffectAnchorNodeName);
        anchorNode.getWorldPosition(this._animationEventEffectWorldPosition);
        /** 帧事件特效坐标快照，避免对象池分帧出池前缓存被后续帧事件覆盖 */
        const effectWorldPosition = new Vec3(
            this._animationEventEffectWorldPosition.x,
            this._animationEventEffectWorldPosition.y,
            this._animationEventEffectWorldPosition.z,
        );
        await app.objectPoolManager.spawnEffectAndRecycle(
            this.animationEventEffectPoolKey,
            this.animationEventEffectParentNode,
            effectWorldPosition,
        );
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
        this.tryPlayFadeOutBeforeReachEnd();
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

    /** 在抵达终点前按预设时长播放退场淡出 */
    private tryPlayFadeOutBeforeReachEnd() {
        if (this.fadeOutSeconds <= 0) {
            return;
        }
        if (this.fadeOutLeadSeconds <= 0) {
            return;
        }
        if (this._isFadeOutPlaying) {
            return;
        }
        const remainDistance = this.flyDistance - this._travelDistance;
        const remainSeconds = remainDistance / this.flySpeed;
        if (remainSeconds > this.fadeOutLeadSeconds) {
            return;
        }
        this.playFadeOut();
    }

    /** 检查本帧穿透命中的全部敌方单位 */
    private _checkHit() {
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
            if (this.playHitEffectOnTarget) {
                this.playHitEffectAtCurrentPosition();
            }
        }
    }

    /** 到达终点后执行收尾表现并回收 */
    private _finishAtEndPoint() {
        this._isEnding = true;
        this._isFlying = false;
        this._isWaitingFinishCheck = false;
        if (this.playEndHitEffect) {
            this.playHitEffectAtCurrentPosition();
        }
        if (this.onReachEndCallback !== null) {
            this.node.getWorldPosition(this._hitEffectWorldPosition);
            /** 终点坐标快照，避免对象池复用后位置被覆盖 */
            const endWorldPosition = new Vec3(
                this._hitEffectWorldPosition.x,
                this._hitEffectWorldPosition.y,
                this._hitEffectWorldPosition.z,
            );
            this.onReachEndCallback(endWorldPosition);
        }
        if (this._isFadeOutPlaying) {
            if (this._isFadeOutFinished) {
                this._recycle();
            }
            return;
        }
        if (this.fadeOutSeconds <= 0) {
            this._recycle();
            return;
        }
        this.playFadeOut();
    }

    /** 播放退场淡出 */
    private playFadeOut() {
        this._isFadeOutPlaying = true;
        this._isFadeOutFinished = false;
        Tween.stopAllByTarget(this._uiOpacity);
        tween(this._uiOpacity)
            .to(this.fadeOutSeconds, { opacity: 0 })
            .call(() => {
                this.onFadeOutFinished();
            })
            .start();
    }

    /** 退场淡出完成后回收弹丸 */
    private onFadeOutFinished() {
        this._isFadeOutFinished = true;
        if (!this._isEnding) {
            return;
        }
        this._recycle();
    }

    /** 回收当前弹丸 */
    private _recycle() {
        this._isEnding = true;
        this._isFlying = false;
        this._isWaitingFinishCheck = false;
        this._travelDistance = 0;
        this._hitUnitIdSet.clear();
        this._segmentHitRuntimeList.length = 0;
        this._nearbyRuntimeList.length = 0;
        this.skillEffectList = null;
        this.onSkillHit = null;
        this.skillEffectContext = null;
        this.casterNode = null;
        this.hitEffectKey = '';
        if (this._uiOpacity !== null) {
            Tween.stopAllByTarget(this._uiOpacity);
            this._uiOpacity.opacity = 255;
        }
        this.views['img'].active = false;
        this.unregisterProjectileFrameTask();
        app.objectPoolManager.recycle(this.poolKey, this.node);
    }
}
