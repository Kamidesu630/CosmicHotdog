import { Node, Vec3 } from 'cc';
import app from '../../../../app';
import { BattleAttributeStats } from '../../../entity/common/battleAttributeStats';
import { BattleSkillCastResult, BattleSkillCastTypeKey, BattleSkillProjectileCenterType, BattleSkillSourceRuntime } from './battleSkillTypes';
import { SkillHitResolver } from './skillHitResolver';
import { EffectApplyContext } from '../battleEffectSystem/battleEffectSystem';

interface BattleSkillDotCasterOptions {
    resolveSkillCastResult: (skillSource: BattleSkillSourceRuntime) => BattleSkillCastResult | null;
    isPaused: () => boolean;
}

/** 持续伤害技能执行器 */
export class BattleSkillDotCaster {
    /** 外部注入能力入口 */
    private _options: BattleSkillDotCasterOptions;

    /** 施法中心坐标缓存 */
    private _centerWorldPosition: Vec3 = new Vec3();

    /** 当前施法结果缓存 */
    private _tickCastResult: BattleSkillCastResult;

    /** 命中解析器 */
    private _skillHitResolver: SkillHitResolver = new SkillHitResolver();

    constructor(options: BattleSkillDotCasterOptions) {
        this._options = options;
        this._tickCastResult = {
            centerNode: null,
            centerWorldPosition: new Vec3(),
            targetNode: null,
            targetWorldPosition: new Vec3(),
            castDirection: new Vec3(),
        };
    }

    /** 执行一次持续伤害技能 */
    public async cast(skillSource: BattleSkillSourceRuntime, initialCastResult: BattleSkillCastResult) {
        const castRuntime = skillSource.skillRuntime.castRuntime;
        const castTypeKey = castRuntime.castTypeKey as BattleSkillCastTypeKey;
        if (castTypeKey !== BattleSkillCastTypeKey.DOT) {
            throw new Error(`[BattleSkillDotCaster] 当前施法类型不是 dot: skillId=${skillSource.skillRuntime.skillId}, castTypeKey=${castTypeKey}`);
        }

        /** 施法者运行时 */
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[BattleSkillDotCaster] 技能施法者未注册到单位系统: skillId=${skillSource.skillRuntime.skillId}, node=${skillSource.casterNode.name}`);
        }
        /** 施法者属性脚本 */
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillRuntime.skillId);

        /** 每跳间隔秒数 */
        const tickInterval = this.buildTickInterval(
            app.skillRuntimeData.resolveSkillLevelNumberValue(castRuntime.waveInterval, skillSource.skillLevel, 'cast.waveInterval'),
        );
        /** 持续总时长秒数 */
        const duration = this.buildDuration(
            skillSource,
            attributeStats,
            app.skillRuntimeData.resolveSkillLevelNumberValue(castRuntime.duration, skillSource.skillLevel, 'cast.duration'),
        );
        /** 已累计持续时间 */
        let elapsedDuration = 0;
        /** 当前施法结果 */
        let currentCastResult: BattleSkillCastResult | null = this.buildDotCastResult(skillSource, initialCastResult);

        while (elapsedDuration <= duration) {
            if (currentCastResult !== null) {
                this.applyDotTick(skillSource, currentCastResult);
            }

            if (tickInterval <= 0) {
                return;
            }
            if (elapsedDuration + tickInterval > duration) {
                return;
            }

            await this.waitSeconds(tickInterval);
            elapsedDuration += tickInterval;
            const nextCastResult = this._options.resolveSkillCastResult(skillSource);
            if (nextCastResult === null) {
                currentCastResult = null;
                continue;
            }
            currentCastResult = this.buildDotCastResult(skillSource, nextCastResult);
        }
    }

    /** 执行单次持续伤害跳点 */
    private applyDotTick(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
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
            /** 当前命中目标 */
            const targetNode = targetNodeList[i];
            app.combatData.battleEffectSystem.applyEffectList(effectList, effectContext, targetNode);
        }
    }

    /** 构建持续伤害使用的施法结果 */
    private buildDotCastResult(skillSource: BattleSkillSourceRuntime, baseCastResult: BattleSkillCastResult) {
        /** 施法中心类型 */
        const spawnCenterType = skillSource.skillRuntime.castRuntime.spawnCenterType || BattleSkillProjectileCenterType.SELF;
        /** 中心节点 */
        let centerNode: Node = baseCastResult.centerNode;
        if (spawnCenterType === BattleSkillProjectileCenterType.SELF) {
            centerNode = skillSource.casterNode;
            this.readCasterWorldPosition(skillSource, this._centerWorldPosition);
        } else if (spawnCenterType === BattleSkillProjectileCenterType.TARGET) {
            centerNode = baseCastResult.centerNode;
            this._centerWorldPosition.set(baseCastResult.centerWorldPosition);
        } else {
            throw new Error(`[BattleSkillDotCaster] 未支持的持续伤害中心类型: skillId=${skillSource.skillRuntime.skillId}, spawnCenterType=${spawnCenterType}`);
        }

        this._tickCastResult.centerNode = centerNode;
        this._tickCastResult.centerWorldPosition.set(this._centerWorldPosition);
        this._tickCastResult.targetNode = baseCastResult.targetNode;
        this._tickCastResult.targetWorldPosition.set(baseCastResult.targetWorldPosition);
        this._tickCastResult.castDirection.set(baseCastResult.castDirection);
        return this._tickCastResult;
    }

    /** 构建伤害跳点间隔 */
    private buildTickInterval(waveInterval: number) {
        if (waveInterval <= 0) {
            return 0;
        }
        return waveInterval;
    }

    /** 构建持续总时长 */
    private buildDuration(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        duration: number,
    ) {
        if (duration <= 0) {
            throw new Error(`[BattleSkillDotCaster] 持续伤害时长必须大于0: duration=${duration}`);
        }
        return attributeStats.buildSkillDurationValue(skillSource.skillRuntime, duration);
    }

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(skillSource: BattleSkillSourceRuntime, out: Vec3) {
        /** 施法者运行时 */
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[BattleSkillDotCaster] 技能施法者未注册到单位系统: skillId=${skillSource.skillRuntime.skillId}, node=${skillSource.casterNode.name}`);
        }
        if (casterRuntime.damagePos !== null) {
            casterRuntime.damagePos.getWorldPosition(out);
            return;
        }
        skillSource.casterNode.getWorldPosition(out);
    }

    /** 获取支持战斗属性计算的数值脚本 */
    private getAttributeStats(stats: unknown, skillId: number) {
        if (!(stats instanceof BattleAttributeStats)) {
            throw new Error(`[BattleSkillDotCaster] 技能施法者数值脚本不支持战斗属性计算: skillId=${skillId}`);
        }
        return stats as BattleAttributeStats;
    }

    /** 等待指定秒数 */
    private waitSeconds(seconds: number) {
        return new Promise<void>((resolve) => {
            if (seconds <= 0) {
                resolve();
                return;
            }

            /** 已累计秒数 */
            let elapsedSeconds = 0;
            /** 上一帧时间戳 */
            let lastTimestamp = Date.now();
            /** 定时器句柄 */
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
}
