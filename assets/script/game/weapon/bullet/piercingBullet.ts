import { _decorator, Animation, Node, Tween, tween, UIOpacity, Vec3 } from 'cc';
import app from '../../../app';
import { Camera, view } from 'cc';
import { BattleUnitRuntime } from '../../battle/systems/unitRegistrySystem';
import { bulletBase } from '../base/bulletBase';

const { ccclass } = _decorator;

@ccclass('PiercingBullet')
export class PiercingBullet extends bulletBase {
    /** 弹丸当前飞行方向 */
    private _direction: Vec3 = new Vec3();

    /** 是否在当前可视区域四边反射 */
    public bounceAtVisibleBounds: boolean = false;

    /** 允许的反弹次数，用尽后在下一次碰边时结束 */
    public maxBounceCount: number = 0;

    /** 本次飞行已完成的反弹次数 */
    private _bounceCount: number = 0;

    /** 反射后是否按左右朝向翻转表现 */
    public flipVisualOnBounce: boolean = false;

    /** 反射弹使用的战斗主相机 */
    private _bounceCamera: Camera = null;

    /** 主相机世界坐标缓存 */
    private _cameraWorldPosition: Vec3 = new Vec3();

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

    /** 当前飞行段已命中的单位编号集合，每次实际反弹后重置 */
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
        this.bounceAtVisibleBounds = false;
        this.maxBounceCount = 0;
        this._bounceCount = 0;
        this.flipVisualOnBounce = false;
        this._bounceCamera = null;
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
        this._bounceCount = 0;
        this._isFadeOutPlaying = false;
        this._isFadeOutFinished = false;
        this._isWaitingFinishCheck = false;
        this.campId = campId;
        this._hitUnitIdSet.clear();
        this.node.getWorldPosition(this._worldPosition);
        this._previousWorldPosition.set(this._worldPosition);
        this._lastHitCheckWorldPosition.set(this._worldPosition);
        if (this.bounceAtVisibleBounds) {
            this._bounceCamera = app.combatData.heroData.node.getChildByName('mainCamera').getComponent(Camera);
        }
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
        if (this.bounceAtVisibleBounds) {
            return;
        }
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
        if (this.bounceAtVisibleBounds) {
            this.node.getWorldPosition(this._worldPosition);
            this.moveWithVisibleBoundsReflection(this.flySpeed * dt);
            return;
        }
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

    /** 分段推进反射弹，转折前结算线段，避免跨过墙角形成虚假命中 */
    private moveWithVisibleBoundsReflection(moveDistance: number) {
        /** 当前可视尺寸，用于匹配战斗主相机的实际宽高比 */
        const visibleSize = view.getVisibleSize();
        /** 扣除碰撞半径后的可飞行半高 */
        const halfHeight = this._bounceCamera.orthoHeight - this.hitRadius;
        /** 扣除碰撞半径后的可飞行半宽 */
        const halfWidth = this._bounceCamera.orthoHeight * visibleSize.width / visibleSize.height - this.hitRadius;
        if (halfWidth <= 0 || halfHeight <= 0) {
            throw new Error('[PiercingBullet] 可视区域无法容纳反射弹');
        }
        this._bounceCamera.node.getWorldPosition(this._cameraWorldPosition);
        /** 当前可视区域左边界 */
        const minX = this._cameraWorldPosition.x - halfWidth;
        /** 当前可视区域右边界 */
        const maxX = this._cameraWorldPosition.x + halfWidth;
        /** 当前可视区域下边界 */
        const minY = this._cameraWorldPosition.y - halfHeight;
        /** 当前可视区域上边界 */
        const maxY = this._cameraWorldPosition.y + halfHeight;
        /** 相机移动后，将弹丸约束到新的可视区域 */
        const boundedX = Math.min(maxX, Math.max(minX, this._worldPosition.x));
        /** 相机移动后的纵向约束坐标 */
        const boundedY = Math.min(maxY, Math.max(minY, this._worldPosition.y));
        if (boundedX !== this._worldPosition.x || boundedY !== this._worldPosition.y) {
            this.checkHitBeforeReflection();
            this._worldPosition.set(boundedX, boundedY, this._worldPosition.z);
            this._lastHitCheckWorldPosition.set(this._worldPosition);
            this.node.setWorldPosition(this._worldPosition);
        }
        /** 本帧尚未消耗的路程，支持低帧率下连续多次反射 */
        let remainingDistance = moveDistance;
        while (remainingDistance > 0) {
            /** 沿当前方向抵达竖直边界的路程 */
            const distanceX = this._direction.x === 0 ? Infinity
                : Math.max(0, ((this._direction.x > 0 ? maxX : minX) - this._worldPosition.x) / this._direction.x);
            /** 沿当前方向抵达水平边界的路程 */
            const distanceY = this._direction.y === 0 ? Infinity
                : Math.max(0, ((this._direction.y > 0 ? maxY : minY) - this._worldPosition.y) / this._direction.y);
            /** 最近边界距离 */
            const boundaryDistance = Math.min(distanceX, distanceY);
            /** 本段实际飞行路程 */
            const segmentDistance = Math.min(remainingDistance, boundaryDistance);
            this._worldPosition.x += this._direction.x * segmentDistance;
            this._worldPosition.y += this._direction.y * segmentDistance;
            this.node.setWorldPosition(this._worldPosition);
            remainingDistance -= segmentDistance;
            if (boundaryDistance <= segmentDistance) {
                this.checkHitBeforeReflection();
                if (this._bounceCount >= this.maxBounceCount) {
                    this._isWaitingFinishCheck = true;
                    return;
                }
                this._bounceCount += 1;
                // 反弹前的线段已结算，新方向允许再次命中之前的目标。
                this._hitUnitIdSet.clear();
                if (distanceX <= distanceY) this._direction.x = -this._direction.x;
                if (distanceY <= distanceX) this._direction.y = -this._direction.y;
                this.node.angle = Math.atan2(this._direction.y, this._direction.x) * 180 / Math.PI;
                if (this.flipVisualOnBounce) {
                    this.node.setScale(this.projectileVisualScale,
                        this._direction.x >= 0 ? this.projectileVisualScale : -this.projectileVisualScale,
                        this.projectileVisualScale);
                }
            }
        }
    }

    /** 转折点立即结算之前累计的命中检测，并重设下一段起点 */
    private checkHitBeforeReflection() {
        this._previousWorldPosition.set(this._lastHitCheckWorldPosition);
        this._checkHit();
        this._lastHitCheckWorldPosition.set(this._worldPosition);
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
        this._bounceCount = 0;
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
