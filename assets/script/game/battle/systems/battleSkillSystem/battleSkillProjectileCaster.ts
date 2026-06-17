import { Component, js, Node, Vec3 } from 'cc';
import app from '../../../../app';
import { SkillHitRuntime } from '../../../../cfg/skillRuntimeData';
import { BattleAttributeStats } from '../../../entity/common/battleAttributeStats';
import { bulletBase } from '../../../weapon/base/bulletBase';
import { EffectApplyContext } from '../battleEffectSystem/battleEffectSystem';
import {
    BattleSkillCastResult,
    BattleSkillCastTypeKey,
    BattleSkillProjectileCenterType,
    BattleSkillProjectileDirectionMode,
    BattleSkillProjectileLandingPointMode,
    BattleSkillProjectileNoneSpawnPattern,
    BattleSkillProjectileSpawnMode,
    BattleSkillSpecialProjectileResult,
    BattleSkillSourceRuntime,
} from './battleSkillTypes';
import { SkillCastResolver } from './skillCastResolver';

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
    skillHitId?: number;
    scriptName: string;
}

interface BattleSkillProjectileCasterOptions {
    resolveSkillCastResult: (skillSource: BattleSkillSourceRuntime) => BattleSkillCastResult | null;
    readSkillSearchRange: (skillSource: BattleSkillSourceRuntime) => number;
    buildSpecialProjectileResult: (
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        projectileIndex: number,
        waveIndex: number,
    ) => BattleSkillSpecialProjectileResult | null;
    isPaused: () => boolean;
}

const RADIAN_TO_DEGREE = 180 / Math.PI;
const FULL_CIRCLE_RADIAN = Math.PI * 2;

/** 技能投射物执行器 */
export class BattleSkillProjectileCaster {
    /** 已注册的技能弹对象池键集合 */
    private _registeredSkillBulletKeySet: Set<string> = new Set();
    /** 已注册的技能弹命中特效对象池键集合 */
    private _registeredSkillHitEffectKeySet: Set<string> = new Set();

    /** 技能目标解析器 */
    private _skillCastResolver: SkillCastResolver = new SkillCastResolver();

    /** 技能投射物发射坐标缓存 */
    private _projectileSpawnWorldPosition: Vec3 = new Vec3();

    /** 技能投射物方向缓存 */
    private _projectileDirection: Vec3 = new Vec3();

    /** 技能投射物出生中心缓存 */
    private _projectileSpawnCenterWorldPosition: Vec3 = new Vec3();

    /** 技能投射物落点缓存 */
    private _projectileLandingWorldPosition: Vec3 = new Vec3();

    /** 技能投射物出生随机偏移缓存 */
    private _projectileSpawnOffset: Vec3 = new Vec3();

    /** 外部注入的能力入口 */
    private _options: BattleSkillProjectileCasterOptions;

    constructor(options: BattleSkillProjectileCasterOptions) {
        this._options = options;
    }

    /** 执行一次投射物技能 */
    public async castSkill(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
    ) {
        const castRuntime = skillSource.skillRuntime.castRuntime;
        const bulletId = skillSource.skillRuntime.bulletId | 0;
        if (bulletId <= 0) {
            throw new Error(`[BattleSkillProjectileCaster] 投射物技能缺少 bulletId: skillId=${skillSource.skillRuntime.skillId}`);
        }

        const bulletData = this.getSkillBulletData(bulletId);
        await this.ensureSkillBulletPoolRegistered(bulletData);

        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (!casterRuntime) {
            throw new Error(`[BattleSkillProjectileCaster] 技能施法者未注册到单位系统: skillId=${skillSource.skillRuntime.skillId}, node=${skillSource.casterNode.name}`);
        }

        const attributeStats = this.getAttributeStats(casterRuntime.stats);
        const projectileCount = this.buildProjectileCount(this.readCastRuntimeNumberValue(skillSource, castRuntime.projectileCount, 'cast.projectileCount'));
        const waveCount = this.buildWaveCount(
            skillSource,
            attributeStats,
            this.readCastRuntimeNumberValue(skillSource, castRuntime.waveCount, 'cast.waveCount'),
        );
        const waveInterval = this.buildWaveInterval(this.readCastRuntimeNumberValue(skillSource, castRuntime.waveInterval, 'cast.waveInterval'));
        const duration = this.buildProjectileCastDuration(
            skillSource,
            attributeStats,
            this.readCastRuntimeNumberValue(skillSource, castRuntime.duration, 'cast.duration'),
        );
        if (duration > 0 && skillSource.skillRuntime.targetRuntime.targetKey === 'nearestEnemy') {
            await this.castProjectileSkillWithinDuration(
                skillSource,
                bulletData,
                attributeStats,
                projectileCount,
                waveCount,
                waveInterval,
                duration,
            );
            return;
        }

        let currentCastResult = castResult;
        for (let waveIndex = 0; waveIndex < waveCount; waveIndex++) {
            currentCastResult = this.refreshProjectileCastResultIfNeeded(skillSource, currentCastResult, waveIndex, waveCount);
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
            await this.waitSeconds(waveInterval);
        }
    }

    /** 在持续时间窗口内执行投射物技能 */
    private async castProjectileSkillWithinDuration(
        skillSource: BattleSkillSourceRuntime,
        bulletData: SkillProjectileBulletRow,
        attributeStats: BattleAttributeStats,
        projectileCount: number,
        waveCount: number,
        waveInterval: number,
        duration: number,
    ) {
        let firedWaveCount = 0;
        let elapsedDuration = 0;
        let currentCastResult = this.buildProjectileNoTargetCastResult(skillSource);
        while (elapsedDuration <= duration && firedWaveCount < waveCount) {
            currentCastResult = this.refreshProjectileDurationCastResult(skillSource, currentCastResult);
            if (this.isProjectileCastTargetAvailable(skillSource, currentCastResult)) {
                for (let projectileIndex = 0; projectileIndex < projectileCount; projectileIndex++) {
                    await this.spawnSingleProjectileSkill(
                        skillSource,
                        currentCastResult,
                        bulletData,
                        attributeStats,
                        projectileIndex,
                        firedWaveCount,
                    );
                }
                firedWaveCount += 1;
            }

            if (firedWaveCount >= waveCount) {
                break;
            }
            if (waveInterval <= 0) {
                break;
            }
            if (elapsedDuration + waveInterval > duration) {
                break;
            }

            await this.waitSeconds(waveInterval);
            elapsedDuration += waveInterval;
        }
    }

    /** 在持续时间窗口内刷新投射物施法结果，无目标时不回退到自身轰炸 */
    private refreshProjectileDurationCastResult(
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
        if (skillSource.skillRuntime.castRuntime.noneSpawnPattern === BattleSkillProjectileNoneSpawnPattern.ORBIT_SELF) {
            return this.buildNoTargetSelfFallbackCastResult(skillSource);
        }
        return this.buildProjectileNoTargetCastResult(skillSource);
    }

    /** 当原中心目标失效后，刷新后续投射物使用的施法结果 */
    private refreshProjectileCastResultIfNeeded(
        skillSource: BattleSkillSourceRuntime,
        currentCastResult: BattleSkillCastResult,
        waveIndex: number,
        waveCount: number,
    ) {
        let nextCastResult = this.resolveProjectileCastResultInRange(skillSource);
        if (this.isProjectileCastTargetAvailable(skillSource, currentCastResult)) {
            if (currentCastResult.targetNode !== null || nextCastResult === null) {
                return currentCastResult;
            }
        }

        if (nextCastResult === null) {
            nextCastResult = this.buildProjectileFallbackCastResult(skillSource, waveIndex, waveCount);
        }
        if (nextCastResult === null) {
            return this.buildProjectileNoTargetCastResult(skillSource);
        }
        return nextCastResult;
    }

    /** 解析当前投射物技能可用的范围内目标 */
    private resolveProjectileCastResultInRange(skillSource: BattleSkillSourceRuntime) {
        return this._options.resolveSkillCastResult(skillSource);
    }

    /** 判断当前投射物中心目标是否仍然可用 */
    private isProjectileCastTargetAvailable(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
    ) {
        if (skillSource.skillRuntime.targetRuntime.targetKey !== 'nearestEnemy') {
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
        const bulletNode = await app.objectPoolManager.spawnAndInit(
            bulletData.key,
            null,
            app.combatData.worldRoot.bulletRoot,
        );
        const bulletScript = this.getBulletScript(bulletNode, bulletData);
        const castRuntime = skillSource.skillRuntime.castRuntime;
        const spawnRadius = this.readCastRuntimeNumberValue(skillSource, castRuntime.spawnRadius, 'cast.spawnRadius');
        const specialProjectileResult = this._options.buildSpecialProjectileResult(
            skillSource,
            castResult,
            projectileIndex,
            waveIndex,
        );
        let hasLandingPoint = false;
        if (specialProjectileResult !== null) {
            this._projectileSpawnWorldPosition.set(specialProjectileResult.spawnWorldPosition);
            this._projectileLandingWorldPosition.set(specialProjectileResult.landingWorldPosition);
            this._projectileDirection.set(specialProjectileResult.direction);
            hasLandingPoint = specialProjectileResult.hasLandingPoint;
        } else {
            this.buildProjectileSpawnWorldPosition(skillSource, castResult, castRuntime.spawnCenterType, this._projectileSpawnCenterWorldPosition);
            this.applyProjectileSpawnMode(castRuntime.spawnMode, spawnRadius, this._projectileSpawnCenterWorldPosition, projectileIndex, this._projectileSpawnWorldPosition);

            hasLandingPoint = this.tryBuildProjectileLandingWorldPosition(
                skillSource,
                castResult,
                spawnRadius,
                castRuntime.landingPointMode,
                this._projectileLandingWorldPosition,
            );
            this.buildProjectileDirection(
                skillSource,
                castResult,
                castRuntime.directionMode,
                hasLandingPoint,
                this._projectileSpawnWorldPosition,
                this._projectileLandingWorldPosition,
                this._projectileDirection,
            );
        }

        bulletNode.setWorldPosition(this._projectileSpawnWorldPosition);
        bulletNode.angle = Math.atan2(this._projectileDirection.y, this._projectileDirection.x) * RADIAN_TO_DEGREE;
        bulletScript.poolKey = bulletData.key;
        bulletScript.hitEffectKey = this.readHitEffectKey(bulletData);
        if (hasLandingPoint) {
            bulletScript.setTargetData(castResult.targetNode, this._projectileLandingWorldPosition);
        } else {
            bulletScript.setTargetData(castResult.targetNode, castResult.targetWorldPosition);
        }
        bulletScript.attack = 0;
        bulletScript.critRate = attributeStats.buildSkillCritRate(skillSource.skillRuntime);
        bulletScript.critDamage = attributeStats.buildSkillCritDamage();
        const effectContext: EffectApplyContext = {
            sourceType: 'skill',
            sourceId: skillSource.skillRuntime.skillId,
            casterNode: skillSource.casterNode,
        };
        bulletScript.skillEffectList = app.skillRuntimeData.buildSkillEffectList(skillSource.skillRuntime, skillSource.skillLevel);
        bulletScript.skillEffectContext = effectContext;
        bulletScript.casterNode = skillSource.casterNode;
        bulletScript.flySpeed = Number(bulletData.flySpeed);
        bulletScript.flyDistance = Number(bulletData.flyDistance);
        bulletScript.hitRadius = Number(bulletData.hitRadius || 0);
        bulletScript.skillHitId = Number(bulletData.skillHitId || skillSource.skillRuntime.hitId || 0);
        bulletScript.skillHitLength = 0;
        bulletScript.skillHitWidth = 0;
        bulletScript.skillHitRadius = 0;
        this.applyProjectileSkillRangeProfile(skillSource, bulletScript, attributeStats);
        if (hasLandingPoint && this.shouldClampFlyDistanceByLandingPoint(bulletScript)) {
            const landingDistance = Vec3.distance(this._projectileSpawnWorldPosition, this._projectileLandingWorldPosition);
            bulletScript.flyDistance = Math.min(bulletScript.flyDistance, landingDistance);
        }
        this.alignProjectileFlyDistanceWithSkillHit(bulletScript);
        bulletScript.damageRange = this.buildProjectileExplosionRange(
            skillSource,
            Number(bulletData.damageRang || 0),
            attributeStats,
        );
        bulletScript.initBullet(this._projectileDirection, skillSource.campId);
    }

    /** 生成投射物出生点 */
    private buildProjectileSpawnWorldPosition(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        spawnCenterType: string,
        out: Vec3,
    ) {
        const centerType = spawnCenterType || BattleSkillProjectileCenterType.SELF;
        if (centerType === BattleSkillProjectileCenterType.SELF) {
            this.readProjectileSpawnWorldPosition(skillSource, out);
            return;
        }
        if (centerType === BattleSkillProjectileCenterType.TARGET) {
            out.set(castResult.centerWorldPosition);
            return;
        }

        throw new Error(`[BattleSkillProjectileCaster] 未支持的投射物出生中心类型: skillId=${skillSource.skillRuntime.skillId}, spawnCenterType=${centerType}`);
    }

    /** 应用投射物出生模式 */
    private applyProjectileSpawnMode(
        spawnMode: string,
        spawnRadius: number,
        spawnCenterWorldPosition: Vec3,
        projectileIndex: number,
        out: Vec3,
    ) {
        const safeSpawnMode = spawnMode || BattleSkillProjectileSpawnMode.SINGLE;
        out.set(spawnCenterWorldPosition);
        if (safeSpawnMode === BattleSkillProjectileSpawnMode.SINGLE) {
            return;
        }
        if (safeSpawnMode === BattleSkillProjectileSpawnMode.RANDOM_IN_CIRCLE) {
            const safeSpawnRadius = Math.max(0, spawnRadius);
            const randomAngle = Math.random() * FULL_CIRCLE_RADIAN + projectileIndex * 0.17;
            const randomRadius = Math.sqrt(Math.random()) * safeSpawnRadius;
            this._projectileSpawnOffset.set(
                Math.cos(randomAngle) * randomRadius,
                Math.sin(randomAngle) * randomRadius,
                0,
            );
            out.add(this._projectileSpawnOffset);
            return;
        }

        throw new Error(`[BattleSkillProjectileCaster] 未支持的投射物出生模式: spawnMode=${safeSpawnMode}`);
    }

    /** 尝试构建投射物落点 */
    private tryBuildProjectileLandingWorldPosition(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        spawnRadius: number,
        landingPointMode: string,
        out: Vec3,
    ) {
        if (skillSource.skillRuntime.castRuntime.noneSpawnPattern === BattleSkillProjectileNoneSpawnPattern.ORBIT_SELF
            && castResult.targetNode === null) {
            this.sampleRandomPointInRingAroundSelf(skillSource, castResult.centerWorldPosition, out);
            return true;
        }

        const safeLandingPointMode = landingPointMode || BattleSkillProjectileLandingPointMode.NONE;
        if (safeLandingPointMode === BattleSkillProjectileLandingPointMode.NONE) {
            return false;
        }
        if (safeLandingPointMode === BattleSkillProjectileLandingPointMode.RANDOM_IN_CIRCLE) {
            this.sampleRandomPointInCircle(castResult.centerWorldPosition, spawnRadius, out);
            return true;
        }
        if (safeLandingPointMode === BattleSkillProjectileLandingPointMode.TARGET_POSITION) {
            out.set(castResult.targetWorldPosition);
            return true;
        }

        throw new Error(`[BattleSkillProjectileCaster] 未支持的投射物落点模式: landingPointMode=${safeLandingPointMode}`);
    }

    /** 围绕指定中心点随机采样圆形落点 */
    private sampleRandomPointInCircle(centerWorldPosition: Vec3, radius: number, out: Vec3) {
        const safeRadius = Number(radius);
        if (!Number.isFinite(safeRadius) || safeRadius < 0) {
            throw new Error(`[BattleSkillProjectileCaster] 随机落点半径非法: radius=${radius}`);
        }

        const randomAngle = Math.random() * FULL_CIRCLE_RADIAN;
        const randomRadius = Math.sqrt(Math.random()) * safeRadius;
        out.set(centerWorldPosition);
        out.x += Math.cos(randomAngle) * randomRadius;
        out.y += Math.sin(randomAngle) * randomRadius;
    }

    /** 无目标时围绕自身圆环随机采样落点 */
    private sampleRandomPointInRingAroundSelf(
        skillSource: BattleSkillSourceRuntime,
        centerWorldPosition: Vec3,
        out: Vec3,
    ) {
        const castRuntime = skillSource.skillRuntime.castRuntime;
        const maxRadius = Math.max(0, this.readCastRuntimeNumberValue(skillSource, castRuntime.spawnRadius, 'cast.spawnRadius'));
        const minRadius = Math.min(75, maxRadius);
        if (maxRadius <= 0) {
            throw new Error(`[BattleSkillProjectileCaster] 自保轰炸半径必须大于0: skillId=${skillSource.skillRuntime.skillId}, radius=${maxRadius}`);
        }

        const randomAngle = Math.random() * FULL_CIRCLE_RADIAN;
        const minRadiusSqr = minRadius * minRadius;
        const maxRadiusSqr = maxRadius * maxRadius;
        const randomRadius = Math.sqrt(Math.random() * (maxRadiusSqr - minRadiusSqr) + minRadiusSqr);
        out.set(centerWorldPosition);
        out.x += Math.cos(randomAngle) * randomRadius;
        out.y += Math.sin(randomAngle) * randomRadius;
    }

    /** 构建投射物飞行方向 */
    private buildProjectileDirection(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        directionMode: string,
        hasLandingPoint: boolean,
        spawnWorldPosition: Vec3,
        landingWorldPosition: Vec3,
        out: Vec3,
    ) {
        const safeDirectionMode = directionMode || BattleSkillProjectileDirectionMode.CAST_DIRECTION;
        if (safeDirectionMode === BattleSkillProjectileDirectionMode.CAST_DIRECTION) {
            out.set(castResult.castDirection);
            if (out.lengthSqr() <= 0) {
                throw new Error(`[BattleSkillProjectileCaster] 投射物技能方向为空: skillId=${skillSource.skillRuntime.skillId}`);
            }
            out.normalize();
            return;
        }
        if (safeDirectionMode === BattleSkillProjectileDirectionMode.RANDOM) {
            const randomAngle = Math.random() * FULL_CIRCLE_RADIAN;
            out.set(Math.cos(randomAngle), Math.sin(randomAngle), 0);
            return;
        }
        if (safeDirectionMode === BattleSkillProjectileDirectionMode.TO_CENTER) {
            if (castResult.targetNode === null) {
                if (!hasLandingPoint) {
                    throw new Error(`[BattleSkillProjectileCaster] toCenter 无目标时需要明确落点: skillId=${skillSource.skillRuntime.skillId}`);
                }
                Vec3.subtract(out, landingWorldPosition, spawnWorldPosition);
            } else {
                Vec3.subtract(out, castResult.centerWorldPosition, spawnWorldPosition);
            }
            if (out.lengthSqr() <= 0) {
                throw new Error(`[BattleSkillProjectileCaster] 投射物中心点与出生点重合: skillId=${skillSource.skillRuntime.skillId}`);
            }
            out.normalize();
            return;
        }
        if (safeDirectionMode === BattleSkillProjectileDirectionMode.TO_LANDING_POINT) {
            if (!hasLandingPoint) {
                throw new Error(`[BattleSkillProjectileCaster] toLandingPoint 方向模式需要明确落点: skillId=${skillSource.skillRuntime.skillId}`);
            }
            Vec3.subtract(out, landingWorldPosition, spawnWorldPosition);
            if (out.lengthSqr() <= 0) {
                throw new Error(`[BattleSkillProjectileCaster] 投射物落点与出生点重合: skillId=${skillSource.skillRuntime.skillId}`);
            }
            out.normalize();
            return;
        }

        throw new Error(`[BattleSkillProjectileCaster] 未支持的投射物方向模式: skillId=${skillSource.skillRuntime.skillId}, directionMode=${safeDirectionMode}`);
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
        return attributeStats.buildSkillCountValue(skillSource.skillRuntime, safeWaveCount);
    }

    /** 构建波次间隔 */
    private buildWaveInterval(waveInterval: number) {
        if (waveInterval <= 0) {
            return 0;
        }
        return waveInterval;
    }

    /** 构建投射物回退施法结果 */
    private buildProjectileFallbackCastResult(
        skillSource: BattleSkillSourceRuntime,
        waveIndex: number,
        waveCount: number,
    ) {
        const castRuntime = skillSource.skillRuntime.castRuntime;
        if (castRuntime.castTypeKey !== BattleSkillCastTypeKey.PROJECTILE) {
            return null;
        }
        const fallbackCenterType = castRuntime.fallbackCenterType || BattleSkillProjectileCenterType.SELF;
        if (fallbackCenterType === BattleSkillProjectileCenterType.SELF) {
            if (castRuntime.noneSpawnPattern === BattleSkillProjectileNoneSpawnPattern.ORBIT_SELF) {
                return this.buildNoTargetSelfFallbackCastResult(skillSource);
            }
            return this._skillCastResolver.buildSelfCastResult(skillSource);
        }
        return null;
    }

    /** 构建无目标时的占位施法结果 */
    private buildProjectileNoTargetCastResult(skillSource: BattleSkillSourceRuntime) {
        const selfCastResult = this._skillCastResolver.buildSelfCastResult(skillSource);
        return {
            centerNode: selfCastResult.centerNode,
            centerWorldPosition: selfCastResult.centerWorldPosition.clone(),
            targetNode: null,
            targetWorldPosition: selfCastResult.targetWorldPosition.clone(),
            castDirection: selfCastResult.castDirection.clone(),
        };
    }

    /** 构建无目标时以自身为中心的自保施法结果 */
    private buildNoTargetSelfFallbackCastResult(skillSource: BattleSkillSourceRuntime) {
        return this.buildProjectileNoTargetCastResult(skillSource);
    }

    /** 计算投射物持续释放时长 */
    private buildProjectileCastDuration(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        duration: number,
    ) {
        if (duration <= 0) {
            return 0;
        }
        return attributeStats.buildSkillDurationValue(skillSource.skillRuntime, duration);
    }

    /** 等待指定秒数 */
    private waitSeconds(seconds: number) {
        return new Promise<void>((resolve) => {
            if (seconds <= 0) {
                resolve();
                return;
            }

            let elapsedSeconds = 0;
            let lastTimestamp = Date.now();
            const timer = setInterval(() => {
                const nowTimestamp = Date.now();
                const deltaSeconds = (nowTimestamp - lastTimestamp) / 1000;
                lastTimestamp = nowTimestamp;
                if (this._options.isPaused() || !app.commonModel.gameStatus) {
                    return;
                }

                elapsedSeconds += deltaSeconds;
                if (elapsedSeconds < seconds) {
                    return;
                }

                clearInterval(timer);
                resolve();
            }, 16);
        });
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
        if (this._registeredSkillBulletKeySet.has(bulletKey)) {
            return;
        }

        await app.objectPoolManager.registerConfigByPath(
            bulletKey,
            String(bulletData.prefab).trim(),
            5,
            9999,
            String(bulletData.bundle || '').trim(),
            String(bulletData.scriptName).trim(),
        );
        this._registeredSkillBulletKeySet.add(bulletKey);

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

    /** 读取技能投射物命中特效对象池键 */
    private readHitEffectKey(bulletData: SkillProjectileBulletRow) {
        const hitEffectKey = String(bulletData.hitKey || '').trim();
        if (!hitEffectKey) {
            throw new Error(`[BattleSkillProjectileCaster] 技能投射物配置缺少 hitKey: bulletKey=${bulletData.key}`);
        }
        return hitEffectKey;
    }

    /** 让技能投射物最大飞行距离与技能命中配置保持一致 */
    private alignProjectileFlyDistanceWithSkillHit(bulletScript: bulletBase) {
        const hitRuntime = this.tryReadSkillHitRuntimeByBullet(bulletScript);
        if (hitRuntime === null) {
            return;
        }
        if (hitRuntime.hitKey !== 'rect') {
            return;
        }
        const hitLength = bulletScript.skillHitLength;
        if (hitLength <= 0) {
            throw new Error(`[BattleSkillProjectileCaster] rect 技能命中长度非法: hitId=${hitRuntime.hitId}, length=${hitLength}`);
        }

        bulletScript.flyDistance = Math.min(bulletScript.flyDistance, hitLength);
    }

    /** 判断当前技能弹是否应该被落点距离截断飞行长度 */
    private shouldClampFlyDistanceByLandingPoint(bulletScript: bulletBase) {
        const hitRuntime = this.tryReadSkillHitRuntimeByBullet(bulletScript);
        if (hitRuntime === null) {
            return true;
        }
        return !this.isDirectionDrivenProjectileHit(hitRuntime);
    }

    /** 应用投射物技能范围快照 */
    private applyProjectileSkillRangeProfile(
        skillSource: BattleSkillSourceRuntime,
        bulletScript: bulletBase,
        attributeStats: BattleAttributeStats,
    ) {
        const hitRuntime = this.tryReadSkillHitRuntimeByBullet(bulletScript);
        if (hitRuntime === null) {
            return;
        }
        if (hitRuntime.hitKey === 'circle') {
            bulletScript.skillHitRadius = attributeStats.buildSkillRangeValue(
                app.skillRuntimeData.resolveSkillLevelNumberValue(hitRuntime.radius, skillSource.skillLevel, 'hit.radius'),
                skillSource.skillRuntime,
            );
            return;
        }
        if (hitRuntime.hitKey !== 'rect') {
            return;
        }

        bulletScript.skillHitLength = attributeStats.buildSkillRangeValue(
            app.skillRuntimeData.resolveSkillLevelNumberValue(hitRuntime.length, skillSource.skillLevel, 'hit.length'),
            skillSource.skillRuntime,
        );
        bulletScript.skillHitWidth = attributeStats.buildSkillRangeValue(
            app.skillRuntimeData.resolveSkillLevelNumberValue(hitRuntime.width, skillSource.skillLevel, 'hit.width'),
            skillSource.skillRuntime,
        );
    }

    /** 读取当前技能弹对应的命中运行时，未绑定技能命中时返回 null */
    private tryReadSkillHitRuntimeByBullet(bulletScript: bulletBase) {
        const safeSkillHitId = bulletScript.skillHitId | 0;
        if (safeSkillHitId <= 0) {
            return null;
        }
        return app.skillRuntimeData.getSkillHitRuntime(safeSkillHitId);
    }

    /** 判断该命中形态是否属于“方向驱动”的直线投射物 */
    private isDirectionDrivenProjectileHit(hitRuntime: SkillHitRuntime) {
        return hitRuntime.hitKey === 'rect';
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
        return attributeStats.buildSkillRangeValue(baseRange, skillSource.skillRuntime);
    }

    /** 读取投射物发射世界坐标 */
    private readProjectileSpawnWorldPosition(skillSource: BattleSkillSourceRuntime, out: Vec3) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (!casterRuntime) {
            throw new Error(`[BattleSkillProjectileCaster] 技能施法者未注册到单位系统: skillId=${skillSource.skillRuntime.skillId}, node=${skillSource.casterNode.name}`);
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

    /** 读取技能施法阶段当前等级数值 */
    private readCastRuntimeNumberValue(skillSource: BattleSkillSourceRuntime, levelValue: number | number[], fieldName: string) {
        return app.skillRuntimeData.resolveSkillLevelNumberValue(levelValue, skillSource.skillLevel, fieldName);
    }
}
