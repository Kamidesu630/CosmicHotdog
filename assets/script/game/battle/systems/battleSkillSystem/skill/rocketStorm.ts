import { _decorator, Animation, CCFloat, CCInteger, Enum, Node, Prefab, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { resolveLevelNumberValue } from '../../../../../cfg/levelValueResolver';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleUnitRuntime } from '../../unitRegistrySystem';
import { MissileBullet } from '../../../../weapon/bullet/missileBullet';
import {
    BattleSkillCastResult,
    BattleSkillPrefabConfigPreview,
    BattleSkillScriptProjectileResult,
    BattleSkillSourceRuntime,
} from '../battleSkillTypes';
import { BattleFrameTimer } from '../battleFrameTimer';
import { BaseSkillConfig } from './baseSkillConfig';

const { ccclass, property } = _decorator;

/** 火箭散布角度整圆 */
const FULL_CIRCLE_RADIAN = Math.PI * 2;
/** 跟随无人机对象池键 */
const FOLLOWER_DRONE_POOL_KEY = 'followerDrone';
/** 跟随无人机预制体路径 */
const FOLLOWER_DRONE_PREFAB_PATH = 'rocketStorm/prefab/followerDrone';
/** 跟随无人机资源分包 */
const FOLLOWER_DRONE_BUNDLE = 'skill';
/** 无人机入场动画名 */
const FOLLOWER_DRONE_IN_ANIM = 'followerDroneIn';
/** 无人机常驻飞行动画名 */
const FOLLOWER_DRONE_FLY_ANIM = 'followerDroneFly';
/** 火箭弹丸对象池预热数量 */
const ROCKET_PROJECTILE_WARM_COUNT = 8;
/** 火箭命中特效对象池预热数量 */
const ROCKET_HIT_EFFECT_WARM_COUNT = 8;
/** 火箭飞行速度 */
const ROCKET_PROJECTILE_FLY_SPEED = 1100;
/** 火箭碰撞半径 */
const ROCKET_PROJECTILE_HIT_RADIUS = 20;
/** 火箭爆炸半径 */
const ROCKET_PROJECTILE_EXPLOSION_RADIUS = 120;

interface FollowerDroneRuntime {
    /** 无人机根节点 */
    droneNode: Node;
    /** 无人机发射挂点 */
    imgNode: Node;
    /** 无人机动画组件 */
    animation: Animation;
}

/** 技能释放模式配置 */
enum RocketStormConfigCastMode {
    AUTO = 0,
    MANUAL = 1,
}

/** 火箭风暴脚本投射物几何执行器 */
@ccclass('RocketStorm')
export class RocketStorm extends BaseSkillConfig {
    /** 技能编号 */
    @property({
        type: CCInteger,
        displayName: '技能编号',
        tooltip: '当前配置预制体对应的技能ID，仅用于配置预览',
    })
    public configSkillId: number = 5;

    /** 技能名称 */
    @property({
        displayName: '技能名称',
        tooltip: '用于策划识别当前技能配置',
    })
    public configSkillName: string = 'UWVU魔爆炮';

    /** 技能图标路径 */
    @property({
        displayName: '技能图标路径',
        tooltip: '大厅或战斗界面的技能图标资源路径',
    })
    public configIconPath: string = 'icon/icon_common_weapon_4';

    /** 技能说明 */
    @property({
        displayName: '技能说明',
        multiline: true,
        tooltip: '用于直接对照文案与参数是否一致',
    })
    public configDesc: string = '每{triggerValue}秒，对最近敌人，发射{waveCount}枚火箭轰炸。对命中的敌人造成伤害。';

    /** 是否可升级 */
    @property({
        displayName: '是否可升级',
        tooltip: '当前技能是否允许在局内升级',
    })
    public configIsUpgrade: boolean = true;

    /** 释放模式 */
    @property({
        displayName: '释放模式',
        type: Enum(RocketStormConfigCastMode),
        tooltip: '当前原型只保留自动与手动两种释放方式',
    })
    public configCastMode: RocketStormConfigCastMode = RocketStormConfigCastMode.AUTO;

    /** 图标资源分包 */
    @property({
        displayName: '图标分包',
        tooltip: '当前技能图标所在分包',
    })
    public configBundleName: string = 'common';

    /** 常驻无人机特效 */
    @property({
        type: Prefab,
        displayName: '常驻无人机特效',
        tooltip: '拖入火箭风暴常驻跟随无人机预制体',
    })
    public configDroneEffectPrefab: Prefab | null = null;

    /** 火箭弹预制体 */
    @property({
        type: Prefab,
        displayName: '火箭弹预制体',
        tooltip: '拖入火箭风暴使用的导弹预制体',
    })
    public configProjectilePrefab: Prefab | null = null;

    /** 火箭命中特效 */
    @property({
        type: Prefab,
        displayName: '命中特效预制体',
        tooltip: '拖入火箭命中时播放的特效预制体',
    })
    public configHitEffectPrefab: Prefab | null = null;

    /** 受影响基础属性编号列表 */
    @property({
        type: [CCInteger],
        displayName: '受影响基础属性ID',
        tooltip: '1 代表吃全部基础属性；当前沿用旧配表含义',
    })
    public configAffectedAttrIdList: number[] = [1];

    /** 受影响词条编号列表 */
    @property({
        type: [CCInteger],
        displayName: '受影响词条ID',
        tooltip: '当前技能会被这些武器词条放大或改变',
    })
    public configAffectedEntryIdList: number[] = [1, 8, 3, 9];

    /** 每级冷却时间 */
    @property({
        type: [CCFloat],
        displayName: '冷却时间',
        tooltip: '按技能等级配置的主动释放冷却秒数',
    })
    public configCooldownByLevel: number[] = [1, 0.85, 0.7, 0.65, 0.5];

    /** 每级基础伤害 */
    @property({
        type: [CCFloat],
        displayName: '伤害数值',
        tooltip: '每枚火箭命中时使用的基础伤害',
    })
    public configDamageByLevel: number[] = [45, 50, 55, 60, 65];

    /** 自动索敌范围 */
    @property({
        type: CCFloat,
        displayName: '索敌范围',
        tooltip: '优先锁定最近敌人的最大搜索半径',
    })
    public configSearchRange: number = 600;

    /** 单轮发射数量 */
    @property({
        type: CCInteger,
        displayName: '单轮火箭数',
        tooltip: '每一轮同时发射的火箭数量',
    })
    public configProjectileCount: number = 3;

    /** 每级波次数量 */
    @property({
        type: [CCInteger],
        displayName: '发射波次',
        tooltip: '每次技能总共发射多少轮火箭',
    })
    public configWaveCountByLevel: number[] = [1, 1, 2, 2, 3];

    /** 波次间隔 */
    @property({
        type: CCFloat,
        displayName: '波次间隔',
        tooltip: '相邻两轮火箭发射之间的等待时间',
    })
    public configWaveInterval: number = 0.25;

    /** 随机落点半径 */
    @property({
        type: CCFloat,
        displayName: '落点半径',
        tooltip: '围绕目标中心随机散布的半径',
    })
    public configSpawnRadius: number = 5;

    /** 跟随无人机对象池注册任务 */
    private static _poolRegisterTask: Promise<void> | null = null;

    /** 战斗帧计时器 */
    private _timer: BattleFrameTimer;

    /** 已注册弹丸对象池键集合 */
    private _registeredProjectilePoolKeySet: Set<string> = new Set<string>();

    /** 已注册命中特效对象池键集合 */
    private _registeredHitEffectPoolKeySet: Set<string> = new Set<string>();

    /** 施法者世界坐标缓存 */
    private _casterWorldPosition: Vec3 = new Vec3();

    /** 目标中心世界坐标缓存 */
    private _targetCenterWorldPosition: Vec3 = new Vec3();

    /** 随机落点缓存 */
    private _landingWorldPosition: Vec3 = new Vec3();

    /** 发射方向缓存 */
    private _direction: Vec3 = new Vec3();

    /** 自动施法结果缓存 */
    private _autoCastResult: BattleSkillCastResult;

    /** 单发结果缓存 */
    private _projectileResult: BattleSkillScriptProjectileResult;

    /** 当前活跃无人机索引 */
    private _followerDroneRuntimeMap: Map<string, FollowerDroneRuntime> = new Map();

    /** 当前自动循环版本号 */
    private _autoCastLoopVersion: number = 0;

    /** 当前是否正在自动施法 */
    private _isAutoCasting: boolean = false;

    constructor(timer: BattleFrameTimer | null = null) {
        super();
        this._timer = timer;
        this._autoCastResult = {
            centerNode: null,
            centerWorldPosition: new Vec3(),
            targetNode: null,
            targetWorldPosition: new Vec3(),
            castDirection: new Vec3(1, 0, 0),
        };
        this._projectileResult = {
            spawnWorldPosition: new Vec3(),
            landingWorldPosition: new Vec3(),
            direction: new Vec3(),
            hasLandingPoint: true,
        };
    }

    /** 绑定战斗帧计时器 */
    public bindBattleFrameTimer(timer: BattleFrameTimer) {
        this._timer = timer;
    }

    /** 当前技能是否由脚本自管自动循环 */
    public isSelfManagedAutoSkill() {
        return this.configCastMode === RocketStormConfigCastMode.AUTO;
    }

    /** 技能来源注册后挂载无人机并启动自动循环 */
    public async onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        this.recycleFollowerDroneImmediately(skillSource.sourceKey);
        await this.ensureFollowerDronePoolRegistered();
        this.ensureProjectilePoolRegistered(skillSource.skillId);

        /** 玩家特效挂点 */
        const effectRootNode = app.combatData.heroData.effectNode;
        if (effectRootNode === null) {
            throw new Error('[RocketStorm] 玩家无人机挂点 effectNode 未初始化');
        }

        const droneNode = await app.objectPoolManager.spawnAndInit(
            FOLLOWER_DRONE_POOL_KEY,
            null,
            effectRootNode,
        );
        droneNode.active = true;
        droneNode.angle = 0;
        droneNode.setPosition(0, 0, 0);
        droneNode.setScale(1, 1, 1);

        const imgNode = droneNode.getChildByName('img') as Node;
        const animation = imgNode.getComponent(Animation) as Animation;
        this._followerDroneRuntimeMap.set(skillSource.sourceKey, {
            droneNode: droneNode,
            imgNode: imgNode,
            animation: animation,
        });

        await this.playAnimationAndWait(animation, FOLLOWER_DRONE_IN_ANIM);
        animation.play(FOLLOWER_DRONE_FLY_ANIM);

        if (!this.isSelfManagedAutoSkill()) {
            return;
        }
        if (this._isAutoCasting) {
            return;
        }

        this._isAutoCasting = true;
        this._autoCastLoopVersion += 1;
        const loopVersion = this._autoCastLoopVersion;
        try {
            await this.runAutoCastLoop(skillSource, loopVersion);
        } finally {
            if (this._autoCastLoopVersion === loopVersion) {
                this._isAutoCasting = false;
            }
        }
    }

    /** 技能来源注销前停止自动循环并回收无人机 */
    public onSkillSourceUnregistered(skillSource: BattleSkillSourceRuntime) {
        this._autoCastLoopVersion += 1;
        this._isAutoCasting = false;
        this.recycleFollowerDroneImmediately(skillSource.sourceKey);
    }

    /** 构建当前预制体配置快照 */
    public buildPrefabConfigPreview() {
        return {
            skillId: this.configSkillId,
            skillName: this.configSkillName,
            iconPath: this.configIconPath,
            desc: this.configDesc,
            isUpgrade: this.configIsUpgrade,
            castMode: this.buildConfigCastModeName(),
            targetRelation: 'enemy',
            targetKey: 'nearestEnemy',
            triggerKey: 'activeCast',
            bundleName: this.configBundleName,
            droneEffectPrefab: this.configDroneEffectPrefab,
            projectilePrefab: this.configProjectilePrefab,
            hitEffectPrefab: this.configHitEffectPrefab,
            affectedAttrIdList: this.configAffectedAttrIdList.slice(),
            affectedEntryIdList: this.configAffectedEntryIdList.slice(),
            cooldownByLevel: this.configCooldownByLevel.slice(),
            damageByLevel: this.configDamageByLevel.slice(),
            searchRange: this.configSearchRange,
            projectileCount: this.configProjectileCount,
            waveCountByLevel: this.configWaveCountByLevel.slice(),
            waveInterval: this.configWaveInterval,
            spawnRadius: this.configSpawnRadius,
        };
    }

    /** 把当前枚举释放模式转换成运行时更容易消费的字符串 */
    private buildConfigCastModeName() {
        if (this.configCastMode === RocketStormConfigCastMode.MANUAL) {
            return 'manual';
        }
        return 'auto';
    }

    /** 执行一次火箭风暴 */
    public async cast(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        this.ensureProjectilePoolRegistered(skillSource.skillId);
        /** 当前施法者运行时 */
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[RocketStorm] 火箭风暴施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        /** 当前属性脚本 */
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        /** 当前波次数 */
        const waveCount = this.buildWaveCount(
            skillSource,
            attributeStats,
            this.readLevelNumberConfigValue(this.configWaveCountByLevel, skillSource.skillLevel, 'waveCountByLevel'),
        );
        /** 当前单轮火箭数 */
        const projectileCount = this.buildProjectileCount(skillSource, attributeStats, this.configProjectileCount);
        /** 当前波次间隔 */
        const waveInterval = this.buildWaveInterval();
        /** 当前伤害效果列表 */
        const effectList = this.buildEffectList(skillSource, attributeStats);
        /** 当前效果上下文 */
        const effectContext = this.buildEffectContext(skillSource);

        for (let waveIndex = 0; waveIndex < waveCount; waveIndex++) {
            for (let projectileIndex = 0; projectileIndex < projectileCount; projectileIndex++) {
                const projectileResult = this.buildProjectileResult(
                    skillSource,
                    castResult,
                    projectileIndex,
                    waveIndex,
                );
                await this.spawnRocketBullet(
                    skillSource,
                    castResult,
                    projectileResult,
                    effectList,
                    effectContext,
                );
            }
            if (waveIndex >= waveCount - 1) {
                continue;
            }
            const hasWaitCompleted = await this._timer.wait(waveInterval);
            if (!hasWaitCompleted) {
                return;
            }
        }
    }

    /** 构建火箭风暴单发几何结果 */
    public buildProjectileResult(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        projectileIndex: number,
        waveIndex: number,
    ) {
        const spawnRadius = this.buildSpawnRadius();
        this.readProjectileSpawnWorldPosition(skillSource, this._casterWorldPosition);
        this.readTargetCenterWorldPosition(skillSource, castResult, this._targetCenterWorldPosition);

        const randomAngle = Math.random() * FULL_CIRCLE_RADIAN + projectileIndex * 0.23 + waveIndex * 0.41;
        const randomRadius = Math.sqrt(Math.random()) * spawnRadius;
        this._landingWorldPosition.set(
            this._targetCenterWorldPosition.x + Math.cos(randomAngle) * randomRadius,
            this._targetCenterWorldPosition.y + Math.sin(randomAngle) * randomRadius,
            0,
        );
        Vec3.subtract(this._direction, this._landingWorldPosition, this._casterWorldPosition);
        if (this._direction.lengthSqr() <= 0) {
            this.buildRandomDirection(projectileIndex, waveIndex, this._direction);
        } else {
            this._direction.normalize();
        }

        this._projectileResult.spawnWorldPosition.set(this._casterWorldPosition);
        this._projectileResult.landingWorldPosition.set(this._landingWorldPosition);
        this._projectileResult.direction.set(this._direction);
        this._projectileResult.hasLandingPoint = true;
        return this._projectileResult;
    }

    /** 自动释放循环 */
    private async runAutoCastLoop(skillSource: BattleSkillSourceRuntime, loopVersion: number) {
        while (this.isAutoCastLoopActive(skillSource, loopVersion)) {
            const castResult = this.buildAutoCastResult(skillSource);
            await this.cast(skillSource, castResult);
            if (!this.isAutoCastLoopActive(skillSource, loopVersion)) {
                return;
            }

            const cooldownSeconds = this.buildCooldownDuration(skillSource);
            if (cooldownSeconds <= 0) {
                continue;
            }
            const hasWaitCompleted = await this._timer.wait(cooldownSeconds);
            if (!hasWaitCompleted) {
                return;
            }
        }
    }

    /** 构建自动施法结果 */
    private buildAutoCastResult(skillSource: BattleSkillSourceRuntime) {
        this.readCasterWorldPosition(skillSource, this._autoCastResult.centerWorldPosition);
        this._autoCastResult.centerNode = skillSource.casterNode;
        const searchRange = this.buildSearchRange(skillSource);
        const targetNode = app.combatData.unitRegistrySystem.findNearestEnemyNodeByPosition(
            this._autoCastResult.centerWorldPosition,
            skillSource.campId,
            searchRange,
        );
        this._autoCastResult.targetNode = targetNode;
        if (targetNode === null) {
            this._autoCastResult.targetWorldPosition.set(this._autoCastResult.centerWorldPosition);
            this._autoCastResult.castDirection.set(1, 0, 0);
            return this._autoCastResult;
        }

        this.readTargetWorldPosition(targetNode, this._autoCastResult.targetWorldPosition);
        Vec3.subtract(
            this._autoCastResult.castDirection,
            this._autoCastResult.targetWorldPosition,
            this._autoCastResult.centerWorldPosition,
        );
        if (this._autoCastResult.castDirection.lengthSqr() <= 0) {
            this._autoCastResult.castDirection.set(1, 0, 0);
        } else {
            this._autoCastResult.castDirection.normalize();
        }
        return this._autoCastResult;
    }

    /** 生成一枚火箭弹 */
    private async spawnRocketBullet(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        projectileResult: BattleSkillScriptProjectileResult,
        effectList: EffectRuntime[],
        effectContext: EffectApplyContext,
    ) {
        const projectilePoolKey = this.buildProjectilePoolKey(skillSource.skillId);
        const bulletNode = await app.objectPoolManager.spawnAndInit(
            projectilePoolKey,
            null,
            app.combatData.worldRoot.bulletRoot,
        );
        bulletNode.setWorldPosition(projectileResult.spawnWorldPosition);
        bulletNode.angle = Math.atan2(projectileResult.direction.y, projectileResult.direction.x) * 180 / Math.PI;

        /** 当前火箭脚本 */
        const bulletScript = this.getBulletScript(bulletNode, skillSource.skillId);
        bulletScript.poolKey = projectilePoolKey;
        bulletScript.hitEffectKey = this.buildHitEffectPoolKey(skillSource.skillId);
        bulletScript.flySpeed = ROCKET_PROJECTILE_FLY_SPEED;
        bulletScript.flyDistance = this.buildProjectileFlyDistance(skillSource);
        bulletScript.hitRadius = ROCKET_PROJECTILE_HIT_RADIUS;
        bulletScript.damageRange = ROCKET_PROJECTILE_EXPLOSION_RADIUS;
        bulletScript.casterNode = skillSource.casterNode;
        bulletScript.skillEffectList = effectList;
        bulletScript.skillEffectContext = effectContext;
        bulletScript.setTargetData(castResult.targetNode, projectileResult.landingWorldPosition);
        bulletScript.initBullet(projectileResult.direction, skillSource.campId);
    }

    /** 构建最终冷却 */
    private buildCooldownDuration(skillSource: BattleSkillSourceRuntime) {
        /** 当前施法者运行时 */
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[RocketStorm] 火箭风暴施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        /** 当前属性脚本 */
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        /** 当前基础冷却 */
        const baseCooldown = this.readLevelNumberConfigValue(this.configCooldownByLevel, skillSource.skillLevel, 'cooldownByLevel');
        if (baseCooldown < 0) {
            throw new Error(`[RocketStorm] 技能冷却时间不能小于0: cooldown=${baseCooldown}`);
        }
        if (baseCooldown <= 0) {
            return 0;
        }
        return attributeStats.buildActiveSkillCooldown(baseCooldown, this.buildAttributeSkillPreview());
    }

    /** 构建最终索敌范围 */
    private buildSearchRange(skillSource: BattleSkillSourceRuntime) {
        const searchRange = this.configSearchRange;
        if (searchRange <= 0) {
            throw new Error(`[RocketStorm] 索敌范围必须大于0: range=${searchRange}`);
        }
        /** 当前施法者运行时 */
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[RocketStorm] 火箭风暴施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        return this.getAttributeStats(casterRuntime.stats, skillSource.skillId).buildSkillRangeValue(
            searchRange,
            this.buildAttributeSkillPreview(),
        );
    }

    /** 构建火箭总飞行距离 */
    private buildProjectileFlyDistance(skillSource: BattleSkillSourceRuntime) {
        /** 当前施法者运行时 */
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[RocketStorm] 火箭风暴施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        /** 当前属性脚本 */
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        const baseDistance = this.configSearchRange + this.buildSpawnRadius() + ROCKET_PROJECTILE_EXPLOSION_RADIUS;
        return attributeStats.buildSkillRangeValue(baseDistance, this.buildAttributeSkillPreview());
    }

    /** 构建单轮火箭数量 */
    private buildProjectileCount(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        projectileCount: number,
    ) {
        void skillSource;
        const safeProjectileCount = projectileCount | 0;
        if (safeProjectileCount <= 0) {
            throw new Error(`[RocketStorm] 单轮火箭数必须大于0: projectileCount=${projectileCount}`);
        }
        return attributeStats.buildSkillCountValue(this.buildAttributeSkillPreview(), safeProjectileCount);
    }

    /** 构建波次数量 */
    private buildWaveCount(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        waveCount: number,
    ) {
        void skillSource;
        const safeWaveCount = waveCount | 0;
        if (safeWaveCount <= 0) {
            throw new Error(`[RocketStorm] 波次数必须大于0: waveCount=${waveCount}`);
        }
        return attributeStats.buildSkillCountValue(this.buildAttributeSkillPreview(), safeWaveCount);
    }

    /** 构建波次间隔 */
    private buildWaveInterval() {
        const waveInterval = this.configWaveInterval;
        if (waveInterval < 0) {
            throw new Error(`[RocketStorm] 波次间隔不能小于0: waveInterval=${waveInterval}`);
        }
        return waveInterval;
    }

    /** 构建随机落点半径 */
    private buildSpawnRadius() {
        const spawnRadius = this.configSpawnRadius;
        if (spawnRadius <= 0) {
            throw new Error(`[RocketStorm] 火箭风暴随机落点半径必须大于0: spawnRadius=${spawnRadius}`);
        }
        return spawnRadius;
    }

    /** 构建伤害效果列表 */
    private buildEffectList(skillSource: BattleSkillSourceRuntime, attributeStats: BattleAttributeStats) {
        /** 当前基础伤害 */
        const baseDamage = this.readLevelNumberConfigValue(this.configDamageByLevel, skillSource.skillLevel, 'damageByLevel');
        /** 当前最终伤害 */
        const finalDamage = attributeStats.buildSkillFinalDamage(this.buildAttributeSkillPreview(), baseDamage);
        const effectList: EffectRuntime[] = [{
            effectId: 0,
            name: 'rocketStormDamage',
            effectKey: 'damage',
            value: finalDamage,
            duration: 0,
        }];
        return effectList;
    }

    /** 构建效果上下文 */
    private buildEffectContext(skillSource: BattleSkillSourceRuntime) {
        const effectContext: EffectApplyContext = {
            sourceType: 'skill',
            sourceId: skillSource.skillId,
            casterNode: skillSource.casterNode,
        };
        return effectContext;
    }

    /** 构建供属性系统使用的最小技能预览 */
    private buildAttributeSkillPreview(): BattleSkillPrefabConfigPreview {
        return {
            skillId: this.configSkillId,
            skillName: this.configSkillName,
            iconPath: this.configIconPath,
            desc: this.configDesc,
            isUpgrade: this.configIsUpgrade,
            castMode: this.buildConfigCastModeName(),
            targetRelation: 'enemy',
            bundleName: this.configBundleName,
            affectedAttrIdList: this.configAffectedAttrIdList,
            affectedEntryIdList: this.configAffectedEntryIdList,
        };
    }

    /** 按技能等级读取脚本配置数值 */
    private readLevelNumberConfigValue(levelValue: number | number[], skillLevel: number, fieldName: string) {
        if (Array.isArray(levelValue)) {
            return resolveLevelNumberValue(levelValue, skillLevel, 'rocketStorm', fieldName);
        }
        const numberValue = Number(levelValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[RocketStorm] 技能脚本配置字段不是数字: field=${fieldName}, value=${levelValue}`);
        }
        return numberValue;
    }

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(skillSource: BattleSkillSourceRuntime, out: Vec3) {
        /** 当前施法者运行时 */
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[RocketStorm] 火箭风暴施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        this.readUnitWorldPosition(casterRuntime, out);
    }

    /** 读取当前导弹发射世界坐标 */
    private readProjectileSpawnWorldPosition(skillSource: BattleSkillSourceRuntime, out: Vec3) {
        const droneRuntime = this._followerDroneRuntimeMap.get(skillSource.sourceKey);
        if (droneRuntime === undefined) {
            throw new Error(`[RocketStorm] 当前技能来源缺少常驻无人机: sourceKey=${skillSource.sourceKey}`);
        }
        droneRuntime.imgNode.getWorldPosition(out);
    }

    /** 读取本发导弹的目标中心坐标 */
    private readTargetCenterWorldPosition(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        out: Vec3,
    ) {
        const targetNode = castResult.targetNode;
        if (targetNode === null) {
            this.readCasterWorldPosition(skillSource, out);
            return;
        }
        this.readTargetWorldPosition(targetNode, out);
    }

    /** 读取目标世界坐标 */
    private readTargetWorldPosition(targetNode: Node, out: Vec3) {
        /** 当前目标运行时 */
        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (targetRuntime === null) {
            throw new Error(`[RocketStorm] 火箭风暴目标未注册到单位系统: node=${targetNode.name}`);
        }
        this.readUnitWorldPosition(targetRuntime, out);
    }

    /** 读取单位世界坐标 */
    private readUnitWorldPosition(unitRuntime: BattleUnitRuntime, out: Vec3) {
        if (unitRuntime.damagePos !== null) {
            if (!unitRuntime.damagePos.isValid) {
                app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(unitRuntime.node, out);
                return;
            }
            unitRuntime.damagePos.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(unitRuntime.node, out);
    }

    /** 构建导弹初始方向 */
    private buildRandomDirection(projectileIndex: number, waveIndex: number, out: Vec3) {
        const randomAngle = Math.random() * FULL_CIRCLE_RADIAN + projectileIndex * 0.19 + waveIndex * 0.29;
        out.set(Math.cos(randomAngle), Math.sin(randomAngle), 0);
    }

    /** 确保跟随无人机对象池已经注册 */
    private async ensureFollowerDronePoolRegistered() {
        if (RocketStorm._poolRegisterTask === null) {
            RocketStorm._poolRegisterTask = app.objectPoolManager.registerConfigByPath(
                FOLLOWER_DRONE_POOL_KEY,
                FOLLOWER_DRONE_PREFAB_PATH,
                1,
                9999,
                FOLLOWER_DRONE_BUNDLE,
            );
        }
        await RocketStorm._poolRegisterTask;
    }

    /** 确保火箭弹丸与命中特效对象池已注册 */
    private ensureProjectilePoolRegistered(skillId: number) {
        const projectilePoolKey = this.buildProjectilePoolKey(skillId);
        if (!this._registeredProjectilePoolKeySet.has(projectilePoolKey)) {
            if (this.configProjectilePrefab === null) {
                throw new Error(`[RocketStorm] 火箭弹预制体未配置: skillId=${skillId}`);
            }
            app.objectPoolManager.registerConfig(
                projectilePoolKey,
                this.configProjectilePrefab,
                ROCKET_PROJECTILE_WARM_COUNT,
                9999,
                'MissileBullet',
            );
            this._registeredProjectilePoolKeySet.add(projectilePoolKey);
        }

        const hitEffectPoolKey = this.buildHitEffectPoolKey(skillId);
        if (this._registeredHitEffectPoolKeySet.has(hitEffectPoolKey)) {
            return;
        }
        if (this.configHitEffectPrefab === null) {
            throw new Error(`[RocketStorm] 命中特效预制体未配置: skillId=${skillId}`);
        }
        app.objectPoolManager.registerConfig(
            hitEffectPoolKey,
            this.configHitEffectPrefab,
            ROCKET_HIT_EFFECT_WARM_COUNT,
            9999,
        );
        this._registeredHitEffectPoolKeySet.add(hitEffectPoolKey);
    }

    /** 获取火箭弹脚本 */
    private getBulletScript(bulletNode: Node, skillId: number) {
        const bulletScript = bulletNode.getComponent(MissileBullet);
        if (bulletScript === null) {
            throw new Error(`[RocketStorm] 弹丸节点缺少 MissileBullet 组件: skillId=${skillId}, node=${bulletNode.name}`);
        }
        return bulletScript;
    }

    /** 播放指定动画并等待播放结束 */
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

    /** 立即回收无人机 */
    private recycleFollowerDroneImmediately(sourceKey: string) {
        const droneRuntime = this._followerDroneRuntimeMap.get(sourceKey);
        if (droneRuntime === undefined) {
            return;
        }
        this._followerDroneRuntimeMap.delete(sourceKey);
        if (droneRuntime.droneNode.isValid) {
            app.objectPoolManager.recycle(FOLLOWER_DRONE_POOL_KEY, droneRuntime.droneNode);
        }
    }

    /** 获取支持战斗属性计算的数值脚本 */
    private getAttributeStats(stats: unknown, skillId: number) {
        if (!(stats instanceof BattleAttributeStats)) {
            throw new Error(`[RocketStorm] 技能施法者数值脚本不支持战斗属性计算: skillId=${skillId}`);
        }
        return stats as BattleAttributeStats;
    }

    /** 构建弹丸对象池键 */
    private buildProjectilePoolKey(skillId: number) {
        return `skill_${skillId}_rocketStorm_bullet`;
    }

    /** 构建命中特效对象池键 */
    private buildHitEffectPoolKey(skillId: number) {
        return `skill_${skillId}_rocketStorm_hit`;
    }

    /** 判断自动循环是否仍然有效 */
    private isAutoCastLoopActive(skillSource: BattleSkillSourceRuntime, loopVersion: number) {
        if (this._autoCastLoopVersion !== loopVersion) {
            return false;
        }
        if (!this._isAutoCasting) {
            return false;
        }
        if (!skillSource.casterNode.isValid) {
            return false;
        }
        if (!this.node.isValid) {
            return false;
        }
        return true;
    }
}
