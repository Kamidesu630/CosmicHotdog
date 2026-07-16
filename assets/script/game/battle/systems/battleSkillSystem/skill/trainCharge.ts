import { _decorator, CCFloat, CCInteger, Node, Prefab, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleUnitRuntime } from '../../unitRegistrySystem';
import { PiercingBullet } from '../../../../weapon/bullet/piercingBullet';
import {
    BattleSkillCastResult,
    BattleSkillPrefabConfigPreview,
    BattleSkillScriptProjectileResult,
    BattleSkillSourceRuntime,
} from './baseSkillConfig';
import { BaseAutoSkillConfig } from './baseAutoSkillConfig';

const { ccclass, property } = _decorator;

/** 列车随机出生角度的整圆弧度 */
const FULL_CIRCLE_RADIAN = Math.PI * 2;
/** 列车弹丸默认预热数量 */
const TRAIN_PROJECTILE_WARM_COUNT = 2;
/** 列车弹丸默认飞行速度 */
const TRAIN_PROJECTILE_FLY_SPEED = 1800;
/** 列车终点命中特效对象池键 */
const TRAIN_HIT_EFFECT_POOL_KEY = 'commonHitEffect';

/** 列车冲刺脚本投射物几何执行器 */
@ccclass('TrainCharge')
export class TrainCharge extends BaseAutoSkillConfig {
    /** 列车表现预制体 */
    @property({
        type: Prefab,
        displayName: '列车表现预制体',
        tooltip: '拖入列车冲刺实际使用的表现预制体',
    })
    public configTrainEffectPrefab: Prefab | null = null;

    /** 碰撞长度 */
    @property({
        type: CCFloat,
        displayName: '碰撞长度',
        tooltip: '列车冲锋矩形判定长度',
    })
    public configHitLength: number = 700;

    /** 碰撞宽度 */
    @property({
        type: CCFloat,
        displayName: '碰撞宽度',
        tooltip: '列车冲锋矩形判定宽度',
    })
    public configHitWidth: number = 200;

    /** 圆周采样半径 */
    @property({
        type: CCFloat,
        displayName: '出生半径',
        tooltip: '围绕目标随机采样列车出现位置的半径',
    })
    public configSpawnRadius: number = 300;

    /** 已注册弹丸对象池键集合 */
    private _registeredProjectilePoolKeySet: Set<string> = new Set<string>();

    /** 施法者世界坐标缓存 */
    private _casterWorldPosition: Vec3 = new Vec3();

    /** 目标世界坐标缓存 */
    private _targetWorldPosition: Vec3 = new Vec3();

    /** 回退目标坐标缓存 */
    private _fallbackTargetWorldPosition: Vec3 = new Vec3();

    /** 出生世界坐标缓存 */
    private _spawnWorldPosition: Vec3 = new Vec3();

    /** 飞行方向缓存 */
    private _direction: Vec3 = new Vec3();

    /** 自动施法结果缓存 */
    private _autoCastResult: BattleSkillCastResult;

    /** 单发结果缓存 */
    private _projectileResult: BattleSkillScriptProjectileResult;

    /** 当前自动循环版本号 */
    private _autoCastLoopVersion: number = 0;

    /** 当前是否正在自动施法 */
    private _isAutoCasting: boolean = false;

    constructor() {
        super();
        this.configDesc = '每{triggerValue}秒，对最近敌人，召来一辆列车从目标周围冲锋穿过，对路径上的敌人造成伤害。';
        this.configAffectedAttrIdList = [1];
        this.configAffectedEntryIdList = [101, 108, 103];
        this.configCooldownByLevel = [9, 8, 7, 6, 5];
        this.configDamageByLevel = [150, 325, 500, 675, 850];
        this.configSearchRange = 500;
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

    /** 当前技能是否由脚本自管自动循环 */
    public isSelfManagedAutoSkill() {
        return true;
    }

    /** 技能来源注册后预热对象池并启动自动循环 */
    public async onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        this.ensureProjectilePoolRegistered(skillSource.skillId);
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

    /** 技能来源注销前停止自动循环 */
    public onSkillSourceUnregistered(skillSource: BattleSkillSourceRuntime) {
        void skillSource;
        this._autoCastLoopVersion += 1;
        this._isAutoCasting = false;
    }

    /** 构建当前预制体配置快照 */
    public buildPrefabConfigPreview() {
        return {
            ...this.buildBasePrefabConfigPreview(),
            targetRelation: 'enemy',
            targetKey: 'nearestEnemy',
            triggerKey: 'activeCast',
            trainEffectPrefab: this.configTrainEffectPrefab,
            searchRange: this.configSearchRange,
            hitLength: this.configHitLength,
            hitWidth: this.configHitWidth,
            spawnRadius: this.configSpawnRadius,
        };
    }

    /** 执行一次列车冲刺 */
    public async cast(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        this.ensureProjectilePoolRegistered(skillSource.skillId);
        const projectileResult = this.buildProjectileResult(skillSource, castResult, 0, 0);
        const projectilePoolKey = this.buildProjectilePoolKey(skillSource.skillId);
        const bulletNode = await app.objectPoolManager.spawnAndInit(
            projectilePoolKey,
            null,
            app.combatData.worldRoot.bulletRoot,
        );
        bulletNode.active = true;
        bulletNode.setWorldPosition(projectileResult.spawnWorldPosition);
        bulletNode.angle = Math.atan2(projectileResult.direction.y, projectileResult.direction.x) * 180 / Math.PI;

        /** 当前弹丸脚本 */
        const bulletScript = this.getBulletScript(bulletNode, skillSource.skillId);
        /** 当前施法者运行时 */
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[TrainCharge] 列车冲刺施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        /** 当前属性脚本 */
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        /** 当前最终命中长度 */
        const finalHitLength = this.buildHitLength(skillSource, attributeStats);
        /** 当前最终命中宽度 */
        const finalHitWidth = this.buildHitWidth(skillSource, attributeStats);
        bulletScript.poolKey = projectilePoolKey;
        bulletScript.hitEffectKey = TRAIN_HIT_EFFECT_POOL_KEY;
        bulletScript.flySpeed = this.buildProjectileFlySpeed(projectileResult);
        bulletScript.flyDistance = finalHitLength;
        bulletScript.hitRadius = 20;
        bulletScript.damageRange = 0;
        bulletScript.skillHitLength = finalHitLength;
        bulletScript.skillHitWidth = finalHitWidth;
        bulletScript.projectileVisualScale = this.buildTrainProjectileVisualScale(finalHitLength, finalHitWidth);
        bulletScript.casterNode = skillSource.casterNode;
        bulletScript.skillEffectList = this.buildEffectList(skillSource, attributeStats);
        bulletScript.skillEffectContext = this.buildEffectContext(skillSource);
        bulletScript.setTargetData(castResult.targetNode, projectileResult.landingWorldPosition);
        bulletScript.initBullet(projectileResult.direction, skillSource.campId);
    }

    /** 构建列车冲刺单发几何结果 */
    public buildProjectileResult(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        projectileIndex: number,
        waveIndex: number,
    ) {
        const spawnRadius = this.buildSpawnRadius();
        const targetNode = castResult.targetNode;

        if (targetNode !== null) {
            this.readTargetWorldPosition(targetNode, this._targetWorldPosition);
        } else {
            this.buildFallbackTargetWorldPosition(skillSource, spawnRadius, this._targetWorldPosition);
        }

        const randomAngle = Math.random() * FULL_CIRCLE_RADIAN + projectileIndex * 0.37 + waveIndex * 0.61;
        this._spawnWorldPosition.set(
            this._targetWorldPosition.x + Math.cos(randomAngle) * spawnRadius,
            this._targetWorldPosition.y + Math.sin(randomAngle) * spawnRadius,
            0,
        );
        Vec3.subtract(this._direction, this._targetWorldPosition, this._spawnWorldPosition);
        if (this._direction.lengthSqr() <= 0) {
            throw new Error(`[TrainCharge] 列车冲刺方向计算失败，出生点与目标点重合: skillId=${skillSource.skillId}`);
        }
        this._direction.normalize();

        this._projectileResult.spawnWorldPosition.set(this._spawnWorldPosition);
        this._projectileResult.landingWorldPosition.set(this._targetWorldPosition);
        this._projectileResult.direction.set(this._direction);
        this._projectileResult.hasLandingPoint = true;
        return this._projectileResult;
    }

    /** 自动释放循环 */
    private async runAutoCastLoop(skillSource: BattleSkillSourceRuntime, loopVersion: number) {
        while (this.isAutoCastLoopActive(skillSource, loopVersion)) {
            const hasGameStarted = await this.waitForGameRunning(() => this.isAutoCastLoopActive(skillSource, loopVersion));
            if (!hasGameStarted) {
                return;
            }
            const castResult = this.buildAutoCastResult(skillSource);
            await this.cast(skillSource, castResult);
            if (!this.isAutoCastLoopActive(skillSource, loopVersion)) {
                return;
            }

            const cooldownSeconds = this.buildCooldownDuration(skillSource);
            if (cooldownSeconds <= 0) {
                continue;
            }
            const hasWaitCompleted = await this.waitForDynamicCooldown(
                skillSource,
                cooldownSeconds,
                () => this.isAutoCastLoopActive(skillSource, loopVersion),
                () => this.buildCooldownDuration(skillSource),
            );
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

    /** 构建最终冷却 */
    private buildCooldownDuration(skillSource: BattleSkillSourceRuntime) {
        /** 当前施法者运行时 */
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[TrainCharge] 列车冲刺施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        /** 当前属性脚本 */
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        /** 当前基础冷却 */
        const baseCooldown = this.readLevelNumberConfigValue(this.configCooldownByLevel, skillSource.skillLevel, 'cooldownByLevel');
        if (baseCooldown < 0) {
            throw new Error(`[TrainCharge] 技能冷却时间不能小于0: cooldown=${baseCooldown}`);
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
            throw new Error(`[TrainCharge] 索敌范围必须大于0: range=${searchRange}`);
        }
        return searchRange;
    }

    /** 构建最终命中长度 */
    private buildHitLength(skillSource: BattleSkillSourceRuntime, attributeStats: BattleAttributeStats) {
        const hitLength = this.configHitLength;
        if (hitLength <= 0) {
            throw new Error(`[TrainCharge] 碰撞长度必须大于0: hitLength=${hitLength}`);
        }
        return attributeStats.buildSkillRangeValue(hitLength, this.buildAttributeSkillPreview());
    }

    /** 构建最终命中宽度 */
    private buildHitWidth(skillSource: BattleSkillSourceRuntime, attributeStats: BattleAttributeStats) {
        void skillSource;
        const hitWidth = this.configHitWidth;
        if (hitWidth <= 0) {
            throw new Error(`[TrainCharge] 碰撞宽度必须大于0: hitWidth=${hitWidth}`);
        }
        return attributeStats.buildSkillRangeValue(hitWidth, this.buildAttributeSkillPreview());
    }

    /** 构建列车出生半径 */
    private buildSpawnRadius() {
        const spawnRadius = this.configSpawnRadius;
        if (spawnRadius <= 0) {
            throw new Error(`[TrainCharge] 列车冲刺圆周采样半径必须大于0: spawnRadius=${spawnRadius}`);
        }
        return spawnRadius;
    }

    /** 构建弹丸飞行速度 */
    private buildProjectileFlySpeed(projectileResult: BattleSkillScriptProjectileResult) {
        return this.buildProjectileFlySpeedByDuration(
            projectileResult.spawnWorldPosition,
            projectileResult.landingWorldPosition,
            TRAIN_PROJECTILE_FLY_SPEED,
        );
    }

    /** 构建列车表现缩放 */
    private buildTrainProjectileVisualScale(finalHitLength: number, finalHitWidth: number) {
        if (!this.shouldUseProjectileEffectScale()) {
            return 1;
        }
        const baseHitLength = this.configHitLength;
        if (baseHitLength <= 0) {
            throw new Error(`[TrainCharge] 基础碰撞长度必须大于0: hitLength=${baseHitLength}`);
        }
        const baseHitWidth = this.configHitWidth;
        if (baseHitWidth <= 0) {
            throw new Error(`[TrainCharge] 基础碰撞宽度必须大于0: hitWidth=${baseHitWidth}`);
        }
        const lengthScale = finalHitLength / baseHitLength;
        const widthScale = finalHitWidth / baseHitWidth;
        return (lengthScale + widthScale) * 0.5;
    }

    /** 构建伤害效果列表 */
    private buildEffectList(skillSource: BattleSkillSourceRuntime, attributeStats: BattleAttributeStats) {
        /** 当前基础伤害 */
        const baseDamage = this.readLevelNumberConfigValue(this.configDamageByLevel, skillSource.skillLevel, 'damageByLevel');
        /** 当前最终伤害 */
        const finalDamage = attributeStats.buildSkillFinalDamage(this.buildAttributeSkillPreview(), baseDamage);
        const effectList: EffectRuntime[] = [{
            effectId: 0,
            name: 'trainChargeDamage',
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
            ...this.buildBasePrefabConfigPreview(),
            targetRelation: 'enemy',
        };
    }

    /** 构建无敌人时的回退目标点 */
    private buildFallbackTargetWorldPosition(
        skillSource: BattleSkillSourceRuntime,
        spawnRadius: number,
        out: Vec3,
    ) {
        this.readCasterWorldPosition(skillSource, this._fallbackTargetWorldPosition);
        const randomAngle = Math.random() * FULL_CIRCLE_RADIAN;
        out.set(
            this._fallbackTargetWorldPosition.x + Math.cos(randomAngle) * spawnRadius,
            this._fallbackTargetWorldPosition.y + Math.sin(randomAngle) * spawnRadius,
            0,
        );
    }

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(skillSource: BattleSkillSourceRuntime, out: Vec3) {
        /** 当前施法者运行时 */
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[TrainCharge] 列车冲刺施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        this.readUnitWorldPosition(casterRuntime, out);
    }

    /** 读取目标世界坐标 */
    private readTargetWorldPosition(targetNode: Node, out: Vec3) {
        /** 当前目标运行时 */
        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (targetRuntime === null) {
            throw new Error(`[TrainCharge] 列车冲刺目标未注册到单位系统: node=${targetNode.name}`);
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

    /** 获取支持战斗属性计算的数值脚本 */
    private getAttributeStats(stats: unknown, skillId: number) {
        if (!(stats instanceof BattleAttributeStats)) {
            throw new Error(`[TrainCharge] 技能施法者数值脚本不支持战斗属性计算: skillId=${skillId}`);
        }
        return stats as BattleAttributeStats;
    }

    /** 确保弹丸对象池已注册 */
    private ensureProjectilePoolRegistered(skillId: number) {
        const projectilePoolKey = this.buildProjectilePoolKey(skillId);
        if (this._registeredProjectilePoolKeySet.has(projectilePoolKey)) {
            return;
        }
        if (this.configTrainEffectPrefab === null) {
            throw new Error(`[TrainCharge] 列车表现预制体未配置: skillId=${skillId}`);
        }
        app.objectPoolManager.registerConfig(
            projectilePoolKey,
            this.configTrainEffectPrefab,
            TRAIN_PROJECTILE_WARM_COUNT,
            9999,
            'PiercingBullet',
        );
        this._registeredProjectilePoolKeySet.add(projectilePoolKey);
    }

    /** 获取列车弹丸脚本 */
    private getBulletScript(bulletNode: Node, skillId: number) {
        const bulletScript = bulletNode.getComponent(PiercingBullet);
        if (bulletScript === null) {
            throw new Error(`[TrainCharge] 弹丸节点缺少 PiercingBullet 组件: skillId=${skillId}, node=${bulletNode.name}`);
        }
        return bulletScript;
    }

    /** 构建弹丸对象池键 */
    private buildProjectilePoolKey(skillId: number) {
        return `skill_${skillId}_trainCharge_bullet`;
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
