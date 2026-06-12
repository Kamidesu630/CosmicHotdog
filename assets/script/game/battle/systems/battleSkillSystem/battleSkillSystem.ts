import { _decorator, Component, js, Node, Vec3 } from 'cc';
import app from '../../../../app';
import { AppEventType } from '../../../../appEventType';
import { SkillRuntime } from '../../../../cfg/skillRuntimeData';
import { SpecialSkillRuntime } from '../../../../cfg/specialSkillRuntimeData';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import { EffectApplyContext } from '../battleEffectSystem/battleEffectSystem';
import { bulletBase } from '../../../weapon/base/bulletBase';
import { BattleAttributeStats } from '../../../entity/common/battleAttributeStats';
import '../../../weapon/bullet/primaryBullet';
import '../../../weapon/bullet/piercingBullet';
import '../../../weapon/bullet/missileBullet';
import { ChainLightning } from './skill/chainLightning';
import {
    BattleSkillCastMode,
    BattleSkillCastResult,
    BattleSkillCastTypeKey,
    BattleSkillProjectileCenterType,
    BattleSkillProjectileDirectionMode,
    BattleSkillProjectileLandingPointMode,
    BattleSkillProjectileNoneSpawnPattern,
    BattleSkillProjectileSpawnMode,
    BattleSkillSourceConfig,
    BattleSkillSourceRuntime,
} from './battleSkillTypes';
import { SkillTriggerResolver } from './skillTriggerResolver';
import { SkillCastResolver } from './skillCastResolver';
import { SkillHitResolver } from './skillHitResolver';

const { ccclass } = _decorator;
const RADIAN_TO_DEGREE = 180 / Math.PI;
const FULL_CIRCLE_RADIAN = Math.PI * 2;

interface BulletRow {
    key: string;
    prefab: string;
    bundle: string;
    flySpeed: number;
    flyDistance: number;
    damageRang?: number;
    hitRadius?: number;
    skillHitId?: number;
    scriptName: string;
}

/** 特殊技能执行器接口 */
interface SpecialSkillExecutor {
    /** 执行一次特殊技能 */
    cast(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult, specialSkillRuntime: SpecialSkillRuntime): Promise<void>;
}

@ccclass('BattleSkillSystem')
export class BattleSkillSystem extends BaseWindow {
    /** 技能来源索引 */
    private _skillSourceMap: Map<string, BattleSkillSourceRuntime> = new Map();

    /** 已注册的技能弹对象池键集合 */
    private _registeredSkillBulletKeySet: Set<string> = new Set<string>();

    /** 技能触发解析器 */
    private _skillTriggerResolver: SkillTriggerResolver = new SkillTriggerResolver();

    /** 技能目标解析器 */
    private _skillCastResolver: SkillCastResolver = new SkillCastResolver();

    /** 技能命中解析器 */
    private _skillHitResolver: SkillHitResolver = new SkillHitResolver();

    /** 特殊技能执行器索引 */
    private _specialSkillExecutorMap: Map<string, SpecialSkillExecutor> = new Map();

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

    /** 当前是否处于暂停状态 */
    private _isPaused: boolean = false;

    /** 是否已经注册暂停事件 */
    private _isPauseListenerRegistered: boolean = false;

    constructor() {
        super();
        this._specialSkillExecutorMap.set('ChainLightning', new ChainLightning());
    }

    public initUI(data?: unknown): void {
        super.initUI(data);
        this._registerPauseListener();
    }

    /** 按技能编号注册一个技能来源 */
    public registerSkillById(casterNode: Node, campId: number, skillId: number) {
        const skillRuntime = app.skillRuntimeData.getSkillRuntime(skillId);
        this.registerSkillSource({
            casterNode: casterNode,
            campId: campId,
            skillRuntime: skillRuntime,
        });
    }

    /** 按技能编号注销一个技能来源 */
    public unregisterSkillById(casterNode: Node, skillId: number) {
        const sourceKey = this.buildSourceKey(casterNode, skillId);
        this._skillSourceMap.delete(sourceKey);
    }

    /** 通知指定施法者完成一次击杀 */
    public notifyEnemyKilled(casterNode: Node, addCount: number = 1) {
        const runtimeIterator = this._skillSourceMap.values();
        for (const skillSource of runtimeIterator) {
            if (skillSource.casterNode !== casterNode) {
                continue;
            }
            this._skillTriggerResolver.notifyEnemyKilled(skillSource, addCount);
        }
    }

    /** 判断手动技能当前是否可释放 */
    public canManualCast(casterNode: Node, skillId: number) {
        const skillSource = this.getRegisteredSkillSource(casterNode, skillId);
        if (skillSource.skillRuntime.castMode !== BattleSkillCastMode.MANUAL) {
            return false;
        }
        return skillSource.triggerState.readyCastCount > 0;
    }

    /** 释放一次手动技能 */
    public castManualSkill(casterNode: Node, skillId: number, aimDirection: Vec3) {
        const skillSource = this.getRegisteredSkillSource(casterNode, skillId);
        if (skillSource.skillRuntime.castMode !== BattleSkillCastMode.MANUAL) {
            throw new Error(`[BattleSkillSystem] 当前技能不是手动施法模式: skillId=${skillId}, castMode=${skillSource.skillRuntime.castMode}`);
        }
        if (skillSource.triggerState.readyCastCount <= 0) {
            throw new Error(`[BattleSkillSystem] 手动技能尚未准备完成: skillId=${skillId}`);
        }
        if (aimDirection.lengthSqr() <= 0) {
            throw new Error(`[BattleSkillSystem] 手动技能缺少有效的瞄准方向: skillId=${skillId}`);
        }
        if (skillSource.manualAimDirection === null) {
            skillSource.manualAimDirection = new Vec3();
        }
        skillSource.manualAimDirection.set(aimDirection);
        void this.castReadySkill(skillSource);
    }

    /** 获取手动技能当前冷却遮罩进度，0 表示冷却完成 */
    public getManualSkillCooldownProgress(casterNode: Node, skillId: number) {
        const skillSource = this.getRegisteredSkillSource(casterNode, skillId);
        if (skillSource.skillRuntime.castMode !== BattleSkillCastMode.MANUAL) {
            throw new Error(`[BattleSkillSystem] 当前技能不是手动施法模式: skillId=${skillId}, castMode=${skillSource.skillRuntime.castMode}`);
        }
        this.syncActiveSkillCooldown(skillSource);
        return this._skillTriggerResolver.getManualCooldownProgress(skillSource);
    }

    /** 按技能编号执行技能效果入口 */
    public async applySkillById(skillId: number, casterNode: Node, campId: number) {
        await app.skillRuntimeData.ensureInitialized();
        const skillRuntime = app.skillRuntimeData.getSkillRuntime(skillId);
        this.applySkillRuntime(skillRuntime, casterNode, campId);
    }

    /** 按技能运行时数据执行技能效果入口 */
    public applySkillRuntime(
        skillRuntime: SkillRuntime,
        casterNode: Node,
        campId: number,
    ) {
        this.ensureSupportedCastMode(skillRuntime);
        const sourceKey = this.buildSourceKey(casterNode, skillRuntime.skillId);
        const tempSkillSource: BattleSkillSourceRuntime = {
            sourceKey: sourceKey,
            casterNode: casterNode,
            campId: campId,
            skillRuntime: skillRuntime,
            manualAimDirection: null,
            triggerState: {
                elapsedTime: 0,
                killEnemyCount: 0,
                readyCastCount: 1,
                activeCooldownDuration: 0,
                isCasting: false,
            },
        };
        void this.castReadySkill(tempSkillSource);
    }

    protected update(deltaTime: number) {
        if (this._isPaused || !app.commonModel.gameStatus) {
            return;
        }

        const runtimeIterator = this._skillSourceMap.values();
        for (const skillSource of runtimeIterator) {
            this.syncActiveSkillCooldown(skillSource);
            this._skillTriggerResolver.updateTriggerState(skillSource, deltaTime);
            if (skillSource.skillRuntime.castMode !== BattleSkillCastMode.AUTO) {
                continue;
            }
            if (skillSource.triggerState.isCasting) {
                continue;
            }
            if (skillSource.triggerState.readyCastCount > 0) {
                void this.castReadySkill(skillSource);
            }
        }
    }

    /** 注册一个技能来源 */
    private registerSkillSource(config: BattleSkillSourceConfig) {
        this.ensureSupportedCastMode(config.skillRuntime);
        const sourceKey = this.buildSourceKey(config.casterNode, config.skillRuntime.skillId);
        const skillSource: BattleSkillSourceRuntime = {
            sourceKey: sourceKey,
            casterNode: config.casterNode,
            campId: config.campId,
            skillRuntime: config.skillRuntime,
            manualAimDirection: null,
            triggerState: {
                elapsedTime: 0,
                killEnemyCount: 0,
                readyCastCount: 0,
                activeCooldownDuration: 0,
                isCasting: false,
            },
        };
        this._skillSourceMap.set(sourceKey, skillSource);

        if (config.skillRuntime.castMode === BattleSkillCastMode.PASSIVE) {
            skillSource.triggerState.readyCastCount = 1;
            void this.castReadySkill(skillSource);
        }
    }

    /** 注册暂停恢复事件 */
    private _registerPauseListener() {
        this._isPaused = !app.commonModel.gameStatus;
        if (this._isPauseListenerRegistered) {
            return;
        }

        app.notification.on(AppEventType.GAME_PAUSE, this._onGamePause, this);
        app.notification.on(AppEventType.GAME_START, this._onGameStart, this);
        this._isPauseListenerRegistered = true;
    }

    /** 游戏暂停 */
    private _onGamePause() {
        this._isPaused = true;
    }

    /** 游戏恢复 */
    private _onGameStart() {
        this._isPaused = false;
    }

    protected onDestroy(): void {
        if (this._isPauseListenerRegistered) {
            app.notification.off(AppEventType.GAME_PAUSE, this._onGamePause, this);
            app.notification.off(AppEventType.GAME_START, this._onGameStart, this);
            this._isPauseListenerRegistered = false;
        }
        super.onDestroy();
    }

    /** 执行一次已就绪技能 */
    private async castReadySkill(skillSource: BattleSkillSourceRuntime) {
        if (skillSource.triggerState.isCasting) {
            return;
        }

        let castResult = this._skillCastResolver.resolveCastResult(skillSource);
        if (castResult === null) {
            castResult = this.buildProjectileFallbackCastResult(skillSource, 0, 1);
        }
        if (castResult === null) {
            return;
        }

        skillSource.triggerState.isCasting = true;
        const castTypeKey = skillSource.skillRuntime.castRuntime.castTypeKey as BattleSkillCastTypeKey;
        try {
            if (skillSource.skillRuntime.specialSkillId > 0) {
                await this.castSpecialSkill(skillSource, castResult);
                this.consumeSkillReadyCast(skillSource);
                return;
            }

            if (castTypeKey === BattleSkillCastTypeKey.INSTANT) {
                this.applyInstantSkill(skillSource, castResult);
                this.consumeSkillReadyCast(skillSource);
                return;
            }

            if (castTypeKey === BattleSkillCastTypeKey.PROJECTILE) {
                await this.castProjectileSkill(skillSource, castResult);
                this.consumeSkillReadyCast(skillSource);
                return;
            }
        } finally {
            skillSource.manualAimDirection = null;
            skillSource.triggerState.isCasting = false;
        }

        throw new Error(`[BattleSkillSystem] 当前未实现该技能执行类型: skillId=${skillSource.skillRuntime.skillId}, castTypeKey=${castTypeKey}`);
    }

    /** 执行特殊技能 */
    private async castSpecialSkill(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        const specialSkillId = skillSource.skillRuntime.specialSkillId | 0;
        if (specialSkillId <= 0) {
            throw new Error(`[BattleSkillSystem] 特殊技能编号非法: skillId=${skillSource.skillRuntime.skillId}, specialSkillId=${specialSkillId}`);
        }

        const specialSkillRuntime = app.specialSkillRuntimeData.getSpecialSkillRuntime(specialSkillId);
        const scriptName = specialSkillRuntime.scriptName;
        const specialSkillExecutor = this._specialSkillExecutorMap.get(scriptName);
        if (!specialSkillExecutor) {
            throw new Error(`[BattleSkillSystem] 特殊技能执行器未注册: skillId=${skillSource.skillRuntime.skillId}, scriptName=${scriptName}`);
        }

        await specialSkillExecutor.cast(skillSource, castResult, specialSkillRuntime);
    }

    /** 执行瞬发技能 */
    private applyInstantSkill(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        const targetNodeList = this._skillHitResolver.resolveHitTargetList(skillSource, castResult);
        for (let i = 0; i < targetNodeList.length; i++) {
            const targetNode = targetNodeList[i];
            const context: EffectApplyContext = {
                sourceType: 'skill',
                sourceId: skillSource.skillRuntime.skillId,
                casterNode: skillSource.casterNode,
            };
            app.combatData.battleEffectSystem.applyEffectList(skillSource.skillRuntime.effectList, context, targetNode);
        }
    }

    /** 执行投射物技能 */
    private async castProjectileSkill(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        const castRuntime = skillSource.skillRuntime.castRuntime;
        const bulletId = skillSource.skillRuntime.bulletId | 0;
        if (bulletId <= 0) {
            throw new Error(`[BattleSkillSystem] 投射物技能缺少 bulletId: skillId=${skillSource.skillRuntime.skillId}`);
        }

        const bulletData = this.getSkillBulletData(bulletId);
        await this.ensureSkillBulletPoolRegistered(bulletData);

        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (!casterRuntime) {
            throw new Error(`[BattleSkillSystem] 技能施法者未注册到单位系统: skillId=${skillSource.skillRuntime.skillId}, node=${skillSource.casterNode.name}`);
        }

        const attributeStats = this.getAttributeStats(casterRuntime.stats);
        const projectileCount = this.buildProjectileCount(castRuntime.projectileCount);
        const waveCount = this.buildWaveCount(castRuntime.waveCount);
        const waveInterval = this.buildWaveInterval(castRuntime.waveInterval);
        const duration = this.buildProjectileCastDuration(castRuntime.duration);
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
        bulletData: BulletRow,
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
        const targetKey = skillSource.skillRuntime.targetRuntime.targetKey;
        if (targetKey !== 'nearestEnemy') {
            return this._skillCastResolver.resolveCastResult(skillSource);
        }

        const hitRuntime = skillSource.skillRuntime.hitRuntime;
        if (hitRuntime.hitKey !== 'circle') {
            return this._skillCastResolver.resolveCastResult(skillSource);
        }

        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (!casterRuntime) {
            throw new Error(`[BattleSkillSystem] 技能施法者未注册到单位系统: skillId=${skillSource.skillRuntime.skillId}, node=${skillSource.casterNode.name}`);
        }
        const attributeStats = this.getAttributeStats(casterRuntime.stats);
        const searchRadius = attributeStats.buildSkillRangeValue(hitRuntime.radius);
        if (searchRadius <= 0) {
            throw new Error(`[BattleSkillSystem] circle 索敌半径必须大于0: skillId=${skillSource.skillRuntime.skillId}, radius=${searchRadius}`);
        }

        return this._skillCastResolver.buildNearestEnemyCastResultByMaxDistance(skillSource, searchRadius);
    }

    /** 判断当前投射物中心目标是否仍然可用 */
    private isProjectileCastTargetAvailable(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
    ) {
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

        const hitRuntime = skillSource.skillRuntime.hitRuntime;
        if (hitRuntime.hitKey !== 'circle') {
            return true;
        }
        const searchRadius = this.readProjectileSearchRadius(skillSource);

        this.readProjectileSpawnWorldPosition(skillSource, this._projectileSpawnWorldPosition);
        if (targetRuntime.damagePos !== null) {
            targetRuntime.damagePos.getWorldPosition(this._projectileLandingWorldPosition);
        } else {
            app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(targetRuntime.node, this._projectileLandingWorldPosition);
        }
        const distance = Vec3.distance(this._projectileSpawnWorldPosition, this._projectileLandingWorldPosition);
        return distance <= searchRadius;
    }

    /** 读取当前投射物技能索敌半径 */
    private readProjectileSearchRadius(skillSource: BattleSkillSourceRuntime) {
        const hitRuntime = skillSource.skillRuntime.hitRuntime;
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (!casterRuntime) {
            throw new Error(`[BattleSkillSystem] 技能施法者未注册到单位系统: skillId=${skillSource.skillRuntime.skillId}, node=${skillSource.casterNode.name}`);
        }
        const attributeStats = this.getAttributeStats(casterRuntime.stats);
        const searchRadius = attributeStats.buildSkillRangeValue(hitRuntime.radius);
        if (searchRadius <= 0) {
            throw new Error(`[BattleSkillSystem] circle 索敌半径必须大于0: skillId=${skillSource.skillRuntime.skillId}, radius=${searchRadius}`);
        }
        return searchRadius;
    }

    /** 生成单个技能投射物 */
    private async spawnSingleProjectileSkill(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        bulletData: BulletRow,
        attributeStats: BattleAttributeStats,
        projectileIndex: number,
    ) {
        const bulletNode = await app.objectPoolManager.spawnAndInit(
            bulletData.key,
            null,
            app.combatData.worldRoot.bulletRoot,
        );
        const bulletScript = this.getBulletScript(bulletNode, bulletData);
        const castRuntime = skillSource.skillRuntime.castRuntime;

        this.buildProjectileSpawnWorldPosition(skillSource, castResult, castRuntime.spawnCenterType, this._projectileSpawnCenterWorldPosition);
        this.applyProjectileSpawnMode(castRuntime.spawnMode, castRuntime.spawnRadius, this._projectileSpawnCenterWorldPosition, projectileIndex, this._projectileSpawnWorldPosition);

        const hasLandingPoint = this.tryBuildProjectileLandingWorldPosition(
            skillSource,
            castResult,
            castRuntime.spawnRadius,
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

        bulletNode.setWorldPosition(this._projectileSpawnWorldPosition);
        bulletNode.angle = Math.atan2(this._projectileDirection.y, this._projectileDirection.x) * RADIAN_TO_DEGREE;
        bulletScript.poolKey = bulletData.key;
        if (hasLandingPoint) {
            bulletScript.setTargetData(castResult.targetNode, this._projectileLandingWorldPosition);
        } else {
            bulletScript.setTargetData(castResult.targetNode, castResult.targetWorldPosition);
        }
        bulletScript.attack = this.readNumberProperty(attributeStats, 'currentAttack', 'projectile_attack');
        bulletScript.critRate = this.readNumberProperty(attributeStats, 'currentCritRate', 'projectile_crit_rate');
        bulletScript.critDamage = this.readNumberProperty(attributeStats, 'currentCritDamage', 'projectile_crit_damage');
        bulletScript.flySpeed = Number(bulletData.flySpeed);
        bulletScript.flyDistance = Number(bulletData.flyDistance);
        bulletScript.hitRadius = Number(bulletData.hitRadius || 0);
        bulletScript.skillHitId = Number(bulletData.skillHitId || skillSource.skillRuntime.hitId || 0);
        bulletScript.skillHitLength = 0;
        bulletScript.skillHitWidth = 0;
        this.applyProjectileSkillRangeProfile(bulletScript, attributeStats);
        if (hasLandingPoint) {
            const landingDistance = Vec3.distance(this._projectileSpawnWorldPosition, this._projectileLandingWorldPosition);
            bulletScript.flyDistance = Math.min(bulletScript.flyDistance, landingDistance);
        }
        this.alignProjectileFlyDistanceWithSkillHit(bulletScript);
        bulletScript.damageRange = this.buildProjectileExplosionRange(Number(bulletData.damageRang || 0), attributeStats);
        bulletScript.skillEffectList = skillSource.skillRuntime.effectList;
        bulletScript.skillEffectContext = {
            sourceType: 'skill',
            sourceId: skillSource.skillRuntime.skillId,
            casterNode: skillSource.casterNode,
        };
        bulletScript.casterNode = skillSource.casterNode;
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

        throw new Error(`[BattleSkillSystem] 未支持的投射物出生中心类型: skillId=${skillSource.skillRuntime.skillId}, spawnCenterType=${centerType}`);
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

        throw new Error(`[BattleSkillSystem] 未支持的投射物出生模式: spawnMode=${safeSpawnMode}`);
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

        throw new Error(`[BattleSkillSystem] 未支持的投射物落点模式: landingPointMode=${safeLandingPointMode}`);
    }

    /** 围绕指定中心点随机采样圆形落点 */
    private sampleRandomPointInCircle(centerWorldPosition: Vec3, radius: number, out: Vec3) {
        const safeRadius = Number(radius);
        if (!Number.isFinite(safeRadius) || safeRadius < 0) {
            throw new Error(`[BattleSkillSystem] 随机落点半径非法: radius=${radius}`);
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
        const maxRadius = Math.max(0, castRuntime.spawnRadius);
        const minRadius = Math.min(75, maxRadius);
        if (maxRadius <= 0) {
            throw new Error(`[BattleSkillSystem] 自保轰炸半径必须大于0: skillId=${skillSource.skillRuntime.skillId}, radius=${maxRadius}`);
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
                throw new Error(`[BattleSkillSystem] 投射物技能方向为空: skillId=${skillSource.skillRuntime.skillId}`);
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
                    throw new Error(`[BattleSkillSystem] toCenter 无目标时需要明确落点: skillId=${skillSource.skillRuntime.skillId}`);
                }
                Vec3.subtract(out, landingWorldPosition, spawnWorldPosition);
            }
            else {
                Vec3.subtract(out, castResult.centerWorldPosition, spawnWorldPosition);
            }
            if (out.lengthSqr() <= 0) {
                throw new Error(`[BattleSkillSystem] 投射物中心点与出生点重合: skillId=${skillSource.skillRuntime.skillId}`);
            }
            out.normalize();
            return;
        }
        if (safeDirectionMode === BattleSkillProjectileDirectionMode.TO_LANDING_POINT) {
            if (!hasLandingPoint) {
                throw new Error(`[BattleSkillSystem] toLandingPoint 方向模式需要明确落点: skillId=${skillSource.skillRuntime.skillId}`);
            }
            Vec3.subtract(out, landingWorldPosition, spawnWorldPosition);
            if (out.lengthSqr() <= 0) {
                throw new Error(`[BattleSkillSystem] 投射物落点与出生点重合: skillId=${skillSource.skillRuntime.skillId}`);
            }
            out.normalize();
            return;
        }

        throw new Error(`[BattleSkillSystem] 未支持的投射物方向模式: skillId=${skillSource.skillRuntime.skillId}, directionMode=${safeDirectionMode}`);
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
    private buildWaveCount(waveCount: number) {
        const safeWaveCount = waveCount | 0;
        if (safeWaveCount <= 0) {
            return 1;
        }
        return safeWaveCount;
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
    private buildProjectileCastDuration(duration: number) {
        if (duration <= 0) {
            return 0;
        }
        return duration;
    }

    /** 等待指定秒数 */
    private waitSeconds(seconds: number) {
        return new Promise<void>((resolve) => {
            if (seconds <= 0) {
                resolve();
                return;
            }

            /** 目标累计秒数 */
            const targetSeconds = seconds;
            /** 已累计的战斗进行秒数 */
            let elapsedSeconds = 0;
            /** 上一帧时间戳 */
            let lastTimestamp = Date.now();
            /** 定时器句柄 */
            const timer = setInterval(() => {
                const nowTimestamp = Date.now();
                const deltaSeconds = (nowTimestamp - lastTimestamp) / 1000;
                lastTimestamp = nowTimestamp;
                if (this._isPaused || !app.commonModel.gameStatus) {
                    return;
                }

                elapsedSeconds += deltaSeconds;
                if (elapsedSeconds < targetSeconds) {
                    return;
                }

                clearInterval(timer);
                resolve();
            }, 16);
        });
    }

    /** 获取技能投射物配置 */
    private getSkillBulletData(bulletId: number) {
        const bulletTable = app.dataConfig.getTable<Record<string, BulletRow>>('bulletData');
        const bulletData = bulletTable[String(bulletId)];
        if (!bulletData) {
            throw new Error(`[BattleSkillSystem] 技能投射物配置不存在: bulletId=${bulletId}`);
        }

        const bulletKey = String(bulletData.key || '').trim();
        const prefabPath = String(bulletData.prefab || '').trim();
        const scriptName = String(bulletData.scriptName || '').trim();
        if (!bulletKey) {
            throw new Error(`[BattleSkillSystem] 技能投射物配置缺少 key: bulletId=${bulletId}`);
        }
        if (!prefabPath) {
            throw new Error(`[BattleSkillSystem] 技能投射物配置缺少 prefab: bulletId=${bulletId}, key=${bulletKey}`);
        }
        if (!scriptName) {
            throw new Error(`[BattleSkillSystem] 技能投射物配置缺少 scriptName: bulletId=${bulletId}, key=${bulletKey}`);
        }
        return bulletData;
    }

    /** 确保技能投射物对象池已注册 */
    private async ensureSkillBulletPoolRegistered(bulletData: BulletRow) {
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
    }

    /** 获取弹丸脚本 */
    private getBulletScript(bulletNode: Node, bulletData: BulletRow) {
        const scriptName = String(bulletData.scriptName).trim();
        const bulletScriptCtor = js.getClassByName(scriptName) as new () => Component;
        if (!bulletScriptCtor) {
            throw new Error(`[BattleSkillSystem] 技能投射物脚本未注册: scriptName=${scriptName}, bulletKey=${bulletData.key}`);
        }

        const bulletScript = bulletNode.getComponent(bulletScriptCtor) as bulletBase & {
            initBullet(direction: Vec3, campId: number): void;
        };
        if (!bulletScript) {
            throw new Error(`[BattleSkillSystem] 技能投射物节点缺少脚本组件: scriptName=${scriptName}, bulletKey=${bulletData.key}`);
        }
        return bulletScript;
    }

    /** 让技能投射物最大飞行距离与技能命中配置保持一致 */
    private alignProjectileFlyDistanceWithSkillHit(bulletScript: bulletBase) {
        const safeSkillHitId = bulletScript.skillHitId | 0;
        if (safeSkillHitId <= 0) {
            return;
        }

        const hitRuntime = app.skillRuntimeData.getSkillHitRuntime(safeSkillHitId);
        if (hitRuntime.hitKey !== 'rect') {
            return;
        }
        const hitLength = bulletScript.skillHitLength > 0 ? bulletScript.skillHitLength : hitRuntime.length;
        if (hitLength <= 0) {
            throw new Error(`[BattleSkillSystem] rect 技能命中长度非法: hitId=${hitRuntime.hitId}, length=${hitLength}`);
        }

        bulletScript.flyDistance = Math.min(bulletScript.flyDistance, hitLength);
    }

    /** 应用投射物技能范围快照 */
    private applyProjectileSkillRangeProfile(bulletScript: bulletBase, attributeStats: BattleAttributeStats) {
        const safeSkillHitId = bulletScript.skillHitId | 0;
        if (safeSkillHitId <= 0) {
            return;
        }

        const hitRuntime = app.skillRuntimeData.getSkillHitRuntime(safeSkillHitId);
        if (hitRuntime.hitKey !== 'rect') {
            return;
        }

        bulletScript.skillHitLength = attributeStats.buildSkillRangeValue(hitRuntime.length);
        bulletScript.skillHitWidth = attributeStats.buildSkillRangeValue(hitRuntime.width);
    }

    /** 计算投射物爆炸范围 */
    private buildProjectileExplosionRange(baseRange: number, attributeStats: BattleAttributeStats) {
        if (baseRange <= 0) {
            return 0;
        }
        return attributeStats.buildSkillRangeValue(baseRange);
    }

    /** 读取投射物发射世界坐标 */
    private readProjectileSpawnWorldPosition(skillSource: BattleSkillSourceRuntime, out: Vec3) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (!casterRuntime) {
            throw new Error(`[BattleSkillSystem] 技能施法者未注册到单位系统: skillId=${skillSource.skillRuntime.skillId}, node=${skillSource.casterNode.name}`);
        }

        if (casterRuntime.damagePos !== null) {
            casterRuntime.damagePos.getWorldPosition(out);
            return;
        }

        skillSource.casterNode.getWorldPosition(out);
    }

    /** 读取数值属性 */
    private readNumberProperty(target: object, propertyName: string, label: string) {
        const rawValue = (target as { [key: string]: unknown })[propertyName];
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[BattleSkillSystem] ${label} is not a valid number: property=${propertyName}, value=${rawValue}`);
        }
        return numberValue;
    }

    /** 构建技能来源唯一键 */
    private buildSourceKey(casterNode: Node, skillId: number) {
        return `${casterNode.uuid}_${skillId}`;
    }

    /** 获取已注册技能来源 */
    private getRegisteredSkillSource(casterNode: Node, skillId: number) {
        const sourceKey = this.buildSourceKey(casterNode, skillId);
        const skillSource = this._skillSourceMap.get(sourceKey);
        if (!skillSource) {
            throw new Error(`[BattleSkillSystem] 技能来源未注册: skillId=${skillId}, node=${casterNode.name}`);
        }
        return skillSource;
    }

    /** 检查施法模式是否受支持 */
    private ensureSupportedCastMode(skillRuntime: SkillRuntime) {
        if (skillRuntime.castMode === BattleSkillCastMode.AUTO) {
            return;
        }
        if (skillRuntime.castMode === BattleSkillCastMode.MANUAL) {
            return;
        }
        if (skillRuntime.castMode === BattleSkillCastMode.PASSIVE) {
            return;
        }
        throw new Error(`[BattleSkillSystem] 未支持的施法模式: skillId=${skillRuntime.skillId}, castMode=${skillRuntime.castMode}`);
    }

    /** 计算本次主动技能释放后的冷却时长 */
    private buildActiveSkillCooldown(skillSource: BattleSkillSourceRuntime) {
        const triggerRuntime = skillSource.skillRuntime.triggerRuntime;
        const baseCooldown = triggerRuntime.value;
        if (triggerRuntime.triggerKey !== 'activeCast') {
            return 0;
        }
        if (baseCooldown <= 0) {
            return 0;
        }

        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (!casterRuntime) {
            throw new Error(`[BattleSkillSystem] 技能施法者未注册到单位系统，无法计算技能冷却: skillId=${skillSource.skillRuntime.skillId}, node=${skillSource.casterNode.name}`);
        }
        return this.getAttributeStats(casterRuntime.stats).buildActiveSkillCooldown(baseCooldown);
    }

    /** 消耗一次技能释放次数，并在完整释放后进入冷却 */
    private consumeSkillReadyCast(skillSource: BattleSkillSourceRuntime) {
        const activeCooldownDuration = this.buildActiveSkillCooldown(skillSource);
        this._skillTriggerResolver.consumeReadyCast(skillSource, activeCooldownDuration);
    }

    /** 同步正在冷却中的主动技能时长 */
    private syncActiveSkillCooldown(skillSource: BattleSkillSourceRuntime) {
        if (skillSource.skillRuntime.triggerRuntime.triggerKey !== 'activeCast') {
            return;
        }
        if (skillSource.triggerState.readyCastCount > 0) {
            return;
        }

        const activeCooldownDuration = this.buildActiveSkillCooldown(skillSource);
        this._skillTriggerResolver.syncActiveCooldownDuration(skillSource, activeCooldownDuration);
    }

    /** 获取可参与战斗属性计算的数值脚本 */
    private getAttributeStats(stats: unknown) {
        if (!(stats instanceof BattleAttributeStats)) {
            throw new Error('[BattleSkillSystem] 施法者数值脚本不支持战斗属性计算');
        }
        return stats as BattleAttributeStats;
    }
}
