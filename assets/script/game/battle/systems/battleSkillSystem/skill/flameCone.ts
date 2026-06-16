import { Animation, instantiate, Node, Prefab, Vec3 } from 'cc';
import app from '../../../../../app';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleUnitRuntime } from '../../unitRegistrySystem';
import { BattleSkillCastResult, BattleSkillSourceRuntime } from '../battleSkillTypes';
import { SkillHitResolver } from '../skillHitResolver';
import { SpecialSkillRuntime } from '../../../../../cfg/specialSkillRuntimeData';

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

/** 火焰喷射特殊技能执行器 */
export class FlameCone {
    /** 火焰特效预制体缓存 */
    private _effectPrefabMap: Map<string, Prefab> = new Map();

    /** 命中解析器 */
    private _skillHitResolver: SkillHitResolver = new SkillHitResolver();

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

    constructor() {
        this._castResult = {
            centerNode: null,
            centerWorldPosition: new Vec3(),
            targetNode: null,
            targetWorldPosition: new Vec3(),
            castDirection: new Vec3(),
        };
    }

    /** 执行火焰喷射 */
    public async cast(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        specialSkillRuntime: SpecialSkillRuntime,
    ) {
        /** 施法者运行时 */
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[FlameCone] 技能施法者未注册到单位系统: skillId=${skillSource.skillRuntime.skillId}, node=${skillSource.casterNode.name}`);
        }
        /** 施法者属性脚本 */
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillRuntime.skillId);
        /** 伤害间隔 */
        const tickInterval = this.buildTickInterval(
            app.skillRuntimeData.resolveSkillLevelNumberValue(
                skillSource.skillRuntime.castRuntime.waveInterval,
                skillSource.skillLevel,
                'cast.waveInterval',
            ),
        );
        /** 持续时间 */
        const duration = this.buildDuration(
            skillSource,
            attributeStats,
            app.skillRuntimeData.resolveSkillLevelNumberValue(
                skillSource.skillRuntime.castRuntime.duration,
                skillSource.skillLevel,
                'cast.duration',
            ),
        );
        /** 最小半径 */
        const minRadius = this.buildMinRadius(
            app.specialSkillRuntimeData.resolveSpecialSkillLevelNumberValue(
                specialSkillRuntime.minRadius,
                skillSource.skillLevel,
                'minRadius',
            ),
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
                const deltaSeconds = await this.waitSeconds(FLAME_UPDATE_INTERVAL);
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
            if (effectNode !== null && effectNode.isValid) {
                effectNode.destroy();
            }
        }
    }

    /** 执行单次火焰伤害 */
    private applyFlameDamage(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        minRadius: number,
    ) {
        const effectList = app.skillRuntimeData.buildSkillEffectList(skillSource.skillRuntime, skillSource.skillLevel);
        /** 命中目标列表 */
        const targetNodeList = this._skillHitResolver.resolveHitTargetList(skillSource, castResult);
        /** 效果上下文 */
        const effectContext: EffectApplyContext = {
            sourceType: 'skill',
            sourceId: skillSource.skillRuntime.skillId,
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
        /** 表现资源 bundle */
        const effectBundle = skillSource.skillRuntime.effectBundle.trim();
        /** 表现资源 prefab 路径 */
        const effectPrefabPath = skillSource.skillRuntime.effectPrefab.trim();
        if (effectBundle.length <= 0 || effectPrefabPath.length <= 0) {
            throw new Error(`[FlameCone] 火焰特效资源未配置: skillId=${skillSource.skillRuntime.skillId}`);
        }

        /** 挂点节点 */
        const effectRootNode = app.combatData.heroData.effectNode;
        if (!effectRootNode) {
            throw new Error('[FlameCone] 玩家火焰挂点 effectNode 未初始化');
        }

        const effectPrefab = await this.loadEffectPrefab(effectBundle, effectPrefabPath);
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
    private async loadEffectPrefab(effectBundle: string, effectPrefabPath: string) {
        const cacheKey = `${effectBundle}:${effectPrefabPath}`;
        const cachedPrefab = this._effectPrefabMap.get(cacheKey);
        if (cachedPrefab !== undefined) {
            return cachedPrefab;
        }

        const effectPrefab = await app.loadResMgr.loadAsset<Prefab>(
            effectPrefabPath,
            Prefab,
            effectBundle,
        );
        this._effectPrefabMap.set(cacheKey, effectPrefab);
        return effectPrefab;
    }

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
            throw new Error(`[FlameCone] 火焰伤害间隔必须大于0: waveInterval=${waveInterval}`);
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
            throw new Error(`[FlameCone] 火焰持续时间必须大于0: duration=${duration}`);
        }
        return attributeStats.buildSkillDurationValue(skillSource.skillRuntime, duration);
    }

    /** 构建最小半径 */
    private buildMinRadius(minRadius: number) {
        if (minRadius < 0) {
            throw new Error(`[FlameCone] 火焰最小半径不能小于0: minRadius=${minRadius}`);
        }
        return minRadius;
    }

    /** 构建索敌范围 */
    private buildSearchRange(skillSource: BattleSkillSourceRuntime) {
        /** 基础索敌范围 */
        const baseSearchRange = app.skillRuntimeData.resolveSkillLevelNumberValue(
            skillSource.skillRuntime.searchRange,
            skillSource.skillLevel,
            'searchRange',
        );
        if (baseSearchRange <= 0) {
            throw new Error(`[FlameCone] 火焰索敌范围必须大于0: skillId=${skillSource.skillRuntime.skillId}, range=${baseSearchRange}`);
        }

        /** 施法者运行时 */
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[FlameCone] 技能施法者未注册到单位系统: skillId=${skillSource.skillRuntime.skillId}, node=${skillSource.casterNode.name}`);
        }

        return this.getAttributeStats(casterRuntime.stats, skillSource.skillRuntime.skillId).buildSkillRangeValue(
            baseSearchRange,
            skillSource.skillRuntime,
        );
    }

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(skillSource: BattleSkillSourceRuntime, out: Vec3) {
        /** 施法者运行时 */
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[FlameCone] 技能施法者未注册到单位系统: skillId=${skillSource.skillRuntime.skillId}, node=${skillSource.casterNode.name}`);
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
            throw new Error(`[FlameCone] 技能施法者数值脚本不支持战斗属性计算: skillId=${skillId}`);
        }
        return stats as BattleAttributeStats;
    }

    /** 等待指定秒数 */
    private waitSeconds(seconds: number) {
        return new Promise<number>((resolve) => {
            /** 已累计战斗秒数 */
            let elapsedSeconds = 0;
            /** 上一帧时间戳 */
            let lastTimestamp = Date.now();
            /** 定时器句柄 */
            const timer = setInterval(() => {
                const nowTimestamp = Date.now();
                const deltaSeconds = (nowTimestamp - lastTimestamp) / 1000;
                lastTimestamp = nowTimestamp;
                if (!app.commonModel.gameStatus) {
                    return;
                }

                elapsedSeconds += deltaSeconds;
                if (elapsedSeconds < seconds) {
                    return;
                }

                clearInterval(timer);
                resolve(elapsedSeconds);
            }, 16);
        });
    }
}
