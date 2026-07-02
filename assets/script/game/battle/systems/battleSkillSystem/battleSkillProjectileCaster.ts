import { Component, js, Node, Vec3 } from 'cc';
import app from '../../../../app';
import { BattleAttributeStats } from '../../../entity/common/battleAttributeStats';
import { bulletBase } from '../../../weapon/base/bulletBase';
import { EffectApplyContext } from '../battleEffectSystem/battleEffectSystem';
import {
    BattleSkillCastResult,
    BattleSkillScriptProjectileResult,
    BattleSkillSourceRuntime,
} from './battleSkillTypes';
import { BattleFrameTimer } from './battleFrameTimer';
import {
    buildSkillPreviewEffectList,
    readSkillBulletId,
    readSkillHitKey,
    readSkillHitLength,
    readSkillHitRadius,
    readSkillHitWidth,
    readSkillProjectileCount,
    readSkillTargetKey,
    readSkillWaveCount,
    readSkillWaveInterval,
} from './prefabSkillConfigUtils';

export interface SkillProjectileBulletRow {
    key: string;
    hitKey?: string;
    prefab: string;
    hitPrefab?: string;
    bundle: string;
    flySpeed: number;
    flyDistance: number;
    damageRang?: number;
    hitRadius?: number;
    scriptName: string;
}

interface BattleSkillProjectileCasterOptions {
    resolveSkillCastResult: (skillSource: BattleSkillSourceRuntime) => BattleSkillCastResult | null;
    readSkillSearchRange: (skillSource: BattleSkillSourceRuntime) => number;
    buildScriptProjectileResult: (
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        projectileIndex: number,
        waveIndex: number,
    ) => BattleSkillScriptProjectileResult | null;
    isPaused: () => boolean;
    timer: BattleFrameTimer;
}

const RADIAN_TO_DEGREE = 180 / Math.PI;

/** 技能投射物执行器 */
export class BattleSkillProjectileCaster {
    /** 已注册的技能弹对象池键集合 */
    private _registeredSkillBulletKeySet: Set<string> = new Set();
    /** 已注册的命中特效对象池键集合 */
    private _registeredSkillHitEffectKeySet: Set<string> = new Set();
    /** 投射物出生点缓存 */
    private _projectileSpawnWorldPosition: Vec3 = new Vec3();
    /** 投射物落点缓存 */
    private _projectileLandingWorldPosition: Vec3 = new Vec3();
    /** 投射物方向缓存 */
    private _projectileDirection: Vec3 = new Vec3();
    /** 外部能力入口 */
    private _options: BattleSkillProjectileCasterOptions;

    constructor(options: BattleSkillProjectileCasterOptions) {
        this._options = options;
    }

    /** 执行一次投射物技能 */
    public async castSkill(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        const bulletId = readSkillBulletId(skillSource.skillPreview, skillSource.skillLevel);
        if (bulletId <= 0) {
            throw new Error(`[BattleSkillProjectileCaster] 投射物技能缺少 bulletId: skillId=${skillSource.skillId}`);
        }

        const bulletData = this.getSkillBulletData(bulletId);
        await this.ensureSkillBulletPoolRegistered(bulletData);

        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[BattleSkillProjectileCaster] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }

        const attributeStats = this.getAttributeStats(casterRuntime.stats);
        const projectileCount = this.buildProjectileCount(readSkillProjectileCount(skillSource.skillPreview, skillSource.skillLevel));
        const waveCount = this.buildWaveCount(skillSource, attributeStats, readSkillWaveCount(skillSource.skillPreview, skillSource.skillLevel));
        const waveInterval = this.buildWaveInterval(readSkillWaveInterval(skillSource.skillPreview, skillSource.skillLevel));

        let currentCastResult = castResult;
        for (let waveIndex = 0; waveIndex < waveCount; waveIndex++) {
            currentCastResult = this.refreshProjectileCastResultIfNeeded(skillSource, currentCastResult);
            for (let projectileIndex = 0; projectileIndex < projectileCount; projectileIndex++) {
                await this.spawnSingleProjectileSkill(
                    skillSource,
                    currentCastResult,
                    bulletData,
                    attributeStats,
                    projectileIndex,
                    waveIndex,
                );
            }
            if (waveIndex >= waveCount - 1) {
                continue;
            }
            if (waveInterval <= 0) {
                continue;
            }
            const hasWaitCompleted = await this._options.timer.wait(waveInterval);
            if (!hasWaitCompleted) {
                return;
            }
        }
    }

    /** 刷新后续波次施法结果 */
    private refreshProjectileCastResultIfNeeded(
        skillSource: BattleSkillSourceRuntime,
        currentCastResult: BattleSkillCastResult,
    ) {
        const nextCastResult = this.resolveProjectileCastResultInRange(skillSource);
        if (this.isProjectileCastTargetAvailable(skillSource, currentCastResult)) {
            if (currentCastResult.targetNode !== null || nextCastResult === null) {
                return currentCastResult;
            }
        }
        if (nextCastResult !== null) {
            return nextCastResult;
        }
        return this.buildProjectileNoTargetCastResult(skillSource);
    }

    /** 解析范围内的最新施法结果 */
    private resolveProjectileCastResultInRange(skillSource: BattleSkillSourceRuntime) {
        return this._options.resolveSkillCastResult(skillSource);
    }

    /** 判断当前投射物中心目标是否仍然可用 */
    private isProjectileCastTargetAvailable(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
    ) {
        if (readSkillTargetKey(skillSource.skillPreview) !== 'nearestEnemy') {
            return castResult.targetNode !== null;
        }
        const targetNode = castResult.targetNode;
        if (targetNode === null) {
            return false;
        }
        if (!targetNode.isValid) {
            return false;
        }
        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (targetRuntime === null) {
            return false;
        }

        const searchRadius = this._options.readSkillSearchRange(skillSource);
        if (searchRadius <= 0) {
            return false;
        }

        this.readProjectileSpawnWorldPosition(skillSource, this._projectileSpawnWorldPosition);
        if (targetRuntime.damagePos !== null) {
            targetRuntime.damagePos.getWorldPosition(this._projectileLandingWorldPosition);
        } else {
            app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(targetRuntime.node, this._projectileLandingWorldPosition);
        }
        const distance = Vec3.distance(this._projectileSpawnWorldPosition, this._projectileLandingWorldPosition);
        return distance <= searchRadius;
    }

    /** 生成单个技能投射物 */
    private async spawnSingleProjectileSkill(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        bulletData: SkillProjectileBulletRow,
        attributeStats: BattleAttributeStats,
        projectileIndex: number,
        waveIndex: number,
    ) {
        const scriptProjectileResult = this._options.buildScriptProjectileResult(
            skillSource,
            castResult,
            projectileIndex,
            waveIndex,
        );
        if (scriptProjectileResult === null) {
            throw new Error(`[BattleSkillProjectileCaster] 投射物技能缺少 buildProjectileResult 实现: skillId=${skillSource.skillId}`);
        }

        const bulletNode = await app.objectPoolManager.spawnAndInit(
            bulletData.key,
            null,
            app.combatData.worldRoot.bulletRoot,
        );
        const bulletScript = this.getBulletScript(bulletNode, bulletData);

        this._projectileSpawnWorldPosition.set(scriptProjectileResult.spawnWorldPosition);
        this._projectileLandingWorldPosition.set(scriptProjectileResult.landingWorldPosition);
        this._projectileDirection.set(scriptProjectileResult.direction);
        if (this._projectileDirection.lengthSqr() <= 0) {
            throw new Error(`[BattleSkillProjectileCaster] 投射物方向不能为空: skillId=${skillSource.skillId}`);
        }
        this._projectileDirection.normalize();

        bulletNode.setWorldPosition(this._projectileSpawnWorldPosition);
        bulletNode.angle = Math.atan2(this._projectileDirection.y, this._projectileDirection.x) * RADIAN_TO_DEGREE;
        bulletScript.poolKey = bulletData.key;
        bulletScript.hitEffectKey = this.readHitEffectKey(bulletData);
        bulletScript.setTargetData(castResult.targetNode, this._projectileLandingWorldPosition);
        bulletScript.attack = 0;
        bulletScript.critRate = attributeStats.buildSkillCritRate(skillSource.skillPreview);
        bulletScript.critDamage = attributeStats.buildSkillCritDamage(skillSource.skillPreview);
        bulletScript.skillEffectList = buildSkillPreviewEffectList(skillSource.skillPreview, skillSource.skillLevel);
        bulletScript.skillEffectContext = this.buildEffectContext(skillSource);
        bulletScript.casterNode = skillSource.casterNode;
        bulletScript.flySpeed = Number(bulletData.flySpeed);
        bulletScript.flyDistance = Number(bulletData.flyDistance);
        bulletScript.hitRadius = Number(bulletData.hitRadius || 0);
        bulletScript.skillHitLength = 0;
        bulletScript.skillHitWidth = 0;
        bulletScript.skillHitRadius = 0;
        this.applyProjectileSkillRangeProfile(skillSource, bulletScript, attributeStats);
        if (scriptProjectileResult.hasLandingPoint) {
            const landingDistance = Vec3.distance(this._projectileSpawnWorldPosition, this._projectileLandingWorldPosition);
            if (this.isDirectionDrivenProjectileHit(skillSource)) {
                bulletScript.flyDistance = Math.min(bulletScript.flyDistance, bulletScript.skillHitLength);
            } else {
                bulletScript.flyDistance = Math.min(bulletScript.flyDistance, landingDistance);
            }
        } else if (this.isDirectionDrivenProjectileHit(skillSource)) {
            bulletScript.flyDistance = Math.min(bulletScript.flyDistance, bulletScript.skillHitLength);
        }
        bulletScript.damageRange = this.buildProjectileExplosionRange(
            skillSource,
            Number(bulletData.damageRang || 0),
            attributeStats,
        );
        if (bulletScript.skillHitRadius > 0) {
            bulletScript.damageRange = bulletScript.skillHitRadius;
        }
        bulletScript.initBullet(this._projectileDirection, skillSource.campId);
    }

    /** 构建空目标时的占位施法结果 */
    private buildProjectileNoTargetCastResult(skillSource: BattleSkillSourceRuntime) {
        const nextCastResult = this._options.resolveSkillCastResult(skillSource);
        if (nextCastResult !== null) {
            return nextCastResult;
        }
        throw new Error(`[BattleSkillProjectileCaster] 当前投射物技能缺少可用目标且未提供无目标落点: skillId=${skillSource.skillId}`);
    }

    /** 构建效果上下文 */
    private buildEffectContext(skillSource: BattleSkillSourceRuntime): EffectApplyContext {
        return {
            sourceType: 'skill',
            sourceId: skillSource.skillId,
            casterNode: skillSource.casterNode,
        };
    }

    /** 构建投射物数量 */
    private buildProjectileCount(projectileCount: number) {
        const safeProjectileCount = projectileCount | 0;
        if (safeProjectileCount <= 0) {
            return 1;
        }
        return safeProjectileCount;
    }

    /** 构建波次数量 */
    private buildWaveCount(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        waveCount: number,
    ) {
        const safeWaveCount = waveCount | 0;
        if (safeWaveCount <= 0) {
            return 1;
        }
        return attributeStats.buildSkillCountValue(skillSource.skillPreview, safeWaveCount);
    }

    /** 构建波次间隔 */
    private buildWaveInterval(waveInterval: number) {
        if (waveInterval <= 0) {
            return 0;
        }
        return waveInterval;
    }

    /** 获取技能投射物配置 */
    private getSkillBulletData(bulletId: number) {
        const bulletTable = app.dataConfig.getTable<Record<string, SkillProjectileBulletRow>>('bulletData');
        const bulletData = bulletTable[String(bulletId)];
        if (!bulletData) {
            throw new Error(`[BattleSkillProjectileCaster] 技能投射物配置不存在: bulletId=${bulletId}`);
        }

        const bulletKey = String(bulletData.key || '').trim();
        const hitEffectKey = String(bulletData.hitKey || '').trim();
        const prefabPath = String(bulletData.prefab || '').trim();
        const scriptName = String(bulletData.scriptName || '').trim();
        if (!bulletKey) {
            throw new Error(`[BattleSkillProjectileCaster] 技能投射物配置缺少 key: bulletId=${bulletId}`);
        }
        if (!prefabPath) {
            throw new Error(`[BattleSkillProjectileCaster] 技能投射物配置缺少 prefab: bulletId=${bulletId}, key=${bulletKey}`);
        }
        if (!scriptName) {
            throw new Error(`[BattleSkillProjectileCaster] 技能投射物配置缺少 scriptName: bulletId=${bulletId}, key=${bulletKey}`);
        }
        if (!hitEffectKey) {
            throw new Error(`[BattleSkillProjectileCaster] 技能投射物配置缺少 hitKey: bulletId=${bulletId}, key=${bulletKey}`);
        }
        return bulletData;
    }

    /** 确保技能投射物对象池已注册 */
    private async ensureSkillBulletPoolRegistered(bulletData: SkillProjectileBulletRow) {
        const bulletKey = String(bulletData.key).trim();
        if (!this._registeredSkillBulletKeySet.has(bulletKey)) {
            await app.objectPoolManager.registerConfigByPath(
                bulletKey,
                String(bulletData.prefab).trim(),
                5,
                9999,
                String(bulletData.bundle || '').trim(),
                String(bulletData.scriptName).trim(),
            );
            this._registeredSkillBulletKeySet.add(bulletKey);
        }

        const hitEffectKey = this.readHitEffectKey(bulletData);
        if (this._registeredSkillHitEffectKeySet.has(hitEffectKey)) {
            return;
        }

        const hitPrefabPath = String(bulletData.hitPrefab || '').trim();
        if (!hitPrefabPath) {
            this._registeredSkillHitEffectKeySet.add(hitEffectKey);
            return;
        }

        await app.objectPoolManager.registerConfigByPath(
            hitEffectKey,
            hitPrefabPath,
            5,
            9999,
            String(bulletData.bundle || '').trim(),
        );
        this._registeredSkillHitEffectKeySet.add(hitEffectKey);
    }

    /** 获取弹丸脚本 */
    private getBulletScript(bulletNode: Node, bulletData: SkillProjectileBulletRow) {
        const scriptName = String(bulletData.scriptName).trim();
        const bulletScriptCtor = js.getClassByName(scriptName) as new () => Component;
        if (!bulletScriptCtor) {
            throw new Error(`[BattleSkillProjectileCaster] 技能投射物脚本未注册: scriptName=${scriptName}, bulletKey=${bulletData.key}`);
        }

        const bulletScript = bulletNode.getComponent(bulletScriptCtor) as bulletBase & {
            initBullet(direction: Vec3, campId: number): void;
        };
        if (!bulletScript) {
            throw new Error(`[BattleSkillProjectileCaster] 技能投射物节点缺少脚本组件: scriptName=${scriptName}, bulletKey=${bulletData.key}`);
        }
        return bulletScript;
    }

    /** 读取命中特效对象池键 */
    private readHitEffectKey(bulletData: SkillProjectileBulletRow) {
        const hitEffectKey = String(bulletData.hitKey || '').trim();
        if (!hitEffectKey) {
            throw new Error(`[BattleSkillProjectileCaster] 技能投射物配置缺少 hitKey: bulletKey=${bulletData.key}`);
        }
        return hitEffectKey;
    }

    /** 应用投射物技能命中快照 */
    private applyProjectileSkillRangeProfile(
        skillSource: BattleSkillSourceRuntime,
        bulletScript: bulletBase,
        attributeStats: BattleAttributeStats,
    ) {
        const hitKey = readSkillHitKey(skillSource.skillPreview);
        if (hitKey === 'circle') {
            bulletScript.skillHitRadius = attributeStats.buildSkillRangeValue(
                readSkillHitRadius(skillSource.skillPreview, skillSource.skillLevel),
                skillSource.skillPreview,
            );
            return;
        }
        if (hitKey !== 'rect') {
            return;
        }

        bulletScript.skillHitLength = attributeStats.buildSkillRangeValue(
            readSkillHitLength(skillSource.skillPreview, skillSource.skillLevel),
            skillSource.skillPreview,
        );
        bulletScript.skillHitWidth = attributeStats.buildSkillRangeValue(
            readSkillHitWidth(skillSource.skillPreview, skillSource.skillLevel),
            skillSource.skillPreview,
        );
    }

    /** 判断命中形态是否属于方向驱动投射物 */
    private isDirectionDrivenProjectileHit(skillSource: BattleSkillSourceRuntime) {
        return readSkillHitKey(skillSource.skillPreview) === 'rect';
    }

    /** 计算投射物爆炸范围 */
    private buildProjectileExplosionRange(
        skillSource: BattleSkillSourceRuntime,
        baseRange: number,
        attributeStats: BattleAttributeStats,
    ) {
        if (baseRange <= 0) {
            return 0;
        }
        return attributeStats.buildSkillRangeValue(baseRange, skillSource.skillPreview);
    }

    /** 读取投射物发射世界坐标 */
    private readProjectileSpawnWorldPosition(skillSource: BattleSkillSourceRuntime, out: Vec3) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[BattleSkillProjectileCaster] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }

        if (casterRuntime.damagePos !== null) {
            casterRuntime.damagePos.getWorldPosition(out);
            return;
        }
        skillSource.casterNode.getWorldPosition(out);
    }

    /** 获取可参与战斗属性计算的数值脚本 */
    private getAttributeStats(stats: unknown) {
        if (!(stats instanceof BattleAttributeStats)) {
            throw new Error('[BattleSkillProjectileCaster] 施法者数值脚本不支持战斗属性计算');
        }
        return stats as BattleAttributeStats;
    }
}
