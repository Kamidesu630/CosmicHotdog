import { _decorator, CCFloat, Node, Prefab, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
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

/** 穿透投射物技能几何执行器 */
@ccclass('PierceProjectile')
export class PierceProjectile extends BaseManualSkillConfig {
    /** 已注册弹丸对象池键集合 */
    private _registeredProjectilePoolKeySet: Set<string> = new Set<string>();

    /** 已注册命中特效对象池键集合 */
    private _registeredHitEffectPoolKeySet: Set<string> = new Set<string>();

    /** 贯穿弹预制体 */
    @property({
        type: Prefab,
        displayName: '贯穿弹预制体',
        tooltip: '拖入贯穿投射物实际使用的弹丸预制体',
    })
    public configProjectilePrefab: Prefab | null = null;

    /** 命中特效预制体 */
    @property({
        type: Prefab,
        displayName: '命中特效',
        tooltip: '拖入贯穿弹命中后播放的特效预制体',
    })
    public configHitEffectPrefab: Prefab | null = null;

    /** 飞行距离 */
    @property({
        type: CCFloat,
        displayName: '飞行距离',
        tooltip: '贯穿弹最大飞行距离',
    })
    public configFlyDistance: number = 1500;

    /** 飞行速度 */
    @property({
        type: CCFloat,
        displayName: '飞行速度',
        tooltip: '贯穿弹飞行速度',
    })
    public configFlySpeed: number = 750;

    /** 碰撞宽度 */
    @property({
        type: CCFloat,
        displayName: '碰撞宽度',
        tooltip: '贯穿矩形命中的宽度',
    })
    public configHitWidth: number = 100;

    /** 碰撞长度 */
    @property({
        type: CCFloat,
        displayName: '碰撞长度',
        tooltip: '贯穿矩形命中的长度',
    })
    public configHitLength: number = 600;

    /** 施法者世界坐标缓存 */
    private _casterWorldPosition: Vec3 = new Vec3();

    /** 单发结果缓存 */
    private _projectileResult: BattleSkillScriptProjectileResult;

    constructor() {
        super();
        this.configDesc = '每7秒，朝当前瞄准方向发射1枚贯穿弹，对路径上的敌人造成100点伤害。';
        this.configAffectedAttrIdList = [1001];
        this.configAffectedEntryIdList = [101];
        this.configCooldownByLevel = [7];
        this.configDamageByLevel = [100];
        this.configIndicatorShape = 'rect' as never;
        this.configIndicatorRectLength = this.configHitLength;
        this.configIndicatorRectWidth = this.configHitWidth;
        this._projectileResult = {
            spawnWorldPosition: new Vec3(),
            landingWorldPosition: new Vec3(),
            direction: new Vec3(),
            hasLandingPoint: false,
        };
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
            hitKey: 'rect',
            hitWidth: this.configHitWidth,
            hitLength: this.configHitLength,
        };
    }

    /** 构建穿透投射物单发几何结果 */
    public buildProjectileResult(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        projectileIndex: number,
        waveIndex: number,
    ) {
        void projectileIndex;
        void waveIndex;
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
    public onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        this.ensureProjectilePoolRegistered(skillSource.skillId);
        return Promise.resolve();
    }

    /** 手动触发一次穿透投射物 */
    public async cast(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        this.ensureProjectilePoolRegistered(skillSource.skillId);
        /** 当前施法者运行时 */
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[PierceProjectile] 穿透投射物施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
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

        const bulletScript = this.getBulletScript(bulletNode, skillSource.skillId);
        bulletScript.poolKey = projectilePoolKey;
        bulletScript.hitEffectKey = hitEffectKey;
        bulletScript.flySpeed = this.configFlySpeed;
        bulletScript.flyDistance = this.configFlyDistance;
        bulletScript.hitRadius = 20;
        bulletScript.damageRange = 0;
        bulletScript.skillHitLength = this.buildHitLength(skillSource, attributeStats);
        bulletScript.skillHitWidth = this.buildHitWidth(skillSource, attributeStats);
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
            throw new Error(`[PierceProjectile] 穿透投射物施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }

        if (casterRuntime.damagePos !== null) {
            casterRuntime.damagePos.getWorldPosition(out);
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

    /** 构建最终矩形命中长度 */
    private buildHitLength(skillSource: BattleSkillSourceRuntime, attributeStats: BattleAttributeStats) {
        void skillSource;
        const hitLength = this.configHitLength;
        if (hitLength <= 0) {
            throw new Error(`[PierceProjectile] 碰撞长度必须大于0: hitLength=${hitLength}`);
        }
        return attributeStats.buildSkillRangeValue(hitLength, this.buildAttributeSkillPreview());
    }

    /** 构建最终矩形命中宽度 */
    private buildHitWidth(skillSource: BattleSkillSourceRuntime, attributeStats: BattleAttributeStats) {
        void skillSource;
        const hitWidth = this.configHitWidth;
        if (hitWidth <= 0) {
            throw new Error(`[PierceProjectile] 碰撞宽度必须大于0: hitWidth=${hitWidth}`);
        }
        return attributeStats.buildSkillRangeValue(hitWidth, this.buildAttributeSkillPreview());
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
            throw new Error(`[PierceProjectile] 技能施法者数值脚本不支持战斗属性计算: skillId=${skillId}`);
        }
        return stats as BattleAttributeStats;
    }

    /** 确保弹丸对象池已注册 */
    private ensureProjectilePoolRegistered(skillId: number) {
        const projectilePoolKey = this.buildProjectilePoolKey(skillId);
        if (!this._registeredProjectilePoolKeySet.has(projectilePoolKey)) {
            if (this.configProjectilePrefab === null) {
                throw new Error(`[PierceProjectile] 弹丸预制体未配置: skillId=${skillId}`);
            }
            app.objectPoolManager.registerConfig(
                projectilePoolKey,
                this.configProjectilePrefab,
                4,
                9999,
                'PiercingBullet',
            );
            this._registeredProjectilePoolKeySet.add(projectilePoolKey);
        }

        const hitEffectPoolKey = this.buildHitEffectPoolKey(skillId);
        if (this._registeredHitEffectPoolKeySet.has(hitEffectPoolKey)) {
            return;
        }
        if (this.configHitEffectPrefab === null) {
            throw new Error(`[PierceProjectile] 命中特效预制体未配置: skillId=${skillId}`);
        }
        app.objectPoolManager.registerConfig(
            hitEffectPoolKey,
            this.configHitEffectPrefab,
            4,
            9999,
        );
        this._registeredHitEffectPoolKeySet.add(hitEffectPoolKey);
    }

    /** 读取穿透弹脚本 */
    private getBulletScript(bulletNode: Node, skillId: number) {
        const bulletScript = bulletNode.getComponent(PiercingBullet);
        if (bulletScript === null) {
            throw new Error(`[PierceProjectile] 弹丸节点缺少 PiercingBullet 组件: skillId=${skillId}, node=${bulletNode.name}`);
        }
        return bulletScript;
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
