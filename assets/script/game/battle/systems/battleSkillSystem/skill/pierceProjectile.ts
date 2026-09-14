import { _decorator, Node, Prefab, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { PiercingBullet } from '../../../../weapon/bullet/piercingBullet';
import {
    BattleSkillCastResult,
    BattleSkillPrefabConfigPreview,
    BattleSkillScriptProjectileResult,
    BattleSkillSourceRuntime,
} from './baseSkillConfig';
import { BaseManualSkillConfig } from './baseManualSkillConfig';

const { ccclass, property } = _decorator;

/** 贯穿攻击技能编号 */
const PIERCE_PROJECTILE_SKILL_ID = 101;

/** 技能资源分包 */
const PIERCE_PROJECTILE_BUNDLE = 'skill';

/** 贯穿弹资源路径 */
const PIERCE_PROJECTILE_PREFAB_PATH = 'heroSkill/hero/pierceProjectile/prefab/pierceBullet';

/** 贯穿弹命中特效资源路径 */
const PIERCE_PROJECTILE_HIT_EFFECT_PREFAB_PATH = 'heroSkill/hero/pierceProjectile/prefab/pierceBoom';

interface ProjectileAnimationEventEffectConfig {
    /** 对象池键 */
    poolKey: string;
    /** 坐标挂点节点名称 */
    anchorNodeName: string;
    /** 特效父节点 */
    parentNode: Node;
}

/** 穿透投射物技能几何执行器 */
@ccclass('PierceProjectile')
export class PierceProjectile extends BaseManualSkillConfig {
    /** 派生技能保留的弹丸预制体配置 */
    @property(Prefab)
    protected configProjectilePrefab: Prefab | null = null;

    /** 派生技能保留的命中特效预制体配置 */
    @property(Prefab)
    protected configHitEffectPrefab: Prefab | null = null;

    /** 飞行距离 */
    public configFlyDistance: number = 1500;

    /** 矩形瞄准宽度，同时作为弹丸碰撞半径 */
    public configHitWidth: number = 100;

    /** 弹丸对象池预热数量 */
    private _projectileWarmCount: number = 4;

    /** 命中特效对象池预热数量 */
    private _hitEffectWarmCount: number = 4;

    /** 已注册弹丸对象池键集合 */
    private _registeredProjectilePoolKeySet: Set<string> = new Set<string>();

    /** 已注册命中特效对象池键集合 */
    private _registeredHitEffectPoolKeySet: Set<string> = new Set<string>();

    /** 施法者世界坐标缓存 */
    private _casterWorldPosition: Vec3 = new Vec3();

    /** 单发结果缓存 */
    private _projectileResult: BattleSkillScriptProjectileResult;

    constructor() {
        super();
        this.configAutoCastSearchRange = 800;
        this.configDesc = '每7秒，朝当前瞄准方向发射1枚贯穿弹，对路径上的敌人造成100点伤害。';
        this.configAffectedAttrIdList = [1001];
        this.configAffectedEntryIdList = [101];
        this.configCooldownByLevel = [7];
        this.configDamageByLevel = [100];
        this.configIndicatorShape = 'rect' as never;
        this.configEnableProjectileEffectScale = true;
        this.configExplosionEffectBasePixelDiameter = 100;
        this.configProjectileBasePixelDiameter = 100;
        this.configEnableProjectileDurationSpeed = true;
        this.configProjectileFlyDuration = 2;
        this._projectileResult = {
            spawnWorldPosition: new Vec3(),
            landingWorldPosition: new Vec3(),
            direction: new Vec3(),
            hasLandingPoint: false,
        };
    }

    /** 按技能编号写入完整硬编码默认配置 */
    public initializeSkillConfig(skillId: number) {
        if (skillId !== PIERCE_PROJECTILE_SKILL_ID) {
            throw new Error(`[PierceProjectile] 不支持的技能编号: skillId=${skillId}`);
        }
        this.configAutoCastSearchRange = 800;
        this.configNeedManualAim = true;
        this.configIndicatorShape = 'rect' as never;
        this.configDesc = '每7秒，朝当前瞄准方向发射1枚贯穿弹，对路径上的敌人造成100点伤害。';
        this.configAffectedAttrIdList = [1001];
        this.configAffectedEntryIdList = [101];
        this.configCooldownByLevel = [7];
        this.configDamageByLevel = [100];
        this.configEffectiveDamageRangeScaleBase = 1;
        this.configProjectileFlyDuration = 2;
        this.configFlyDistance = 1500;
        this.configHitWidth = 100;
    }

    /** 读取与实际弹道一致的矩形瞄准器尺寸 */
    public getManualIndicatorSize(_skillLevel: number) {
        return {
            length: this.configFlyDistance,
            width: this.configHitWidth,
            radius: 0,
        };
    }

    /** 构建当前预制体配置快照，便于后续正式接入技能读取流程 */
    public buildPrefabConfigPreview() {
        return {
            ...this.buildBasePrefabConfigPreview(),
            targetRelation: 'enemy',
            targetKey: 'aimDirection',
            triggerKey: 'activeCast',
            flyDistance: this.configFlyDistance,
            hitWidth: this.configHitWidth,
            hitKey: 'segment',
            hitRadius: this.configHitWidth,
        };
    }

    /** 构建穿透投射物单发几何结果 */
    public buildProjectileResult(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        projectileIndex: number,
        waveIndex: number,
    ) {


        if (castResult.castDirection.lengthSqr() <= 0) {
            throw new Error(`[PierceProjectile] 穿透投射物缺少有效方向: skillId=${skillSource.skillId}`);
        }

        this.readCasterWorldPosition(skillSource, this._casterWorldPosition);
        this._projectileResult.spawnWorldPosition.set(this._casterWorldPosition);
        this._projectileResult.landingWorldPosition.set(castResult.targetWorldPosition);
        this._projectileResult.direction.set(castResult.castDirection);
        this._projectileResult.hasLandingPoint = false;
        return this._projectileResult;
    }

    /** 注册时预注册对象池 */
    public async onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        await this.ensureProjectilePoolRegistered(skillSource.skillId);
    }

    /** 手动触发一次穿透投射物 */
    public async cast(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        await this.ensureProjectilePoolRegistered(skillSource.skillId);
        /** 当前施法者运行时 */
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[PierceProjectile] 穿透投射物施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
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
        bulletScript.poolKey = projectilePoolKey;
        bulletScript.hitEffectKey = hitEffectKey;
        bulletScript.playHitEffectOnTarget = this.shouldPlayHitEffectOnTarget();
        const animationEventEffectConfig = this.buildProjectileAnimationEventEffectConfig(skillSource);
        if (animationEventEffectConfig !== null) {
            bulletScript.animationEventEffectPoolKey = animationEventEffectConfig.poolKey;
            bulletScript.animationEventEffectAnchorNodeName = animationEventEffectConfig.anchorNodeName;
            bulletScript.animationEventEffectParentNode = animationEventEffectConfig.parentNode;
        }
        bulletScript.flySpeed = this.buildProjectileFlySpeed();
        bulletScript.flyDistance = this.configFlyDistance;
        bulletScript.hitRadius = this.configHitWidth;
        bulletScript.damageRange = 0;
        bulletScript.casterNode = skillSource.casterNode;
        bulletScript.skillEffectList = this.buildEffectList(skillSource);
        bulletScript.skillEffectContext = this.buildEffectContext(skillSource);
        bulletScript.setTargetData(null, projectileResult.landingWorldPosition);
        bulletScript.initBullet(projectileResult.direction, skillSource.campId);
        if (this.shouldFlipProjectileVisualVertically()) {
            const visualScale = bulletScript.projectileVisualScale;
            const scaleY = projectileResult.direction.x >= 0 ? visualScale : -visualScale;
            bulletNode.setScale(visualScale, scaleY, visualScale);
        }
    }

    /** 是否按发射方向翻转弹丸视觉 */
    protected shouldFlipProjectileVisualVertically() {
        return false;
    }

    /** 是否在命中目标时播放命中特效 */
    protected shouldPlayHitEffectOnTarget() {
        return false;
    }

    /** 构建弹丸动画帧事件特效配置 */
    protected buildProjectileAnimationEventEffectConfig(_skillSource: BattleSkillSourceRuntime): ProjectileAnimationEventEffectConfig | null {
        return null;
    }

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(skillSource: BattleSkillSourceRuntime, out: Vec3) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[PierceProjectile] 穿透投射物施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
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
            throw new Error(`[PierceProjectile] 伤害必须大于0: damage=${damageValue}`);
        }
        const effectList: EffectRuntime[] = [{
            effectId: 0,
            name: 'pierceProjectileDamage',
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

    /** 确保弹丸对象池已注册 */
    private async ensureProjectilePoolRegistered(skillId: number) {
        const projectilePoolKey = this.buildProjectilePoolKey(skillId);
        if (!this._registeredProjectilePoolKeySet.has(projectilePoolKey)) {
            if (skillId === PIERCE_PROJECTILE_SKILL_ID) {
                await app.objectPoolManager.registerConfigByPath(
                    projectilePoolKey,
                    PIERCE_PROJECTILE_PREFAB_PATH,
                    this._projectileWarmCount,
                    100,
                    PIERCE_PROJECTILE_BUNDLE,
                    'PiercingBullet',
                );
            }
            else {
                if (this.configProjectilePrefab === null) {
                    throw new Error(`[PierceProjectile] 派生技能弹丸预制体未配置: skillId=${skillId}`);
                }
                app.objectPoolManager.registerConfig(
                    projectilePoolKey,
                    this.configProjectilePrefab,
                    this._projectileWarmCount,
                    100,
                    'PiercingBullet',
                );
            }
            this._registeredProjectilePoolKeySet.add(projectilePoolKey);
        }

        const hitEffectPoolKey = this.buildHitEffectPoolKey(skillId);
        if (this._registeredHitEffectPoolKeySet.has(hitEffectPoolKey)) {
            return;
        }
        if (skillId === PIERCE_PROJECTILE_SKILL_ID) {
            await app.objectPoolManager.registerConfigByPath(
                hitEffectPoolKey,
                PIERCE_PROJECTILE_HIT_EFFECT_PREFAB_PATH,
                this._hitEffectWarmCount,
                100,
                PIERCE_PROJECTILE_BUNDLE,
            );
        }
        else {
            if (this.configHitEffectPrefab === null) {
                throw new Error(`[PierceProjectile] 派生技能命中特效预制体未配置: skillId=${skillId}`);
            }
            app.objectPoolManager.registerConfig(
                hitEffectPoolKey,
                this.configHitEffectPrefab,
                this._hitEffectWarmCount,
                100,
            );
        }
        this._registeredHitEffectPoolKeySet.add(hitEffectPoolKey);
    }

    /** 按飞行距离和飞行时间计算弹丸速度 */
    private buildProjectileFlySpeed() {
        if (this.configFlyDistance <= 0) {
            throw new Error(`[PierceProjectile] 弹丸飞行距离必须大于0: flyDistance=${this.configFlyDistance}`);
        }
        if (this.configProjectileFlyDuration <= 0) {
            throw new Error(`[PierceProjectile] 弹丸飞行时间必须大于0: flyDuration=${this.configProjectileFlyDuration}`);
        }
        if (this.configHitWidth <= 0) {
            throw new Error(`[PierceProjectile] 命中宽度必须大于0: hitWidth=${this.configHitWidth}`);
        }
        return this.configFlyDistance / this.configProjectileFlyDuration;
    }

    /** 读取穿透弹脚本 */
    private getBulletScript(bulletNode: Node) {
        return app.objectPoolManager.getCachedScript<PiercingBullet>(bulletNode);
    }

    /** 构建弹丸对象池键 */
    private buildProjectilePoolKey(skillId: number) {
        return `skill_${skillId}_pierceProjectile_bullet`;
    }

    /** 构建命中特效对象池键 */
    private buildHitEffectPoolKey(skillId: number) {
        return `skill_${skillId}_pierceProjectile_hit`;
    }
}
