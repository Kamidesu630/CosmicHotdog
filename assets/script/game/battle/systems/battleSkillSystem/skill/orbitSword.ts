import { _decorator, instantiate, Node, Prefab, tween, UITransform, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleUnitRuntime } from '../../unitRegistrySystem';
import { BattleSkillCastResult, BattleSkillSourceRuntime } from './baseSkillConfig';
import { BaseWeaponSkillConfig } from './baseWeaponSkillConfig';

const { ccclass } = _decorator;

/** 环绕剑固定半径，与原预制体偏移一致，托管共用真实攻击距离 */
export const ORBIT_SWORD_ORBIT_RADIUS = 79.022;

/** 普通环绕剑技能编号 */
const ORBIT_SWORD_SKILL_ID = 1005;

/** 进化环绕剑技能编号 */
const ADVANCED_ORBIT_SWORD_SKILL_ID = 10005;

/** 永久持续时间标记 */
const PERMANENT_ORBIT_SWORD_DURATION = -1;

/** 技能资源分包 */
const ORBIT_SWORD_BUNDLE = 'skill';

/** 环绕剑表现资源路径 */
const ORBIT_SWORD_EFFECT_PREFAB_PATH = 'heroSkill/weapon/orbitSword/prefab/followerSword';

/** 环绕剑刷新步长秒数 */
const ORBIT_SWORD_UPDATE_INTERVAL = 1 / 60;
/** 环绕剑每秒旋转角速度 */
const ORBIT_SWORD_ROTATE_SPEED = 360;
/** 环绕剑出场缩放时长 */
const ORBIT_SWORD_SCALE_IN_DURATION = 0.25;
/** 环绕剑命中胶囊总宽度 */
const ORBIT_SWORD_HIT_WIDTH = 10;
/** 环绕剑两次命中检查间隔角度 */
const ORBIT_SWORD_HIT_CHECK_ANGLE_STEP = 12;
/** 剑身图片高度额外长度 */
const ORBIT_SWORD_IMAGE_HEIGHT_OFFSET = 0;

interface OrbitSwordInstance {
    /** 单把剑根节点 */
    rootNode: Node;
    /** 真正带半径偏移的剑节点 */
    swordNode: Node;
    /** 剑身图片节点 */
    imageNode: Node;
    /** 上一轮命中检查线段起点世界坐标 */
    previousHitSegmentStartWorldPosition: Vec3;
    /** 上一轮命中检查线段终点世界坐标 */
    previousHitSegmentEndWorldPosition: Vec3;
    /** 是否已经记录上一轮命中检查线段 */
    hasPreviousHitSegment: boolean;
    /** 当前是否已经出场 */
    isSpawned: boolean;
    /** 当前一圈内已经命中的目标编号集合 */
    hitUnitIdSet: Set<number>;
    /** 自本圈开始后累计旋转角度 */
    rotationDegreeSinceHitReset: number;
    /** 自上次命中检查后累计旋转角度 */
    rotationDegreeSinceHitCheck: number;
}

/** 旋风切割技能脚本执行器 */
@ccclass('OrbitSword')
export class OrbitSword extends BaseWeaponSkillConfig {
    /** 环绕剑表现预制体缓存 */
    private _swordEffectPrefab: Prefab = null;

    /** 每级飞剑数量 */
    public configSwordCountByLevel: number[] = [];

    /** 是否为永久环绕的进化武器 */
    public configIsAdvancedWeapon: boolean = false;

    /** 进化武器单次命中的击退距离 */
    public configKnockbackDistance: number = 0;

    /** 进化武器单次击退的完成时长 */
    public configKnockbackDuration: number = 0;

    /** 单次命中附加的减速百分比 */
    public configSlowPercent: number = 0;

    /** 命中减速持续秒数，同来源再次命中刷新 */
    public configSlowDuration: number = 0;

    /** 每级持续时间 */
    public configDurationByLevel: number[] = [];

    /** 单次命中直径 */
    public configHitDiameter: number = 0;
    /** 普通剑每级命中直径 */
    public configHitDiameterByLevel: number[] = [];
    /** 普通剑每级旋转角速度 */
    public configRotateSpeedByLevel: number[] = [];
    /** 本轮旋转速度快照 */
    private _rotateSpeed = ORBIT_SWORD_ROTATE_SPEED;

    /** 剑世界坐标缓存 */
    private _swordWorldPosition: Vec3 = new Vec3();

    /** 剑命中线段终点世界坐标缓存 */
    private _swordHitEndWorldPosition: Vec3 = new Vec3();

    /** 剑命中线段终点本地坐标缓存 */
    private _swordHitEndLocalPosition: Vec3 = new Vec3();

    /** 候选目标世界坐标缓存 */
    private _targetWorldPosition: Vec3 = new Vec3();

    /** 击退方向缓存 */
    private _knockbackDirection: Vec3 = new Vec3();

    /** 命中目标列表复用缓存 */
    private _targetRuntimeList: BattleUnitRuntime[] = [];

    /** 空间哈希候选目标列表复用缓存 */
    private _nearbyUnitRuntimeList: BattleUnitRuntime[] = [];

    /** 自动施法结果缓存 */
    private _autoCastResult: BattleSkillCastResult;

    /** 当前自动循环版本号 */
    private _autoCastLoopVersion: number = 0;

    /** 当前是否正在自动施法 */
    private _isAutoCasting: boolean = false;

    /** 当前是否待立即重置并重放 */
    private _pendingImmediateRecast: boolean = false;

    constructor() {
        super();
        this._autoCastResult = {
            centerNode: null,
            centerWorldPosition: new Vec3(),
            targetNode: null,
            targetWorldPosition: new Vec3(),
            castDirection: new Vec3(1, 0, 0),
        };
    }

    /** 按技能编号初始化表外固定配置 */
    public initializeSkillConfig(skillId: number) {
        if (skillId === ORBIT_SWORD_SKILL_ID) {
            this.configDesc = '在自身周围召唤环绕飞剑，对靠近的目标造成伤害。';
            this.configCooldownByLevel = [3];
            this.configDamageByLevel = [50, 50, 55, 55, 60];
            this.configSwordCountByLevel = [2, 3, 4, 5, 6];
            this.configIsAdvancedWeapon = false;
            this.configDurationByLevel = [7, 8, 8, 9, 9];
            return;
        }
        if (skillId === ADVANCED_ORBIT_SWORD_SKILL_ID) {
            this.configDesc = '永久环绕飞剑旋转切割，对命中目标造成伤害并击退。';
            this.configCooldownByLevel = [3];
            this.configDamageByLevel = [50, 50, 55, 55, 60];
            this.configSwordCountByLevel = [6];
            this.configIsAdvancedWeapon = true;
            this.configDurationByLevel = [PERMANENT_ORBIT_SWORD_DURATION];
            return;
        }
        throw new Error(`[OrbitSword] 不支持的技能编号: skillId=${skillId}`);
    }

    /** 当前技能是否由脚本自管自动循环 */
    public isSelfManagedAutoSkill() {
        return true;
    }

    /** 注册后启动自动循环 */
    public async onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        this._swordEffectPrefab = await app.loadResMgr.loadAsset<Prefab>(
            ORBIT_SWORD_EFFECT_PREFAB_PATH,
            Prefab,
            ORBIT_SWORD_BUNDLE,
        );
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

    /** 注销时停止自动循环 */
    public onSkillSourceUnregistered(skillSource: BattleSkillSourceRuntime) {

        this._autoCastLoopVersion += 1;
        this._isAutoCasting = false;
    }

    /** 执行一次环绕剑技能 */
    protected async castWeaponSkill(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
    ) {
        this._pendingImmediateRecast = false;
        this._rotateSpeed = this.configIsAdvancedWeapon ? ORBIT_SWORD_ROTATE_SPEED
            : this.readLevelNumberConfigValue(this.configRotateSpeedByLevel, skillSource.skillLevel, 'rotateSpeedByLevel');
        app.audioMgr.playOrbitSwordHitClip();

        /** 玩家身体背层节点 */
        const bodyBackNode = app.combatData.heroData.bodyBack;
        if (bodyBackNode === null) {
            throw new Error('[OrbitSword] 玩家 bodyBack 节点未初始化');
        }

        /** 施法者运行时 */
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[OrbitSword] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }

        /** 施法者属性脚本 */
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        this._castEquipmentVersion = attributeStats.weaponEquipmentVersion;
        /** 本轮角速度，后续旋转和命中采样共用 */
        this._equipmentRotateSpeed = this._rotateSpeed * (1 + attributeStats.readWeaponEquipmentEffect(skillSource.skillId, 'swordSpeed') / 100);
        /** 最终剑数量 */
        const swordCount = this.buildSwordCount(
            skillSource,
            attributeStats,
            this.readLevelNumberConfigValue(this.configSwordCountByLevel, skillSource.skillLevel, 'swordCountByLevel'),
        );
        /** 最终持续时间 */
        const duration = this.buildDuration(
            skillSource,
            attributeStats,
            this.readLevelNumberConfigValue(this.configDurationByLevel, skillSource.skillLevel, 'durationByLevel'),
        );
        /** 当前是否永久环绕 */
        const isPermanent = duration === PERMANENT_ORBIT_SWORD_DURATION;
        /** 命中效果列表 */
        const effectList = [attributeStats.buildSkillDamageEffect(skillSource.skillRuntimeConfig,
            this.readLevelNumberConfigValue(this.configDamageByLevel, skillSource.skillLevel, 'damageByLevel'))];
        if (this.configSlowPercent > 0) {
            effectList.push({ effectId: 0, name: '飞剑减速', effectKey: 'slow', value: this.configSlowPercent,
                duration: this.configSlowDuration });
        }
        /** 效果上下文 */
        const effectContext: EffectApplyContext = {
            sourceType: 'skill',
            sourceId: skillSource.skillId,
            casterNode: skillSource.casterNode,
        };
        /** 环绕根节点 */
        const orbitRootNode = new Node('orbitSwordRoot');
        orbitRootNode.parent = bodyBackNode;
        orbitRootNode.active = true;
        orbitRootNode.angle = 0;
        orbitRootNode.setPosition(0, 0, 0);
        orbitRootNode.setScale(1, 1, 1);

        /** 当前全部环绕剑实例 */
        const swordInstanceList = this.createSwordInstanceList(
            orbitRootNode,
            this._swordEffectPrefab,
            swordCount,
        );
        /** 固定环绕半径 */
        const baseOrbitRadius = ORBIT_SWORD_ORBIT_RADIUS;
        this.applyOrbitRadius(swordInstanceList, baseOrbitRadius);
        /** 基础命中直径 */
        const baseHitDiameter = this.configIsAdvancedWeapon ? this.configHitDiameter
            : this.readLevelNumberConfigValue(this.configHitDiameterByLevel, skillSource.skillLevel, 'hitDiameterByLevel');
        /** 最终命中直径 */
        const hitDiameter = this.buildHitDiameter(skillSource, attributeStats, baseHitDiameter);
        this.applySwordHitDiameter(swordInstanceList, hitDiameter);

        /** 相邻两把剑的基础夹角 */
        const angleStep = 360 / swordCount;
        /** 相邻两把剑的出场间隔 */
        const spawnInterval = this.buildSpawnInterval(angleStep);

        /** 已累计持续时间 */
        let elapsedDuration = 0;
        /** 下一把剑出场时间 */
        let nextSpawnTime = spawnInterval;
        /** 下一把待出场剑索引 */
        let nextSpawnIndex = 1;

        try {
            this.spawnSingleSword(swordInstanceList[0]);
            while (isPermanent || elapsedDuration <= duration) {
                const deltaSeconds = await this.waitForSecondsAndMeasure(ORBIT_SWORD_UPDATE_INTERVAL);
                if (deltaSeconds < 0) {
                    return;
                }
                elapsedDuration += deltaSeconds;
                if (this.hasSwordConfigChanged(skillSource, swordCount, hitDiameter)) {
                    this._pendingImmediateRecast = true;
                    return;
                }
                orbitRootNode.angle += this._equipmentRotateSpeed * deltaSeconds;

                while (nextSpawnIndex < swordInstanceList.length) {
                    if (elapsedDuration < nextSpawnTime) {
                        break;
                    }
                    this.spawnSingleSword(swordInstanceList[nextSpawnIndex]);
                    nextSpawnIndex += 1;
                    nextSpawnTime = spawnInterval * nextSpawnIndex;
                }

                this.tryApplySwordHit(
                    skillSource,
                    effectList,
                    effectContext,
                    swordInstanceList,
                    hitDiameter,
                    deltaSeconds,
                );
            }
        } finally {
            if (orbitRootNode.isValid) {
                orbitRootNode.destroy();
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
            this._autoCastResult.centerNode = skillSource.casterNode;
            this._autoCastResult.targetNode = null;
            this._autoCastResult.targetWorldPosition.set(0, 0, 0);
            this._autoCastResult.castDirection.set(1, 0, 0);
            await this.cast(skillSource, this._autoCastResult);
            if (!this.isAutoCastLoopActive(skillSource, loopVersion)) {
                return;
            }
            if (this._pendingImmediateRecast) {
                this._pendingImmediateRecast = false;
                continue;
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

    /** 创建全部环绕剑实例 */
    private createSwordInstanceList(
        orbitRootNode: Node,
        swordPrefab: Prefab,
        swordCount: number,
    ) {
        /** 当前实例列表 */
        const swordInstanceList: OrbitSwordInstance[] = [];
        /** 单把剑角度步进 */
        const angleStep = 360 / swordCount;
        for (let i = 0; i < swordCount; i++) {
            /** 当前剑根节点 */
            const rootNode = instantiate(swordPrefab);
            rootNode.parent = orbitRootNode;
            rootNode.active = false;
            rootNode.angle = angleStep * i;
            rootNode.setPosition(0, 0, 0);
            rootNode.setScale(0, 0, 1);

            /** 当前剑表现节点 */
            const swordNode = rootNode.getChildByName('sword') as Node;
            /** 当前剑身图片节点 */
            const imageNode = swordNode.getChildByName('img') as Node;
            swordInstanceList.push({
                rootNode: rootNode,
                swordNode: swordNode,
                imageNode: imageNode,
                previousHitSegmentStartWorldPosition: new Vec3(),
                previousHitSegmentEndWorldPosition: new Vec3(),
                hasPreviousHitSegment: false,
                isSpawned: false,
                hitUnitIdSet: new Set(),
                rotationDegreeSinceHitReset: 0,
                rotationDegreeSinceHitCheck: 0,
            });
        }
        return swordInstanceList;
    }

    /** 应用最终环绕半径 */
    private applyOrbitRadius(swordInstanceList: OrbitSwordInstance[], orbitRadius: number) {
        for (let i = 0; i < swordInstanceList.length; i++) {
            const swordNode = swordInstanceList[i].swordNode;
            swordNode.setPosition(0, orbitRadius, 0);
        }
    }

    /** 应用命中直径并同步剑身图片高度 */
    private applySwordHitDiameter(
        swordInstanceList: OrbitSwordInstance[],
        hitDiameter: number,
    ) {
        for (let i = 0; i < swordInstanceList.length; i++) {
            const imageNode = swordInstanceList[i].imageNode;
            const imageTransform = imageNode.getComponent(UITransform) as UITransform;
            imageTransform.setContentSize(
                imageTransform.contentSize.width,
                // 抵消剑身贴图的局部缩放，使显示长度与剑节点下的判定长度一致。
                (hitDiameter + ORBIT_SWORD_IMAGE_HEIGHT_OFFSET) / imageNode.scale.y,
            );
        }
    }

    /** 让单把剑出场 */
    private spawnSingleSword(swordInstance: OrbitSwordInstance) {
        if (swordInstance.isSpawned) {
            return;
        }

        swordInstance.isSpawned = true;
        swordInstance.rootNode.active = true;
        swordInstance.rootNode.setScale(0, 0, 1);
        tween(swordInstance.rootNode)
            .to(ORBIT_SWORD_SCALE_IN_DURATION, {
                scale: new Vec3(1, 1, 1),
            })
            .start();
    }

    /** 尝试让已经出场的剑按每圈一次结算伤害 */
    private tryApplySwordHit(
        skillSource: BattleSkillSourceRuntime,
        effectList: EffectRuntime[],
        effectContext: EffectApplyContext,
        swordInstanceList: OrbitSwordInstance[],
        hitDiameter: number,
        deltaSeconds: number,
    ) {
        for (let i = 0; i < swordInstanceList.length; i++) {
            /** 当前剑实例 */
            const swordInstance = swordInstanceList[i];
            if (!swordInstance.isSpawned) {
                continue;
            }

            this.updateSwordHitCycle(swordInstance, deltaSeconds);
            swordInstance.rotationDegreeSinceHitCheck += this._equipmentRotateSpeed * deltaSeconds;
            swordInstance.swordNode.getWorldPosition(this._swordWorldPosition);
            this._swordHitEndLocalPosition.set(0, hitDiameter, 0);
            Vec3.transformMat4(
                this._swordHitEndWorldPosition,
                this._swordHitEndLocalPosition,
                swordInstance.swordNode.worldMatrix,
            );
            if (!swordInstance.hasPreviousHitSegment) {
                swordInstance.previousHitSegmentStartWorldPosition.set(this._swordWorldPosition);
                swordInstance.previousHitSegmentEndWorldPosition.set(this._swordHitEndWorldPosition);
                swordInstance.hasPreviousHitSegment = true;
                swordInstance.rotationDegreeSinceHitCheck = 0;
                continue;
            }
            if (swordInstance.rotationDegreeSinceHitCheck < ORBIT_SWORD_HIT_CHECK_ANGLE_STEP) {
                continue;
            }
            swordInstance.rotationDegreeSinceHitCheck %= ORBIT_SWORD_HIT_CHECK_ANGLE_STEP;
            /** 当前命中胶囊内的目标列表 */
            const targetRuntimeList = this.findEnemyListInSwordSweepCapsule(
                skillSource.campId,
                this._swordWorldPosition,
                this._swordHitEndWorldPosition,
                swordInstance,
            );
            /** 本圈已经命中的目标编号集合 */
            const hitUnitIdSet = swordInstance.hitUnitIdSet;
            for (let j = 0; j < targetRuntimeList.length; j++) {
                /** 当前接触目标 */
                const targetRuntime = targetRuntimeList[j];
                if (hitUnitIdSet.has(targetRuntime.unitId)) {
                    continue;
                }
                hitUnitIdSet.add(targetRuntime.unitId);
                app.combatData.battleEffectSystem.applyEffectList(effectList, effectContext, targetRuntime.node, targetRuntime);
                if (this.configKnockbackDistance > 0) {
                    this.applySwordKnockback(targetRuntime);
                }
            }
            swordInstance.previousHitSegmentStartWorldPosition.set(this._swordWorldPosition);
            swordInstance.previousHitSegmentEndWorldPosition.set(this._swordHitEndWorldPosition);
            swordInstance.hasPreviousHitSegment = true;
        }
    }

    /** 推进单把剑的命中周期 */
    private updateSwordHitCycle(swordInstance: OrbitSwordInstance, deltaSeconds: number) {
        swordInstance.rotationDegreeSinceHitReset += this._equipmentRotateSpeed * deltaSeconds;
        if (swordInstance.rotationDegreeSinceHitReset < 360) {
            return;
        }
        swordInstance.rotationDegreeSinceHitReset %= 360;
        swordInstance.hitUnitIdSet.clear();
    }

    /** 查找当前剑扫掠胶囊内全部敌人 */
    private findEnemyListInSwordSweepCapsule(
        campId: number,
        segmentStartWorldPosition: Vec3,
        segmentEndWorldPosition: Vec3,
        swordInstance: OrbitSwordInstance,
    ) {
        /** 胶囊半径 */
        const hitRadius = ORBIT_SWORD_HIT_WIDTH * 0.5;
        /** 候选范围半径 */
        const queryRadius = this.buildSwordHitQueryRadius(
            segmentStartWorldPosition,
            segmentEndWorldPosition,
            swordInstance,
            hitRadius,
        );
        /** 剑周围候选单位列表 */
        const unitList = app.combatData.unitRegistrySystem.getUnitsNearTargetWorldPosition(
            segmentStartWorldPosition,
            queryRadius,
            this._nearbyUnitRuntimeList,
        );
        /** 当前命中目标列表 */
        const targetRuntimeList = this._targetRuntimeList;
        targetRuntimeList.length = 0;
        for (let i = 0; i < unitList.length; i++) {
            /** 当前候选单位 */
            const unitRuntime = unitList[i];
            if (unitRuntime.campId === campId) {
                continue;
            }
            if (!unitRuntime.node.active) {
                continue;
            }

            this.readUnitWorldPosition(unitRuntime, this._targetWorldPosition);
            if (!this.isWorldPositionInSwordHitSweepCapsule(
                this._targetWorldPosition,
                segmentStartWorldPosition,
                segmentEndWorldPosition,
                swordInstance,
                hitRadius,
            )) {
                continue;
            }
            targetRuntimeList.push(unitRuntime);
        }
        return targetRuntimeList;
    }

    /** 计算覆盖当前与上一轮命中检查线段的候选范围半径 */
    private buildSwordHitQueryRadius(
        segmentStartWorldPosition: Vec3,
        segmentEndWorldPosition: Vec3,
        swordInstance: OrbitSwordInstance,
        hitRadius: number,
    ) {
        let queryRadius = Vec3.distance(segmentStartWorldPosition, segmentEndWorldPosition);
        if (swordInstance.hasPreviousHitSegment) {
            queryRadius = Math.max(
                queryRadius,
                Vec3.distance(segmentStartWorldPosition, swordInstance.previousHitSegmentStartWorldPosition),
                Vec3.distance(segmentStartWorldPosition, swordInstance.previousHitSegmentEndWorldPosition),
            );
        }
        return queryRadius + hitRadius;
    }

    /** 判断世界坐标是否位于剑的扫掠命中胶囊内 */
    private isWorldPositionInSwordHitSweepCapsule(
        worldPosition: Vec3,
        segmentStartWorldPosition: Vec3,
        segmentEndWorldPosition: Vec3,
        swordInstance: OrbitSwordInstance,
        hitRadius: number,
    ) {
        if (!swordInstance.hasPreviousHitSegment) {
            return this.isWorldPositionInSwordHitCapsule(
                worldPosition,
                segmentStartWorldPosition,
                segmentEndWorldPosition,
                hitRadius,
            );
        }
        const previousStartWorldPosition = swordInstance.previousHitSegmentStartWorldPosition;
        const previousEndWorldPosition = swordInstance.previousHitSegmentEndWorldPosition;
        if (this.isWorldPositionInConvexQuadrilateral(
            worldPosition,
            previousStartWorldPosition,
            previousEndWorldPosition,
            segmentEndWorldPosition,
            segmentStartWorldPosition,
        )) {
            return true;
        }
        if (this.isWorldPositionInSwordHitCapsule(
            worldPosition,
            previousStartWorldPosition,
            previousEndWorldPosition,
            hitRadius,
        )) {
            return true;
        }
        if (this.isWorldPositionInSwordHitCapsule(
            worldPosition,
            previousEndWorldPosition,
            segmentEndWorldPosition,
            hitRadius,
        )) {
            return true;
        }
        if (this.isWorldPositionInSwordHitCapsule(
            worldPosition,
            segmentEndWorldPosition,
            segmentStartWorldPosition,
            hitRadius,
        )) {
            return true;
        }
        return this.isWorldPositionInSwordHitCapsule(
            worldPosition,
            segmentStartWorldPosition,
            previousStartWorldPosition,
            hitRadius,
        );
    }

    /** 判断世界坐标是否位于凸四边形内 */
    private isWorldPositionInConvexQuadrilateral(
        worldPosition: Vec3,
        pointA: Vec3,
        pointB: Vec3,
        pointC: Vec3,
        pointD: Vec3,
    ) {
        const crossAB = this.getPointToLineCross(worldPosition, pointA, pointB);
        const crossBC = this.getPointToLineCross(worldPosition, pointB, pointC);
        const crossCD = this.getPointToLineCross(worldPosition, pointC, pointD);
        const crossDA = this.getPointToLineCross(worldPosition, pointD, pointA);
        const isAllClockwise = crossAB <= 0 && crossBC <= 0 && crossCD <= 0 && crossDA <= 0;
        if (isAllClockwise) {
            return true;
        }
        return crossAB >= 0 && crossBC >= 0 && crossCD >= 0 && crossDA >= 0;
    }

    /** 计算点相对二维有向线段的叉积 */
    private getPointToLineCross(worldPosition: Vec3, segmentStartWorldPosition: Vec3, segmentEndWorldPosition: Vec3) {
        return (segmentEndWorldPosition.x - segmentStartWorldPosition.x) * (worldPosition.y - segmentStartWorldPosition.y)
            - (segmentEndWorldPosition.y - segmentStartWorldPosition.y) * (worldPosition.x - segmentStartWorldPosition.x);
    }

    /** 判断世界坐标是否位于剑的命中胶囊内 */
    private isWorldPositionInSwordHitCapsule(
        worldPosition: Vec3,
        segmentStartWorldPosition: Vec3,
        segmentEndWorldPosition: Vec3,
        hitRadius: number,
    ) {
        const segmentX = segmentEndWorldPosition.x - segmentStartWorldPosition.x;
        const segmentY = segmentEndWorldPosition.y - segmentStartWorldPosition.y;
        const segmentZ = segmentEndWorldPosition.z - segmentStartWorldPosition.z;
        const offsetX = worldPosition.x - segmentStartWorldPosition.x;
        const offsetY = worldPosition.y - segmentStartWorldPosition.y;
        const offsetZ = worldPosition.z - segmentStartWorldPosition.z;
        const segmentLengthSqr = segmentX * segmentX + segmentY * segmentY + segmentZ * segmentZ;
        let progress = 0;
        if (segmentLengthSqr > 0) {
            progress = (offsetX * segmentX + offsetY * segmentY + offsetZ * segmentZ) / segmentLengthSqr;
            progress = Math.max(0, Math.min(1, progress));
        }
        const nearestX = segmentStartWorldPosition.x + segmentX * progress;
        const nearestY = segmentStartWorldPosition.y + segmentY * progress;
        const nearestZ = segmentStartWorldPosition.z + segmentZ * progress;
        const distanceX = worldPosition.x - nearestX;
        const distanceY = worldPosition.y - nearestY;
        const distanceZ = worldPosition.z - nearestZ;
        return distanceX * distanceX + distanceY * distanceY + distanceZ * distanceZ <= hitRadius * hitRadius;
    }

    /** 对环绕剑命中的敌人施加击退 */
    private applySwordKnockback(targetRuntime: BattleUnitRuntime) {
        // 本次伤害可能已经击杀目标，死亡单位不再读取坐标或施加击退。
        if (!this.isSkillTargetActive(targetRuntime)) {
            return;
        }
        this.readUnitWorldPosition(targetRuntime, this._targetWorldPosition);
        Vec3.subtract(this._knockbackDirection, this._targetWorldPosition, this._swordWorldPosition);
        if (this._knockbackDirection.lengthSqr() === 0) this._knockbackDirection.set(1, 0, 0);
        app.combatData.battleEffectSystem.applyKnockbackEffect(
            this._knockbackDirection,
            this.configKnockbackDistance,
            this.configKnockbackDuration,
            targetRuntime.node,
        );
    }

    /** 本轮施法快照对应的装备批次 */
    private _castEquipmentVersion = 0;

    /** 本轮装备加成后的角速度，基础转速保持原配置 */
    private _equipmentRotateSpeed = this._rotateSpeed;

    /** 构建最终剑数量 */
    private buildSwordCount(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        swordCount: number,
    ) {
        const safeSwordCount = swordCount | 0;
        if (safeSwordCount <= 0) {
            throw new Error(`[OrbitSword] 环绕剑数量必须大于0: swordCount=${swordCount}`);
        }
        return attributeStats.buildSkillCountValue(skillSource.skillRuntimeConfig, safeSwordCount)
            + attributeStats.readWeaponEquipmentEffect(skillSource.skillId, 'swordCount');
    }

    /** 判断当前飞剑配置是否已发生变化 */
    private hasSwordConfigChanged(
        skillSource: BattleSkillSourceRuntime,
        currentSwordCount: number,
        currentHitDiameter: number,
    ) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[OrbitSword] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        const baseSwordCount = this.readLevelNumberConfigValue(this.configSwordCountByLevel, skillSource.skillLevel, 'swordCountByLevel');
        const latestSwordCount = this.buildSwordCount(skillSource, attributeStats, baseSwordCount);
        const latestHitDiameter = this.buildHitDiameter(skillSource, attributeStats, this.configIsAdvancedWeapon ? this.configHitDiameter
            : this.readLevelNumberConfigValue(this.configHitDiameterByLevel, skillSource.skillLevel, 'hitDiameterByLevel'));
        return attributeStats.weaponEquipmentVersion !== this._castEquipmentVersion
            || latestSwordCount !== currentSwordCount || latestHitDiameter !== currentHitDiameter
            || this._equipmentRotateSpeed !== this._rotateSpeed * (1 + attributeStats.readWeaponEquipmentEffect(skillSource.skillId, 'swordSpeed') / 100);
    }

    /** 构建最终命中直径 */
    private buildHitDiameter(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        hitDiameter: number,
    ) {
        if (hitDiameter <= 0) {
            throw new Error(`[OrbitSword] 环绕剑命中直径必须大于0: hitDiameter=${hitDiameter}`);
        }
        return attributeStats.buildSkillRangeValue(hitDiameter, skillSource.skillRuntimeConfig);
    }

    /** 构建最终持续时间 */
    private buildDuration(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        duration: number,
    ) {
        if (duration === PERMANENT_ORBIT_SWORD_DURATION) {
            return PERMANENT_ORBIT_SWORD_DURATION;
        }
        if (duration <= 0) {
            throw new Error(`[OrbitSword] 环绕剑持续时间必须为-1或大于0: duration=${duration}`);
        }
        return attributeStats.buildSkillDurationValue(skillSource.skillRuntimeConfig, duration);
    }

    /** 构建自动冷却 */
    private buildCooldownDuration(skillSource: BattleSkillSourceRuntime) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[OrbitSword] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        const baseCooldown = this.readLevelNumberConfigValue(this.configCooldownByLevel, skillSource.skillLevel, 'cooldownByLevel');
        if (baseCooldown < 0) {
            throw new Error(`[OrbitSword] 技能冷却时间不能小于0: cooldown=${baseCooldown}`);
        }
        if (baseCooldown <= 0) {
            return 0;
        }
        return attributeStats.buildActiveSkillCooldown(baseCooldown, skillSource.skillRuntimeConfig);
    }

    /** 按当前夹角与旋转速度换算出场间隔 */
    private buildSpawnInterval(angleStep: number) {
        if (angleStep <= 0) {
            throw new Error(`[OrbitSword] 环绕剑夹角必须大于0: angleStep=${angleStep}`);
        }
        return angleStep / this._equipmentRotateSpeed;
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
            throw new Error(`[OrbitSword] 技能施法者数值脚本不支持战斗属性计算: skillId=${skillId}`);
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
