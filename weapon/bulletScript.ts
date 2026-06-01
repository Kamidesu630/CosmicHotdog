import { _decorator, Animation, Camera, Component, Node, ParticleSystem, Vec3, director, Quat } from 'cc';
import { BaseBullet } from '../../framework/base/baseBullet';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { HeroEventType } from '../hero/heroEvent';
import { BulletConfig, HitDetectionMode } from './bulletConfig';
const { ccclass, property } = _decorator;

@ccclass('BulletScript')
export class BulletScript extends BaseBullet {
    /**
     * BulletScript - 玩家/敌人子弹实现
     *
     * 用途
     * - 扩展 `BaseBullet`：启用帧间障碍射线命中、颜色区分对象池、目标集合与命中回调；
     * - 支持命中障碍/目标时的特效播放与延迟回收；
     * - 兼容"看板视觉"矫正（子节点始终朝向飞行方向）。
     * - 配置驱动：通过 BulletConfig 统一管理速度、特效、音效等参数
     */

    // ========== 全局命中特效限流 ==========
    /**当前活跃的命中特效数量*/
    private static _activeHitEffectCount: number = 0;
    /**最大同时播放的命中特效数量*/
    private static readonly _maxActiveHitEffects: number = 15;

    /**
     * 子弹配置（可在编辑器中配置，或通过代码动态设置）
     */
    @property({
        type: BulletConfig,
        tooltip: "子弹配置，包含速度、特效、音效等参数"
    })
    public config: BulletConfig = new BulletConfig();

    /**
     * 飞行速度（米/秒）
     * 说明：从 BaseBullet 继承，可通过配置或直接赋值设置
     */
    speed: number = 500;

    collider: any;

    /** 物理分组常量 */
    private readonly GROUP_HEAD = 1 << 1;   // 2 - 怪物头部
    private readonly GROUP_SPINE = 1 << 2;  // 4 - 怪物身体
    private readonly GROUP_SCENE = 1 << 3;  // 8 - 场景障碍物
    private readonly GROUP_REWARD = 1 << 4;  // 16 - 奖励目标

    /** 伤害值：命中后用于事件或直接结算 */
    attackPower:number = 10;

    /** 是否暴击：用于特效播放和视觉反馈 */
    isCritical:boolean = false;

    /** 命中标记：命中后不再移动/检测，等待回收 */
    hitTarget:boolean = false;

    /** 缓存：敌人 damagePos 节点，减少查找开销 */
    private _enemyDamagePosMap: Map<Node, Node> = new Map();

    /**弩箭*/
    @property({
        tooltip: "弩箭",
    })
    public nuxwu:boolean = false;

    public Animation:Animation = null;

    /** 相机缓存（如需切回对相机看板时使用） */
    private _cam: Camera = null;
    private _tmpVec: Vec3 = new Vec3();
    private _tmpDir: Vec3 = new Vec3();
    private _tmpTarget: Vec3 = new Vec3();

    /**
     * 获取拖尾节点（使用配置中的节点名）
     */
    private get trailNode(): Node | null {
        if (!this.config || !this.config.trailEffectNode) return null;
        return this.views[this.config.trailEffectNode];
    }

    constructor(){
        super();
        // 注意：拖尾节点名从 config.trailEffectNode 动态获取，不需要在这里硬编码
        this.views["bullet"] = null;
        this.views["bulletRoot"] = null;
        // 启用障碍射线命中，子弹会被障碍物阻挡
        this.enableObstacleRaycast = true;
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }

    /**
     * 视觉矫正：将渲染节点保持“零滚转”并面向相机
     * - 根节点继续用于位移与命中逻辑，不做Z轴硬锁，避免飞行方向偏移
     * - 仅在视觉子节点上用 lookAt(camera, Up=Y) 消除侧滚，允许 pitch/yaw
     */
    protected lateUpdate(dt: number): void {
        const bulletRoot = this.views["bulletRoot"] as Node;
        if (!bulletRoot || !bulletRoot.isValid) return;
        // 面向飞行方向：允许 pitch，零滚转（Up=世界Y）
        const worldPos = bulletRoot.getWorldPosition(this._tmpVec);
        const forward = this.node.forward; // 世界 forward
        this._tmpDir.set(forward.x, forward.y, forward.z);
        if (this._tmpDir.lengthSqr() < 1e-8) return;
        this._tmpDir.normalize();
        this._tmpTarget.set(worldPos.x + this._tmpDir.x, worldPos.y + this._tmpDir.y, worldPos.z + this._tmpDir.z);
        bulletRoot.lookAt(this._tmpTarget, Vec3.UP);
    }

    /**
     * 重写移动逻辑：支持最小Y坐标限制（防御塔俯射防护）
     */
    protected executeMove(deltaTime: number): void {
        // 复用基类预分配的 Vec3，避免每帧创建新对象
        const forward = this.node.forward;
        const speedDt = this.speed * deltaTime;
        this._tmpMovement.set(forward.x * speedDt, forward.y * speedDt, forward.z * speedDt);
        this._tmpNewPos.set(this.node.position);
        this._tmpNewPos.add(this._tmpMovement);

        // 从配置读取 minY 限制
        const minY = this.config.getMinY();
        if (minY !== null && this._tmpNewPos.y < minY) {
            this._tmpNewPos.y = minY;

            // 当到达最低高度时，修改forward方向为水平飞行（去掉Y分量）
            if (forward.y < 0) {
                this._tmpMovement.set(forward.x, 0, forward.z);
                this._tmpMovement.normalize();
                this.node.forward = this._tmpMovement;
            }
        }

        this.node.position = this._tmpNewPos;
    }

    private _ensureCamera() {
        if (this._cam && this._cam.node && this._cam.node.isValid) return;
        const camNode = (app as any)?.commonModel?.cameraManager?.cameraMin;
        if (camNode && camNode.isValid) {
            const c = camNode.getComponent(Camera);
            if (c) {
                this._cam = c;
                return;
            }
        }
        const scene = director.getScene();
        if (scene) {
            const c = scene.getComponentInChildren(Camera);
            if (c) this._cam = c;
        }
    }
    public addListener(){
        // 重置标志
        this.hitTarget = false;
        this.isCritical = false;

        // 初始化分帧偏移
        this.initFrameOffset();

        // 从配置同步速度（如果 config.speed 被设置过）
        if (this.config && this.config.speed > 0) {
            this.speed = this.config.speed;
        }

        // 根据命中检测模式配置射线检测
        if (this.config.hitDetectionMode === HitDetectionMode.Raycast) {
            // 射线检测模式：启用射线检测
            this.enableObstacleRaycast = true;
            // 配置射线掩码：检测头部(2) + 身体(4) + 场景障碍物(8) + 奖励目标(16) = 30
            this.obstacleLayerMask = this.GROUP_HEAD | this.GROUP_SPINE | this.GROUP_SCENE | this.GROUP_REWARD;
        } else {
            // 距离检测模式：禁用射线检测，使用 hurtTrigger 进行距离判断
            this.enableObstacleRaycast = false;
            this.obstacleLayerMask = undefined;
        }

        // 播放子弹动画（如果配置启用）
        if (this.config.enableAnimation) {
            if (!this.Animation) {
                this.Animation = this.node.getComponent(Animation);
            }
            if (this.Animation) {
                this.Animation.play();
            }
        }

        // 根据拥有者决定是否显示拖尾
        if (this.config.owner === 'hero') {
            // 启用拖尾前先初始化拖尾节点（清理残留粒子并重置）
            this._initTrailEffect();
        } else {
            // 敌人子弹不显示拖尾
            if (this.trailNode) {
                this.trailNode.active = false;
            }
        }
    }

    /**
     * 初始化拖尾特效
     * - 先彻底清理拖尾节点的粒子残留
     * - 激活拖尾节点
     * - 递归重启所有粒子组件
     */
    private _initTrailEffect(): void {
        if (!this.trailNode) return;

        // 步骤1：先禁用节点，确保粒子完全停止
        this.trailNode.active = false;

        // 步骤2：递归清理所有粒子（停止+清空）
        this._cleanupParticles(this.trailNode);

        // 步骤3：激活节点
        this.trailNode.active = true;

        // 步骤4：播放拖尾动画（如果有）
        const anim = this.trailNode.getComponent(Animation);
        if (anim) {
            anim.play("tuowei");
        }

        // 步骤5：递归重启所有粒子特效
        this._restartParticles(this.trailNode);
    }

    /**动画播放*/
    public playAnimation() {
        if(this.trailNode) {
            this.trailNode.active = true;
            this.trailNode.getComponent(Animation)?.play("tuowei");

            // 重启拖尾粒子特效（递归查找并播放）
            this._restartParticles(this.trailNode);
        }
    }

    /**
     * 递归重启节点及其所有子节点的粒子特效
     * @param node 要重启的节点
     */
    private _restartParticles(node: Node): void {
        if (!node || !node.isValid) return;

        // 获取当前节点的所有粒子组件
        const particles = node.getComponents(ParticleSystem);
        if (particles && particles.length > 0) {
            for (const ps of particles) {
                if (!ps) continue;
                // 重置粒子系统并播放
                ps.clear();          // 清空旧粒子
                ps.play();           // 从头开始播放
            }
        }

        // 递归处理所有子节点
        for (let i = 0; i < node.children.length; i++) {
            this._restartParticles(node.children[i]);
        }
    }

    /** 命中半径（米），从配置读取 */
    protected getHitRadius(): number {
        return this.config.getHitRadius();
    }

    /** 最大飞行距离（米），按类型区分 */
    protected getMaxDistance(): number {
        if (this.config.owner === 'hero') {
            return 50;
        }
        return 50;
    }

    /**
     * 距离检测命中逻辑
     * 说明：
     * - 射线检测模式：不使用此方法，由 tryHitObstacleByRay 处理
     * - 距离检测模式：遍历目标集合，检测与 damagePos 的距离
     */
    protected hurtTrigger() {
        // 射线检测模式下不使用距离检测
        if (this.config.hitDetectionMode === HitDetectionMode.Raycast) {
            return;
        }

        // 距离检测模式：检测与目标 damagePos 的距离
        const bulletPos = this.node.getWorldPosition();
        const hitThreshold = this.config.distanceHitThreshold;

        // 优先使用四叉树查询（性能优化）
        if (app.quadTreeManager && app.quadTreeManager.enabled) {
            const nearbyEnemies = app.quadTreeManager.queryEnemiesInRange(
                bulletPos.x,
                bulletPos.z,
                hitThreshold
            );

            for (const enemy of nearbyEnemies) {
                const damagePosNode = this.getTargetDamagePosNode(enemy);
                if (!damagePosNode) continue;

                const targetPos = damagePosNode.getWorldPosition();
                const dist = Vec3.distance(bulletPos, targetPos);

                if (dist <= hitThreshold) {
                    this.hitTarget = true;
                    this._handleDistanceHit(enemy);
                    return;
                }
            }
            return;
        }

        // 降级方案：遍历目标集合
        const iter = this.getTargetIterator();
        if (!iter) return;

        for (const item of iter) {
            const damagePosNode = this.getTargetDamagePosNode(item);
            if (!damagePosNode) continue;

            const targetPos = damagePosNode.getWorldPosition();
            const dist = Vec3.distance(bulletPos, targetPos);

            if (dist <= hitThreshold) {
                this.hitTarget = true;
                this._handleDistanceHit(item);
                return;
            }
        }
    }

    /** 目标集合：玩家子弹→怪物Map；敌人子弹→玩家单体 */
    protected getTargetIterator(): Iterable<any> | null {
        if (this.config.owner === 'hero') {
            const targetMap = app.combatData.enemyMap;
            if (!targetMap) return null;
            // 直接返回 Map 的 values() 迭代器，避免构建中间数组
            return targetMap.values();
        } else {
            const heroNode = app.combatData.heroData.node;
            if (!heroNode) return null;
            return [{ key: 'hero', node: heroNode }];
        }
    }

    /** 定位并缓存目标 damagePos 节点（玩家子弹对怪物启用缓存） */
    protected getTargetDamagePosNode(target: any): Node | null {
        if (!target) return null;
        const node: Node = target.node ? target.node : (target as Node);
        if (this.config.owner === 'hero') {
            let damagePosNode = this._enemyDamagePosMap.get(node);
            if (!damagePosNode || !damagePosNode.isValid) {
                damagePosNode = node.getChildByName('damagePos');
                if (damagePosNode) this._enemyDamagePosMap.set(node, damagePosNode);
            }
            return damagePosNode || null;
        }
        return node.getChildByName('damagePos') || null;
    }

    /**
     * 重写：过滤射线检测中的"非障碍"节点
     * - 玩家子弹：不过滤怪物，允许命中怪物的部位碰撞体
     * - 敌人子弹：过滤怪物，避免误伤
     */
    protected shouldIgnoreAsNonObstacle(node: Node): boolean {
        if (!node) return true;

        // 过滤自身及其子节点
        if (this.isDescendantOf(node, this.node) || this.isDescendantOf(this.node, node)) {
            return true;
        }

        // 过滤英雄节点及其子节点
        const heroNode = app?.combatData?.heroData?.node;
        if (heroNode && (node === heroNode || this.isDescendantOf(node, heroNode))) {
            return true;
        }

        // 如果是敌人子弹，也要过滤怪物（避免误伤同伴）
        if (this.config.owner === 'enemy') {
            const enemyMap = app?.combatData?.enemyMap;
            if (enemyMap && enemyMap.size > 0) {
                for (const [, enemyNode] of enemyMap) {
                    if (!enemyNode) continue;
                    if (node === enemyNode || this.isDescendantOf(node, enemyNode)) {
                        return true;
                    }
                }
            }
        }

        // 玩家子弹不过滤怪物，允许射线命中怪物的部位碰撞体
        return false;
    }

    /** 命中处理：按拥有者分流（玩家→事件，敌人→直接扣血） */
    protected onHitTarget(target: any): void {
        if (this.config.owner === 'hero') {
            const key = (target && target.uuid) ? target.uuid : (target.key as string);

            // 发出命中敌人通知（非障碍物）
            app.notification.emit(HeroEventType.HERO_HIT_ENEMY);

            // 发送伤害事件
            app.notification.emit(AppEventType.GAME_BULLET_HIT_MONSTER, key, this.attackPower);

            //播放命中目标特效
            this.heroHitTargetEffect(target);
        } else {
            app.notification.emit(HeroEventType.HERO_TAKES_DAMAGE, this.attackPower);
            //播放命中目标特效
            this.heroHitTargetEffect();
        }
    }

    /**
     * 命中处理：根据碰撞体分组判断命中类型
     * - GROUP_HEAD (2)：怪物头部，200% 伤害
     * - GROUP_SPINE (4)：怪物身体，100% 伤害
     * - GROUP_SCENE (8)：场景障碍物，播放障碍物特效
     */
    protected onHitObstacle(obstacleNode: Node, hitPoint: Vec3, hitNormal?: Vec3): void {
        // 动态获取 Collider 类，避免静态导入
        const cc = (globalThis as any)['cc'] || (window as any)['cc'];
        const Collider = cc?.Collider;

        // 获取命中节点上的碰撞体组件
        const collider: any = Collider ? obstacleNode.getComponent(Collider) : null;
        if (!collider) {
            // 没有碰撞体，直接回收
            this.recycle();
            return;
        }

        // 获取碰撞体的物理分组
        const group = collider.getGroup();

        // 头部命中 - 200% 伤害
        if (group === this.GROUP_HEAD) {
            this.handleEnemyPartHit(obstacleNode, 2.0);
            return;
        }

        // 身体命中 - 100% 伤害
        if (group === this.GROUP_SPINE) {
            this.handleEnemyPartHit(obstacleNode, 1.0);
            return;
        }

        // 场景障碍物命中
        if (group === this.GROUP_SCENE) {
            if (this.config.owner === 'hero') {
                // 玩家子弹命中障碍物
                this.heroHitEffectObstacle();
                return;
            } else {
                // 敌人子弹命中障碍物
                this.heroHitEffectObstacle();
            }
            return;
        }

        // 奖励目标命中
        if (group === this.GROUP_REWARD) {
            // 发送命中奖励目标事件，携带碰撞盒节点用于UUID匹配
            app.notification.emit(AppEventType.GAME_BULLET_HIT_REWARD, obstacleNode);

            // 播放奖励特效（使用 onReward 配置）
            this.heroHitTargetEffect(undefined, 'reward');
            return;
        }

        // 未知分组，直接回收
        this.recycle();
    }

    /**
     * 处理怪物部位命中
     * @param partNode 命中的部位节点（head 或 spine 碰撞体所在节点）
     * @param damageMultiplier 伤害倍率（头部200% = 2.0，身体100% = 1.0）
     */
    private handleEnemyPartHit(partNode: Node, damageMultiplier: number): void {
        // 向上查找怪物主节点
        const enemyNode = this.findEnemyRootNode(partNode);
        if (!enemyNode) {
            this.recycle();
            return;
        }

        // 使用反向索引快速获取 enemyKey（O(1) 复杂度）
        const enemyKey = app.combatData.getEnemyKeyByNode(enemyNode);
        if (!enemyKey) {
            this.recycle();
            return;
        }

        // 计算最终伤害：基础伤害 × 部位倍率
        const totalDamage = this.attackPower * damageMultiplier;

        // 发出命中敌人通知（非障碍物）
        app.notification.emit(HeroEventType.HERO_HIT_ENEMY);

        // 发送伤害事件
        app.notification.emit(AppEventType.GAME_BULLET_HIT_MONSTER, enemyKey, totalDamage);

        // 检查是否有减速效果
        if (this.config.slowDown > 0 && this.config.slowDownTime > 0) {
            // 发送减速事件
            app.notification.emit(
                AppEventType.GAME_MONSTER_SLOW_DOWN,
                enemyKey,
                this.config.slowDown,
                this.config.slowDownTime
            );
        }

        // 播放命中特效
        this.heroHitTargetEffect(enemyNode);
    }

    /**
     * 距离检测模式下的命中处理
     * @param target 命中的目标（来自 enemyMap 或玩家节点）
     */
    private _handleDistanceHit(target: any): void {
        if (this.config.owner === 'hero') {
            // 玩家子弹命中敌人
            this._handleDistanceHitEnemy(target);
        } else {
            // 敌人子弹命中玩家
            app.notification.emit(HeroEventType.HERO_TAKES_DAMAGE, this.attackPower);
            this.heroHitTargetEffect();
        }
    }

    /**
     * 距离检测模式：处理玩家子弹命中敌人
     * @param enemy 敌人目标
     */
    private _handleDistanceHitEnemy(enemy: any): void {
        // 获取敌人节点
        const enemyNode: Node = enemy.node ? enemy.node : (enemy as Node);
        if (!enemyNode) {
            this.recycle();
            return;
        }

        // 使用反向索引快速获取 enemyKey（O(1) 复杂度）
        const enemyKey = app.combatData.getEnemyKeyByNode(enemyNode);
        if (!enemyKey) {
            this.recycle();
            return;
        }

        // 距离检测模式使用基础伤害（无部位倍率）
        const totalDamage = this.attackPower;

        // 发出命中敌人通知
        app.notification.emit(HeroEventType.HERO_HIT_ENEMY);

        // 发送伤害事件
        app.notification.emit(AppEventType.GAME_BULLET_HIT_MONSTER, enemyKey, totalDamage);

        // 检查是否有减速效果
        if (this.config.slowDown > 0 && this.config.slowDownTime > 0) {
            app.notification.emit(
                AppEventType.GAME_MONSTER_SLOW_DOWN,
                enemyKey,
                this.config.slowDown,
                this.config.slowDownTime
            );
        }

        // 播放命中特效
        this.heroHitTargetEffect(enemyNode);
    }

    /** 弹药回收：使用配置的预制体名回收到对应对象池 */
    protected recycle() {
        // 步骤1：先禁用拖尾节点（确保粒子停止播放）
        if (this.trailNode) {
            this.trailNode.active = false;
        }

        // 步骤2：清理拖尾节点的粒子（递归查找并重置）
        if (this.trailNode) {
            this._cleanupParticles(this.trailNode);
        }

        // 步骤3：清理整个子弹节点树的粒子
        this._cleanupParticles(this.node);

        // 步骤4：重置其他状态
        this.node.active = false;
        if (this.views["bullet"]) this.views["bullet"].active = true;

        // 黄色子弹特殊处理：重置缩放
        if (this.config.prefabName === 'bullet_yellow') {
            this.node.setScale(1, 1, 1);
        }

        // 步骤5：回收到对象池
        app.effectManager.recycle(this.config.prefabName, this.node);
    }

    /**
     * 递归清理节点及其所有子节点的粒子特效
     * @param node 要清理的节点
     */
    private _cleanupParticles(node: Node): void {
        if (!node || !node.isValid) return;

        // 获取当前节点的所有粒子组件
        const particles = node.getComponents(ParticleSystem);
        if (particles && particles.length > 0) {
            for (const ps of particles) {
                if (!ps) continue;
                // 步骤1：停止发射新粒子
                ps.stopEmitting();
                // 步骤2：停止粒子播放
                ps.stop();
                // 步骤3：清空场上所有粒子
                ps.clear();
            }
        }

        // 递归处理所有子节点
        for (let i = 0; i < node.children.length; i++) {
            this._cleanupParticles(node.children[i]);
        }
    }

    /**
     * 统一的特效播放方法（核心抽象）
     * @param effectName 特效名称
     * @param worldPos 世界坐标位置
     * @param worldRot 世界坐标旋转（可选）
     * @param autoRecycle 是否自动回收（默认true）
     * @returns 特效节点，如果被限流则返回 null
     */
    private async playEffect(
        effectName: string,
        worldPos: Vec3,
        worldRot?: Quat,
        autoRecycle: boolean = true
    ): Promise<Node | null> {
        // 限流检查：超过最大特效数量时跳过播放
        if (BulletScript._activeHitEffectCount >= BulletScript._maxActiveHitEffects) {
            return null;
        }

        // 增加活跃特效计数
        BulletScript._activeHitEffectCount++;

        const effect = await app.effectManager.spawn(effectName);
        app.combatData.sceneNodeSave.addChild(effect);
        effect.setWorldPosition(worldPos);
        if (worldRot) {
            effect.setWorldRotation(worldRot);
        }
        effect.active = true;

        // 使用 effectManager 的缓存播放粒子特效
        // @ts-ignore - 访问 effectManager 内部缓存
        const cache = app.effectManager._particlesInChildrenCache;
        let particles = cache?.get(effect);
        if (particles === undefined) {
            particles = effect.getComponentsInChildren(ParticleSystem);
            cache?.set(effect, particles);
        }

        if (particles && particles.length > 0) {
            let maxDurationSec = 0.1;
            for (const ps of particles) {
                if (!ps) continue;
                ps.play();
                maxDurationSec = Math.max(maxDurationSec, Math.max(0.1, ps.duration));
            }

            // 自动回收
            if (autoRecycle) {
                const recycleDelayMs = Math.ceil(maxDurationSec * 1000);
                setTimeout(() => {
                    BulletScript._activeHitEffectCount--;
                    app.effectManager.recycle(effectName, effect);
                }, recycleDelayMs);
            }
        } else if (autoRecycle) {
            // 兜底：无粒子组件时按 0.5s 延迟回收
            setTimeout(() => {
                BulletScript._activeHitEffectCount--;
                app.effectManager.recycle(effectName, effect);
            }, 500);
        }

        return effect;
    }

    /**
     * 批量播放特效列表
     * @param effectNames 特效名称列表
     * @param worldPos 世界坐标位置
     * @param worldRot 世界坐标旋转（可选）
     */
    private async playEffects(
        effectNames: string[],
        worldPos: Vec3,
        worldRot?: Quat
    ): Promise<void> {
        for (const effectName of effectNames) {
            if (effectName && effectName.trim() !== '') {
                await this.playEffect(effectName, worldPos, worldRot, true);
            }
        }
    }

	/** 玩家子弹命中障碍物：播放障碍物特效并回收子弹 */
	async heroHitEffectObstacle() {
        // 播放音效（使用配置的音效名称）
        if (this.config.sounds.onHitObstacle) {
            this.playBulletSound(this.config.sounds.onHitObstacle);
        }

		// 隐藏子弹可见部分
		if (this.views["bullet"]) this.views["bullet"].active = false;
		if (this.trailNode) this.trailNode.active = false;

		// 记录当前位置，避免回收后取值异常
		const worldPos = this.node.getWorldPosition();

		// 计算特效朝向：粒子沿 +Y 轴喷出，需要让 +Y 指向子弹飞来的方向
		const bulletForward = this.node.forward.clone(); // 子弹飞行方向
		const incomingDir = new Vec3(-bulletForward.x, -bulletForward.y, -bulletForward.z); // 飞来的方向（反向）
		incomingDir.normalize();

		// 计算旋转：从默认的 +Y 方向旋转到飞来方向
		const effectRotation = new Quat();
		Quat.rotationTo(effectRotation, Vec3.UP, incomingDir);

		// 播放配置的障碍物特效列表
		const effectPromises: Promise<Node>[] = [];
		for (const effectName of this.config.hitEffects.onObstacle) {
			if (effectName && effectName.trim() !== '') {
				effectPromises.push(this.playEffect(effectName, worldPos, effectRotation, true));
			}
		}

		// 等待所有特效播放完成后回收子弹
		if (effectPromises.length > 0) {
			await Promise.all(effectPromises);
		}

		// 延迟回收子弹（给特效播放时间）
		setTimeout(() => {
			this.recycle();
		}, 100);
	}

    /**
     * 子弹命中目标：播放目标特效并回收子弹
     * @param targetNode 目标节点（可选）
     * @param effectType 特效类型：'target' = 敌人目标，'reward' = 奖励目标
     */
	async heroHitTargetEffect(targetNode?: Node, effectType: 'target' | 'reward' = 'target') {
        // 播放音效（使用配置的音效名称）
        if (this.config.sounds.onHitTarget) {
            this.playBulletSound(this.config.sounds.onHitTarget);
        }

		// 隐藏子弹可见部分
		if (this.views["bullet"]) this.views["bullet"].active = false;
		if (this.trailNode) this.trailNode.active = false;

		// 记录当前位置与旋转，避免回收后取值异常
		const worldPos = this.node.getWorldPosition();
		const worldRot = this.node.getWorldRotation();

		// 根据特效类型选择对应的特效列表
		const effectList = effectType === 'reward'
			? this.config.hitEffects.onReward
			: this.config.hitEffects.onTarget;

		// 播放配置的特效列表
		const effectPromises: Promise<Node>[] = [];

		// ===== 特殊子弹逻辑 =====
		if (this.config.special && effectType === 'target') {
			// 特殊子弹命中敌人：双特效系统
			// 必定播放特效0
			if (effectList[0] && effectList[0].trim() !== '') {
				effectPromises.push(this.playEffect(effectList[0], worldPos, worldRot, true));
			}

			// 10%概率播放特效1（叠加）
			const triggerSpecialEffect = Math.random() < 0.1;
			if (triggerSpecialEffect && effectList[1] && effectList[1].trim() !== '') {
				effectPromises.push(this.playEffect(effectList[1], worldPos, worldRot, true));
			}
		}
		// ===== 普通子弹逻辑 =====
		else {
			// 普通子弹：播放所有配置的特效
			for (const effectName of effectList) {
				if (effectName && effectName.trim() !== '') {
					effectPromises.push(this.playEffect(effectName, worldPos, worldRot, true));
				}
			}
		}

		// 等待所有特效播放完成后回收子弹
		if (effectPromises.length > 0) {
			await Promise.all(effectPromises);
		}

		// 延迟回收子弹（给特效播放时间）
		setTimeout(() => {
			this.recycle();
		}, 100);
	}

    /**
     * 辅助方法：判断节点层级关系
     * 用于判断 node 是否是 ancestor 的子节点
     */
    private isDescendantOf(node: Node, ancestor: Node): boolean {
        let cur: Node | null = node;
        while (cur) {
            if (cur === ancestor) return true;
            cur = cur.parent as Node;
        }
        return false;
    }

    /**
     * 查找怪物根节点
     * 从被命中的部位节点向上查找，找到在 enemyMap 中的怪物主节点
     */
    private findEnemyRootNode(partNode: Node): Node | null {
        const enemyMap = app.combatData.enemyMap;
        if (!enemyMap) return null;

        // 向上遍历查找在 enemyMap 中的节点
        let current: Node | null = partNode;
        while (current) {
            // 检查当前节点是否在 enemyMap 中
            for (const [, enemyNode] of enemyMap) {
                if (enemyNode === current) {
                    return current;
                }
            }
            current = current.parent as Node;
        }

        return null;
    }

    /**
     * 播放子弹音效（动态选择）
     * @param soundName 音效名称
     */
    private playBulletSound(soundName: string): void {
        if (!soundName || soundName === "") {
            return; // 未配置音效，不播放
        }

        // 根据音效名称调用对应的播放方法
        switch (soundName) {
            case "bulletHit":
                // app.audioMgr.playBulletHitClip(this.node); // 已废弃：子弹命中音效
                break;
            case "bulletHitObstacle":
                // app.audioMgr.playBulletHitObstacleClip(this.node); // 已废弃：子弹命中障碍物音效
                break;
            // case "smash":
            //     app.audioMgr.playSmashClip(this.node);
            //     break;
            // case "spike":
            //     app.audioMgr.playSpikeClip(this.node);
            //     break;
            // case "barrel":
            //     app.audioMgr.playBarrelExplosionClip(this.node);
            //     break;
            // case "roar":
            //     app.audioMgr.playRoarClip(this.node);
            //     break;
            // case "missile":
            //     app.audioMgr.playMissileExplosionClip();
            //     break;
            // case "rocket":
            //     app.audioMgr.playRocketLaunchClip();
            //     break;
            // default:
            //     console.warn(`[BulletScript] 未知音效名称: ${soundName}`);
            //     break;
        }
    }
}


