import { _decorator, Animation, CCFloat, CCInteger, Enum, instantiate, Node, Prefab, Vec3 } from 'cc';
import app from '../../../../../app';
import { buildSkillPreviewEffectList } from '../../../../../cfg/prefabSkillRuntimeData';
import { resolveLevelNumberValue } from '../../../../../cfg/levelValueResolver';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleUnitRuntime } from '../../unitRegistrySystem';
import { BaseSkillConfig, BattleSkillCastResult, BattleSkillSourceRuntime } from './baseSkillConfig';

const { ccclass, property } = _decorator;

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

/** 技能释放模式配置 */
enum RabbitGunConfigCastMode {
    AUTO = 0,
    MANUAL = 1,
}

/** 兔兔机关枪技能脚本执行器 */
@ccclass('RabbitGun')
export class RabbitGun extends BaseSkillConfig {
    /** 技能编号 */
    @property({
        type: CCInteger,
        displayName: '技能编号',
        tooltip: '当前配置预制体对应的技能ID，仅用于配置预览',
    })
    public configSkillId: number = 8;

    /** 技能名称 */
    @property({
        displayName: '技能名称',
        tooltip: '用于策划识别当前技能配置',
    })
    public configSkillName: string = '兔兔机关枪';

    /** 技能图标路径 */
    @property({
        displayName: '技能图标路径',
        tooltip: '大厅或战斗界面的技能图标资源路径',
    })
    public configIconPath: string = 'icon/icon_common_weapon_6';

    /** 技能说明 */
    @property({
        displayName: '技能说明',
        multiline: true,
        tooltip: '用于直接对照文案与参数是否一致',
    })
    public configDesc: string = '每{triggerValue}秒，对前方扇形范围内的敌人造成伤害，持续{duration}秒。';

    /** 是否可升级 */
    @property({
        displayName: '是否可升级',
        tooltip: '当前技能是否允许在局内升级',
    })
    public configIsUpgrade: boolean = true;

    /** 释放模式 */
    @property({
        displayName: '释放模式',
        type: Enum(RabbitGunConfigCastMode),
        tooltip: '当前原型只保留自动与手动两种释放方式',
    })
    public configCastMode: RabbitGunConfigCastMode = RabbitGunConfigCastMode.AUTO;

    /** 图标资源分包 */
    @property({
        displayName: '图标分包',
        tooltip: '当前技能图标所在分包',
    })
    public configBundleName: string = 'common';

    /** 持续喷射特效预制体 */
    @property({
        type: Prefab,
        displayName: '持续喷射特效',
        tooltip: '拖入兔兔机关枪持续喷射时使用的表现预制体',
    })
    public configSustainEffectPrefab: Prefab | null = null;

    /** 触发技能特效预制体 */
    @property({
        type: Prefab,
        displayName: '触发技能特效',
        tooltip: '拖入兔兔机关枪开始释放时播放的起手特效预制体',
    })
    public configCastEffectPrefab: Prefab | null = null;

    /** 受影响基础属性编号列表 */
    @property({
        type: [CCInteger],
        displayName: '受影响基础属性ID',
        tooltip: '1 代表吃全部基础属性；当前沿用旧配表含义',
    })
    public configAffectedAttrIdList: number[] = [1];

    /** 受影响词条编号列表 */
    @property({
        type: [CCInteger],
        displayName: '受影响词条ID',
        tooltip: '当前技能会被这些武器词条放大或改变',
    })
    public configAffectedEntryIdList: number[] = [1, 3, 7, 8];

    /** 每级冷却时间 */
    @property({
        type: [CCFloat],
        displayName: '冷却时间',
        tooltip: '按技能等级配置的主动释放冷却秒数',
    })
    public configCooldownByLevel: number[] = [3, 3, 3, 3, 3];

    /** 每级基础伤害 */
    @property({
        type: [CCFloat],
        displayName: '伤害数值',
        tooltip: '每次喷射命中时使用的基础伤害',
    })
    public configDamageByLevel: number[] = [20, 45, 70, 95, 120];

    /** 自动索敌范围 */
    @property({
        type: CCFloat,
        displayName: '索敌范围',
        tooltip: '优先锁定最近敌人的最大搜索半径',
    })
    public configSearchRange: number = 400;

    /** 每级持续时间 */
    @property({
        type: [CCFloat],
        displayName: '持续时间',
        tooltip: '每次释放后持续喷射的时间',
    })
    public configDurationByLevel: number[] = [8, 8.5, 9, 9.5, 10];

    /** 伤害触发间隔 */
    @property({
        type: CCFloat,
        displayName: '伤害间隔',
        tooltip: '持续喷射期间每隔多久结算一次伤害',
    })
    public configTickInterval: number = 0.25;

    /** 每级扇形半径 */
    @property({
        type: [CCFloat],
        displayName: '扇形半径',
        tooltip: '技能命中扇形的外圈半径',
    })
    public configRadiusByLevel: number[] = [225, 275, 325, 375, 425];

    /** 扇形角度 */
    @property({
        type: CCFloat,
        displayName: '扇形角度',
        tooltip: '技能命中扇形的张角',
    })
    public configAngle: number = 60;

    /** 最小空心半径 */
    @property({
        type: CCFloat,
        displayName: '最小半径',
        tooltip: '靠近自身过近的目标不吃到火焰伤害',
    })
    public configMinRadius: number = 30;

    /** 火焰特效预制体缓存 */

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

    constructor() {
        super();
        this._castResult = {
            centerNode: null,
            centerWorldPosition: new Vec3(),
            targetNode: null,
            targetWorldPosition: new Vec3(),
            castDirection: new Vec3(),
        };
    }

    /** 当前技能是否由脚本自管自动循环 */
    public isSelfManagedAutoSkill() {
        return this.configCastMode === RabbitGunConfigCastMode.AUTO;
    }

    /** 注册后启动自动循环 */
    public async onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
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
        void skillSource;
        this._autoCastLoopVersion += 1;
        this._isAutoCasting = false;
    }

    /** 构建当前预制体配置快照，便于后续正式接入技能读取流程 */
    public buildPrefabConfigPreview() {
        return {
            skillId: this.configSkillId,
            skillName: this.configSkillName,
            iconPath: this.configIconPath,
            desc: this.configDesc,
            isUpgrade: this.configIsUpgrade,
            castMode: this.buildConfigCastModeName(),
            targetRelation: 'enemy',
            targetKey: 'nearestEnemy',
            triggerKey: 'activeCast',
            bundleName: this.configBundleName,
            sustainEffectPrefab: this.configSustainEffectPrefab,
            castEffectPrefab: this.configCastEffectPrefab,
            affectedAttrIdList: this.configAffectedAttrIdList.slice(),
            affectedEntryIdList: this.configAffectedEntryIdList.slice(),
            cooldownByLevel: this.configCooldownByLevel.slice(),
            damageByLevel: this.configDamageByLevel.slice(),
            searchRange: this.configSearchRange,
            durationByLevel: this.configDurationByLevel.slice(),
            tickInterval: this.configTickInterval,
            radiusByLevel: this.configRadiusByLevel.slice(),
            angle: this.configAngle,
            minRadius: this.configMinRadius,
        };
    }

    /** 把当前枚举释放模式转换成运行时更容易消费的字符串 */
    private buildConfigCastModeName() {
        if (this.configCastMode === RabbitGunConfigCastMode.MANUAL) {
            return 'manual';
        }
        return 'auto';
    }

    /** 执行火焰喷射 */
    public async cast(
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
        /** 特效节点 */
        const effectNode = await this.createEffectNode(skillSource);
        /** 特效挂点节点 */
        const effectRootNode = app.combatData.heroData.effectNode;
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

                this.syncEffectWorldPosition(effectNode, effectRootNode);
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
                this.applyFlameDamage(skillSource, this._castResult, minRadius);
                if (elapsedDuration >= duration) {
                    return;
                }
            }
        } finally {
            if (effectNode !== null) {
                if (effectNode.isValid) {
                    effectNode.destroy();
                }
            }
        }
    }

    /** 自动释放循环 */
    private async runAutoCastLoop(skillSource: BattleSkillSourceRuntime, loopVersion: number) {
        while (this.isAutoCastLoopActive(skillSource, loopVersion)) {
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
            const hasWaitCompleted = await this.waitForSeconds(cooldownSeconds);
            if (!hasWaitCompleted) {
                return;
            }
        }
    }

    /** 执行单次火焰伤害 */
    private applyFlameDamage(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        minRadius: number,
    ) {
        const effectList = buildSkillPreviewEffectList(skillSource.skillPreview, skillSource.skillLevel);
        /** 命中目标列表 */
        const targetNodeList = this.resolveHitTargetList(skillSource, castResult);
        /** 效果上下文 */
        const effectContext: EffectApplyContext = {
            sourceType: 'skill',
            sourceId: skillSource.skillId,
            casterNode: skillSource.casterNode,
        };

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
        }
    }

    /** 解析当前火焰命中的目标列表 */
    private resolveHitTargetList(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        /** 当前命中半径 */
        const hitRadius = this.readLevelNumberConfigValue(this.configRadiusByLevel, skillSource.skillLevel, 'radiusByLevel');
        if (hitRadius <= 0) {
            throw new Error(`[RabbitGun] 火焰命中半径必须大于0: radius=${hitRadius}`);
        }
        /** 当前命中角度 */
        const hitAngle = this.configAngle;
        if (hitAngle <= 0) {
            throw new Error(`[RabbitGun] 火焰命中角度必须大于0: angle=${hitAngle}`);
        }
        if (castResult.castDirection.lengthSqr() <= 0) {
            throw new Error(`[RabbitGun] 火焰缺少有效施法方向: skillId=${skillSource.skillId}`);
        }

        /** 当前目标节点列表 */
        const targetNodeList: Node[] = [];
        /** 当前全部单位列表 */
        const unitList = app.combatData.unitRegistrySystem.getAllUnits();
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

            const dot = (offsetX * castResult.castDirection.x + offsetY * castResult.castDirection.y) / distance;
            const angle = Math.acos(Math.max(-1, Math.min(1, dot))) * RADIAN_TO_DEGREE;
            if (angle > hitAngle * 0.5) {
                continue;
            }
            targetNodeList.push(unitRuntime.node);
        }
        return targetNodeList;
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
    private async createEffectNode(skillSource: BattleSkillSourceRuntime) {
        /** 火焰特效预制体 */
        const effectPrefab = skillSource.skillPreview['sustainEffectPrefab'] as Prefab | null;
        if (effectPrefab === null) {
            throw new Error(`[RabbitGun] 火焰特效资源未配置: skillId=${skillSource.skillId}`);
        }

        /** 挂点节点 */
        const effectRootNode = app.combatData.heroData.effectNode;
        if (!effectRootNode) {
            throw new Error('[RabbitGun] 玩家火焰挂点 effectNode 未初始化');
        }

        const effectNode = instantiate(effectPrefab);
        effectNode.parent = app.combatData.worldRoot.effectRoot;
        effectNode.active = true;
        effectNode.setScale(1, 1, 1);
        this.syncEffectWorldPosition(effectNode, effectRootNode);
        this.playEffectAnimation(effectNode);
        return effectNode;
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
    private syncEffectWorldPosition(effectNode: Node, effectRootNode: Node) {
        effectRootNode.getWorldPosition(this._targetWorldPosition);
        effectNode.setWorldPosition(this._targetWorldPosition);
    }

    /** 加载火焰特效预制体 */

    /** 播放火焰特效动画 */
    private playEffectAnimation(effectNode: Node) {
        const animation = effectNode.getComponentInChildren(Animation);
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

        /** 施法者运行时 */
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[RabbitGun] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }

        return this.getAttributeStats(casterRuntime.stats, skillSource.skillId).buildSkillRangeValue(
            baseSearchRange,
            skillSource.skillPreview,
        );
    }

    /** 按技能等级读取脚本配置数值 */
    private readLevelNumberConfigValue(levelValue: number | number[], skillLevel: number, fieldName: string) {
        if (Array.isArray(levelValue)) {
            return resolveLevelNumberValue(levelValue, skillLevel, 'rabbitGun', fieldName);
        }
        const numberValue = Number(levelValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[RabbitGun] 技能脚本配置字段不是数字: field=${fieldName}, value=${levelValue}`);
        }
        return numberValue;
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
            throw new Error(`[RabbitGun] 技能施法者数值脚本不支持战斗属性计算: skillId=${skillId}`);
        }
        return stats as BattleAttributeStats;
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
