import { Animation, instantiate, Node, Prefab, UITransform, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { SpecialSkillRuntime } from '../../../../../cfg/specialSkillRuntimeData';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleUnitRuntime } from '../../unitRegistrySystem';
import { BattleSkillCastResult, BattleSkillSourceRuntime } from '../battleSkillTypes';

/** 连锁闪电特殊技能执行器 */
export class ChainLightning {
    /** 连锁闪电施法闪光对象池键 */
    private static readonly CAST_LIGHT_POOL_KEY = 'light';

    /** 连锁闪电施法闪光对象池注册任务 */
    private static _castLightPoolRegisterTask: Promise<void> | null = null;

    /** 当前跳点坐标缓存 */
    private _currentTargetWorldPosition: Vec3 = new Vec3();

    /** 上一跳起点坐标缓存 */
    private _previousTargetWorldPosition: Vec3 = new Vec3();

    /** 候选目标坐标缓存 */
    private _candidateTargetWorldPosition: Vec3 = new Vec3();

    /** 特效中点坐标缓存 */
    private _effectCenterWorldPosition: Vec3 = new Vec3();

    /** 本跳效果列表缓存 */
    private _jumpEffectList: EffectRuntime[] = [];

    /** 闪电特效预制体缓存 */
    private _effectPrefabMap: Map<string, Prefab> = new Map();

    /** 执行连锁闪电 */
    public async cast(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        specialSkillRuntime: SpecialSkillRuntime,
    ) {
        const baseEffectList = app.skillRuntimeData.buildSkillEffectList(skillSource.skillRuntime, skillSource.skillLevel);
        await this.ensureCastLightPoolRegistered();
        await this.playCastLightEffect();
        /** 首个命中目标 */
        const firstTargetNode = this.resolveFirstTargetNode(skillSource, castResult);
        if (firstTargetNode === null) {
            return;
        }

        /** 最大跳跃次数 */
        const jumpCount = this.buildJumpCount(
            skillSource,
            app.specialSkillRuntimeData.resolveSpecialSkillLevelNumberValue(
                specialSkillRuntime.jumpCount,
                skillSource.skillLevel,
                'jumpCount',
            ),
        );
        /** 跳跃半径 */
        const jumpRadius = this.buildJumpRadius(
            skillSource,
            app.specialSkillRuntimeData.resolveSpecialSkillLevelNumberValue(
                specialSkillRuntime.jumpRadius,
                skillSource.skillLevel,
                'jumpRadius',
            ),
        );
        /** 跳跃间隔 */
        const jumpInterval = this.buildJumpInterval(
            app.specialSkillRuntimeData.resolveSpecialSkillLevelNumberValue(
                specialSkillRuntime.jumpInterval,
                skillSource.skillLevel,
                'jumpInterval',
            ),
        );
        /** 已命中单位集合 */
        const hitUnitIdSet: Set<number> = new Set();
        /** 当前目标节点 */
        let currentTargetNode: Node | null = firstTargetNode;

        for (let jumpIndex = 0; jumpIndex < jumpCount; jumpIndex++) {
            if (currentTargetNode === null) {
                return;
            }
            if (!currentTargetNode.isValid) {
                return;
            }

            /** 当前目标运行时 */
            const currentTargetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(currentTargetNode);
            if (currentTargetRuntime === null) {
                return;
            }

            if (jumpIndex === 0) {
                this.readCasterWorldPosition(skillSource, this._previousTargetWorldPosition);
            } else {
                this._previousTargetWorldPosition.set(this._currentTargetWorldPosition);
            }
            this.readUnitWorldPosition(currentTargetRuntime, this._currentTargetWorldPosition);
            await this.playLightningEffect(
                skillSource,
                this._previousTargetWorldPosition,
                this._currentTargetWorldPosition,
            );
            hitUnitIdSet.add(currentTargetRuntime.unitId);

            const jumpDamageDecay = app.specialSkillRuntimeData.resolveSpecialSkillLevelNumberValue(
                specialSkillRuntime.damageDecay,
                skillSource.skillLevel,
                'damageDecay',
            );
            const jumpEffectList = this.buildJumpEffectList(
                baseEffectList,
                jumpDamageDecay,
                jumpIndex,
            );
            /** 效果上下文 */
            const effectContext: EffectApplyContext = {
                sourceType: 'skill',
                sourceId: skillSource.skillRuntime.skillId,
                casterNode: skillSource.casterNode,
            };
            app.combatData.battleEffectSystem.applyEffectList(jumpEffectList, effectContext, currentTargetNode);

            if (jumpIndex >= jumpCount - 1) {
                return;
            }

            currentTargetNode = this.findNextJumpTarget(
                skillSource.campId,
                this._currentTargetWorldPosition,
                jumpRadius,
                hitUnitIdSet,
            );
            if (currentTargetNode === null) {
                return;
            }
            if (jumpInterval > 0) {
                await this.waitSeconds(jumpInterval);
            }
        }
    }

    /** 解析首个命中目标 */
    private resolveFirstTargetNode(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        const firstTargetNode = castResult.targetNode;
        if (firstTargetNode === null) {
            return null;
        }
        if (!firstTargetNode.isValid) {
            return null;
        }

        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(firstTargetNode);
        if (targetRuntime === null) {
            return null;
        }
        if (targetRuntime.campId === skillSource.campId) {
            return null;
            throw new Error(`[ChainLightning] 连锁闪电首目标阵营非法: skillId=${skillSource.skillRuntime.skillId}, targetNode=${firstTargetNode.name}`);
        }
        return firstTargetNode;
    }

    /** 构建最大跳跃次数 */
    private buildJumpCount(skillSource: BattleSkillSourceRuntime, jumpCount: number) {
        const safeJumpCount = jumpCount | 0;
        if (safeJumpCount <= 0) {
            throw new Error(`[ChainLightning] 跳跃次数必须大于0: jumpCount=${jumpCount}`);
        }

        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[ChainLightning] 技能施法者未注册到单位系统: skillId=${skillSource.skillRuntime.skillId}, node=${skillSource.casterNode.name}`);
        }

        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillRuntime.skillId);
        return attributeStats.buildSkillCountValue(skillSource.skillRuntime, safeJumpCount);
    }

    /** 构建跳跃半径 */
    private buildJumpRadius(skillSource: BattleSkillSourceRuntime, jumpRadius: number) {
        if (jumpRadius <= 0) {
            throw new Error(`[ChainLightning] 跳跃半径必须大于0: jumpRadius=${jumpRadius}`);
        }

        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[ChainLightning] 技能施法者未注册到单位系统: skillId=${skillSource.skillRuntime.skillId}, node=${skillSource.casterNode.name}`);
        }

        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillRuntime.skillId);
        return attributeStats.buildSkillRangeValue(jumpRadius, skillSource.skillRuntime);
    }

    /** 构建跳跃间隔 */
    private buildJumpInterval(jumpInterval: number) {
        if (jumpInterval < 0) {
            throw new Error(`[ChainLightning] 跳跃间隔不能小于0: jumpInterval=${jumpInterval}`);
        }
        return jumpInterval;
    }

    /** 构建当前跳数使用的效果列表 */
    private buildJumpEffectList(effectList: EffectRuntime[], damageDecay: number, jumpIndex: number) {
        if (jumpIndex <= 0 || damageDecay <= 0) {
            return effectList;
        }

        /** 单跳保留比例 */
        const retainFactor = Math.max(0, 1 - damageDecay);
        /** 当前跳数总系数 */
        const damageFactor = Math.pow(retainFactor, jumpIndex);
        if (damageFactor >= 1) {
            return effectList;
        }

        this._jumpEffectList.length = 0;
        for (let i = 0; i < effectList.length; i++) {
            /** 当前效果 */
            const effectRuntime = effectList[i];
            /** 当前效果值 */
            let nextValue = effectRuntime.value;
            if (effectRuntime.effectKey === 'damage') {
                nextValue = effectRuntime.value * damageFactor;
            }
            this._jumpEffectList.push({
                effectId: effectRuntime.effectId,
                name: effectRuntime.name,
                effectKey: effectRuntime.effectKey,
                value: nextValue,
                duration: effectRuntime.duration,
            });
        }
        return this._jumpEffectList;
    }

    /** 查找下一跳目标 */
    private findNextJumpTarget(
        campId: number,
        centerWorldPosition: Vec3,
        jumpRadius: number,
        hitUnitIdSet: Set<number>,
    ) {
        /** 全部单位列表 */
        const unitList = app.combatData.unitRegistrySystem.getAllUnits();
        /** 当前最近目标 */
        let nearestTargetNode: Node | null = null;
        /** 当前最近距离 */
        let nearestDistance = jumpRadius;

        for (let i = 0; i < unitList.length; i++) {
            /** 当前候选单位 */
            const unitRuntime = unitList[i];
            if (!unitRuntime.node.isValid) {
                continue;
            }
            if (unitRuntime.campId === campId) {
                continue;
            }
            if (!unitRuntime.node.active) {
                continue;
            }
            if (hitUnitIdSet.has(unitRuntime.unitId)) {
                continue;
            }

            this.readUnitWorldPosition(unitRuntime, this._candidateTargetWorldPosition);
            const distance = Vec3.distance(centerWorldPosition, this._candidateTargetWorldPosition);
            if (distance > nearestDistance) {
                continue;
            }

            nearestDistance = distance;
            nearestTargetNode = unitRuntime.node;
        }

        return nearestTargetNode;
    }

    /** 播放单段闪电特效 */
    private async playLightningEffect(
        skillSource: BattleSkillSourceRuntime,
        fromWorldPosition: Vec3,
        toWorldPosition: Vec3,
    ) {
        const effectBundle = skillSource.skillRuntime.effectBundle.trim();
        const effectPrefabPath = skillSource.skillRuntime.effectPrefab.trim();
        if (effectBundle.length <= 0 || effectPrefabPath.length <= 0) {
            return;
        }

        const effectPrefab = await this.loadEffectPrefab(effectBundle, effectPrefabPath);
        const effectNode = instantiate(effectPrefab);
        effectNode.parent = app.combatData.worldRoot.effectRoot;
        effectNode.active = true;

        const deltaX = toWorldPosition.x - fromWorldPosition.x;
        const deltaY = toWorldPosition.y - fromWorldPosition.y;
        const effectLength = Math.sqrt(deltaX * deltaX + deltaY * deltaY);
        this._effectCenterWorldPosition.set(
            (fromWorldPosition.x + toWorldPosition.x) * 0.5,
            (fromWorldPosition.y + toWorldPosition.y) * 0.5,
            0,
        );
        effectNode.setWorldPosition(this._effectCenterWorldPosition);
        effectNode.angle = Math.atan2(deltaY, deltaX) * 180 / Math.PI;
        effectNode.setScale(1, 1, 1);

        const imgNode = effectNode.getChildByName('img');
        imgNode.active = true;
        const transform = imgNode.getComponent(UITransform);
        const baseWidth = transform.width;
        const imgScale = imgNode.scale;
        imgNode.setScale(effectLength / baseWidth, imgScale.y, imgScale.z);

        const lifeSeconds = this.playEffectAnimation(effectNode);
        setTimeout(() => {
            if (effectNode.isValid) {
                effectNode.destroy();
            }
        }, Math.max(1, Math.ceil(lifeSeconds * 1000)));
    }

    /** 确保施法闪光对象池已经完成注册 */
    private async ensureCastLightPoolRegistered() {
        if (ChainLightning._castLightPoolRegisterTask === null) {
            ChainLightning._castLightPoolRegisterTask = app.objectPoolManager.registerConfigByPath(
                ChainLightning.CAST_LIGHT_POOL_KEY,
                'prefab/light',
                1,
                9999,
                'skillEffect',
            );
        }
        await ChainLightning._castLightPoolRegisterTask;
    }

    /** 播放施法瞬间闪光特效 */
    private async playCastLightEffect() {
        /** 玩家特效挂点 */
        const effectRootNode = app.combatData.heroData.effectNode;
        if (effectRootNode === null) {
            throw new Error('[ChainLightning] 玩家闪电挂点 effectNode 未初始化');
        }

        const effectNode = await app.objectPoolManager.spawnAndInit(
            ChainLightning.CAST_LIGHT_POOL_KEY,
            null,
            effectRootNode,
        );
        effectNode.active = true;
        effectNode.angle = 0;
        effectNode.setPosition(0, 0, 0);
        effectNode.setScale(1, 1, 1);

        const lifeSeconds = this.playEffectAnimation(effectNode);
        setTimeout(() => {
            if (effectNode.isValid) {
                app.objectPoolManager.recycle(ChainLightning.CAST_LIGHT_POOL_KEY, effectNode);
            }
        }, Math.max(1, Math.ceil(lifeSeconds * 1000)));
    }

    /** 加载闪电特效预制体 */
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

    /** 播放闪电特效动画并返回生命周期秒数 */
    private playEffectAnimation(effectNode: Node) {
        const animation = effectNode.getComponentInChildren(Animation);
        if (animation === null) {
            return 0.2;
        }

        animation.play();
        const defaultClip = animation.defaultClip;
        if (defaultClip === null) {
            return 0.2;
        }
        const animationState = animation.getState(defaultClip.name);
        if (animationState === null) {
            return 0.2;
        }
        return animationState.duration;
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

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(skillSource: BattleSkillSourceRuntime, out: Vec3) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[ChainLightning] 技能施法者未注册到单位系统: skillId=${skillSource.skillRuntime.skillId}, node=${skillSource.casterNode.name}`);
        }
        this.readUnitWorldPosition(casterRuntime, out);
    }

    /** 获取支持战斗属性计算的数值脚本 */
    private getAttributeStats(stats: unknown, skillId: number) {
        if (!(stats instanceof BattleAttributeStats)) {
            throw new Error(`[ChainLightning] 技能施法者数值脚本不支持战斗属性计算: skillId=${skillId}`);
        }
        return stats as BattleAttributeStats;
    }

    /** 等待指定秒数 */
    private waitSeconds(seconds: number) {
        return new Promise<void>((resolve) => {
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
                resolve();
            }, 16);
        });
    }
}
