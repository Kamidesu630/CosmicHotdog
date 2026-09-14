import { _decorator, Animation, instantiate, Node, Prefab, UITransform, Vec3 } from 'cc';
import app from '../../../../../app';
import { buildSkillPreviewEffectList } from '../../../../../cfg/prefabSkillRuntimeData';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleUnitRuntime } from '../../unitRegistrySystem';
import { BattleSkillCastResult, BattleSkillSourceRuntime } from './baseSkillConfig';
import { BaseWeaponSkillConfig } from './baseWeaponSkillConfig';

const { ccclass } = _decorator;

/** 普通连锁闪电技能编号 */
const CHAIN_LIGHTNING_SKILL_ID = 1002;

/** 技能资源分包 */
const CHAIN_LIGHTNING_BUNDLE = 'skill';

/** 闪电链接特效资源路径 */
const LIGHTNING_EFFECT_PREFAB_PATH = 'heroSkill/weapon/chainLightning/prefab/frame_1';

/** 施法闪光特效资源路径 */
const CAST_EFFECT_PREFAB_PATH = 'heroSkill/weapon/chainLightning/prefab/frame_2';

/** 连锁闪电技能脚本执行器 */
@ccclass('ChainLightning')
export class ChainLightning extends BaseWeaponSkillConfig {

    /** 连锁闪电表现预制体缓存 */
    private _lightningEffectPrefab: Prefab = null;

    /** 触发闪光表现预制体缓存 */
    private _castEffectPrefab: Prefab = null;

    /** 每级最大弹射次数 */
    public configJumpCountByLevel: number[] = [5, 5, 7, 7, 9];

    /** 连锁搜索半径 */
    public configJumpRadius: number = 300;

    /** 每跳伤害衰减 */
    public configDamageDecay: number = 0.2;

    /** 相邻两跳的间隔 */
    public configJumpInterval: number = 0.05;

    /** 连锁闪电施法闪光对象池键 */
    private static readonly CAST_LIGHT_POOL_KEY = 'light';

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

    /** 自动施法结果缓存 */
    private _autoCastResult: BattleSkillCastResult;

    /** 当前自动循环版本号 */
    private _autoCastLoopVersion: number = 0;

    /** 当前是否正在自动施法 */
    private _isAutoCasting: boolean = false;

    /** 当前存活的闪电链接特效节点列表 */
    private _activeLightningEffectNodeList: Node[] = [];

    constructor() {
        super();
        this.configDesc = '每{triggerValue}秒，对最近敌人释放闪电，并在附近敌人间连锁弹射。';
        this.configAffectedAttrIdList = [1];
        this.configAffectedEntryIdList = [101, 109, 108, 103];
        this.configCooldownByLevel = [5.5, 4, 4, 2.5, 2.5];
        this.configDamageByLevel = [100, 190, 280, 370, 460];
        this.configSearchRange = 500;
        this._autoCastResult = {
            centerNode: null,
            centerWorldPosition: new Vec3(),
            targetNode: null,
            targetWorldPosition: new Vec3(),
            castDirection: new Vec3(),
        };
    }

    /** 按技能编号写入完整硬编码默认配置 */
    public initializeSkillConfig(skillId: number) {
        if (skillId !== CHAIN_LIGHTNING_SKILL_ID) {
            throw new Error(`[ChainLightning] 不支持的技能编号: skillId=${skillId}`);
        }
        this.configDesc = '对目标释放闪电，并在附近敌人间连锁弹射。';
        this.configCooldownByLevel = [5.5, 4, 4, 2.5, 2.5];
        this.configDamageByLevel = [100, 190, 280, 370, 460];
        this.configSearchRange = 500;
        this.configJumpCountByLevel = [5, 5, 7, 7, 9];
        this.configJumpRadius = 300;
        this.configDamageDecay = 0.2;
        this.configJumpInterval = 0.05;
    }

    /** 当前技能是否由脚本自管自动循环 */
    public isSelfManagedAutoSkill() {
        return true;
    }

    /** 注册后启动自动循环 */
    public async onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        await this.loadEffectPrefabs();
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
        this.clearActiveLightningEffectNodeList();
    }

    /** 构建当前预制体配置快照，便于后续正式接入技能读取流程 */
    public buildPrefabConfigPreview() {
        return {
            ...this.buildBasePrefabConfigPreview(),
            targetRelation: 'enemy',
            targetKey: 'nearestEnemy',
            triggerKey: 'activeCast',
            searchRange: this.configSearchRange,
            jumpCountByLevel: this.configJumpCountByLevel.slice(),
            jumpRadius: this.configJumpRadius,
            damageDecay: this.configDamageDecay,
            jumpInterval: this.configJumpInterval,
        };
    }

    /** 执行连锁闪电 */
    protected async castWeaponSkill(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
    ) {
        app.audioMgr.playChainLightningClip();
        const baseEffectList = buildSkillPreviewEffectList(skillSource.skillPreview, skillSource.skillLevel);
        this.ensureCastLightPoolRegistered();
        await this.playCastLightEffect();
        /** 首个命中目标 */
        const firstTargetNode = this.resolveFirstTargetNode(skillSource, castResult);
        if (firstTargetNode === null) {
            return;
        }

        /** 最大跳跃次数 */
        const jumpCount = this.buildJumpCount(
            skillSource,
            this.readLevelNumberConfigValue(this.configJumpCountByLevel, skillSource.skillLevel, 'jumpCountByLevel'),
        );
        /** 跳跃半径 */
        const jumpRadius = this.buildJumpRadius(
            skillSource,
            this.configJumpRadius,
        );
        /** 跳跃间隔 */
        const jumpInterval = this.buildJumpInterval(
            this.configJumpInterval,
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

            const jumpDamageDecay = this.configDamageDecay;
            const jumpEffectList = this.buildJumpEffectList(
                baseEffectList,
                jumpDamageDecay,
                jumpIndex,
            );
            /** 效果上下文 */
            const effectContext: EffectApplyContext = {
                sourceType: 'skill',
                sourceId: skillSource.skillId,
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
                const hasWaitCompleted = await this.waitForSeconds(jumpInterval);
                if (!hasWaitCompleted) {
                    return;
                }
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
            const castResult = this.buildAutoCastResult(skillSource);
            if (castResult.targetNode !== null) {
                await this.cast(skillSource, castResult);
            }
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
        const searchRange = this.buildSearchRange(skillSource, this.configSearchRange);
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

        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (targetRuntime === null) {
            throw new Error(`[ChainLightning] 自动索敌结果未注册到单位系统: node=${targetNode.name}`);
        }
        this.readUnitWorldPosition(targetRuntime, this._autoCastResult.targetWorldPosition);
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
            throw new Error(`[ChainLightning] 连锁闪电首目标阵营非法: skillId=${skillSource.skillId}, targetNode=${firstTargetNode.name}`);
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
            throw new Error(`[ChainLightning] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }

        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        return attributeStats.buildSkillCountValue(skillSource.skillPreview, safeJumpCount);
    }

    /** 构建跳跃半径 */
    private buildJumpRadius(skillSource: BattleSkillSourceRuntime, jumpRadius: number) {
        if (jumpRadius <= 0) {
            throw new Error(`[ChainLightning] 跳跃半径必须大于0: jumpRadius=${jumpRadius}`);
        }

        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[ChainLightning] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }

        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        return attributeStats.buildSkillRangeValue(jumpRadius, skillSource.skillPreview);
    }

    /** 构建自动索敌范围 */
    private buildSearchRange(skillSource: BattleSkillSourceRuntime, searchRange: number) {
        if (searchRange <= 0) {
            throw new Error(`[ChainLightning] 自动索敌范围必须大于0: searchRange=${searchRange}`);
        }
        return searchRange;
    }

    /** 构建自动冷却 */
    private buildCooldownDuration(skillSource: BattleSkillSourceRuntime) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[ChainLightning] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        const baseCooldown = this.readLevelNumberConfigValue(this.configCooldownByLevel, skillSource.skillLevel, 'cooldownByLevel');
        if (baseCooldown <= 0) {
            return 0;
        }
        return attributeStats.buildActiveSkillCooldown(baseCooldown, skillSource.skillPreview);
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
        /** 跳跃范围内候选单位列表 */
        const unitList = app.combatData.unitRegistrySystem.getUnitsNearTargetWorldPosition(
            centerWorldPosition,
            jumpRadius,
        );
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
        const effectNode = instantiate(this._lightningEffectPrefab);
        effectNode.parent = app.combatData.worldRoot.effectRoot;
        effectNode.active = true;
        this._activeLightningEffectNodeList.push(effectNode);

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
        this.destroyEffectNodeLater(effectNode, lifeSeconds);
    }

    /** 确保施法闪光对象池已经完成注册 */
    private ensureCastLightPoolRegistered() {
        if (app.objectPoolManager.hasConfig(ChainLightning.CAST_LIGHT_POOL_KEY)) {
            return;
        }
        app.objectPoolManager.registerConfig(
            ChainLightning.CAST_LIGHT_POOL_KEY,
            this._castEffectPrefab,
            1,
            100,
        );
    }

    /** 播放施法瞬间闪光特效 */
    private async playCastLightEffect() {
        /** 玩家身体背层节点 */
        const bodyBackNode = app.combatData.heroData.bodyBack;
        if (bodyBackNode === null) {
            throw new Error('[ChainLightning] 玩家 bodyBack 节点未初始化');
        }

        const effectNode = await app.objectPoolManager.spawnAndInit(
            ChainLightning.CAST_LIGHT_POOL_KEY,
            null,
            bodyBackNode,
        );
        effectNode.active = true;
        effectNode.angle = 0;
        effectNode.setPosition(0, 0, 0);
        effectNode.setScale(1, 1, 1);

        const lifeSeconds = this.playEffectAnimation(effectNode);
        this.recycleCastLightLater(effectNode, lifeSeconds);
    }

    /** 加载脚本固定绑定的表现预制体 */
    private async loadEffectPrefabs() {
        const prefabList = await Promise.all([
            app.loadResMgr.loadAsset<Prefab>(LIGHTNING_EFFECT_PREFAB_PATH, Prefab, CHAIN_LIGHTNING_BUNDLE),
            app.loadResMgr.loadAsset<Prefab>(CAST_EFFECT_PREFAB_PATH, Prefab, CHAIN_LIGHTNING_BUNDLE),
        ]);
        this._lightningEffectPrefab = prefabList[0];
        this._castEffectPrefab = prefabList[1];
        this.ensureCastLightPoolRegistered();
    }

    /** 播放闪电特效动画并返回生命周期秒数 */
    private playEffectAnimation(effectNode: Node) {
        const animation = effectNode.getComponent(Animation);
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

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(skillSource: BattleSkillSourceRuntime, out: Vec3) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[ChainLightning] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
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

    /** 延迟销毁闪电特效节点 */
    private async destroyEffectNodeLater(effectNode: Node, delaySeconds: number) {
        const hasWaitCompleted = await this.waitForSeconds(delaySeconds);
        if (!hasWaitCompleted) {
            return;
        }
        if (effectNode.isValid) {
            effectNode.destroy();
        }
        this.removeActiveLightningEffectNode(effectNode);
    }

    /** 清理当前存活的闪电链接特效节点 */
    private clearActiveLightningEffectNodeList() {
        for (let i = 0; i < this._activeLightningEffectNodeList.length; i++) {
            /** 当前闪电链接特效节点 */
            const effectNode = this._activeLightningEffectNodeList[i];
            if (effectNode.isValid) {
                effectNode.destroy();
            }
        }
        this._activeLightningEffectNodeList.length = 0;
    }

    /** 移除已结束的闪电链接特效节点 */
    private removeActiveLightningEffectNode(effectNode: Node) {
        /** 闪电链接特效节点索引 */
        const effectNodeIndex = this._activeLightningEffectNodeList.indexOf(effectNode);
        if (effectNodeIndex < 0) {
            return;
        }
        this._activeLightningEffectNodeList.splice(effectNodeIndex, 1);
    }

    /** 延迟回收施法闪光特效 */
    private async recycleCastLightLater(effectNode: Node, delaySeconds: number) {
        const hasWaitCompleted = await this.waitForSeconds(delaySeconds);
        if (!hasWaitCompleted) {
            return;
        }
        if (effectNode.isValid) {
            app.objectPoolManager.recycle(ChainLightning.CAST_LIGHT_POOL_KEY, effectNode);
        }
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
