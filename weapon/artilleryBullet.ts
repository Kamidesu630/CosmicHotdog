import { _decorator, Vec3, Quat, Node } from 'cc';
import { BaseBullet } from '../../framework/base/baseBullet';
import app from '../../app';
import { BulletConfig } from './bulletConfig';
import { AppEventType } from '../../appEventType';
const { ccclass, property } = _decorator;

/**
 * ArtilleryBullet - 曲射火炮子弹
 *
 * 用途：
 * - 实现贝塞尔曲线弹道
 * - 不使用真实物理，只是视觉上的曲线飞行
 * - 到达目标后触发命中检测
 */
@ccclass('ArtilleryBullet')
export class ArtilleryBullet extends BaseBullet {
    /**子弹配置*/
    @property({
        type: BulletConfig,
        tooltip: "子弹配置，包含速度、特效、音效等参数"
    })
    public config: BulletConfig = new BulletConfig();

    /**伤害值*/
    attackPower: number = 10;

    /**是否暴击*/
    isCritical: boolean = false;

    /**命中标记*/
    hitTarget: boolean = false;

    /**起点位置（世界坐标）*/
    private _startPos: Vec3 = new Vec3();

    /**终点位置（世界坐标）*/
    private _targetPos: Vec3 = new Vec3();

    /**控制点位置（贝塞尔曲线中点，世界坐标）*/
    private _controlPos: Vec3 = new Vec3();

    /**飞行进度（0-1）*/
    private _progress: number = 0;

    /**总飞行时间（秒）*/
    private _totalTime: number = 1.5;

    /**是否已初始化曲线参数*/
    private _isArcInitialized: boolean = false;

    /**缓存：敌人 damagePos 节点*/
    private _enemyDamagePosMap: Map<string, Vec3> = new Map();

    /**复用的临时对象（避免每帧创建，提升性能）*/
    private _tempVec3_1: Vec3 = new Vec3();
    private _tempVec3_2: Vec3 = new Vec3();
    private _tempVec3_3: Vec3 = new Vec3();
    private _tempQuat: Quat = new Quat();

    /**拖尾效果节点缓存*/
    private _trailEffectNode: Node | null = null;

    constructor() {
        super();
        this.views["bullet"] = null;
        this.views["bulletRoot"] = null;
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }

    public addListener() {
        // 重置标志
        this.hitTarget = false;
        this.isCritical = false;
        this._progress = 0;
        this._isArcInitialized = false;

        // 初始化时隐藏拖尾效果
        this.setTrailEffectActive(false);
    }

    /**
     * 递归查找拖尾节点并缓存
     */
    private _findTrailEffectNode(): Node | null {
        if (this._trailEffectNode) {
            return this._trailEffectNode;
        }
        const nodeName = this.config?.trailEffectNode || 'tuowei2';
        this._trailEffectNode = this._findNodeRecursive(this.node, nodeName);
        return this._trailEffectNode;
    }

    /**
     * 递归查找子节点
     */
    private _findNodeRecursive(parent: Node, name: string): Node | null {
        for (const child of parent.children) {
            if (child.name === name) {
                return child;
            }
            const found = this._findNodeRecursive(child, name);
            if (found) {
                return found;
            }
        }
        return null;
    }

    /**
     * 设置拖尾效果显示/隐藏
     */
    public setTrailEffectActive(active: boolean): void {
        const trailNode = this._findTrailEffectNode();
        if (trailNode) {
            trailNode.active = active;
        }
    }

    /**
     * 初始化曲线参数
     * @param startPos 起点位置（世界坐标）
     * @param targetPos 终点位置（世界坐标）
     * @param controlPos 控制点位置（世界坐标）
     * @param flightTime 飞行时间（秒）
     */
    public initArc(startPos: Vec3, targetPos: Vec3, controlPos: Vec3, flightTime: number): void {
        this._startPos.set(startPos);
        this._targetPos.set(targetPos);
        this._controlPos.set(controlPos);
        this._totalTime = flightTime;
        this._progress = 0;
        this._isArcInitialized = true;
        
        this.scheduleOnce(() => {
            app.audioMgr.playShellFlyClip(this.node);
        }, flightTime / 2);
    }

    /**
     * 重写移动逻辑：沿贝塞尔曲线飞行（优化版：复用对象，减少重复计算）
     */
    protected executeMove(deltaTime: number): void {
        if (!this._isArcInitialized) {
            return;
        }

        // 更新飞行进度
        this._progress += deltaTime / this._totalTime;

        if (this._progress >= 1.0) {
            this._progress = 1.0;
            // 到达目标位置
            this.node.setWorldPosition(this._targetPos);
            this._onReachTarget();
            return;
        }

        // 计算当前位置（复用 _tempVec3_1）
        this._bezierLerp(this._startPos, this._controlPos, this._targetPos, this._progress, this._tempVec3_1);
        this.node.setWorldPosition(this._tempVec3_1);

        // 计算下一帧位置用于朝向（复用 _tempVec3_2）
        const nextProgress = Math.min(this._progress + deltaTime / this._totalTime, 1.0);
        this._bezierLerp(this._startPos, this._controlPos, this._targetPos, nextProgress, this._tempVec3_2);

        // 计算飞行方向（复用 _tempVec3_3）
        Vec3.subtract(this._tempVec3_3, this._tempVec3_2, this._tempVec3_1);

        if (this._tempVec3_3.lengthSqr() > 1e-6) {
            this._tempVec3_3.normalize();
            Quat.rotationTo(this._tempQuat, Vec3.FORWARD, this._tempVec3_3);
            this.node.setRotation(this._tempQuat);
        }
    }

    /**
     * 二次贝塞尔曲线插值（优化版：复用输出对象，避免创建临时对象）
     * @param p0 起点
     * @param p1 控制点
     * @param p2 终点
     * @param t 进度（0-1）
     * @param out 输出对象（复用）
     */
    private _bezierLerp(p0: Vec3, p1: Vec3, p2: Vec3, t: number, out: Vec3): void {
        const t2 = t * t;
        const mt = 1 - t;
        const mt2 = mt * mt;

        out.x = mt2 * p0.x + 2 * mt * t * p1.x + t2 * p2.x;
        out.y = mt2 * p0.y + 2 * mt * t * p1.y + t2 * p2.y;
        out.z = mt2 * p0.z + 2 * mt * t * p1.z + t2 * p2.z;
    }

    /**
     * 到达目标位置时触发
     */
    private _onReachTarget(): void {
        // 标记命中
        this.hitTarget = true;

        // 播放命中音效
        this._playHitSound();

        // 触发命中检测（检测范围内的敌人）
        this._checkHitTargets();

        // 播放命中特效
        this._playHitEffect();

        // 触发镜头抖动（基于距离衰减）
        this._triggerCameraShake();

        // 延迟1秒
        this.scheduleOnce(() => {
            // 延迟1秒后回收
            this.recycle();
        }, 0.5);
    }

    /**
     * 检测命中目标（范围伤害，使用四叉树优化）
     */
    private _checkHitTargets(): void {
        const bulletPos = this.node.getWorldPosition();
        const hitRadius = this.getHitRadius();

        // 优先使用四叉树查询（性能优化）
        if (app.quadTreeManager && app.quadTreeManager.QuadTreeEnabled) {
            const nearbyEnemies = app.quadTreeManager.queryEnemiesInRange(
                bulletPos.x,
                bulletPos.z,
                hitRadius
            );

            // 只遍历附近的敌人
            for (const enemy of nearbyEnemies) {
                const damagePos = enemy.getChildByName("damagePos");
                if (!damagePos) continue;

                const enemyPos = damagePos.getWorldPosition();
                const distance = Vec3.distance(bulletPos, enemyPos);

                if (distance <= hitRadius) {
                    this.onHitTarget(enemy);
                }
            }
            return;
        }
    }

    /**
     * 播放命中特效
     */
    private _playHitEffect(): void {
        // 优先播放 AOE 爆炸特效，否则使用普通命中特效
        const effectName = (this.config && this.config.aoeHitEffectName)
            ? this.config.aoeHitEffectName
            : this.config?.hitEffects?.onTarget?.[0];

        if (effectName) {
            const effectPos = this.node.getWorldPosition();
            app.effectManager?.playEffect(effectName, this.node);
        }
    }

    /**
     * 获取命中半径（用于范围伤害检测）
     */
    protected getHitRadius(): number {
        // 优先使用配置中的 AOE 范围，否则使用默认值
        if (this.config && this.config.aoeDamageRadius > 0) {
            return this.config.aoeDamageRadius;
        }
        return 2.0; // 默认2米范围伤害
    }

    /**
     * 获取最大飞行距离（曲射不需要此限制）
     */
    protected getMaxDistance(): number {
        return 9999; // 曲射子弹由时间控制，不需要距离限制
    }

    /**
     * 重写命中检测：曲射子弹不需要逐帧检测，只在到达目标时检测
     * 禁用 BaseBullet 的 hurtTrigger，避免四叉树提前触发命中
     */
    protected hurtTrigger(): void {
        // 曲射子弹到达目标后才检测，不需要逐帧检测
        // 命中检测在 _onReachTarget() -> _checkHitTargets() 中处理
    }

    /**
     * 获取目标迭代器（曲射子弹不需要逐帧检测）
     */
    protected getTargetIterator(): Iterable<any> | null {
        return null; // 曲射子弹到达目标后才检测
    }

    /**
     * 命中目标回调
     */
    protected onHitTarget(target: any): void {
        // 获取敌人的唯一标识
        const enemyKey = target?.uuid;
        if (!enemyKey) return;

        // 发送伤害事件（与直射子弹保持一致）
        app.notification.emit(AppEventType.GAME_BULLET_HIT_MONSTER, enemyKey, this.attackPower);
    }

    /**
     * 触发镜头抖动（基于距离衰减）
     * 距离 ≤ 5 时：最大抖动强度
     * 距离 5-40 之间：线性衰减
     * 距离 ≥ 40 时：无抖动效果
     */
    private _triggerCameraShake(): void {
        // 获取玩家位置
        const playerNode = app.combatData?.heroData?.node;
        if (!playerNode) {
            return; // 玩家节点不存在，不触发抖动
        }

        const playerPos = playerNode.worldPosition;
        const bulletPos = this.node.getWorldPosition();
        const distance = Vec3.distance(playerPos, bulletPos);

        // 距离范围配置
        const minDistance = 5;   // 最大抖动距离
        const maxDistance = 40;  // 无抖动距离

        // 计算抖动强度（距离衰减）
        let shakeIntensity = 0;
        if (distance <= minDistance) {
            // 距离 ≤ 5 时，使用最大抖动强度
            shakeIntensity = 1.0;
        } else if (distance < maxDistance) {
            // 距离 5-40 之间，线性衰减
            shakeIntensity = 1.0 - (distance - minDistance) / (maxDistance - minDistance);
        }
        // 距离 ≥ 40 时，shakeIntensity = 0，不触发抖动

        // 只有抖动强度 > 0 时才触发
        if (shakeIntensity > 0) {
            // 基础抖动参数
            const baseDuration = 0.5;      // 持续时间
            const baseStrength = 0.02;     // 抖动强度
            const baseFrequency = 4;       // 抖动频率

            // 应用距离衰减
            app.notification.emit(
                AppEventType.GAME_CAMERA_SHAKE,
                baseDuration * shakeIntensity,
                baseStrength * shakeIntensity,
                baseFrequency
            );
        }
    }

    /**
     * 播放命中音效
     */
    private _playHitSound(): void {
        if (!this.config || !this.config.sounds || !this.config.sounds.onHitTarget) {
            return; // 未配置音效，不播放
        }

        // 播放配置的命中音效
        this.playBulletSound(this.config.sounds.onHitTarget);
    }

    /**
     * 播放子弹音效（与直射子弹保持一致）
     */
    private playBulletSound(soundName: string): void {
        if (!soundName || soundName === "") {
            return;
        }

        // 根据音效名称调用对应的播放方法
        switch (soundName) {
            case "bulletHit":
                // app.audioMgr.playBulletHitClip(this.node);
                break;
            case "bulletHitObstacle":
                // app.audioMgr.playBulletHitObstacleClip(this.node);
                break;
            case "missile":
                app.audioMgr.playMissileExplosionClip(this.node);
                break;
            default:
                // 未知音效名称，不播放
                break;
        }
    }

    /**
     * 回收子弹
     */
    public recycle(): void {
        this.hitTarget = false;
        this._progress = 0;
        this._isArcInitialized = false;
        this.node.active = false;

        // 放回对象池
        if (this.config && this.config.prefabName) {
            app.effectManager?.recycle(this.config.prefabName, this.node);
        }
    }
}
