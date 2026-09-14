import { _decorator, Animation, Node, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { MissileBullet } from '../../../../weapon/bullet/missileBullet';
import { BattleSkillPrefabConfigPreview, BattleSkillSourceRuntime } from './baseSkillConfig';
import { BaseWeaponSkillConfig } from './baseWeaponSkillConfig';

const { ccclass } = _decorator;

/** 追踪火箭风暴技能编号 */
const TRACKING_ROCKET_STORM_SKILL_ID = 10001;
/** 技能资源分包 */
const TRACKING_ROCKET_STORM_BUNDLE = 'skill';
/** 跟随无人机资源路径 */
const TRACKING_DRONE_PREFAB_PATH = 'heroSkill/weapon/rocketStorm/prefab/followerDrone';
/** 追踪导弹资源路径 */
const TRACKING_PROJECTILE_PREFAB_PATH = 'heroSkill/weapon/rocketStorm/prefab/rocketBullet_adv';
/** 追踪导弹命中特效路径 */
const TRACKING_HIT_EFFECT_PREFAB_PATH = 'heroSkill/weapon/rocketStorm/prefab/rocketBoom_adv';

/** 整圆弧度 */
const FULL_CIRCLE_RADIAN = Math.PI * 2;
/** 进化无人机对象池键 */
const TRACKING_DRONE_POOL_KEY = 'trackingRocketStormDrone';
/** 无人机入场动画名 */
const FOLLOWER_DRONE_IN_ANIM = 'followerDroneIn';
/** 无人机常驻飞行动画名 */
const FOLLOWER_DRONE_FLY_ANIM = 'followerDroneFly';
/** 导弹对象池预热数量 */
const TRACKING_PROJECTILE_WARM_COUNT = 8;
/** 命中特效对象池预热数量 */
const TRACKING_HIT_EFFECT_WARM_COUNT = 8;
/** 导弹命中判定半径 */
const TRACKING_PROJECTILE_HIT_RADIUS = 20;
/** 无目标默认轰炸中心半径 */
const TRACKING_NO_TARGET_CENTER_RADIUS = 250;
/** 导弹初始朝向随机偏转角度 */
const TRACKING_INITIAL_ROTATION_DEGREE = 360;

interface FollowerDroneRuntime {
    /** 无人机根节点 */
    droneNode: Node;
    /** 无人机发射挂点 */
    imgNode: Node;
    /** 无人机动画组件 */
    animation: Animation;
}

/** 追踪魔爆炮进化技能执行器 */
@ccclass('TrackingRocketStorm')
export class TrackingRocketStorm extends BaseWeaponSkillConfig {
    /** 单波导弹数量 */
    public configProjectileCount: number = 3;

    /** 每级波次数量，-1表示无限波次 */
    public configWaveCountByLevel: number[] = [-1];

    /** 波次间隔 */
    public configWaveInterval: number = 0.25;

    /** 落点散布半径 */
    public configSpawnRadius: number = 50;

    /** 导弹飞行速度 */
    public configProjectileFlySpeed: number = 1100;

    /** 导弹爆炸伤害半径 */
    public configExplosionRadius: number = 75;

    /** 已注册导弹对象池键 */
    private _registeredProjectilePoolKeySet: Set<string> = new Set<string>();

    /** 已注册命中特效对象池键 */
    private _registeredHitEffectPoolKeySet: Set<string> = new Set<string>();

    /** 当前活跃无人机 */
    private _followerDroneRuntimeMap: Map<string, FollowerDroneRuntime> = new Map();

    /** 自动循环版本号 */
    private _autoCastLoopVersion: number = 0;

    /** 是否正在自动发射 */
    private _isAutoCasting: boolean = false;

    /** 施法者世界坐标缓存 */
    private _casterWorldPosition: Vec3 = new Vec3();

    /** 导弹发射世界坐标缓存 */
    private _projectileSpawnWorldPosition: Vec3 = new Vec3();

    /** 目标世界坐标缓存 */
    private _targetWorldPosition: Vec3 = new Vec3();

    /** 各导弹落点缓存 */
    private _landingWorldPositionList: Vec3[] = [];

    /** 各导弹方向缓存 */
    private _directionList: Vec3[] = [];

    /** 导弹初始偏转方向缓存 */
    private _spawnDirection: Vec3 = new Vec3();

    constructor() {
        super();
        this.configDesc = '每波发射追踪导弹，命中目标后自动锁定玩家范围内最近敌人。';
        this.configAffectedAttrIdList = [1];
        this.configAffectedEntryIdList = [101, 108, 103, 109];
        this.configCooldownByLevel = [0];
        this.configDamageByLevel = [65];
        this.configSearchRange = 600;
    }

    /** 按技能编号写入完整硬编码默认配置 */
    public initializeSkillConfig(skillId: number) {
        if (skillId !== TRACKING_ROCKET_STORM_SKILL_ID) {
            throw new Error(`[TrackingRocketStorm] 不支持的技能编号: skillId=${skillId}`);
        }
        this.configDesc = '发射巨量咒力弹，自动锁定玩家范围内最近敌人。';
        this.configAffectedAttrIdList = [1];
        this.configAffectedEntryIdList = [101, 108, 103, 109];
        this.configCooldownByLevel = [0];
        this.configDamageByLevel = [10];
        this.configEffectiveDamageRangeScaleBase = 1;
        this.configEnableProjectileEffectScale = true;
        this.configExplosionEffectBasePixelDiameter = 100;
        this.configProjectileBasePixelDiameter = 40;
        this.configSearchRange = 600;
        this.configProjectileFlySpeed = 1100;
        this.configExplosionRadius = 75;
        this.configProjectileCount = 3;
        this.configWaveCountByLevel = [-1];
        this.configWaveInterval = 0.25;
        this.configSpawnRadius = 50;
    }

    /** 当前技能由脚本管理无限波次 */
    public isSelfManagedAutoSkill() {
        return true;
    }

    /** 技能来源注册后启动无人机与无限波次 */
    public async onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        await this.ensureProjectilePoolRegistered(skillSource.skillId);
        await this.createFollowerDrone(skillSource);
        if (this._isAutoCasting) {
            return;
        }

        this._isAutoCasting = true;
        this._autoCastLoopVersion += 1;
        const loopVersion = this._autoCastLoopVersion;
        try {
            await this.runInfiniteWaveLoop(skillSource, loopVersion);
        } finally {
            if (this._autoCastLoopVersion === loopVersion) {
                this._isAutoCasting = false;
            }
        }
    }

    /** 技能来源注销前停止无限波次并回收无人机 */
    public onSkillSourceUnregistered(skillSource: BattleSkillSourceRuntime) {
        this._autoCastLoopVersion += 1;
        this._isAutoCasting = false;
        this.recycleFollowerDroneImmediately(skillSource.sourceKey);
    }

    /** 构建技能预览配置 */
    public buildPrefabConfigPreview() {
        return {
            ...this.buildBasePrefabConfigPreview(),
            targetRelation: 'enemy',
            targetKey: 'nearestEnemy',
            triggerKey: 'infiniteWave',
            searchRange: this.configSearchRange,
            projectileFlySpeed: this.configProjectileFlySpeed,
            explosionRadius: this.configExplosionRadius,
            projectileCount: this.configProjectileCount,
            waveCountByLevel: this.configWaveCountByLevel.slice(),
            waveInterval: this.configWaveInterval,
            spawnRadius: this.configSpawnRadius,
        };
    }

    /** 外部主动触发时只发射单波 */
    protected async castWeaponSkill(skillSource: BattleSkillSourceRuntime) {
        await this.castSingleWave(skillSource);
    }

    /** 执行无限波次循环 */
    private async runInfiniteWaveLoop(skillSource: BattleSkillSourceRuntime, loopVersion: number) {
        const waveCount = this.readLevelNumberConfigValue(this.configWaveCountByLevel, skillSource.skillLevel, 'waveCountByLevel');
        if (waveCount !== -1) {
            throw new Error(`[TrackingRocketStorm] 进化技能波次数必须为-1: waveCount=${waveCount}`);
        }
        const waveInterval = this.buildWaveInterval();
        while (this.isAutoCastLoopActive(skillSource, loopVersion)) {
            const hasGameStarted = await this.waitForGameRunning(() => this.isAutoCastLoopActive(skillSource, loopVersion));
            if (!hasGameStarted) {
                return;
            }

            await this.cast(skillSource);
            if (!this.isAutoCastLoopActive(skillSource, loopVersion)) {
                return;
            }

            const hasWaveWaitCompleted = await this.waitForSeconds(waveInterval);
            if (!hasWaveWaitCompleted) {
                return;
            }
        }
    }

    /** 发射一波导弹 */
    private async castSingleWave(skillSource: BattleSkillSourceRuntime) {
        await this.ensureProjectilePoolRegistered(skillSource.skillId);
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[TrackingRocketStorm] 施法者未注册到单位系统: skillId=${skillSource.skillId}`);
        }
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        const projectileCount = this.buildProjectileCount(attributeStats);
        const effectList = this.buildEffectList(skillSource, attributeStats);
        const effectContext: EffectApplyContext = {
            sourceType: 'skill',
            sourceId: skillSource.skillId,
            casterNode: skillSource.casterNode,
        };
        this.readCasterWorldPosition(skillSource, this._casterWorldPosition);
        const targetNode = app.combatData.unitRegistrySystem.findNearestEnemyNodeByPosition(
            this._casterWorldPosition,
            skillSource.campId,
            this.buildSearchRange(),
        );
        if (targetNode === null) {
            this.buildNoTargetBombardCenter(this._casterWorldPosition, this._targetWorldPosition);
        } else {
            app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(targetNode, this._targetWorldPosition);
        }
        this.readProjectileSpawnWorldPosition(skillSource, this._projectileSpawnWorldPosition);
        app.audioMgr.playRocketStormCastClip();

        const spawnTaskList: Promise<void>[] = [];
        for (let projectileIndex = 0; projectileIndex < projectileCount; projectileIndex++) {
            spawnTaskList.push(this.spawnTrackingBullet(
                skillSource,
                effectList,
                effectContext,
                targetNode,
                projectileIndex,
            ));
        }
        await Promise.all(spawnTaskList);
    }

    /** 生成一枚追踪导弹 */
    private async spawnTrackingBullet(
        skillSource: BattleSkillSourceRuntime,
        effectList: EffectRuntime[],
        effectContext: EffectApplyContext,
        targetNode: Node | null,
        projectileIndex: number,
    ) {
        const projectilePoolKey = this.buildProjectilePoolKey(skillSource.skillId);
        const bulletNode = await app.objectPoolManager.spawnAndInit(
            projectilePoolKey,
            null,
            app.combatData.worldRoot.bulletRoot,
        );
        bulletNode.active = true;
        const randomAngle = Math.random() * FULL_CIRCLE_RADIAN + projectileIndex * 0.23;
        const randomRadius = Math.sqrt(Math.random()) * this.configSpawnRadius;
        const landingWorldPosition = this.getProjectileLandingWorldPosition(projectileIndex);
        const direction = this.getProjectileDirection(projectileIndex);
        landingWorldPosition.set(
            this._targetWorldPosition.x + Math.cos(randomAngle) * randomRadius,
            this._targetWorldPosition.y + Math.sin(randomAngle) * randomRadius,
            0,
        );
        Vec3.subtract(direction, landingWorldPosition, this._projectileSpawnWorldPosition);
        if (direction.lengthSqr() <= 0) {
            const fallbackAngle = Math.random() * FULL_CIRCLE_RADIAN;
            direction.set(Math.cos(fallbackAngle), Math.sin(fallbackAngle), 0);
        } else {
            direction.normalize();
        }
        const spawnDirection = this.buildSpawnDirection(direction);
        bulletNode.setWorldPosition(this._projectileSpawnWorldPosition);
        bulletNode.angle = Math.atan2(spawnDirection.y, spawnDirection.x) * 180 / Math.PI;

        const bulletScript = app.objectPoolManager.getCachedScript<MissileBullet>(bulletNode);
        const hitRadius = this.buildHitRadius(skillSource);
        const damageRange = this.buildExplosionRange(skillSource);
        bulletScript.poolKey = projectilePoolKey;
        bulletScript.hitEffectKey = this.buildHitEffectPoolKey(skillSource.skillId);
        bulletScript.flySpeed = this.buildProjectileFlySpeed(this._projectileSpawnWorldPosition, landingWorldPosition);
        bulletScript.flyDistance = this.buildProjectileFlyDistance(skillSource);
        bulletScript.hitRadius = hitRadius;
        bulletScript.damageRange = damageRange;
        bulletScript.projectileVisualScale = this.buildProjectileVisualScale(hitRadius);
        bulletScript.hitEffectScale = this.buildExplosionEffectScale(damageRange);
        bulletScript.casterNode = skillSource.casterNode;
        bulletScript.skillEffectList = effectList;
        bulletScript.skillEffectContext = effectContext;
        bulletScript.playRocketStormHitSound = true;
        bulletScript.setTargetData(targetNode, landingWorldPosition);
        if (targetNode !== null) {
            bulletScript.enableTracking(this.buildSearchRange());
        }
        bulletScript.initBullet(spawnDirection, skillSource.campId);
    }

    /** 创建常驻无人机 */
    private async createFollowerDrone(skillSource: BattleSkillSourceRuntime) {
        this.recycleFollowerDroneImmediately(skillSource.sourceKey);
        if (!app.objectPoolManager.hasConfig(TRACKING_DRONE_POOL_KEY)) {
            await app.objectPoolManager.registerConfigByPath(
                TRACKING_DRONE_POOL_KEY,
                TRACKING_DRONE_PREFAB_PATH,
                1,
                100,
                TRACKING_ROCKET_STORM_BUNDLE,
            );
        }
        /** 玩家身体背层节点 */
        const bodyBackNode = app.combatData.heroData.bodyBack;
        if (bodyBackNode === null) {
            throw new Error('[TrackingRocketStorm] 玩家 bodyBack 节点未初始化');
        }
        const droneNode = await app.objectPoolManager.spawnAndInit(TRACKING_DRONE_POOL_KEY, null, bodyBackNode);
        droneNode.active = true;
        droneNode.angle = 0;
        droneNode.setPosition(0, 0, 0);
        droneNode.setScale(1, 1, 1);
        const imgNode = droneNode.getChildByName('img');
        const animation = droneNode.getComponent(Animation);
        this._followerDroneRuntimeMap.set(skillSource.sourceKey, { droneNode, imgNode, animation });
        await this.playAnimationAndWait(animation, FOLLOWER_DRONE_IN_ANIM);
        animation.play(FOLLOWER_DRONE_FLY_ANIM);
    }

    /** 回收常驻无人机 */
    private recycleFollowerDroneImmediately(sourceKey: string) {
        const droneRuntime = this._followerDroneRuntimeMap.get(sourceKey);
        if (droneRuntime === undefined) {
            return;
        }
        this._followerDroneRuntimeMap.delete(sourceKey);
        if (droneRuntime.droneNode.isValid) {
            app.objectPoolManager.recycle(TRACKING_DRONE_POOL_KEY, droneRuntime.droneNode);
        }
    }

    /** 构建导弹初始随机偏转方向 */
    private buildSpawnDirection(baseDirection: Vec3) {
        const baseAngle = Math.atan2(baseDirection.y, baseDirection.x);
        const randomOffset = (Math.random() * 2 - 1) * TRACKING_INITIAL_ROTATION_DEGREE;
        const finalAngle = baseAngle + randomOffset * Math.PI / 180;
        this._spawnDirection.set(Math.cos(finalAngle), Math.sin(finalAngle), 0);
        return this._spawnDirection;
    }

    /** 构建无目标随机轰炸中心 */
    private buildNoTargetBombardCenter(centerWorldPosition: Vec3, out: Vec3) {
        const randomAngle = Math.random() * FULL_CIRCLE_RADIAN;
        out.set(
            centerWorldPosition.x + Math.cos(randomAngle) * TRACKING_NO_TARGET_CENTER_RADIUS,
            centerWorldPosition.y + Math.sin(randomAngle) * TRACKING_NO_TARGET_CENTER_RADIUS,
            0,
        );
    }

    /** 构建索敌范围 */
    private buildSearchRange() {
        if (this.configSearchRange <= 0) {
            throw new Error(`[TrackingRocketStorm] 索敌范围必须大于0: range=${this.configSearchRange}`);
        }
        return this.configSearchRange;
    }

    /** 构建单波最终导弹数量 */
    private buildProjectileCount(attributeStats: BattleAttributeStats) {
        if (!Number.isInteger(this.configProjectileCount) || this.configProjectileCount <= 0) {
            throw new Error(`[TrackingRocketStorm] 单波导弹数量必须为正整数: projectileCount=${this.configProjectileCount}`);
        }
        return attributeStats.buildSkillCountValue(
            this.buildAttributeSkillPreview(),
            this.configProjectileCount,
        );
    }

    /** 构建波次间隔 */
    private buildWaveInterval() {
        if (this.configWaveInterval <= 0) {
            throw new Error(`[TrackingRocketStorm] 波次间隔必须大于0: waveInterval=${this.configWaveInterval}`);
        }
        return this.configWaveInterval;
    }

    /** 获取指定导弹的落点缓存 */
    private getProjectileLandingWorldPosition(projectileIndex: number) {
        let landingWorldPosition = this._landingWorldPositionList[projectileIndex];
        if (landingWorldPosition === undefined) {
            landingWorldPosition = new Vec3();
            this._landingWorldPositionList.push(landingWorldPosition);
        }
        return landingWorldPosition;
    }

    /** 获取指定导弹的方向缓存 */
    private getProjectileDirection(projectileIndex: number) {
        let direction = this._directionList[projectileIndex];
        if (direction === undefined) {
            direction = new Vec3();
            this._directionList.push(direction);
        }
        return direction;
    }

    /** 构建最终飞行距离 */
    private buildProjectileFlyDistance(skillSource: BattleSkillSourceRuntime) {
        return this.buildSearchRange() + this.configSpawnRadius + this.buildExplosionRange(skillSource);
    }

    /** 构建最终飞行速度 */
    private buildProjectileFlySpeed(spawnWorldPosition: Vec3, landingWorldPosition: Vec3) {
        return this.buildProjectileFlySpeedByDuration(spawnWorldPosition, landingWorldPosition, this.configProjectileFlySpeed);
    }

    /** 构建最终命中半径 */
    private buildHitRadius(skillSource: BattleSkillSourceRuntime) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[TrackingRocketStorm] 施法者未注册到单位系统: skillId=${skillSource.skillId}`);
        }
        return this.getAttributeStats(casterRuntime.stats, skillSource.skillId).buildSkillRangeValue(
            TRACKING_PROJECTILE_HIT_RADIUS,
            this.buildAttributeSkillPreview(),
        );
    }

    /** 构建最终爆炸范围 */
    private buildExplosionRange(skillSource: BattleSkillSourceRuntime) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[TrackingRocketStorm] 施法者未注册到单位系统: skillId=${skillSource.skillId}`);
        }
        return this.getAttributeStats(casterRuntime.stats, skillSource.skillId).buildSkillRangeValue(
            this.configExplosionRadius,
            this.buildAttributeSkillPreview(),
        );
    }

    /** 构建技能伤害效果 */
    private buildEffectList(skillSource: BattleSkillSourceRuntime, attributeStats: BattleAttributeStats) {
        const baseDamage = this.readLevelNumberConfigValue(this.configDamageByLevel, skillSource.skillLevel, 'damageByLevel');
        return [{
            effectId: 0,
            name: 'trackingRocketStormDamage',
            effectKey: 'damage',
            value: attributeStats.buildSkillFinalDamage(this.buildAttributeSkillPreview(), baseDamage),
            duration: 0,
        }];
    }

    /** 构建属性系统预览配置 */
    private buildAttributeSkillPreview(): BattleSkillPrefabConfigPreview {
        return { ...this.buildBasePrefabConfigPreview(), targetRelation: 'enemy' };
    }

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(skillSource: BattleSkillSourceRuntime, out: Vec3) {
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(skillSource.casterNode, out);
    }

    /** 读取无人机导弹发射坐标 */
    private readProjectileSpawnWorldPosition(skillSource: BattleSkillSourceRuntime, out: Vec3) {
        const droneRuntime = this._followerDroneRuntimeMap.get(skillSource.sourceKey);
        if (droneRuntime === undefined) {
            throw new Error(`[TrackingRocketStorm] 当前技能来源缺少常驻无人机: sourceKey=${skillSource.sourceKey}`);
        }
        droneRuntime.imgNode.getWorldPosition(out);
    }

    /** 确保对象池已注册 */
    private async ensureProjectilePoolRegistered(skillId: number) {
        const projectilePoolKey = this.buildProjectilePoolKey(skillId);
        if (!this._registeredProjectilePoolKeySet.has(projectilePoolKey)) {
            await app.objectPoolManager.registerConfigByPath(
                projectilePoolKey,
                TRACKING_PROJECTILE_PREFAB_PATH,
                TRACKING_PROJECTILE_WARM_COUNT,
                100,
                TRACKING_ROCKET_STORM_BUNDLE,
                'MissileBullet',
            );
            this._registeredProjectilePoolKeySet.add(projectilePoolKey);
        }
        const hitEffectPoolKey = this.buildHitEffectPoolKey(skillId);
        if (this._registeredHitEffectPoolKeySet.has(hitEffectPoolKey)) {
            return;
        }
        await app.objectPoolManager.registerConfigByPath(
            hitEffectPoolKey,
            TRACKING_HIT_EFFECT_PREFAB_PATH,
            TRACKING_HIT_EFFECT_WARM_COUNT,
            100,
            TRACKING_ROCKET_STORM_BUNDLE,
        );
        this._registeredHitEffectPoolKeySet.add(hitEffectPoolKey);
    }

    /** 获取战斗属性脚本 */
    private getAttributeStats(stats: unknown, skillId: number) {
        if (!(stats instanceof BattleAttributeStats)) {
            throw new Error(`[TrackingRocketStorm] 施法者数值脚本不支持战斗属性计算: skillId=${skillId}`);
        }
        return stats;
    }

    /** 播放动画并等待结束 */
    private playAnimationAndWait(animation: Animation, clipName: string) {
        return new Promise<void>((resolve) => {
            const onFinished = () => {
                animation.off(Animation.EventType.FINISHED, onFinished);
                resolve();
            };
            animation.on(Animation.EventType.FINISHED, onFinished);
            animation.play(clipName);
        });
    }

    /** 构建导弹对象池键 */
    private buildProjectilePoolKey(skillId: number) {
        return `skill_${skillId}_trackingRocketStorm_bullet`;
    }

    /** 构建命中特效对象池键 */
    private buildHitEffectPoolKey(skillId: number) {
        return `skill_${skillId}_trackingRocketStorm_hit`;
    }

    /** 判断无限波次是否仍然有效 */
    private isAutoCastLoopActive(skillSource: BattleSkillSourceRuntime, loopVersion: number) {
        if (!skillSource.isAutoCastAllowed()) {
            return false;
        }
        return this._autoCastLoopVersion === loopVersion
            && this._isAutoCasting
            && skillSource.casterNode.isValid
            && this.node.isValid;
    }
}
