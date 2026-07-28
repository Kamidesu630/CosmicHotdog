import { _decorator, CCFloat, Node, Prefab, Vec3 } from 'cc';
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

const { ccclass, property } = _decorator;

/** 爆炸投射物技能几何执行器 */
@ccclass('ExplodeProjectile')
export class ExplodeProjectile extends BaseManualSkillConfig {
    /** 已注册弹丸对象池键集合 */
    private _registeredProjectilePoolKeySet: Set<string> = new Set<string>();

    /** 已注册命中特效对象池键集合 */
    private _registeredHitEffectPoolKeySet: Set<string> = new Set<string>();

    /** 爆炸弹预制体 */
    @property({
        type: Prefab,
        displayName: '爆炸弹预制体',
        tooltip: '拖入爆炸投射物实际使用的弹丸预制体',
    })
    public configProjectilePrefab: Prefab | null = null;

    /** 爆炸命中特效预制体 */
    @property({
        type: Prefab,
        displayName: '爆炸命中特效',
        tooltip: '拖入爆炸弹命中后播放的特效预制体',
    })
    public configHitEffectPrefab: Prefab | null = null;

    /** 命中特效是否使用 Spine 动画 */
    @property({
        displayName: '命中特效使用Spine动画',
        tooltip: '勾选后播放命中特效 img 节点上 Spine 组件的默认动画，并在动画完成后回收',
    })
    public configHitEffectUseSpineAnimation: boolean = false;

    /** 飞行距离 */
    @property({
        type: CCFloat,
        displayName: '最大飞行距离',
        tooltip: '瞄准方向终点距离，未命中目标时飞到该距离后爆炸',
    })
    public configFlyDistance: number = 1500;

    /** 飞行速度 */
    @property({
        type: CCFloat,
        displayName: '飞行速度',
        tooltip: '爆炸弹飞行速度',
    })
    public configFlySpeed: number = 750;

    /** 爆炸半径 */
    @property({
        type: CCFloat,
        displayName: '爆炸半径',
        tooltip: '命中后圆形伤害范围半径',
    })
    public configExplosionRadius: number = 250;

    /** 沿途命中判定半径 */
    @property({
        type: CCFloat,
        displayName: '沿途命中半径',
        tooltip: '弹丸飞行途中检测敌人的圆形判定半径，命中后立即爆炸',
    })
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
        this.configDesc = '每10秒，朝当前瞄准方向发射1枚爆炸弹，命中后在小范围内爆炸，对敌人造成5000点伤害。';
        this.configAffectedAttrIdList = [1001, 1013];
        this.configAffectedEntryIdList = [101];
        this.configCooldownByLevel = [20];
        this.configDamageByLevel = [5000];
        this.configIndicatorShape = 'rect' as never;
        this.configIndicatorRectLength = this.configFlyDistance;
        this.configIndicatorRectWidth = this.configTouchHitRadius * 2;
        this._projectileResult = {
            spawnWorldPosition: new Vec3(),
            landingWorldPosition: new Vec3(),
            direction: new Vec3(),
            hasLandingPoint: false,
        };
    }

    /** 读取主动技能瞄准器形状 */
    public getManualIndicatorShape() {
        return BattleManualSkillIndicatorShape.RECT;
    }

    /** 读取主动技能瞄准器尺寸 */
    public getManualIndicatorSize(skillLevel: number) {
        void skillLevel;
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
            projectilePrefab: this.configProjectilePrefab,
            hitEffectPrefab: this.configHitEffectPrefab,
            flyDistance: this.configFlyDistance,
            flySpeed: this.configFlySpeed,
            explosionRadius: this.configExplosionRadius,
            hitRadius: this.configExplosionRadius,
        };
    }

    /** 构建爆炸投射物单发几何结果 */
    public buildProjectileResult(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        projectileIndex: number,
        waveIndex: number,
    ) {
        void projectileIndex;
        void waveIndex;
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
    public onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        this.ensureProjectilePoolRegistered(skillSource.skillId);
        return Promise.resolve();
    }

    /** 手动触发一次爆炸投射物 */
    public async cast(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        this.ensureProjectilePoolRegistered(skillSource.skillId);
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
        bulletScript.hitEffectUseSpineAnimation = this.configHitEffectUseSpineAnimation;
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
        bulletScript.casterNode = skillSource.casterNode;
        bulletScript.skillEffectList = this.buildEffectList(skillSource);
        bulletScript.skillEffectContext = this.buildEffectContext(skillSource);
        bulletScript.setTargetData(null, projectileResult.landingWorldPosition);
        bulletScript.initBullet(projectileResult.direction, skillSource.campId);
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
        void skillSource;
        const touchHitRadius = this.configTouchHitRadius;
        if (touchHitRadius <= 0) {
            throw new Error(`[ExplodeProjectile] 沿途命中判定半径必须大于0: radius=${touchHitRadius}`);
        }
        return attributeStats.buildSkillRangeValue(touchHitRadius, this.buildAttributeSkillPreview());
    }

    /** 构建最终爆炸半径 */
    private buildExplosionRadius(skillSource: BattleSkillSourceRuntime, attributeStats: BattleAttributeStats) {
        void skillSource;
        const explosionRadius = this.configExplosionRadius;
        if (explosionRadius <= 0) {
            throw new Error(`[ExplodeProjectile] 爆炸半径必须大于0: radius=${explosionRadius}`);
        }
        return attributeStats.buildSkillRangeValue(explosionRadius, this.buildAttributeSkillPreview());
    }

    /** 构建最终飞行速度 */
    private buildFinalFlySpeed(projectileResult: BattleSkillScriptProjectileResult) {
        const flySpeed = this.configFlySpeed;
        if (flySpeed <= 0) {
            throw new Error(`[ExplodeProjectile] 飞行速度必须大于0: speed=${flySpeed}`);
        }
        return this.buildProjectileFlySpeedByDuration(
            projectileResult.spawnWorldPosition,
            projectileResult.landingWorldPosition,
            flySpeed,
        );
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
    private ensureProjectilePoolRegistered(skillId: number) {
        const projectilePoolKey = this.buildProjectilePoolKey(skillId);
        if (!this._registeredProjectilePoolKeySet.has(projectilePoolKey)) {
            if (this.configProjectilePrefab === null) {
                throw new Error(`[ExplodeProjectile] 弹丸预制体未配置: skillId=${skillId}`);
            }
            app.objectPoolManager.registerConfig(
                projectilePoolKey,
                this.configProjectilePrefab,
                4,
                9999,
                'PrimaryBullet',
            );
            this._registeredProjectilePoolKeySet.add(projectilePoolKey);
        }

        const hitEffectPoolKey = this.buildHitEffectPoolKey(skillId);
        if (this._registeredHitEffectPoolKeySet.has(hitEffectPoolKey)) {
            return;
        }
        if (this.configHitEffectPrefab === null) {
            throw new Error(`[ExplodeProjectile] 命中特效预制体未配置: skillId=${skillId}`);
        }
        app.objectPoolManager.registerConfig(
            hitEffectPoolKey,
            this.configHitEffectPrefab,
            1,
            9999,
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
