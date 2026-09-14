import { _decorator, Node, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { PrimaryBullet } from '../../../../weapon/bullet/primaryBullet';
import {
    BattleManualSkillIndicatorShape,
    BattleManualSkillIndicatorSize,
    BattleSkillCastResult,
    BattleSkillPrefabConfigPreview,
    BattleSkillScriptProjectileResult,
    BattleSkillSourceRuntime,
} from './baseSkillConfig';
import { BaseManualSkillConfig } from './baseManualSkillConfig';

const { ccclass } = _decorator;

/** 惊涛骇浪技能编号 */
const EXPLODE_PROJECTILE_SKILL_ID = 102;
/** 技能资源分包 */
const EXPLODE_PROJECTILE_BUNDLE = 'skill';
/** 爆炸弹资源路径 */
const EXPLODE_PROJECTILE_PREFAB_PATH = 'heroSkill/hero/explodeProjectile/prefab/explodeBullet';
/** 爆炸命中特效资源路径 */
const EXPLODE_PROJECTILE_HIT_EFFECT_PATH = 'heroSkill/hero/explodeProjectile/prefab/explodeBoom';
/** 弹丸表现基准直径 */
const EXPLODE_PROJECTILE_BASE_PIXEL_DIAMETER = 100;
/** 爆炸特效基准直径 */
const EXPLODE_EFFECT_BASE_PIXEL_DIAMETER = 125;
/** 弹丸对象池预热数量 */
const EXPLODE_PROJECTILE_WARM_COUNT = 4;
/** 爆炸特效对象池预热数量 */
const EXPLODE_HIT_EFFECT_WARM_COUNT = 1;

/** 爆炸投射物技能几何执行器 */
@ccclass('ExplodeProjectile')
export class ExplodeProjectile extends BaseManualSkillConfig {
    /** 已注册弹丸对象池键集合 */
    private _registeredProjectilePoolKeySet: Set<string> = new Set<string>();

    /** 已注册命中特效对象池键集合 */
    private _registeredHitEffectPoolKeySet: Set<string> = new Set<string>();

    /** 飞行距离 */
    public configFlyDistance: number = 1500;

    /** 爆炸半径 */
    public configExplosionRadius: number = 250;

    /** 沿途命中判定半径 */
    public configTouchHitRadius: number = 80;

    /** 爆炸镜头抖动持续时间 */
    private _explodeShakeDuration: number = 0.50;

    /** 爆炸镜头横向抖动振幅 */
    private _explodeShakeAmplitudeX: number = 60;

    /** 爆炸镜头纵向抖动振幅 */
    private _explodeShakeAmplitudeY: number = 60;

    /** 爆炸镜头抖动频率 */
    private _explodeShakeFrequency: number = 20;

    /** 施法者世界坐标缓存 */
    private _casterWorldPosition: Vec3 = new Vec3();

    /** 单发结果缓存 */
    private _projectileResult: BattleSkillScriptProjectileResult;

    constructor() {
        super();
        this.configAutoCastSearchRange = 1500;
        this.configDesc = '每10秒，朝当前瞄准方向发射1枚爆炸弹，命中后在小范围内爆炸，对敌人造成5000点伤害。';
        this.configAffectedAttrIdList = [1001, 1013];
        this.configAffectedEntryIdList = [101];
        this.configCooldownByLevel = [20];
        this.configDamageByLevel = [5000];
        this.configIndicatorShape = 'rect' as never;
        this.configEnableProjectileEffectScale = true;
        this.configExplosionEffectBasePixelDiameter = EXPLODE_EFFECT_BASE_PIXEL_DIAMETER;
        this.configProjectileBasePixelDiameter = EXPLODE_PROJECTILE_BASE_PIXEL_DIAMETER;
        this._projectileResult = {
            spawnWorldPosition: new Vec3(),
            landingWorldPosition: new Vec3(),
            direction: new Vec3(),
            hasLandingPoint: false,
        };
    }

    /** 按技能编号写入完整硬编码默认配置 */
    public initializeSkillConfig(skillId: number) {
        if (skillId !== EXPLODE_PROJECTILE_SKILL_ID) {
            throw new Error(`[ExplodeProjectile] 不支持的技能编号: skillId=${skillId}`);
        }
        this.configAutoCastSearchRange = 800;
        this.configNeedManualAim = true;
        this.configIndicatorShape = 'rect' as never;
        this.configDesc = '冷却20秒，对瞄准方向发射1枚咒灵爆弹，命中后在小范围内爆炸，对敌人造成1000点伤害。';
        this.configAffectedAttrIdList = [1001, 1013];
        this.configAffectedEntryIdList = [101];
        this.configCooldownByLevel = [20];
        this.configDamageByLevel = [1000];
        this.configEffectiveDamageRangeScaleBase = 1;
        this.configEnableProjectileEffectScale = true;
        this.configExplosionEffectBasePixelDiameter = EXPLODE_EFFECT_BASE_PIXEL_DIAMETER;
        this.configProjectileBasePixelDiameter = EXPLODE_PROJECTILE_BASE_PIXEL_DIAMETER;
        this.configEnableProjectileDurationSpeed = true;
        this.configProjectileFlyDuration = 1;
        this.configFlyDistance = 900;
        this.configExplosionRadius = 250;
        this.configTouchHitRadius = 100;
    }

    /** 读取主动技能瞄准器形状 */
    public getManualIndicatorShape() {
        return BattleManualSkillIndicatorShape.RECT;
    }

    /** 读取主动技能瞄准器尺寸 */
    public getManualIndicatorSize(skillLevel: number) {
        const indicatorSize: BattleManualSkillIndicatorSize = {
            length: this.configFlyDistance,
            width: this.configTouchHitRadius * 2,
            radius: 0,
        };
        return indicatorSize;
    }

    /** 构建当前预制体配置快照，便于后续正式接入技能读取流程 */
    public buildPrefabConfigPreview() {
        return {
            ...this.buildBasePrefabConfigPreview(),
            targetRelation: 'enemy',
            targetKey: 'aimDirection',
            triggerKey: 'activeCast',
            flyDistance: this.configFlyDistance,
            projectileFlyDuration: this.configProjectileFlyDuration,
            explosionRadius: this.configExplosionRadius,
            touchHitRadius: this.configTouchHitRadius,
        };
    }

    /** 构建爆炸投射物单发几何结果 */
    public buildProjectileResult(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        projectileIndex: number,
        waveIndex: number,
    ) {
        if (castResult.castDirection.lengthSqr() <= 0) {
            throw new Error(`[ExplodeProjectile] 爆炸投射物缺少有效方向: skillId=${skillSource.skillId}`);
        }

        this.readCasterWorldPosition(skillSource, this._casterWorldPosition);
        this._projectileResult.spawnWorldPosition.set(this._casterWorldPosition);
        this._projectileResult.direction.set(castResult.castDirection);
        this._projectileResult.landingWorldPosition.set(
            this._casterWorldPosition.x + this._projectileResult.direction.x * this.configFlyDistance,
            this._casterWorldPosition.y + this._projectileResult.direction.y * this.configFlyDistance,
            this._casterWorldPosition.z,
        );
        this._projectileResult.hasLandingPoint = false;
        return this._projectileResult;
    }

    /** 注册时预注册对象池 */
    public async onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        await this.ensureProjectilePoolRegistered(skillSource.skillId);
    }

    /** 手动触发一次爆炸投射物 */
    public async cast(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        await this.ensureProjectilePoolRegistered(skillSource.skillId);
        /** 当前施法者运行时 */
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[ExplodeProjectile] 爆炸投射物施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        /** 当前属性脚本 */
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        const projectileResult = this.buildProjectileResult(skillSource, castResult, 0, 0);
        const projectilePoolKey = this.buildProjectilePoolKey(skillSource.skillId);
        const hitEffectKey = this.buildHitEffectPoolKey(skillSource.skillId);
        const bulletNode = await app.objectPoolManager.spawnAndInit(
            projectilePoolKey,
            null,
            app.combatData.worldRoot.bulletRoot,
        );
        bulletNode.active = true;
        bulletNode.setWorldPosition(projectileResult.spawnWorldPosition);
        bulletNode.angle = Math.atan2(projectileResult.direction.y, projectileResult.direction.x) * 180 / Math.PI;

        const bulletScript = this.getBulletScript(bulletNode);
        /** 当前最终沿途命中半径 */
        const finalTouchHitRadius = this.buildTouchHitRadius(skillSource, attributeStats);
        /** 当前最终爆炸半径 */
        const finalExplosionRadius = this.buildExplosionRadius(skillSource, attributeStats);
        bulletScript.poolKey = projectilePoolKey;
        bulletScript.hitEffectKey = hitEffectKey;
        bulletScript.flySpeed = this.buildFinalFlySpeed(projectileResult);
        bulletScript.flyDistance = this.configFlyDistance;
        bulletScript.hitRadius = finalTouchHitRadius;
        bulletScript.damageRange = finalExplosionRadius;
        bulletScript.projectileVisualScale = this.buildProjectileVisualScale(finalTouchHitRadius);
        bulletScript.hitEffectScale = this.buildExplosionEffectScale(finalExplosionRadius);
        bulletScript.explodeShakeDuration = this._explodeShakeDuration;
        bulletScript.explodeShakeAmplitudeX = this._explodeShakeAmplitudeX;
        bulletScript.explodeShakeAmplitudeY = this._explodeShakeAmplitudeY;
        bulletScript.explodeShakeFrequency = this._explodeShakeFrequency;
        bulletScript.playHero1Skill2ExplodeSound = true;
        bulletScript.casterNode = skillSource.casterNode;
        bulletScript.skillEffectList = this.buildEffectList(skillSource);
        bulletScript.skillEffectContext = this.buildEffectContext(skillSource);
        bulletScript.setTargetData(null, projectileResult.landingWorldPosition);
        bulletScript.initBullet(projectileResult.direction, skillSource.campId);
        app.audioMgr.playHero1Skill2CastClip();
    }

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(skillSource: BattleSkillSourceRuntime, out: Vec3) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[ExplodeProjectile] 爆炸投射物施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }

        if (casterRuntime.body !== null) {
            casterRuntime.body.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(casterRuntime.node, out);
    }

    /** 构建伤害效果列表 */
    private buildEffectList(skillSource: BattleSkillSourceRuntime) {
        const damageValue = this.readLevelNumberConfigValue(this.configDamageByLevel, skillSource.skillLevel, 'damageByLevel');
        if (damageValue <= 0) {
            throw new Error(`[ExplodeProjectile] 伤害必须大于0: damage=${damageValue}`);
        }
        const effectList: EffectRuntime[] = [{
            effectId: 0,
            name: 'explodeProjectileDamage',
            effectKey: 'damage',
            value: damageValue,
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

    /** 构建最终沿途命中判定半径 */
    private buildTouchHitRadius(skillSource: BattleSkillSourceRuntime, attributeStats: BattleAttributeStats) {
        const touchHitRadius = this.configTouchHitRadius;
        if (touchHitRadius <= 0) {
            throw new Error(`[ExplodeProjectile] 沿途命中判定半径必须大于0: radius=${touchHitRadius}`);
        }
        return attributeStats.buildSkillRangeValue(touchHitRadius, this.buildAttributeSkillPreview());
    }

    /** 构建最终爆炸半径 */
    private buildExplosionRadius(skillSource: BattleSkillSourceRuntime, attributeStats: BattleAttributeStats) {
        const explosionRadius = this.configExplosionRadius;
        if (explosionRadius <= 0) {
            throw new Error(`[ExplodeProjectile] 爆炸半径必须大于0: radius=${explosionRadius}`);
        }
        return attributeStats.buildSkillRangeValue(explosionRadius, this.buildAttributeSkillPreview());
    }

    /** 构建最终飞行速度 */
    private buildFinalFlySpeed(projectileResult: BattleSkillScriptProjectileResult) {
        if (this.configProjectileFlyDuration <= 0) {
            throw new Error(`[ExplodeProjectile] 飞行时间必须大于0: duration=${this.configProjectileFlyDuration}`);
        }
        return Vec3.distance(projectileResult.spawnWorldPosition, projectileResult.landingWorldPosition)
            / this.configProjectileFlyDuration;
    }

    /** 构建供属性系统使用的最小技能预览 */
    private buildAttributeSkillPreview(): BattleSkillPrefabConfigPreview {
        return {
            ...this.buildBasePrefabConfigPreview(),
            targetRelation: 'enemy',
        };
    }

    /** 获取支持战斗属性计算的数值脚本 */
    private getAttributeStats(stats: unknown, skillId: number) {
        if (!(stats instanceof BattleAttributeStats)) {
            throw new Error(`[ExplodeProjectile] 技能施法者数值脚本不支持战斗属性计算: skillId=${skillId}`);
        }
        return stats as BattleAttributeStats;
    }

    /** 确保弹丸对象池已注册 */
    private async ensureProjectilePoolRegistered(skillId: number) {
        const projectilePoolKey = this.buildProjectilePoolKey(skillId);
        if (!this._registeredProjectilePoolKeySet.has(projectilePoolKey)) {
            await app.objectPoolManager.registerConfigByPath(
                projectilePoolKey,
                EXPLODE_PROJECTILE_PREFAB_PATH,
                EXPLODE_PROJECTILE_WARM_COUNT,
                100,
                EXPLODE_PROJECTILE_BUNDLE,
                'PrimaryBullet',
            );
            this._registeredProjectilePoolKeySet.add(projectilePoolKey);
        }

        const hitEffectPoolKey = this.buildHitEffectPoolKey(skillId);
        if (this._registeredHitEffectPoolKeySet.has(hitEffectPoolKey)) {
            return;
        }
        await app.objectPoolManager.registerConfigByPath(
            hitEffectPoolKey,
            EXPLODE_PROJECTILE_HIT_EFFECT_PATH,
            EXPLODE_HIT_EFFECT_WARM_COUNT,
            100,
            EXPLODE_PROJECTILE_BUNDLE,
        );
        this._registeredHitEffectPoolKeySet.add(hitEffectPoolKey);
    }

    /** 读取标准子弹脚本 */
    private getBulletScript(bulletNode: Node) {
        return app.objectPoolManager.getCachedScript<PrimaryBullet>(bulletNode);
    }

    /** 构建弹丸对象池键 */
    private buildProjectilePoolKey(skillId: number) {
        return `skill_${skillId}_explodeProjectile_bullet`;
    }

    /** 构建命中特效对象池键 */
    private buildHitEffectPoolKey(skillId: number) {
        return `skill_${skillId}_explodeProjectile_hit`;
    }
}
