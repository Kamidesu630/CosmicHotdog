import { _decorator, Animation, CCFloat, CCInteger, Enum, instantiate, Node, Prefab, UITransform, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleUnitRuntime } from '../../unitRegistrySystem';
import { BattleSkillCastResult, BattleSkillSourceRuntime } from '../battleSkillTypes';
import { BattleFrameTimer } from '../battleFrameTimer';
import { buildSkillPreviewEffectList } from '../prefabSkillConfigUtils';
import { BaseSkillConfig } from './baseSkillConfig';

const { ccclass, property } = _decorator;

/** 技能释放模式配置 */
enum ChainLightningConfigCastMode {
    AUTO = 0,
    MANUAL = 1,
}

/** 连锁闪电技能脚本执行器 */
@ccclass('ChainLightning')
export class ChainLightning extends BaseSkillConfig {
    /** 技能编号 */
    @property({
        type: CCInteger,
        displayName: '技能编号',
        tooltip: '当前配置预制体对应的技能ID，仅用于配置预览',
    })
    public configSkillId: number = 6;

    /** 技能名称 */
    @property({
        displayName: '技能名称',
        tooltip: '用于策划识别当前技能配置',
    })
    public configSkillName: string = '斯塔提克之剑';

    /** 技能图标路径 */
    @property({
        displayName: '技能图标路径',
        tooltip: '大厅或战斗界面的技能图标资源路径',
    })
    public configIconPath: string = 'icon/icon_common_weapon_3';

    /** 技能说明 */
    @property({
        displayName: '技能说明',
        multiline: true,
        tooltip: '用于直接对照文案与参数是否一致',
    })
    public configDesc: string = '每{triggerValue}秒，对最近敌人释放闪电，并在附近敌人间连锁弹射。';

    /** 是否可升级 */
    @property({
        displayName: '是否可升级',
        tooltip: '当前技能是否允许在局内升级',
    })
    public configIsUpgrade: boolean = true;

    /** 释放模式 */
    @property({
        displayName: '释放模式',
        type: Enum(ChainLightningConfigCastMode),
        tooltip: '当前原型只保留自动与手动两种释放方式',
    })
    public configCastMode: ChainLightningConfigCastMode = ChainLightningConfigCastMode.AUTO;

    /** 技能资源分包 */
    @property({
        displayName: '技能分包',
        tooltip: '图标或配置资源所在分包',
    })
    public configBundleName: string = 'common';

    /** 连锁闪电表现预制体 */
    @property({
        type: Prefab,
        displayName: '闪电链接特效',
        tooltip: '拖入连锁闪电每一段链接使用的表现预制体',
    })
    public configLightningEffectPrefab: Prefab | null = null;

    /** 触发闪光表现预制体 */
    @property({
        type: Prefab,
        displayName: '触发技能特效',
        tooltip: '拖入施法瞬间播放的闪光或起手特效预制体',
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
    public configAffectedEntryIdList: number[] = [1, 9, 8, 3];

    /** 每级冷却时间 */
    @property({
        type: [CCFloat],
        displayName: '冷却时间',
        tooltip: '按技能等级配置的主动释放冷却秒数',
    })
    public configCooldownByLevel: number[] = [5.5, 4, 4, 2.5, 2.5];

    /** 每级基础伤害 */
    @property({
        type: [CCFloat],
        displayName: '伤害数值',
        tooltip: '每次闪电命中时使用的基础伤害',
    })
    public configDamageByLevel: number[] = [100, 190, 280, 370, 460];

    /** 自动索敌范围 */
    @property({
        type: CCFloat,
        displayName: '索敌范围',
        tooltip: '优先锁定最近敌人的最大搜索半径',
    })
    public configSearchRange: number = 600;

    /** 每级最大弹射次数 */
    @property({
        type: [CCInteger],
        displayName: '弹射次数',
        tooltip: '每次施法最多连锁到多少个敌人',
    })
    public configJumpCountByLevel: number[] = [5, 5, 7, 7, 9];

    /** 连锁搜索半径 */
    @property({
        type: CCFloat,
        displayName: '弹射半径',
        tooltip: '每次从当前目标继续搜索下一个目标的最大半径',
    })
    public configJumpRadius: number = 500;

    /** 每跳伤害衰减 */
    @property({
        type: CCFloat,
        displayName: '伤害衰减',
        tooltip: '每次后续弹射相对上一跳的伤害衰减比例',
    })
    public configDamageDecay: number = 0.2;

    /** 相邻两跳的间隔 */
    @property({
        type: CCFloat,
        displayName: '弹射间隔',
        tooltip: '相邻两次弹射之间的等待时间',
    })
    public configJumpInterval: number = 0.05;

    /** 战斗帧计时器 */
    private _timer: BattleFrameTimer;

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

    /** 自动施法结果缓存 */
    private _autoCastResult: BattleSkillCastResult;

    /** 当前自动循环版本号 */
    private _autoCastLoopVersion: number = 0;

    /** 当前是否正在自动施法 */
    private _isAutoCasting: boolean = false;

    /** 闪电特效预制体缓存 */

    constructor(timer: BattleFrameTimer | null = null) {
        super();
        this._timer = timer;
        this._autoCastResult = {
            centerNode: null,
            centerWorldPosition: new Vec3(),
            targetNode: null,
            targetWorldPosition: new Vec3(),
            castDirection: new Vec3(),
        };
    }

    /** 绑定战斗帧计时器 */
    public bindBattleFrameTimer(timer: BattleFrameTimer) {
        this._timer = timer;
    }

    /** 当前技能是否由脚本自管自动循环 */
    public isSelfManagedAutoSkill() {
        return this.configCastMode === ChainLightningConfigCastMode.AUTO;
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
            lightningEffectPrefab: this.configLightningEffectPrefab,
            castEffectPrefab: this.configCastEffectPrefab,
            affectedAttrIdList: this.configAffectedAttrIdList.slice(),
            affectedEntryIdList: this.configAffectedEntryIdList.slice(),
            cooldownByLevel: this.configCooldownByLevel.slice(),
            damageByLevel: this.configDamageByLevel.slice(),
            searchRange: this.configSearchRange,
            jumpCountByLevel: this.configJumpCountByLevel.slice(),
            jumpRadius: this.configJumpRadius,
            damageDecay: this.configDamageDecay,
            jumpInterval: this.configJumpInterval,
        };
    }

    /** 把当前枚举释放模式转换成运行时更容易消费的字符串 */
    private buildConfigCastModeName() {
        if (this.configCastMode === ChainLightningConfigCastMode.MANUAL) {
            return 'manual';
        }
        return 'auto';
    }

    /** 执行连锁闪电 */
    public async cast(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
    ) {
        const baseEffectList = buildSkillPreviewEffectList(skillSource.skillPreview, skillSource.skillLevel);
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
                const hasWaitCompleted = await this._timer.wait(jumpInterval);
                if (!hasWaitCompleted) {
                    return;
                }
            }
        }
    }

    /** 自动释放循环 */
    private async runAutoCastLoop(skillSource: BattleSkillSourceRuntime, loopVersion: number) {
        while (this.isAutoCastLoopActive(skillSource, loopVersion)) {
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
            const hasWaitCompleted = await this._timer.wait(cooldownSeconds);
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
            return null;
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
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[ChainLightning] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        return this.getAttributeStats(casterRuntime.stats, skillSource.skillId).buildSkillRangeValue(
            searchRange,
            skillSource.skillPreview,
        );
    }

    /** 构建自动冷却 */
    private buildCooldownDuration(skillSource: BattleSkillSourceRuntime) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[ChainLightning] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        const baseCooldown = this.readLevelNumberConfigValue(this.configCooldownByLevel, skillSource.skillLevel, 'cooldownByLevel');
        if (baseCooldown < 0) {
            throw new Error(`[ChainLightning] 技能冷却时间不能小于0: cooldown=${baseCooldown}`);
        }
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
        const effectPrefab = skillSource.skillPreview['lightningEffectPrefab'] as Prefab | null;
        if (effectPrefab === null) {
            return;
        }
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
        void this.destroyEffectNodeLater(effectNode, lifeSeconds);
    }

    /** 确保施法闪光对象池已经完成注册 */
    private async ensureCastLightPoolRegistered() {
        if (ChainLightning._castLightPoolRegisterTask === null) {
            ChainLightning._castLightPoolRegisterTask = app.objectPoolManager.registerConfigByPath(
                ChainLightning.CAST_LIGHT_POOL_KEY,
                'chainLightning/prefab/frame_2',
                1,
                9999,
                'skill',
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
        void this.recycleCastLightLater(effectNode, lifeSeconds);
    }

    /** 加载闪电特效预制体 */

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

    /** 读取按等级配置的数组数值 */
    private readLevelNumberConfigValue(levelValue: number[], skillLevel: number, fieldName: string) {
        const safeSkillLevel = skillLevel | 0;
        const levelIndex = safeSkillLevel - 1;
        if (levelIndex < 0 || levelIndex >= levelValue.length) {
            throw new Error(`[ChainLightning] 技能等级超出配置范围: field=${fieldName}, skillLevel=${skillLevel}`);
        }
        const value = Number(levelValue[levelIndex]);
        if (!Number.isFinite(value)) {
            throw new Error(`[ChainLightning] 技能配置字段不是数字: field=${fieldName}, skillLevel=${skillLevel}, value=${levelValue[levelIndex]}`);
        }
        return value;
    }

    /** 延迟销毁闪电特效节点 */
    private async destroyEffectNodeLater(effectNode: Node, delaySeconds: number) {
        const hasWaitCompleted = await this._timer.wait(delaySeconds);
        if (!hasWaitCompleted) {
            return;
        }
        if (effectNode.isValid) {
            effectNode.destroy();
        }
    }

    /** 延迟回收施法闪光特效 */
    private async recycleCastLightLater(effectNode: Node, delaySeconds: number) {
        const hasWaitCompleted = await this._timer.wait(delaySeconds);
        if (!hasWaitCompleted) {
            return;
        }
        if (effectNode.isValid) {
            app.objectPoolManager.recycle(ChainLightning.CAST_LIGHT_POOL_KEY, effectNode);
        }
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
