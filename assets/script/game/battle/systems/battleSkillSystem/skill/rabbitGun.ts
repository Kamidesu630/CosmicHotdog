import { _decorator, Animation, Node, Vec3 } from 'cc';
import app from '../../../../../app';
import { buildSkillPreviewEffectList } from '../../../../../cfg/prefabSkillRuntimeData';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleUnitRuntime } from '../../unitRegistrySystem';
import { BattleSkillCastResult, BattleSkillSourceRuntime } from './baseSkillConfig';
import { BaseWeaponSkillConfig } from './baseWeaponSkillConfig';

const { ccclass } = _decorator;

/** 穿风刺技能编号 */
const RABBIT_GUN_SKILL_ID = 1004;
/** 狂暴扎技能编号 */
const RABBIT_GUN_ADVANCED_SKILL_ID = 10004;
/** 技能资源分包 */
const RABBIT_GUN_BUNDLE = 'skill';
/** 穿风刺持续喷射特效路径 */
const RABBIT_GUN_EFFECT_PREFAB_PATH = 'heroSkill/weapon/rabbitGun/prefab/machine';
/** 狂暴扎持续喷射特效路径 */
const RABBIT_GUN_ADVANCED_EFFECT_PREFAB_PATH = 'heroSkill/weapon/rabbitGun/prefab/machineAdv';
/** 扇形特效未缩放时的原始半径 */
const SECTOR_EFFECT_BASE_RADIUS = 275;
/** 持续喷射特效对象池预热数量 */
const SUSTAIN_EFFECT_WARM_COUNT = 1;
/** 持续喷射特效对象池最大数量 */
const SUSTAIN_EFFECT_MAX_COUNT = 2;

/** 火焰平滑转向每秒最大角速度 */
const FLAME_ROTATE_SPEED_DEGREE = 720;
/** 火焰更新步长秒数 */
const FLAME_UPDATE_INTERVAL = 1 / 60;
/** 角度转弧度系数 */
const DEGREE_TO_RADIAN = Math.PI / 180;
/** 弧度转角度系数 */
const RADIAN_TO_DEGREE = 180 / Math.PI;
/** 无摇杆历史输入时的默认喷射方向 */
const DEFAULT_FLAME_DIRECTION_X = 1;
/** 无摇杆历史输入时的默认喷射方向 */
const DEFAULT_FLAME_DIRECTION_Y = 0;

/** 兔兔机关枪技能脚本执行器 */
@ccclass('RabbitGun')
export class RabbitGun extends BaseWeaponSkillConfig {
    /** 每级持续时间 */
    public configDurationByLevel: number[] = [8, 8.5, 9, 9.5, 10];

    /** 伤害触发间隔 */
    public configTickInterval: number = 0.25;

    /** 每级扇形半径 */
    public configRadiusByLevel: number[] = [225, 275, 325, 375, 425];

    /** 扇形单侧夹角 */
    public configAngle: number = 30;

    /** 最小空心半径 */
    public configMinRadius: number = 30;

    /** 是否启用兔兔加特林进化效果 */
    public configIsAdvancedWeapon: boolean = false;

    /** 进化减速百分比 */
    public configSlowPercent: number = 30;

    /** 进化眩晕触发所需命中次数 */
    public configStunHitCount: number = 6;

    /** 进化眩晕持续时间 */
    public configStunDuration: number = 2;

    /** 进化对眩晕目标额外伤害百分比 */
    public configDamageBonusWhenTargetStunnedPct: number = 50;

    /** 已注册持续喷射特效对象池键集合 */
    private _registeredSustainEffectPoolKeySet: Set<string> = new Set<string>();

    /** 施法者世界坐标缓存 */
    private _casterWorldPosition: Vec3 = new Vec3();

    /** 目标世界坐标缓存 */
    private _targetWorldPosition: Vec3 = new Vec3();

    /** 施法方向缓存 */
    private _castDirection: Vec3 = new Vec3();

    /** 目标方向缓存 */
    private _desiredDirection: Vec3 = new Vec3();

    /** 平滑后的当前方向缓存 */
    private _currentDirection: Vec3 = new Vec3();

    /** 摇杆方向缓存 */
    private _joystickDirection: Vec3 = new Vec3();

    /** 最后一次非零摇杆方向缓存 */
    private _lastJoystickDirection: Vec3 = new Vec3();

    /** 当前施法结果缓存 */
    private _castResult: BattleSkillCastResult;

    /** 当前自动循环版本号 */
    private _autoCastLoopVersion: number = 0;

    /** 当前是否正在自动施法 */
    private _isAutoCasting: boolean = false;

    /** 进化技能对各目标的累计命中次数 */
    private _advancedHitCountMap: Map<number, number> = new Map();

    /** 当前火焰范围内需要保持减速的目标编号集合 */
    private _advancedSlowTargetUnitIdSet: Set<number> = new Set();

    /** 空间哈希候选目标列表复用缓存 */
    private _nearbyUnitRuntimeList: BattleUnitRuntime[] = [];

    /** 火焰命中目标节点列表复用缓存 */
    private _hitTargetNodeList: Node[] = [];

    constructor() {
        super();
        this.configDesc = '对前方扇形范围内的敌人持续造成伤害。';
        this.configAffectedAttrIdList = [1];
        this.configAffectedEntryIdList = [101, 103, 107, 108];
        this.configCooldownByLevel = [3, 3, 3, 3, 3];
        this.configDamageByLevel = [20, 45, 70, 95, 120];
        this.configSearchRange = 400;
        this._castResult = {
            centerNode: null,
            centerWorldPosition: new Vec3(),
            targetNode: null,
            targetWorldPosition: new Vec3(),
            castDirection: new Vec3(),
        };
    }

    /** 按技能编号写入完整硬编码默认配置 */
    public initializeSkillConfig(skillId: number) {
        if (skillId === RABBIT_GUN_SKILL_ID) {
            this.configDesc = '对前方扇形范围内的敌人持续造成伤害。';
            this.configAffectedAttrIdList = [1];
            this.configAffectedEntryIdList = [101, 103, 107, 108];
            this.configCooldownByLevel = [3, 3, 3, 3, 3];
            this.configDamageByLevel = [20, 45, 70, 95, 120];
            this.configEffectiveDamageRangeScaleBase = 1;
            this.configSearchRange = 400;
            this.configDurationByLevel = [8, 8.5, 9, 9.5, 10];
            this.configTickInterval = 0.25;
            this.configRadiusByLevel = [225, 275, 325, 375, 425];
            this.configAngle = 30;
            this.configMinRadius = 30;
            this.configIsAdvancedWeapon = false;
            return;
        }
        if (skillId === RABBIT_GUN_ADVANCED_SKILL_ID) {
            this.configDesc = '对前方扇形范围内的敌人持续造成伤害。';
            this.configAffectedAttrIdList = [1];
            this.configAffectedEntryIdList = [101, 103, 107, 108];
            this.configCooldownByLevel = [3];
            this.configDamageByLevel = [120];
            this.configEffectiveDamageRangeScaleBase = 1;
            this.configSearchRange = 450;
            this.configDurationByLevel = [10];
            this.configTickInterval = 0.07;
            this.configRadiusByLevel = [450];
            this.configAngle = 30;
            this.configMinRadius = 30;
            this.configIsAdvancedWeapon = true;
            this.configSlowPercent = 50;
            this.configStunHitCount = 12;
            this.configStunDuration = 2;
            this.configDamageBonusWhenTargetStunnedPct = 50;
            return;
        }
        throw new Error(`[RabbitGun] 不支持的技能编号: skillId=${skillId}`);
    }

    /** 当前技能是否由脚本自管自动循环 */
    public isSelfManagedAutoSkill() {
        return true;
    }

    /** 注册后启动自动循环 */
    public async onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        if (!this.isSelfManagedAutoSkill()) {
            return;
        }
        if (this._isAutoCasting) {
            return;
        }

        await this.ensureSustainEffectPoolRegistered(skillSource.skillId);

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

    /** 注销时停止自动循环 */
    public onSkillSourceUnregistered(skillSource: BattleSkillSourceRuntime) {
        app.combatData.battleEffectSystem.clearControlEffectsBySource('skill', skillSource.skillId);
        this._advancedHitCountMap.clear();
        this._autoCastLoopVersion += 1;
        this._isAutoCasting = false;
    }

    /** 构建当前预制体配置快照，便于后续正式接入技能读取流程 */
    public buildPrefabConfigPreview() {
        return {
            ...this.buildBasePrefabConfigPreview(),
            targetRelation: 'enemy',
            targetKey: 'nearestEnemy',
            triggerKey: 'activeCast',
            searchRange: this.configSearchRange,
            durationByLevel: this.configDurationByLevel.slice(),
            tickInterval: this.configTickInterval,
            radiusByLevel: this.configRadiusByLevel.slice(),
            angle: this.configAngle,
            minRadius: this.configMinRadius,
            isAdvancedWeapon: this.configIsAdvancedWeapon,
            slowPercent: this.configSlowPercent,
            stunHitCount: this.configStunHitCount,
            stunDuration: this.configStunDuration,
            damageBonusWhenTargetStunnedPct: this.configDamageBonusWhenTargetStunnedPct,
        };
    }

    /** 执行火焰喷射 */
    protected async castWeaponSkill(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
    ) {
        /** 施法者运行时 */
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[RabbitGun] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        /** 施法者属性脚本 */
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        /** 伤害间隔 */
        const tickInterval = this.buildTickInterval(
            this.configTickInterval,
        );
        /** 持续时间 */
        const duration = this.buildDuration(
            skillSource,
            attributeStats,
            this.readLevelNumberConfigValue(this.configDurationByLevel, skillSource.skillLevel, 'durationByLevel'),
        );
        /** 最小半径 */
        const minRadius = this.buildMinRadius(
            this.configMinRadius,
        );
        /** 最终命中半径 */
        const finalHitRadius = this.buildHitRadius(
            skillSource,
            attributeStats,
            this.readLevelNumberConfigValue(this.configRadiusByLevel, skillSource.skillLevel, 'radiusByLevel'),
        );
        /** 特效节点 */
        const effectNode = await this.createEffectNode(skillSource, finalHitRadius);
        /** 玩家身体背层节点 */
        const bodyBackNode = app.combatData.heroData.bodyBack;
        /** 已累计持续时间 */
        let elapsedDuration = 0;
        /** 已累计跳点时间 */
        let elapsedTickDuration = 0;
        /** 初始方向是否可用 */
        const hasInitialDirection = this.tryResolvePreferredDirection(skillSource, castResult);
        if (hasInitialDirection) {
            this._currentDirection.set(this._desiredDirection);
            this._castResult.castDirection.set(this._desiredDirection);
        }

        try {
            while (elapsedDuration <= duration) {
                /** 本帧真实增量 */
                const deltaSeconds = await this.waitForSecondsAndMeasure(FLAME_UPDATE_INTERVAL);
                if (deltaSeconds < 0) {
                    return;
                }
                elapsedDuration += deltaSeconds;
                elapsedTickDuration += deltaSeconds;

                this.syncEffectWorldPosition(effectNode, bodyBackNode);
                this.readCasterWorldPosition(skillSource, this._casterWorldPosition);
                this._castResult.centerNode = skillSource.casterNode;
                this._castResult.centerWorldPosition.set(this._casterWorldPosition);

                if (this.tryResolvePreferredDirection(skillSource, castResult)) {
                    this.rotateCurrentDirectionToward(this._desiredDirection, deltaSeconds);
                }
                this.syncCurrentCastResultDirection();
                this.refreshEffectDirection(effectNode, this._currentDirection);

                if (this._currentDirection.lengthSqr() <= 0) {
                    if (elapsedDuration >= duration) {
                        return;
                    }
                    continue;
                }

                if (elapsedTickDuration < tickInterval) {
                    if (elapsedDuration >= duration) {
                        return;
                    }
                    continue;
                }

                elapsedTickDuration -= tickInterval;
                this.applyFlameDamage(skillSource, attributeStats, this._castResult, minRadius);
                if (elapsedDuration >= duration) {
                    return;
                }
        }
        } finally {
            /** 战斗效果系统 */
            const battleEffectSystem = app.combatData.battleEffectSystem;
            if (battleEffectSystem !== null && battleEffectSystem.isValid) {
                battleEffectSystem.clearControlEffectsBySourceAndKeyExceptUnitIdSet(
                    'skill',
                    skillSource.skillId,
                    'slow',
                    new Set<number>(),
                );
            }
            if (effectNode.isValid) {
                app.objectPoolManager.recycle(this.buildSustainEffectPoolKey(skillSource.skillId), effectNode);
            }
        }
    }

    /** 自动释放循环 */
    private async runAutoCastLoop(skillSource: BattleSkillSourceRuntime, loopVersion: number) {
        while (this.isAutoCastLoopActive(skillSource, loopVersion)) {
            const hasGameStarted = await this.waitForGameRunning(() => this.isAutoCastLoopActive(skillSource, loopVersion));
            if (!hasGameStarted) {
                return;
            }
            this._castResult.centerNode = skillSource.casterNode;
            this._castResult.targetNode = null;
            this._castResult.targetWorldPosition.set(0, 0, 0);
            this._castResult.castDirection.set(1, 0, 0);
            await this.cast(skillSource, this._castResult);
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

    /** 执行单次火焰伤害 */
    private applyFlameDamage(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        castResult: BattleSkillCastResult,
        minRadius: number,
    ) {
        const effectList = buildSkillPreviewEffectList(skillSource.skillPreview, skillSource.skillLevel);
        /** 命中目标列表 */
        const targetNodeList = this.resolveHitTargetList(skillSource, attributeStats, castResult);
        /** 效果上下文 */
        const effectContext: EffectApplyContext = {
            sourceType: 'skill',
            sourceId: skillSource.skillId,
            casterNode: skillSource.casterNode,
        };
        /** 是否启用进化控制效果 */
        const isAdvancedWeapon = this.configIsAdvancedWeapon;
        if (isAdvancedWeapon) {
            this.validateAdvancedConfig();
            effectContext.damageBonusWhenTargetStunnedPct = this.configDamageBonusWhenTargetStunnedPct;
            this._advancedSlowTargetUnitIdSet.clear();
        }

        for (let i = 0; i < targetNodeList.length; i++) {
            /** 当前目标节点 */
            const targetNode = targetNodeList[i];
            if (minRadius > 0) {
                this.readTargetWorldPosition(targetNode, this._targetWorldPosition);
                const distance = Vec3.distance(castResult.centerWorldPosition, this._targetWorldPosition);
                if (distance < minRadius) {
                    continue;
                }
            }
            app.combatData.battleEffectSystem.applyEffectList(effectList, effectContext, targetNode);
            if (!isAdvancedWeapon) {
                continue;
            }
            if (this.configSlowPercent > 0) {
                const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
                if (targetRuntime !== null) {
                    app.combatData.battleEffectSystem.applyPersistentControlEffect(
                        'slow',
                        this.configSlowPercent,
                        effectContext,
                        targetNode,
                    );
                    this._advancedSlowTargetUnitIdSet.add(targetRuntime.unitId);
                }
            }
            this.tryApplyAdvancedStun(effectContext, targetNode);
        }
        if (isAdvancedWeapon && this.configSlowPercent > 0) {
            app.combatData.battleEffectSystem.clearControlEffectsBySourceAndKeyExceptUnitIdSet(
                'skill',
                skillSource.skillId,
                'slow',
                this._advancedSlowTargetUnitIdSet,
            );
        }
    }

    /** 记录进化技能命中并在达到阈值时施加眩晕 */
    private tryApplyAdvancedStun(effectContext: EffectApplyContext, targetNode: Node) {
        /** 当前目标单位运行时 */
        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        /** 伤害结算后目标可能已死亡并被对象池注销，不再累计本次命中 */
        if (targetRuntime === null) {
            return;
        }
        /** 当前目标累计命中次数 */
        const currentHitCount = this._advancedHitCountMap.get(targetRuntime.unitId) || 0;
        /** 本次命中后的累计次数 */
        const nextHitCount = currentHitCount + 1;
        if (nextHitCount < this.configStunHitCount) {
            this._advancedHitCountMap.set(targetRuntime.unitId, nextHitCount);
            return;
        }
        this._advancedHitCountMap.set(targetRuntime.unitId, 0);
        app.combatData.battleEffectSystem.applyControlEffect(
            'stun',
            0,
            this.configStunDuration,
            effectContext,
            targetNode,
        );
    }

    /** 校验进化技能控制效果配置 */
    private validateAdvancedConfig() {
        if (this.configSlowPercent < 0 || this.configSlowPercent > 100) {
            throw new Error(`[RabbitGun] 进化减速百分比必须在0到100之间: slowPercent=${this.configSlowPercent}`);
        }
        if (!Number.isInteger(this.configStunHitCount) || this.configStunHitCount <= 0) {
            throw new Error(`[RabbitGun] 进化眩晕触发次数必须为正整数: stunHitCount=${this.configStunHitCount}`);
        }
        if (this.configStunDuration <= 0) {
            throw new Error(`[RabbitGun] 进化眩晕时间必须大于0: stunDuration=${this.configStunDuration}`);
        }
        if (this.configDamageBonusWhenTargetStunnedPct < 0) {
            throw new Error(`[RabbitGun] 进化眩晕增伤百分比不能小于0: damageBonusPct=${this.configDamageBonusWhenTargetStunnedPct}`);
        }
    }

    /** 解析当前火焰命中的目标列表 */
    private resolveHitTargetList(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        castResult: BattleSkillCastResult,
    ) {
        /** 当前命中半径 */
        const hitRadius = this.buildHitRadius(
            skillSource,
            attributeStats,
            this.readLevelNumberConfigValue(this.configRadiusByLevel, skillSource.skillLevel, 'radiusByLevel'),
        );
        if (hitRadius <= 0) {
            throw new Error(`[RabbitGun] 火焰命中半径必须大于0: radius=${hitRadius}`);
        }
        /** 扇形单侧夹角 */
        const halfAngle = this.configAngle;
        if (halfAngle <= 0 || halfAngle > 180) {
            throw new Error(`[RabbitGun] 火焰扇形单侧夹角必须在0到180之间: angle=${halfAngle}`);
        }
        if (castResult.castDirection.lengthSqr() <= 0) {
            throw new Error(`[RabbitGun] 火焰缺少有效施法方向: skillId=${skillSource.skillId}`);
        }

        /** 当前目标节点列表 */
        const targetNodeList = this._hitTargetNodeList;
        targetNodeList.length = 0;
        /** 当前扇形范围候选单位列表 */
        const unitList = app.combatData.unitRegistrySystem.getUnitsNearTargetWorldPosition(
            castResult.centerWorldPosition,
            hitRadius,
            this._nearbyUnitRuntimeList,
        );
        for (let i = 0; i < unitList.length; i++) {
            /** 当前候选单位 */
            const unitRuntime = unitList[i];
            if (unitRuntime.campId === skillSource.campId) {
                continue;
            }
            if (!unitRuntime.node.active) {
                continue;
            }

            this.readUnitWorldPosition(unitRuntime, this._targetWorldPosition);
            const offsetX = this._targetWorldPosition.x - castResult.centerWorldPosition.x;
            const offsetY = this._targetWorldPosition.y - castResult.centerWorldPosition.y;
            const distance = Math.sqrt(offsetX * offsetX + offsetY * offsetY);
            if (distance > hitRadius) {
                continue;
            }
            if (distance <= 0) {
                targetNodeList.push(unitRuntime.node);
                continue;
            }

            /** 目标相对施法方向的有符号角度 */
            const signedAngle = Math.atan2(
                castResult.castDirection.x * offsetY - castResult.castDirection.y * offsetX,
                offsetX * castResult.castDirection.x + offsetY * castResult.castDirection.y,
            ) * RADIAN_TO_DEGREE;
            if (signedAngle < -halfAngle || signedAngle > halfAngle) {
                continue;
            }
            targetNodeList.push(unitRuntime.node);
        }
        return targetNodeList;
    }

    /** 构建火焰命中半径 */
    private buildHitRadius(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        hitRadius: number,
    ) {
        return attributeStats.buildSkillRangeValue(hitRadius, skillSource.skillPreview);
    }

    /** 尝试解析当前火焰优先方向 */
    private tryResolvePreferredDirection(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        this.readCasterWorldPosition(skillSource, this._casterWorldPosition);
        /** 索敌范围 */
        const searchRange = this.buildSearchRange(skillSource);
        /** 当前最近目标 */
        const targetNode = app.combatData.unitRegistrySystem.findNearestEnemyNodeByPosition(
            this._casterWorldPosition,
            skillSource.campId,
            searchRange,
        );
        if (targetNode !== null) {
            this.readTargetWorldPosition(targetNode, this._targetWorldPosition);
            Vec3.subtract(this._desiredDirection, this._targetWorldPosition, this._casterWorldPosition);
            if (this._desiredDirection.lengthSqr() > 0) {
                this._desiredDirection.normalize();
                this._castResult.targetNode = targetNode;
                this._castResult.targetWorldPosition.set(this._targetWorldPosition);
                return true;
            }
        }

        this._joystickDirection.set(app.combatData.joystickData.joystickDir);
        if (this._joystickDirection.lengthSqr() > 0) {
            this._joystickDirection.normalize();
            this._lastJoystickDirection.set(this._joystickDirection);
            this._desiredDirection.set(this._joystickDirection);
            this._castResult.targetNode = null;
            this._castResult.targetWorldPosition.set(this._casterWorldPosition);
            this._castResult.targetWorldPosition.add(this._joystickDirection);
            return true;
        }

        if (this._lastJoystickDirection.lengthSqr() > 0) {
            this._desiredDirection.set(this._lastJoystickDirection);
            this._castResult.targetNode = null;
            this._castResult.targetWorldPosition.set(this._casterWorldPosition);
            this._castResult.targetWorldPosition.add(this._lastJoystickDirection);
            return true;
        }

        this._desiredDirection.set(DEFAULT_FLAME_DIRECTION_X, DEFAULT_FLAME_DIRECTION_Y, 0);
        this._castResult.targetNode = null;
        this._castResult.targetWorldPosition.set(this._casterWorldPosition);
        this._castResult.targetWorldPosition.add(this._desiredDirection);
        return true;
    }

    /** 创建火焰特效节点 */
    private async createEffectNode(skillSource: BattleSkillSourceRuntime, finalHitRadius: number) {
        /** 玩家身体背层节点 */
        const bodyBackNode = app.combatData.heroData.bodyBack;
        if (!bodyBackNode) {
            throw new Error('[RabbitGun] 玩家 bodyBack 节点未初始化');
        }

        await this.ensureSustainEffectPoolRegistered(skillSource.skillId);
        const effectNode = await app.objectPoolManager.spawnAndInit(
            this.buildSustainEffectPoolKey(skillSource.skillId),
            null,
            app.combatData.worldRoot.effectRoot,
        );
        effectNode.active = true;
        const effectScale = this.buildSectorEffectScale(finalHitRadius);
        effectNode.setScale(effectScale, effectScale, effectScale);
        this.syncEffectWorldPosition(effectNode, bodyBackNode);
        this.playEffectAnimation(effectNode);
        return effectNode;
    }

    /** 确保持续喷射特效对象池已注册 */
    private async ensureSustainEffectPoolRegistered(skillId: number) {
        const poolKey = this.buildSustainEffectPoolKey(skillId);
        if (this._registeredSustainEffectPoolKeySet.has(poolKey)) {
            return;
        }
        let prefabPath = '';
        if (skillId === RABBIT_GUN_SKILL_ID) {
            prefabPath = RABBIT_GUN_EFFECT_PREFAB_PATH;
        }
        else if (skillId === RABBIT_GUN_ADVANCED_SKILL_ID) {
            prefabPath = RABBIT_GUN_ADVANCED_EFFECT_PREFAB_PATH;
        }
        else {
            throw new Error(`[RabbitGun] 不支持的持续喷射特效技能编号: skillId=${skillId}`);
        }
        await app.objectPoolManager.registerConfigByPath(
            poolKey,
            prefabPath,
            SUSTAIN_EFFECT_WARM_COUNT,
            SUSTAIN_EFFECT_MAX_COUNT,
            RABBIT_GUN_BUNDLE,
        );
        this._registeredSustainEffectPoolKeySet.add(poolKey);
    }

    /** 构建持续喷射特效对象池键 */
    private buildSustainEffectPoolKey(skillId: number) {
        return `skill_${skillId}_rabbitGun_sustainEffect`;
    }

    /** 构建扇形区域特效缩放 */
    private buildSectorEffectScale(finalHitRadius: number) {
        if (finalHitRadius <= 0) {
            throw new Error(`[RabbitGun] 扇形最终命中半径必须大于0: radius=${finalHitRadius}`);
        }
        return finalHitRadius / SECTOR_EFFECT_BASE_RADIUS;
    }

    /** 刷新火焰特效朝向 */
    private refreshEffectDirection(effectNode: Node, castDirection: Vec3) {
        if (castDirection.lengthSqr() <= 0) {
            effectNode.active = false;
            return;
        }
        effectNode.active = true;
        effectNode.angle = Math.atan2(castDirection.y, castDirection.x) * 180 / Math.PI + 180;
    }

    /** 同步火焰特效到挂点世界坐标 */
    private syncEffectWorldPosition(effectNode: Node, bodyBackNode: Node) {
        bodyBackNode.getWorldPosition(this._targetWorldPosition);
        effectNode.setWorldPosition(this._targetWorldPosition);
    }

    /** 加载火焰特效预制体 */

    /** 播放火焰特效动画 */
    private playEffectAnimation(effectNode: Node) {
        const animation = effectNode.getComponent(Animation);
        if (animation === null) {
            return;
        }
        animation.play();
    }

    /** 让当前方向平滑转向目标方向 */
    private rotateCurrentDirectionToward(targetDirection: Vec3, deltaSeconds: number) {
        if (targetDirection.lengthSqr() <= 0) {
            return;
        }
        if (this._currentDirection.lengthSqr() <= 0) {
            this._currentDirection.set(targetDirection);
            return;
        }

        const currentAngle = Math.atan2(this._currentDirection.y, this._currentDirection.x) * RADIAN_TO_DEGREE;
        const targetAngle = Math.atan2(targetDirection.y, targetDirection.x) * RADIAN_TO_DEGREE;
        const maxStep = FLAME_ROTATE_SPEED_DEGREE * deltaSeconds;
        const deltaAngle = this.clampSignedAngle(targetAngle - currentAngle);
        if (Math.abs(deltaAngle) <= maxStep) {
            this._currentDirection.set(targetDirection);
            return;
        }

        const nextAngle = currentAngle + Math.sign(deltaAngle) * maxStep;
        this._currentDirection.set(
            Math.cos(nextAngle * DEGREE_TO_RADIAN),
            Math.sin(nextAngle * DEGREE_TO_RADIAN),
            0,
        );
    }

    /** 同步当前施法结果方向 */
    private syncCurrentCastResultDirection() {
        if (this._currentDirection.lengthSqr() <= 0) {
            this._castResult.castDirection.set(0, 0, 0);
            return;
        }
        this._castResult.castDirection.set(this._currentDirection);
    }

    /** 把任意角度差归一到 [-180, 180] */
    private clampSignedAngle(angle: number) {
        let result = angle;
        while (result > 180) {
            result -= 360;
        }
        while (result < -180) {
            result += 360;
        }
        return result;
    }

    /** 构建伤害间隔 */
    private buildTickInterval(waveInterval: number) {
        if (waveInterval <= 0) {
            throw new Error(`[RabbitGun] 火焰伤害间隔必须大于0: waveInterval=${waveInterval}`);
        }
        return waveInterval;
    }

    /** 构建持续时间 */
    private buildDuration(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        duration: number,
    ) {
        if (duration <= 0) {
            throw new Error(`[RabbitGun] 火焰持续时间必须大于0: duration=${duration}`);
        }
        return attributeStats.buildSkillDurationValue(skillSource.skillPreview, duration);
    }

    /** 构建自动冷却 */
    private buildCooldownDuration(skillSource: BattleSkillSourceRuntime) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[RabbitGun] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        const baseCooldown = this.readLevelNumberConfigValue(this.configCooldownByLevel, skillSource.skillLevel, 'cooldownByLevel');
        if (baseCooldown < 0) {
            throw new Error(`[RabbitGun] 技能冷却时间不能小于0: cooldown=${baseCooldown}`);
        }
        if (baseCooldown <= 0) {
            return 0;
        }
        return attributeStats.buildActiveSkillCooldown(baseCooldown, skillSource.skillPreview);
    }

    /** 构建最小半径 */
    private buildMinRadius(minRadius: number) {
        if (minRadius < 0) {
            throw new Error(`[RabbitGun] 火焰最小半径不能小于0: minRadius=${minRadius}`);
        }
        return minRadius;
    }

    /** 构建索敌范围 */
    private buildSearchRange(skillSource: BattleSkillSourceRuntime) {
        /** 基础索敌范围 */
        const baseSearchRange = this.configSearchRange;
        if (baseSearchRange <= 0) {
            throw new Error(`[RabbitGun] 火焰索敌范围必须大于0: skillId=${skillSource.skillId}, range=${baseSearchRange}`);
        }
        return baseSearchRange;
    }

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(skillSource: BattleSkillSourceRuntime, out: Vec3) {
        /** 施法者运行时 */
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[RabbitGun] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        this.readUnitWorldPosition(casterRuntime, out);
    }

    /** 读取目标世界坐标 */
    private readTargetWorldPosition(targetNode: Node, out: Vec3) {
        /** 目标运行时 */
        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (targetRuntime !== null) {
            this.readUnitWorldPosition(targetRuntime, out);
            return;
        }
        targetNode.getWorldPosition(out);
    }

    /** 读取单位世界坐标 */
    private readUnitWorldPosition(unitRuntime: BattleUnitRuntime, out: Vec3) {
        if (unitRuntime.body !== null) {
            if (!unitRuntime.body.isValid) {
                app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(unitRuntime.node, out);
                return;
            }
            unitRuntime.body.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(unitRuntime.node, out);
    }

    /** 获取支持战斗属性计算的数值脚本 */
    private getAttributeStats(stats: unknown, skillId: number) {
        if (!(stats instanceof BattleAttributeStats)) {
            throw new Error(`[RabbitGun] 技能施法者数值脚本不支持战斗属性计算: skillId=${skillId}`);
        }
        return stats as BattleAttributeStats;
    }

    /** 判断自动循环是否仍然有效 */
    private isAutoCastLoopActive(skillSource: BattleSkillSourceRuntime, loopVersion: number) {
        if (!skillSource.isAutoCastAllowed()) {
            return false;
        }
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
