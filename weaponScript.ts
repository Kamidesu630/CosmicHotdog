import { _decorator, Component, Node, Vec3, Quat, geometry, PhysicsSystem, ParticleSystem } from 'cc';
import { WeaponConfig } from './weaponConfig';
import { BulletScript } from './bulletScript';
import { BulletConfig } from './bulletConfig';
import app from '../../app';
import { HeroEventType } from '../hero/heroEvent';
import { AppEventType } from '../../appEventType';

const { ccclass, property } = _decorator;

/**
 * WeaponScript - 武器行为脚本
 *
 * 用途：
 * - 管理武器的运行时状态（弹药、装弹、冷却）
 * - 提供射击接口，生成子弹
 * - 处理枪口火光、音效等特效
 * - 参考 BulletScript 的设计模式
 *
 * 使用方法：
 * - 与 WeaponConfig 一起挂载到武器预制体上
 * - 通过 shoot() 方法触发射击
 * - 通过 reload() 方法手动装弹
 */
@ccclass('WeaponScript')
export class WeaponScript extends Component {
    // ==================== 配置引用 ====================

    /**
     * 武器配置组件
     */
    @property({
        type: WeaponConfig,
        tooltip: "武器配置组件，包含所有武器参数"
    })
    config: WeaponConfig = new WeaponConfig();

    // ==================== 节点引用 ====================

    /**
     * 射击位置节点（子弹生成点）
     */
    @property({
        type: Node,
        tooltip: "射击位置节点，子弹从此处生成"
    })
    firePosition: Node = null;

    /**
     * 枪口火光节点
     */
    @property({
        type: Node,
        tooltip: "枪口火光节点，射击时显示"
    })
    muzzleFlash: Node = null;

    // ==================== 运行时状态 ====================

    /** 当前弹药数 */
    private _currentAmmo: number = 0;

    /** 是否正在装弹 */
    private _isReloading: boolean = false;

    /** 装弹倒计时 */
    private _reloadTimer: number = 0;

    /** 射击冷却倒计时 */
    private _shootCooldown: number = 0;

    /** 子弹生成队列（用于分帧处理） */
    private _bulletQueue: Array<{rotation: Quat, direction: Vec3}> = [];

    /** 每帧最大生成子弹数 */
    private readonly MAX_BULLETS_PER_FRAME: number = 5;

    /** 是否正在处理霰弹枪射击（用于音效控制） */
    private _isProcessingShotgun: boolean = false;

    // ==================== 喷火器状态 ====================

    /** 是否正在喷火 */
    private _isFlameThrowing: boolean = false;

    /** 火焰伤害计时器 */
    private _flameDamageTimer: number = 0;

    /** 当前喷火方向 */
    private _flameDirection: Vec3 = new Vec3();

    /** 暂停前是否正在喷火（用于恢复） */
    private _wasFlameThrowingBeforePause: boolean = false;

    /** 暂停前的喷火方向（用于恢复） */
    private _flameDirectionBeforePause: Vec3 = new Vec3();

    // ==================== 生命周期 ====================

    start() {
        // 初始化弹药
        this._currentAmmo = this.config.magazine;

        // 监听游戏暂停和恢复事件
        app.notification.on(AppEventType.GAME_PAUSE, this._onGamePause, this);
        app.notification.on(AppEventType.GAME_START, this._onGameResume, this);
    }

    protected update(dt: number): void {
        // 装弹逻辑
        if (this._isReloading) {
            this._reloadTimer -= dt;
            if (this._reloadTimer <= 0) {
                this._finishReload();
            }
        }

        // 射击冷却
        if (this._shootCooldown > 0) {
            this._shootCooldown -= dt;
            if (this._shootCooldown <= 0) {
                this._shootCooldown = 0;
            }
        }

        // 处理子弹生成队列（分帧处理）
        this._processBulletQueue();

        // 喷火器持续伤害逻辑
        if (this._isFlameThrowing) {
            this._updateFlamethrower(dt);
        }
    }

    // ==================== 公共接口 ====================

    /**
     * 射击方法（核心接口）
     * @param direction 射击方向（世界空间，已归一化）
     * @returns 是否成功射击
     */
    public shoot(direction: Vec3): boolean {
        // 检查射击条件
        if (!this.canShoot()) {
            return false;
        }

        // 喷火器模式：启动持续喷火
        if (this.config.isFlamethrowerMode()) {
            this._startFlamethrower(direction);
            return true;
        }

        // 常规武器模式：生成子弹
        // 计算散布并将子弹推入队列
        this._enqueueBullets(direction);

        // 播放枪口火光
        this._playMuzzleFlash();

        // 消耗弹药
        this._consumeAmmo();

        // 设置冷却
        this._shootCooldown = this.config.attackSpeed;

        // 触发射击动画事件
        app.notification.emit(HeroEventType.HERO_SHOOT_ANIMATION);

        return true;
    }

    /**
     * 停止射击（喷火器专用）
     */
    public stopShooting(): void {
        if (this.config.isFlamethrowerMode() && this._isFlameThrowing) {
            this._stopFlamethrower();
        }
    }

    /**
     * 装弹方法
     */
    public reload(): void {
        // 检查装弹条件
        if (this._isReloading || this._currentAmmo === this.config.magazine) {
            return;
        }

        // 开始装弹
        this._isReloading = true;
        this._reloadTimer = this.config.reloadTime;
    }

    /**
     * 检查是否可以射击
     */
    public canShoot(): boolean {
        return !this._isReloading
            && this._shootCooldown <= 0
            && (this.config.isInfiniteAmmo() || this._currentAmmo > 0);
    }

    // ==================== 属性访问器 ====================

    /** 获取当前弹药数 */
    public get currentAmmo(): number {
        return this._currentAmmo;
    }

    /** 获取最大弹药数 */
    public get maxAmmo(): number {
        return this.config.magazine;
    }

    /** 是否正在装弹 */
    public get isReloading(): boolean {
        return this._isReloading;
    }

    /** 获取装弹进度（0~1） */
    public get reloadProgress(): number {
        if (!this._isReloading) return 1;
        return 1 - (this._reloadTimer / this.config.reloadTime);
    }

    /** 是否可以射击 */
    public get canFire(): boolean {
        return this.canShoot();
    }

    // ==================== 私有方法 - 子弹生成 ====================

    /**
     * 将子弹推入生成队列（支持散布）
     * @param direction 基础射击方向
     */
    private _enqueueBullets(direction: Vec3): void {
        // 根据配置选择散布模式
        if (this.config.spread) {
            // 第三人称散布系统：角度均分散布
            this._enqueueAngleSpreadBullets(direction);
        } else {
            // 第一人称后坐力系统：高斯分布散布（原有逻辑）
            this._enqueueGaussianSpreadBullets(direction);
        }
    }

    /**
     * 角度均分散布（第三人称）
     * @param direction 基础射击方向
     */
    private _enqueueAngleSpreadBullets(direction: Vec3): void {
        // 计算瞄准点（100米远）
        const muzzlePos = this.firePosition.getWorldPosition();
        const aimPoint = muzzlePos.clone().add(direction.clone().multiplyScalar(100));

        // 计算垂直于射击方向的平面基向量
        const {right, up} = this._getPerpendicularBasis(direction);

        // 标记霰弹枪射击状态
        if (this.config.isShotgunMode() && !this._isProcessingShotgun) {
            this._isProcessingShotgun = true;
        }

        // 计算散布角度数组
        const angles = this._calculateSpreadAngles();

        // 生成多发子弹
        for (let i = 0; i < this.config.bulletNum; i++) {
            const angle = angles[i];

            // 将角度转换为弧度
            const angleRad = angle * Math.PI / 180;

            // 在垂直平面上计算偏移（使用角度散布）
            const distance = 100; // 100米远的目标点
            const offsetDistance = Math.tan(angleRad) * distance;

            // 随机选择散布方向（360度圆形散布）
            const randomDirection = Math.random() * Math.PI * 2;
            const offsetX = offsetDistance * Math.cos(randomDirection);
            const offsetY = offsetDistance * Math.sin(randomDirection);

            // 在垂直平面上计算偏移向量
            const offset = new Vec3();
            offset.add(right.clone().multiplyScalar(offsetX));
            offset.add(up.clone().multiplyScalar(offsetY));

            // 散布后的目标点
            const scatteredPoint = aimPoint.clone().add(offset);

            // 计算从枪口指向散布点的新方向
            const newDirection = new Vec3();
            Vec3.subtract(newDirection, scatteredPoint, muzzlePos);
            newDirection.normalize();

            // 转换为四元数
            const finalRotation = new Quat();
            Quat.rotationTo(finalRotation, Vec3.FORWARD, newDirection);

            // 推入队列
            this._bulletQueue.push({
                rotation: finalRotation,
                direction: newDirection
            });
        }
    }

    /**
     * 高斯分布散布（第一人称后坐力系统）
     * @param direction 基础射击方向
     */
    private _enqueueGaussianSpreadBullets(direction: Vec3): void {
        // 计算瞄准点（100米远）
        const muzzlePos = this.firePosition.getWorldPosition();
        const aimPoint = muzzlePos.clone().add(direction.clone().multiplyScalar(100));

        // 计算垂直于射击方向的平面基向量
        const {right, up} = this._getPerpendicularBasis(direction);

        // 根据武器弹数确定散布半径
        const spreadRadius = this.config.isShotgunMode() ? 5 : 1.5;

        // 标记霰弹枪射击状态
        if (this.config.isShotgunMode() && !this._isProcessingShotgun) {
            this._isProcessingShotgun = true;
        }

        // 生成多发子弹
        for (let i = 0; i < this.config.bulletNum; i++) {
            // 生成高斯分布的圆形散布点
            const {r, theta} = this._gaussianCirclePoint(spreadRadius);
            const offsetX = r * Math.cos(theta);
            const offsetY = r * Math.sin(theta);

            // 在垂直平面上计算偏移向量
            const offset = new Vec3();
            offset.add(right.clone().multiplyScalar(offsetX));
            offset.add(up.clone().multiplyScalar(offsetY));

            // 散布后的目标点
            const scatteredPoint = aimPoint.clone().add(offset);

            // 计算从枪口指向散布点的新方向
            const newDirection = new Vec3();
            Vec3.subtract(newDirection, scatteredPoint, muzzlePos);
            newDirection.normalize();

            // 转换为四元数
            const finalRotation = new Quat();
            Quat.rotationTo(finalRotation, Vec3.FORWARD, newDirection);

            // 推入队列
            this._bulletQueue.push({
                rotation: finalRotation,
                direction: newDirection
            });
        }
    }

    /**
     * 处理子弹生成队列（分帧处理）
     */
    private _processBulletQueue(): void {
        if (this._bulletQueue.length === 0) {
            // 队列为空，重置霰弹枪射击状态
            this._isProcessingShotgun = false;
            return;
        }

        // 每帧处理的子弹数量
        const count = Math.min(this.MAX_BULLETS_PER_FRAME, this._bulletQueue.length);

        for (let i = 0; i < count; i++) {
            const bulletData = this._bulletQueue.shift();
            if (!bulletData) continue;

            // 生成子弹
            this._spawnBullet(bulletData.rotation, bulletData.direction);
        }
    }

    /**
     * 生成单个子弹
     * @param rotation 子弹旋转
     * @param direction 子弹方向
     */
    private async _spawnBullet(rotation: Quat, direction: Vec3): Promise<void> {
        app.audioMgr.playGunFireClip_1();
        app.effectManager.playEffect("VFX_Character_gun",this.firePosition,null,null,true);
        // 获取预制体名（兼容旧的 arrowType）
        const prefabName = BulletConfig.getPrefabNameFromLegacyType(this.config.bulletType);
        const bullet: Node = await app.effectManager.spawn(prefabName);

        // 挂载到场景
        app.combatData.sceneNodeSave.addChild(bullet);

        // 设置子弹位置和旋转
        const firePos = this.firePosition.getWorldPosition();
        bullet.setWorldPosition(firePos);
        bullet.setRotation(rotation);
        bullet.active = true;

        // 初始化子弹脚本
        const script = bullet.getComponent(BulletScript);
        if (script) {
            // 设置子弹配置
            script.config.prefabName = prefabName;
            script.config.owner = 'hero';  // 玩家子弹

            // 从配置表读取基础伤害
            const baseDamage = this.config.damage;

            // 暴击判定（10%概率）
            const isCritical = Math.random() < 0.1;
            let finalDamage = baseDamage;

            if (isCritical) {
                const criticalBonus = this.config.critical / 100;
                finalDamage = baseDamage * (1 + criticalBonus);
            }

            // 设置减速效果
            script.config.slowDown = this.config.slowDown;
            script.config.slowDownTime = this.config.slowDownTime;

            script.attackPower = finalDamage;
            script.isCritical = isCritical;
            script.initUI();
        }

        // 触发后坐力事件
        this._triggerRecoil();
    }

    // ==================== 私有方法 - 特效与反馈 ====================

    /**
     * 播放枪口火光
     */
    private _playMuzzleFlash(): void {
        if (this.muzzleFlash) {
            this.muzzleFlash.active = true;
            this.scheduleOnce(() => {
                if (this.muzzleFlash) {
                    this.muzzleFlash.active = false;
                }
            }, 0.03); // 30ms后关闭火光
        }
    }

    /**
     * 触发后坐力事件
     */
    private _triggerRecoil(): void {
        if (!this.config.recoil) return;

        // 触发后坐力+相机抖动事件
        app.notification.emit(HeroEventType.HERO_CAMERA_RECOIL, {
            vertical: this.config.recoilVertical,
            horizontal: this.config.recoilHorizontal,
            cameraShake: this.config.cameraShake,
            cameraShakeDuration: this.config.cameraShakeDuration,
            cameraShakeRepeat: this.config.cameraShakeRepeat
        });
    }

    // ==================== 私有方法 - 弹药管理 ====================

    /**
     * 消耗弹药
     */
    private _consumeAmmo(): void {
        if (this.config.isInfiniteAmmo()) {
            return; // 无限弹药模式，不消耗
        }

        this._currentAmmo--;
        if (this._currentAmmo <= 0) {
            this._currentAmmo = 0;
            this.reload(); // 自动装弹
        }
    }

    /**
     * 完成装弹
     */
    private _finishReload(): void {
        this._isReloading = false;
        this._reloadTimer = 0;
        this._currentAmmo = this.config.magazine;
    }

    // ==================== 私有方法 - 数学工具 ====================

    /**
     * 计算散布角度数组
     * @returns 角度数组（度）
     */
    private _calculateSpreadAngles(): number[] {
        const angles: number[] = [];
        const bulletNum = this.config.bulletNum;

        if (bulletNum > 1) {
            // 多发子弹（霰弹枪）：按角度均分
            const spreadAngle = this.config.shotgunSpreadAngle;
            const randomSpread = this.config.randomSpreadMaxAngle;

            for (let i = 0; i < bulletNum; i++) {
                // 均分角度
                const baseAngle = -((bulletNum - 1) / 2) * spreadAngle + i * spreadAngle;
                // 添加随机抖动
                const randomOffset = (Math.random() * 2 - 1) * randomSpread;
                angles.push(baseAngle + randomOffset);
            }
        } else {
            // 单发子弹：使用随机散布
            const randomSpread = this.config.randomSpreadMaxAngle;
            const randomOffset = (Math.random() * 2 - 1) * randomSpread;
            angles.push(randomOffset);
        }

        return angles;
    }

    /**
     * 生成高斯分布随机数（Box-Muller变换）
     * @returns 均值0，标准差1的高斯随机数
     */
    private _gaussianRandom(): number {
        let u = 0, v = 0;
        while (u === 0) u = Math.random();
        while (v === 0) v = Math.random();
        return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
    }

    /**
     * 在圆形区域内生成高斯分布的随机点
     * @param radius 圆形半径（米）
     * @returns 极坐标形式的偏移 {r: 半径, theta: 角度}
     */
    private _gaussianCirclePoint(radius: number): {r: number, theta: number} {
        const gaussianR = Math.abs(this._gaussianRandom()) * (radius / 3);
        const clampedR = Math.min(gaussianR, radius);
        const theta = Math.random() * Math.PI * 2;
        return {r: clampedR, theta: theta};
    }

    /**
     * 计算垂直于方向向量的两个正交基向量
     * @param dir 射击方向（已归一化）
     * @returns {right: 右向量, up: 上向量}
     */
    private _getPerpendicularBasis(dir: Vec3): {right: Vec3, up: Vec3} {
        const right = new Vec3();
        const up = new Vec3();

        const arbitrary = Math.abs(dir.y) < 0.9 ? new Vec3(0, 1, 0) : new Vec3(1, 0, 0);

        Vec3.cross(right, dir, arbitrary);
        right.normalize();

        Vec3.cross(up, dir, right);
        up.normalize();

        return {right, up};
    }

    // ==================== 喷火器私有方法 ====================

    /**
     * 启动喷火器
     * @param direction 喷火方向
     */
    private _startFlamethrower(direction: Vec3): void {
        if (this._isFlameThrowing) {
            // 已经在喷火，更新方向即可
            this._flameDirection.set(direction);
            return;
        }

        this._isFlameThrowing = true;
        this._flameDirection.set(direction);
        this._flameDamageTimer = 0;

        // 播放火焰粒子特效
        this._playFlameEffect();

        // 播放喷火器音效
        this._playFlamethrowerSound();

        // 触发射击动画事件
        app.notification.emit(HeroEventType.HERO_SHOOT_ANIMATION);
    }

    /**
     * 停止喷火器
     */
    private _stopFlamethrower(): void {
        if (!this._isFlameThrowing) return;

        this._isFlameThrowing = false;
        this._flameDamageTimer = 0;

        // 停止火焰粒子特效
        this._stopFlameEffect();

        // 停止喷火器循环音效
        app.audioMgr.stopFlamethrowerLoopClip();
    }

    /**
     * 更新喷火器逻辑（每帧调用）
     * @param dt 帧间隔时间
     */
    private _updateFlamethrower(dt: number): void {
        // 累积伤害计时器
        this._flameDamageTimer += dt;

        // 达到伤害间隔，造成伤害
        if (this._flameDamageTimer >= this.config.flameDamageInterval) {
            this._dealFlameDamage();
            this._flameDamageTimer = 0;
        }
    }

    /**
     * 播放火焰粒子特效
     */
    private _playFlameEffect(): void {
        if (!this.firePosition) return;

        // 查找 effect 节点
        const effectNode = this.firePosition.getChildByName('effect');
        if (!effectNode) {
            console.warn('[WeaponScript] 喷火器未找到 effect 节点');
            return;
        }

        // 激活节点并播放粒子系统
        effectNode.active = true;
        effectNode.children.forEach(child => {
            const particle = child.getComponent(ParticleSystem);
            if (particle) {
                particle.play();
            }
        });
    }

    /**
     * 停止火焰粒子特效（停止发射新粒子，已有粒子自然消失）
     */
    private _stopFlameEffect(): void {
        if (!this.firePosition) return;

        // 查找 effect 节点
        const effectNode = this.firePosition.getChildByName('effect');
        if (!effectNode) return;

        // 停止发射新粒子（已有粒子会自然消失）
        effectNode.children.forEach(child => {
            const particle = child.getComponent(ParticleSystem);
            if (particle) {
                particle.stopEmitting();
            }
        });
        // 不隐藏节点，让粒子自然消失
    }

    /**
     * 播放喷火器音效（直接播放循环音效）
     */
    private _playFlamethrowerSound(): void {
        // 直接播放循环音效
        app.audioMgr.playFlamethrowerLoopClip(this.firePosition);
    }

    /**
     * 造成火焰伤害（锥形范围检测 + 近距离球形范围检测）
     */
    private _dealFlameDamage(): void {
        const enemyMap = app.combatData?.enemyMap;
        if (!enemyMap) return;

        // 获取枪口位置
        const muzzlePos = this.firePosition.getWorldPosition();
        const flameRange = this.config.flameRange;
        const coneAngle = this.config.flameConeAngle;
        const closeRange = this.config.flameCloseRange;
        const damagePerTick = this.config.flameDamagePerTick;

        // 遍历所有敌人
        for (const enemy of enemyMap.values()) {
            if (!enemy || !enemy.isValid || !enemy.active) continue;

            // 获取敌人的伤害位置节点
            const damagePos = enemy.getChildByName('damagePos');
            if (!damagePos) continue;

            const enemyPos = damagePos.getWorldPosition();

            // 计算敌人与枪口的距离
            const distance = Vec3.distance(muzzlePos, enemyPos);

            // 判断是否在伤害范围内（近距离球形范围 或 锥形范围）
            const inCloseRange = distance <= closeRange;
            const inConeRange = this._isInFlameRange(enemyPos, muzzlePos, this._flameDirection, flameRange, coneAngle);

            if (inCloseRange || inConeRange) {
                // 造成伤害
                this._dealDamageToEnemy(enemy, damagePerTick);
            }
        }
    }

    /**
     * 判断目标是否在火焰锥形范围内
     * @param targetPos 目标位置
     * @param muzzlePos 枪口位置
     * @param direction 喷火方向
     * @param range 射程
     * @param coneAngle 锥形角度（单侧，度）
     * @returns 是否在范围内
     */
    private _isInFlameRange(
        targetPos: Vec3,
        muzzlePos: Vec3,
        direction: Vec3,
        range: number,
        coneAngle: number
    ): boolean {
        // 1. 计算目标相对枪口的向量
        const toTarget = new Vec3();
        Vec3.subtract(toTarget, targetPos, muzzlePos);

        // 2. 距离检测
        const distance = toTarget.length();
        if (distance > range || distance < 0.1) {
            return false; // 超出射程或太近
        }

        // 3. 角度检测
        toTarget.normalize();
        const angle = Vec3.angle(direction, toTarget);
        const angleInDegrees = angle * (180 / Math.PI);

        return angleInDegrees <= coneAngle;
    }

    /**
     * 对敌人造成伤害
     * @param enemy 敌人节点
     * @param damage 伤害值
     */
    private _dealDamageToEnemy(enemy: Node, damage: number): void {
        const enemyKey = enemy?.uuid;
        if (!enemyKey) return;

        // 发送伤害事件（与子弹伤害保持一致）
        app.notification.emit('GAME_BULLET_HIT_MONSTER', enemyKey, damage);
    }

    // ==================== 游戏暂停/恢复处理 ====================

    /**
     * 游戏暂停时的处理
     */
    private _onGamePause(): void {
        // 如果正在喷火，保存状态并停止
        if (this._isFlameThrowing) {
            this._wasFlameThrowingBeforePause = true;
            this._flameDirectionBeforePause.set(this._flameDirection);
            this._stopFlamethrower();
        }
    }

    /**
     * 游戏恢复时的处理
     */
    private _onGameResume(): void {
        // 如果暂停前正在喷火，恢复喷火状态
        if (this._wasFlameThrowingBeforePause) {
            this._startFlamethrower(this._flameDirectionBeforePause);
            this._wasFlameThrowingBeforePause = false;
        }
    }

    /**
     * 组件销毁时移除事件监听
     */
    onDestroy(): void {
        app.notification.off(AppEventType.GAME_PAUSE, this._onGamePause, this);
        app.notification.off(AppEventType.GAME_START, this._onGameResume, this);
    }
}