import { _decorator, Component, js, Node, Vec3 } from 'cc';
import { WeaponBase } from './base/weaponBase';
import './bullet/primaryBullet';
import './bullet/piercingBullet';
import './bullet/missileBullet';
import app from '../../app';
import { HeroStats } from '../entity/hero/heroStats';
import { bulletBase } from './base/bulletBase';
import { SkillHitRuntime } from '../../cfg/skillRuntimeData';

const { ccclass } = _decorator;
const RADIAN_TO_DEGREE = 180 / Math.PI;
const DEGREE_TO_RADIAN = Math.PI / 180;

/** 单次发射战斗快照 */
interface ShotCombatData {
    /** 本次发射伤害 */
    attack: number;
    /** 本次发射暴击率 */
    critRate: number;
    /** 本次发射暴击伤害 */
    critDamage: number;
    /** 本次发射攻击间隔 */
    attackInterval: number;
    /** 本组射击次数 */
    shotCount: number;
    /** 本组射击间隔 */
    shotInterval: number;
    /** 本次发射攻击范围 */
    attackRange: number;
    /** 本次发射弹丸数量 */
    bulletNum: number;
}

@ccclass('PrimaryWeapon')
export class PrimaryWeapon extends WeaponBase {
    /** 多重子弹散射角度 */
    private angle: number = 6;

    /** 单发子弹方向缓存 */
    private _singleBulletDirection: Vec3 = new Vec3();

    /** 子弹出生点缓存 */
    private _fireWorldPosition: Vec3 = new Vec3();

    /** 目标世界坐标缓存 */
    private _targetWorldPosition: Vec3 = new Vec3();

    /** 组内保底目标坐标缓存 */
    private _burstFallbackWorldPosition: Vec3 = new Vec3();

    /** 属性脚本 */
    public entityProperty: HeroStats = null;

    /**武器所属阵营*/
    public campId: number = 0;

    /**角色受击位置*/
    public damagePos: Node = null;

    /** 当前是否正在执行一组射击 */
    private _isBurstShooting: boolean = false;

    /** 当前是否正在异步生成组内子弹 */
    private _isBurstShotSpawning: boolean = false;

    /** 本组剩余射击次数 */
    private _remainingBurstShotCount: number = 0;

    /** 下一次组内射击倒计时 */
    private _nextBurstShotTimer: number = 0;

    /** 本组目标节点缓存 */
    private _burstTargetNode: Node = null;

    /** 本组战斗快照 */
    private _burstShotCombatData: ShotCombatData = null;

    constructor(){
        super();
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }
    
    public addListener(){
        this._initializeWeapon();
    }

    /**初始化武器数值*/
    private async _initializeWeapon() {
        const weaponData:any = app.dataConfig.getTable('weaponData');
        this.weaponData = weaponData[String(1)];

        this.angle = this.weaponData.angle;

        const bulletData:any = app.dataConfig.getTable('bulletData');
        this.bulletData = bulletData[String(this.weaponData.useBulletId)];
        this.damagePos = app.combatData.unitRegistrySystem.getDamagePosByNode(this.node);

    }

    /**
     * 发射普通子弹/多重子弹
     * 外部调用这个函数即可触发一次发射
     * @param targetWorldPos 目标世界坐标
     */
    public async shoot(targetWorldPos: Vec3) {
        if (!this.isAttackable) {
            return false;
        }

        this._targetWorldPosition.set(targetWorldPos);
        return this._startBurstShoot(null, this._targetWorldPosition);
    }

    /** 获取当前武器攻击范围 */
    public getCurrentAttackRange() {
        return this._buildShotCombatData().attackRange;
    }

    /** 获取当前武器最终攻击间隔 */
    public getCurrentAttackInterval() {
        return this._buildShotCombatData().attackInterval;
    }

    /**
     * 通过目标节点发射子弹
     * 外部如果直接拿到敌人节点，可调用这个函数
     * @param targetNode 目标节点
     */
    public async shootByTargetNode(targetNode: Node) {
        const damagePos = app.combatData.unitRegistrySystem.getDamagePosByNode(targetNode);
        damagePos.getWorldPosition(this._targetWorldPosition);
        return this._startBurstShoot(targetNode, this._targetWorldPosition);
    }

    /**
     * 按方向生成普通子弹或多重子弹
     * @param direction 基础发射方向
     * @param shotCombatData 本次发射战斗快照
     */
    private async _spawnBulletsByDirection(direction: Vec3, shotCombatData: ShotCombatData) {
        const bulletCount = shotCombatData.bulletNum;

        // 单发
        if (bulletCount === 1) {
            await this._spawnSingleBullet(direction, 0, shotCombatData);
            return;
        }

        // 中心对称展开
        const startOffset = -(bulletCount - 1) * 0.5 * this.angle;

        for (let i = 0; i < bulletCount; i++) {
            const angleOffset = startOffset + i * this.angle;
            await this._spawnSingleBullet(direction, angleOffset, shotCombatData);
        }
    }

    /** 启动一组射击 */
    private async _startBurstShoot(targetNode: Node, targetWorldPos: Vec3) {
        if (!this.isAttackable) {
            return false;
        }

        const shotCombatData = this._buildShotCombatData();
        const burstTotalDuration = this._buildBurstTotalDuration(shotCombatData);
        this._burstTargetNode = targetNode;
        this._burstFallbackWorldPosition.set(targetWorldPos);
        this._burstShotCombatData = shotCombatData;
        this._isBurstShooting = true;
        this._remainingBurstShotCount = shotCombatData.shotCount;
        this._nextBurstShotTimer = 0;
        this.attackCooldown(burstTotalDuration);
        await this._fireNextBurstShot();
        return true;
    }

    /** 武器每帧更新 */
    protected onWeaponUpdate(dt: number) {
        if (!this._isBurstShooting) {
            return;
        }

        if (this._isBurstShotSpawning) {
            return;
        }

        if (this._remainingBurstShotCount <= 0) {
            this._finishBurstShoot();
            return;
        }

        this._nextBurstShotTimer -= dt;
        if (this._nextBurstShotTimer > 0) {
            return;
        }

        void this._fireNextBurstShot();
    }

    /** 执行本组下一次射击 */
    private async _fireNextBurstShot() {
        if (!this._isBurstShooting) {
            return;
        }

        if (this._remainingBurstShotCount <= 0) {
            this._finishBurstShoot();
            return;
        }

        this._isBurstShotSpawning = true;
        try {
            this._prepareCurrentShotTarget();
            this.damagePos.getWorldPosition(this._fireWorldPosition);
            Vec3.subtract(this._singleBulletDirection, this._targetWorldPosition, this._fireWorldPosition);
            this._singleBulletDirection.normalize();
            await this._spawnBulletsByDirection(this._singleBulletDirection, this._burstShotCombatData);
            this._remainingBurstShotCount--;

            if (this._remainingBurstShotCount > 0) {
                this._nextBurstShotTimer += this._burstShotCombatData.shotInterval;
                return;
            }

            this._finishBurstShoot();
        } finally {
            this._isBurstShotSpawning = false;
        }
    }

    /** 准备当前这一次射击使用的目标 */
    private _prepareCurrentShotTarget() {
        if (this._burstTargetNode !== null) {
            if (this._isBurstTargetAvailable(this._burstTargetNode)) {
                const damagePos = app.combatData.unitRegistrySystem.getDamagePosByNode(this._burstTargetNode);
                damagePos.getWorldPosition(this._targetWorldPosition);
                this._burstFallbackWorldPosition.set(this._targetWorldPosition);
                return;
            }
        }

        const nextTargetNode = app.combatData.unitRegistrySystem.findNearestEnemyNode(
            this.node,
            this._burstShotCombatData.attackRange,
        );
        if (nextTargetNode !== null) {
            this._burstTargetNode = nextTargetNode;
            const damagePos = app.combatData.unitRegistrySystem.getDamagePosByNode(nextTargetNode);
            damagePos.getWorldPosition(this._targetWorldPosition);
            this._burstFallbackWorldPosition.set(this._targetWorldPosition);
            return;
        }

        this._burstTargetNode = null;
        this._targetWorldPosition.set(this._burstFallbackWorldPosition);
    }

    /** 检查组内目标是否仍可用 */
    private _isBurstTargetAvailable(targetNode: Node) {
        if (!targetNode.isValid) {
            return false;
        }

        if (!targetNode.active) {
            return false;
        }

        return app.combatData.unitRegistrySystem.getUnitByNode(targetNode) !== null;
    }

    /** 完成整组射击 */
    private _finishBurstShoot() {
        if (!this._isBurstShooting) {
            return;
        }

        this._isBurstShooting = false;
        this._remainingBurstShotCount = 0;
        this._nextBurstShotTimer = 0;
        this._burstTargetNode = null;
        this._burstShotCombatData = null;
    }

    /** 计算整组锁定总时长 */
    private _buildBurstTotalDuration(shotCombatData: ShotCombatData) {
        const extraShotDuration = Math.max(0, shotCombatData.shotCount - 1) * shotCombatData.shotInterval;
        return extraShotDuration + shotCombatData.attackInterval;
    }

    /**
     * 生成单颗 2D 子弹
     * @param baseDirection 基础方向
     * @param angleOffset 角度偏移
     * @param shotCombatData 本次发射战斗快照
     */
    private async _spawnSingleBullet(baseDirection: Vec3, angleOffset: number, shotCombatData: ShotCombatData) {
        const bulletNode = await app.objectPoolManager.spawnAndInit(
            this.bulletData.key,
            null,
            app.combatData.worldRoot.bulletRoot,
        );

        /** 计算当前子弹的 2D 发射方向 */
        const bulletDirection = this._rotateDirection2D(baseDirection, angleOffset);

        /** 设置子弹出生坐标 */
        bulletNode.setWorldPosition(this._fireWorldPosition);

        /** 设置子弹朝向，2D 项目里只需要绕 Z 轴旋转 */
        const bulletAngle = Math.atan2(bulletDirection.y, bulletDirection.x) * RADIAN_TO_DEGREE;
        bulletNode.angle = bulletAngle;

        /** 这里预留子弹初始化入口，后续在子弹脚本里接飞行、碰撞、伤害即可 */
        this._initializeBulletNode(bulletNode, bulletDirection, shotCombatData);
    }

    /**
     * 计算 2D 平面旋转后的方向
     * @param baseDirection 基础方向
     * @param angleOffset 角度偏移
     */
    private _rotateDirection2D(baseDirection: Vec3, angleOffset: number) {
        const angleRad = angleOffset * DEGREE_TO_RADIAN;
        const cosValue = Math.cos(angleRad);
        const sinValue = Math.sin(angleRad);

        const directionX = baseDirection.x * cosValue - baseDirection.y * sinValue;
        const directionY = baseDirection.x * sinValue + baseDirection.y * cosValue;
        return new Vec3(directionX, directionY, 0);
    }

    /**
     * 预留子弹初始化接口
     * @param bulletNode 子弹节点
     * @param direction 子弹方向
     * @param shotCombatData 本次发射战斗快照
     */
    private _initializeBulletNode(
        bulletNode: Node,
        direction: Vec3,
        shotCombatData: ShotCombatData,
    ) {
        const bulletScript = this._getBulletScript(bulletNode);

        /** 写入基础弹丸数值，供子弹运行时直接使用 */
        bulletScript.poolKey = this.bulletData.key;
        bulletScript.hitEffectKey = this._readHitEffectKey();
        bulletScript.casterNode = this.node;
        bulletScript.attack = shotCombatData.attack;
        bulletScript.critRate = shotCombatData.critRate;
        bulletScript.critDamage = shotCombatData.critDamage;
        bulletScript.flySpeed = this.bulletData.flySpeed + this.entityProperty.projectileSpeed;
        bulletScript.flyDistance = this.bulletData.flyDistance;
        bulletScript.hitRadius = this.bulletData.hitRadius;
        bulletScript.skillHitId = Number(this.bulletData.skillHitId) | 0;
        bulletScript.skillHitLength = 0;
        bulletScript.skillHitWidth = 0;

        /** 配置表字段当前使用 damageRang，这里兼容到运行时 damageRange */
        if (this.bulletData.damageRang > 0) {
            bulletScript.damageRange = this.entityProperty.buildSkillRangeValue(this.bulletData.damageRang);
        } else {
            bulletScript.damageRange = 0;
        }
        this._applyBulletSkillRangeProfile(bulletScript);

        /** 调用 2D 子弹初始化接口，开始飞行与命中判定 */
        bulletScript.initBullet(direction,this.campId);
    }

    /** 应用弹丸技能范围快照 */
    private _applyBulletSkillRangeProfile(bulletScript: bulletBase) {
        const safeSkillHitId = bulletScript.skillHitId | 0;
        if (safeSkillHitId <= 0) {
            return;
        }

        const hitRuntime = app.skillRuntimeData.getSkillHitRuntime(safeSkillHitId);
        this._fillBulletSkillRangeSnapshot(bulletScript, hitRuntime);
    }

    /** 填充弹丸 rect 命中范围快照 */
    private _fillBulletSkillRangeSnapshot(bulletScript: bulletBase, hitRuntime: SkillHitRuntime) {
        if (hitRuntime.hitKey !== 'rect') {
            return;
        }
        bulletScript.skillHitLength = this.entityProperty.buildSkillRangeValue(
            app.skillRuntimeData.resolveSkillLevelNumberValue(hitRuntime.length, 1, 'hit.length'),
        );
        bulletScript.skillHitWidth = this.entityProperty.buildSkillRangeValue(
            app.skillRuntimeData.resolveSkillLevelNumberValue(hitRuntime.width, 1, 'hit.width'),
        );
    }

    /** 按配置读取弹丸脚本 */
    private _getBulletScript(bulletNode: Node) {
        const scriptName = String(this.bulletData.scriptName || '').trim();
        if (!scriptName) {
            throw new Error(`[PrimaryWeapon] 弹丸配置缺少 scriptName: bulletId=${this.weaponData.useBulletId}, key=${this.bulletData.key}`);
        }

        const bulletScriptCtor = js.getClassByName(scriptName) as new () => Component;
        if (!bulletScriptCtor) {
            throw new Error(`[PrimaryWeapon] 弹丸脚本未注册: scriptName=${scriptName}, bulletKey=${this.bulletData.key}`);
        }

        const bulletScript = bulletNode.getComponent(bulletScriptCtor) as bulletBase & {
            initBullet(direction: Vec3, campId: number): void;
        };
        if (!bulletScript) {
            throw new Error(`[PrimaryWeapon] 弹丸节点缺少脚本组件: scriptName=${scriptName}, bulletKey=${this.bulletData.key}`);
        }
        return bulletScript;
    }

    /** 读取命中特效对象池键 */
    private _readHitEffectKey() {
        const hitEffectKey = String(this.bulletData.hitKey || '').trim();
        if (!hitEffectKey) {
            throw new Error(`[PrimaryWeapon] 弹丸配置缺少 hitKey: bulletId=${this.weaponData.useBulletId}, key=${this.bulletData.key}`);
        }
        return hitEffectKey;
    }

    /** 组装本次发射战斗快照 */
    private _buildShotCombatData(): ShotCombatData {
        const attackIntervalBase = this.weaponData.attackInterval + this.entityProperty.currentAttackInterval;
        const attackInterval = Math.max(0.03, attackIntervalBase * (100 + this.entityProperty.currentAttackIntervalPercent) / 100);
        const shotCount = Math.max(1, this.entityProperty.buildShotCountValue(this.weaponData.shotCount));
        const shotInterval = Math.max(0, Number(this.weaponData.shotInterval) || 0);
        const attackRange = Math.max(0, this.weaponData.attackRange + this.entityProperty.currentAttackRange);
        const bulletNum = Math.max(1, this.weaponData.bulletNum + this.entityProperty.currentBulletNum);
        return {
            attack: this.entityProperty.currentAttack + this.weaponData.attack,
            critRate: this.entityProperty.currentCritRate + this.weaponData.critRate,
            critDamage: this.entityProperty.currentCritDamage + this.weaponData.critDamage,
            attackInterval: attackInterval,
            shotCount: shotCount,
            shotInterval: shotInterval,
            attackRange: attackRange,
            bulletNum: bulletNum,
        };
    }

} 
