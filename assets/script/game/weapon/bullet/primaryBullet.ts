import { _decorator, Animation, Vec3 } from 'cc';
import type { BattleDangerZones } from '../../battle/systems/battleDangerZones';
import app from '../../../app';
import { BattleUnitRuntime, BulletSegmentHitResult } from '../../battle/systems/unitRegistrySystem';
import { bulletBase } from '../base/bulletBase';

const { ccclass } = _decorator;

@ccclass('PrimaryBullet')
export class PrimaryBullet extends bulletBase {
    /** 到达射程且未命中时的单次回调，用于母弹分裂 */
    public onFlightEnd: ((position: Vec3, direction: Vec3) => void) = null;
    /** 弹丸当前飞行方向 */
    private _direction: Vec3 = new Vec3();

    /** 弹丸当前世界坐标缓存 */
    private _worldPosition: Vec3 = new Vec3();

    /** 弹丸本帧位移缓存 */
    private _movement: Vec3 = new Vec3();

    /** 弹丸线段命中结果缓存 */
    private _hitResult: BulletSegmentHitResult = {
        runtime: null,
        progress: 0,
        impactWorldPosition: new Vec3(),
    };
    /** 上次命中检测世界坐标缓存 */
    private _lastHitCheckWorldPosition: Vec3 = new Vec3();
    /** 是否已到达终点并等待命中检测 */
    private _isWaitingFinishCheck: boolean = false;

    /** 已累计飞行距离 */
    private _travelDistance: number = 0;

    /** 当前弹丸是否已经开始飞行 */
    private _isFlying: boolean = false;

    /** 当前弹丸是否已经命中 */
    private _isHit: boolean = false;

    /** 弹丸所属阵营 */
    public campId: number = 0;

    /** 命中时需要忽略的单位编号，0 表示不忽略 */
    public ignoredHitUnitId: number = 0;

    /** 爆炸镜头抖动持续时间 */
    public explodeShakeDuration: number = 0;

    /** 爆炸镜头横向抖动振幅 */
    public explodeShakeAmplitudeX: number = 0;

    /** 爆炸镜头纵向抖动振幅 */
    public explodeShakeAmplitudeY: number = 0;

    /** 爆炸镜头抖动频率 */
    public explodeShakeFrequency: number = 0;

    /** 本次弹丸爆炸时是否播放主角1技能2爆炸音效。 */
    public playHero1Skill2ExplodeSound: boolean = false;

    constructor() {
        super();
        this.views['img'] = null;
    }

    public initUI(data?: unknown) {
        super.initUI();
        this.addListener();
    }

    public addListener() {
        this.onFlightEnd = null;
        this._travelDistance = 0;
        this._isFlying = false;
        this._isHit = false;
        this._isWaitingFinishCheck = false;
        this.ignoredHitUnitId = 0;
        this.skillEffectList = null;
        this.onSkillHit = null;
        this.skillEffectContext = null;
        this.casterNode = null;
        this.hitEffectKey = '';
        this.playHero1AttackHitSound = false;
        this.explodeShakeDuration = 0;
        this.explodeShakeAmplitudeX = 0;
        this.explodeShakeAmplitudeY = 0;
        this.explodeShakeFrequency = 0;
        this.playHero1Skill2ExplodeSound = false;

        if (!this.isInit) {
            this.flyAnim = this.node.getComponent(Animation);
            this.isInit = true;
        }

        this.views['img'].active = false;
        this._syncBulletAnimationPauseState();
        this.onResetBulletState();
    }

    /**
     * 初始化 2D 弹丸运行时数据
     * @param direction 发射方向
     * @param campId 弹丸所属阵营
     */
    public initBullet(direction: Vec3, campId: number) {
        this._direction.set(direction);
        this._direction.normalize();
        this._travelDistance = 0;
        this._isHit = false;
        this._isFlying = true;
        this._isWaitingFinishCheck = false;
        this.campId = campId;
        if (campId === 2) app.combatData.autoPlay.sources.add(this);
        this._applySkillHitProfileIfNeeded();
        this.node.getWorldPosition(this._worldPosition);
        this._lastHitCheckWorldPosition.set(this._worldPosition);
        this.registerProjectileFrameTask(this);
        this.views['img'].active = true;
        if(this.flyAnim){
            this.flyAnim.play();
        }
        this._syncBulletAnimationPauseState();
    }

    /** 只收集半秒内可能接近玩家的敌方弹丸 */
    public collectAutoPlayDangers(zones: BattleDangerZones) {
        if (!this._isFlying || this._isHit || !this.node.activeInHierarchy) return;
        /** 玩家当前位置 */
        const hero = app.combatData.heroData;
        /** 半秒内双方可能接近的距离 */
        const reach = (this.flySpeed + hero.stats.speed) * 0.5 + this.hitRadius + hero.stats.size + 8;
        if (Vec3.squaredDistance(this._worldPosition, hero.node.worldPosition) > reach * reach) return;
        zones.projectile(this._worldPosition.x, this._worldPosition.y, this.hitRadius,
            this._direction.x * this.flySpeed, this._direction.y * this.flySpeed,
            Math.max(0, (this.flyDistance - this._travelDistance) / this.flySpeed));
    }

    protected onDisable() {
        app.combatData.autoPlay.sources.delete(this);
    }

    /** 每帧推进弹道视觉位置 */
    protected update(dt: number) {
        if (this._isPaused) {
            return;
        }

        if (!this._isFlying) {
            return;
        }

        if (this._isHit) {
            return;
        }

        if (this._isWaitingFinishCheck) {
            return;
        }
        this._move(dt);
        if (this._travelDistance >= this.flyDistance) {
            this._isWaitingFinishCheck = true;
        }
    }

    /** 执行一次分帧累计线段命中检测 */
    public processFrameTask(deltaTime: number) {

        if (this._isPaused || !this._isFlying || this._isHit) {
            return;
        }
        this._checkHit();
        if (this._isHit) {
            return;
        }
        this._lastHitCheckWorldPosition.set(this._worldPosition);
        if (this._isWaitingFinishCheck && !this._isHit) {
            this._finishAtEndPoint();
        }
    }

    /** 执行 2D 直线飞行 */
    private _move(dt: number) {
        /** 本帧剩余可飞行距离 */
        const remainDistance = this.flyDistance - this._travelDistance;
        /** 本帧实际移动距离，避免最后一帧越过射程终点 */
        const moveDistance = Math.min(this.flySpeed * dt, Math.max(0, remainDistance));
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

    /** 检查是否命中敌方单位 */
    private _checkHit() {
        const hitRuntime = app.combatData.unitRegistrySystem.findFirstHitTargetByBulletSegment(
            this._lastHitCheckWorldPosition,
            this._worldPosition,
            this.campId,
            this.hitRadius,
            this.ignoredHitUnitId,
            this._hitResult,
        );
        if (hitRuntime) {
            this._worldPosition.set(this._hitResult.impactWorldPosition);
            this.node.setWorldPosition(this._worldPosition);
            this._hitTarget(hitRuntime);
        }
    }

    /** 处理命中目标后的逻辑 */
    private _hitTarget(runtime: BattleUnitRuntime) {
        this._isHit = true;
        this._isFlying = false;

        if (this.damageRange > 0) {
            this._hitTargetsInRange();
            this.onBulletHitTarget(runtime);
            this._playHitEffect();
            return;
        }

        this.applyDamageToRuntime(runtime);
        this.playHero1AttackHitSoundIfNeeded();
        this.onBulletHitTarget(runtime);
        this._playHitEffect();
    }

    /** 对范围内全部敌人造成伤害 */
    private _hitTargetsInRange() {
        const targetList = app.combatData.unitRegistrySystem.findTargetsInRangeByBullet(
            this.node,
            this.campId,
            this.damageRange,
        );

        for (let i = 0; i < targetList.length; i++) {
            this.applyDamageToRuntime(targetList[i]);
        }
    }

    /** 播放命中动画特效 */
    private _playHitEffect() {
        if (this.playHero1Skill2ExplodeSound) {
            app.audioMgr.playHero1Skill2ExplodeClip();
        }
        this.playHitEffectAtCurrentPosition();
        this._playExplodeCameraShake();
        this._recycle();
    }

    /** 到达飞行终点后播放爆炸并回收 */
    private _finishAtEndPoint() {
        if (this.onFlightEnd !== null) {
            /** 先清除回调，避免回收或重入重复分裂 */
            const onFlightEnd = this.onFlightEnd;
            this.onFlightEnd = null;
            this._isHit = true;
            this._isFlying = false;
            try {
                // 分裂只播放现有爆炸动效，不追加范围伤害或重复结算命中。
                this.playHitEffectAtCurrentPosition();
                onFlightEnd(this._worldPosition, this._direction);
            } finally {
                this._recycle();
            }
            return;
        }
        this._isHit = true;
        this._isFlying = false;
        this._isWaitingFinishCheck = false;
        if (this.damageRange > 0) {
            this._hitTargetsInRange();
        }
        this._playHitEffect();
    }

    /** 播放爆炸镜头抖动 */
    private _playExplodeCameraShake() {
        if (this.explodeShakeDuration <= 0) {
            return;
        }
        if (this.explodeShakeAmplitudeX <= 0) {
            return;
        }
        if (this.explodeShakeAmplitudeY <= 0) {
            return;
        }
        if (this.explodeShakeFrequency <= 0) {
            return;
        }

        app.combatData.battleCameraSystem.playShake({
            duration: this.explodeShakeDuration,
            amplitudeX: this.explodeShakeAmplitudeX,
            amplitudeY: this.explodeShakeAmplitudeY,
            frequency: this.explodeShakeFrequency,
            fadeOut: true,
        });
    }

    /** 根据技能圆形命中配置修正技能弹丸范围伤害 */
    private _applySkillHitProfileIfNeeded() {
        if (this.skillHitRadius > 0) {
            this.damageRange = this.skillHitRadius;
        }
    }

    /** 回收当前弹丸 */
    private _recycle() {
        app.combatData.autoPlay.sources.delete(this);
        this.onFlightEnd = null;
        this._isHit = true;
        this._isFlying = false;
        this._isWaitingFinishCheck = false;
        this.onBeforeRecycle();
        this.skillEffectList = null;
        this.onSkillHit = null;
        this.skillEffectContext = null;
        this.casterNode = null;
        this.hitEffectKey = '';
        this.ignoredHitUnitId = 0;
        this.explodeShakeDuration = 0;
        this.explodeShakeAmplitudeX = 0;
        this.explodeShakeAmplitudeY = 0;
        this.explodeShakeFrequency = 0;
        this.playHero1Skill2ExplodeSound = false;
        this.views['img'].active = false;
        this.unregisterProjectileFrameTask();
        app.objectPoolManager.recycle(this.poolKey, this.node);
    }

    /** 子弹状态重置后的扩展入口 */
    protected onResetBulletState() {
    }

    /** 命中目标后的扩展入口 */
    protected onBulletHitTarget(runtime: BattleUnitRuntime) {

    }

    /** 子弹回收前的扩展入口 */
    protected onBeforeRecycle() {
    }
}
