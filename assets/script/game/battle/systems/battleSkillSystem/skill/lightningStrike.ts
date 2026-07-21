import { _decorator, Animation, CCFloat, CCInteger, instantiate, Node, Prefab, Vec3 } from 'cc';
import app from '../../../../../app';
import { buildSkillPreviewEffectList } from '../../../../../cfg/prefabSkillRuntimeData';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleUnitRuntime } from '../../unitRegistrySystem';
import { BattleSkillCastResult, BattleSkillSourceRuntime } from './baseSkillConfig';
import { BaseAutoSkillConfig } from './baseAutoSkillConfig';

const { ccclass, property } = _decorator;

/** 单个落雷目标快照 */
interface LightningStrikeTargetRuntime {
    /** 落雷目标坐标 */
    worldPosition: Vec3;
}

/** 雷霆之力进化技能脚本执行器 */
@ccclass('LightningStrike')
export class LightningStrike extends BaseAutoSkillConfig {
    /** 落雷表现预制体 */
    @property({
        type: Prefab,
        displayName: '落雷特效',
        tooltip: '拖入从天而降的落雷特效预制体；未配置时仅结算伤害',
    })
    public configLightningEffectPrefab: Prefab | null = null;

    /** 落雷伤害延迟秒数 */
    @property({
        type: CCFloat,
        displayName: '落雷延迟',
        tooltip: '锁定目标位置后，经过多少秒结算落雷伤害',
    })
    public configDamageDelay: number = 0.3;

    /** 单道落雷附加随机延迟秒数 */
    @property({
        type: CCFloat,
        displayName: '单道随机延迟',
        tooltip: '每道落雷会在基础延迟后额外随机等待0到该秒数，避免多道落雷同步结算',
    })
    public configRandomDelay: number = 0.2;

    /** 每轮基础落雷数量 */
    @property({
        type: CCInteger,
        displayName: '基础落雷数量',
        tooltip: '每轮施法的基础落雷数量，最终数量会受技能数量属性影响',
    })
    public configBaseStrikeCount: number = 3;

    /** 单道落雷伤害半径 */
    @property({
        type: CCFloat,
        displayName: '落雷伤害半径',
        tooltip: '单道落雷的基础圆形伤害半径，最终半径会受技能范围属性影响',
    })
    public configAoeRadius: number = 100;

    /** 施法结果缓存 */
    private _autoCastResult: BattleSkillCastResult;

    /** 施法者坐标缓存 */
    private _casterWorldPosition: Vec3 = new Vec3();

    /** 排序左侧目标坐标缓存 */
    private _sortLeftWorldPosition: Vec3 = new Vec3();

    /** 排序右侧目标坐标缓存 */
    private _sortRightWorldPosition: Vec3 = new Vec3();

    /** 本轮落雷目标快照列表 */
    private _strikeTargetRuntimeList: LightningStrikeTargetRuntime[] = [];

    /** 当前自动施法循环版本号 */
    private _autoCastLoopVersion: number = 0;

    /** 当前是否正在自动施法 */
    private _isAutoCasting: boolean = false;

    constructor() {
        super();
        this.configDesc = '对周围敌人所在位置落下雷霆，造成范围伤害。';
        this.configAffectedAttrIdList = [1];
        this.configAffectedEntryIdList = [101, 109, 108, 103];
        this.configCooldownByLevel = [5.5, 4, 4, 2.5, 2.5];
        this.configDamageByLevel = [100, 190, 280, 370, 460];
        this.configSearchRange = 600;
        this._autoCastResult = {
            centerNode: null,
            centerWorldPosition: new Vec3(),
            targetNode: null,
            targetWorldPosition: new Vec3(),
            castDirection: new Vec3(),
        };
    }

    /** 当前技能由脚本自管自动循环 */
    public isSelfManagedAutoSkill() {
        return true;
    }

    /** 注册后启动自动循环 */
    public async onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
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

    /** 构建预制体配置快照 */
    public buildPrefabConfigPreview() {
        return {
            ...this.buildBasePrefabConfigPreview(),
            targetRelation: 'enemy',
            targetKey: 'allEnemyInRangeByDistance',
            triggerKey: 'activeCast',
            lightningEffectPrefab: this.configLightningEffectPrefab,
            searchRange: this.configSearchRange,
            baseStrikeCount: this.configBaseStrikeCount,
            aoeRadius: this.configAoeRadius,
            damageDelay: this.configDamageDelay,
            randomDelay: this.configRandomDelay,
        };
    }

    /** 执行一轮落雷 */
    public async cast(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        void castResult;
        const casterRuntime = this.getCasterRuntime(skillSource);
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        const searchRange = this.buildSearchRange(attributeStats, skillSource.skillPreview);
        const strikeCount = this.buildStrikeCount(attributeStats, skillSource.skillPreview, skillSource.skillLevel);
        const aoeRadius = this.buildAoeRadius(attributeStats, skillSource.skillPreview);
        const effectList = buildSkillPreviewEffectList(skillSource.skillPreview, skillSource.skillLevel);
        const effectContext = this.buildEffectContext(skillSource);

        this.readUnitWorldPosition(casterRuntime, this._casterWorldPosition);
        const targetRuntimeList = this.findTargetRuntimeList(skillSource.campId, searchRange);
        if (targetRuntimeList.length <= 0) {
            this.buildRandomStrikeTargetRuntimeList(strikeCount, searchRange);
        } else {
            this.buildStrikeTargetRuntimeList(targetRuntimeList, strikeCount);
        }

        /** 当前轮次全部落雷结算任务 */
        const strikeTaskList: Promise<void>[] = [];
        const loopVersion = this._autoCastLoopVersion;
        for (let strikeIndex = 0; strikeIndex < this._strikeTargetRuntimeList.length; strikeIndex++) {
            strikeTaskList.push(this.executeStrikeAfterDelay(
                skillSource,
                this._strikeTargetRuntimeList[strikeIndex].worldPosition,
                aoeRadius,
                effectList,
                effectContext,
                loopVersion,
            ));
        }
        await Promise.all(strikeTaskList);
    }

    /** 等待单道随机延迟后结算落雷 */
    private async executeStrikeAfterDelay(
        skillSource: BattleSkillSourceRuntime,
        impactWorldPosition: Vec3,
        aoeRadius: number,
        effectList: EffectRuntime[],
        effectContext: EffectApplyContext,
        loopVersion: number,
    ) {
        const hasWaitCompleted = await this.waitForSeconds(this.buildStrikeDelay());
        if (!hasWaitCompleted || !this.isAutoCastLoopActive(skillSource, loopVersion)) {
            return;
        }
        this.playLightningEffect(impactWorldPosition);
        this.applyAoeDamage(skillSource, impactWorldPosition, aoeRadius, effectList, effectContext);
    }

    /** 在落点播放已配置的落雷表现 */
    private playLightningEffect(impactWorldPosition: Vec3) {
        if (this.configLightningEffectPrefab === null) {
            return;
        }
        const effectNode = instantiate(this.configLightningEffectPrefab);
        effectNode.parent = app.combatData.worldRoot.effectRoot;
        effectNode.setWorldPosition(impactWorldPosition);
        effectNode.active = true;

        const lifeSeconds = this.readEffectLifeSeconds(effectNode);
        void this.destroyEffectNodeLater(effectNode, lifeSeconds);
    }

    /** 自动释放循环 */
    private async runAutoCastLoop(skillSource: BattleSkillSourceRuntime, loopVersion: number) {
        while (this.isAutoCastLoopActive(skillSource, loopVersion)) {
            const hasGameStarted = await this.waitForGameRunning(() => this.isAutoCastLoopActive(skillSource, loopVersion));
            if (!hasGameStarted) {
                return;
            }

            await this.cast(skillSource, this.buildAutoCastResult(skillSource));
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
        const casterRuntime = this.getCasterRuntime(skillSource);
        this.readUnitWorldPosition(casterRuntime, this._autoCastResult.centerWorldPosition);
        this._autoCastResult.centerNode = skillSource.casterNode;
        this._autoCastResult.targetNode = null;
        this._autoCastResult.targetWorldPosition.set(this._autoCastResult.centerWorldPosition);
        this._autoCastResult.castDirection.set(1, 0, 0);
        return this._autoCastResult;
    }

    /** 按距离升序查找索敌范围内全部敌人 */
    private findTargetRuntimeList(campId: number, searchRange: number) {
        const targetRuntimeList = app.combatData.unitRegistrySystem.findTargetsInRangeByWorldPosition(
            this._casterWorldPosition,
            campId,
            searchRange,
        );
        targetRuntimeList.sort((left, right) => {
            this.readUnitWorldPosition(left, this._sortLeftWorldPosition);
            this.readUnitWorldPosition(right, this._sortRightWorldPosition);
            return Vec3.distance(this._casterWorldPosition, this._sortLeftWorldPosition)
                - Vec3.distance(this._casterWorldPosition, this._sortRightWorldPosition);
        });
        return targetRuntimeList;
    }

    /** 依据距离均分当前轮次的全部落雷 */
    private buildStrikeTargetRuntimeList(targetRuntimeList: BattleUnitRuntime[], strikeCount: number) {
        this._strikeTargetRuntimeList.length = 0;
        const targetCount = targetRuntimeList.length;
        const commonStrikeCount = Math.floor(strikeCount / targetCount);
        const remainderStrikeCount = strikeCount % targetCount;

        for (let targetIndex = 0; targetIndex < targetCount; targetIndex++) {
            const targetRuntime = targetRuntimeList[targetIndex];
            let targetStrikeCount = commonStrikeCount;
            if (targetIndex < remainderStrikeCount) {
                targetStrikeCount += 1;
            }
            for (let strikeIndex = 0; strikeIndex < targetStrikeCount; strikeIndex++) {
                /** 当前落雷目标位置快照 */
                const targetWorldPosition = new Vec3();
                this.readUnitWorldPosition(targetRuntime, targetWorldPosition);
                this._strikeTargetRuntimeList.push({
                    worldPosition: targetWorldPosition,
                });
            }
        }
    }

    /** 在索敌圆内构建随机落雷位置 */
    private buildRandomStrikeTargetRuntimeList(strikeCount: number, searchRange: number) {
        this._strikeTargetRuntimeList.length = 0;
        for (let strikeIndex = 0; strikeIndex < strikeCount; strikeIndex++) {
            /** 当前落雷随机角度 */
            const randomAngle = Math.random() * Math.PI * 2;
            /** 当前落雷随机半径 */
            const randomRadius = Math.sqrt(Math.random()) * searchRange;
            /** 当前随机落雷位置 */
            const targetWorldPosition = new Vec3(
                this._casterWorldPosition.x + Math.cos(randomAngle) * randomRadius,
                this._casterWorldPosition.y + Math.sin(randomAngle) * randomRadius,
                this._casterWorldPosition.z,
            );
            this._strikeTargetRuntimeList.push({
                worldPosition: targetWorldPosition,
            });
        }
    }

    /** 结算一道落雷的圆形范围伤害 */
    private applyAoeDamage(
        skillSource: BattleSkillSourceRuntime,
        impactWorldPosition: Vec3,
        aoeRadius: number,
        effectList: EffectRuntime[],
        effectContext: EffectApplyContext,
    ) {
        const targetRuntimeList = app.combatData.unitRegistrySystem.findTargetsInRangeByWorldPosition(
            impactWorldPosition,
            skillSource.campId,
            aoeRadius,
        );
        for (let targetIndex = 0; targetIndex < targetRuntimeList.length; targetIndex++) {
            app.combatData.battleEffectSystem.applyEffectList(
                effectList,
                effectContext,
                targetRuntimeList[targetIndex].node,
            );
        }
    }

    /** 构建最终索敌范围 */
    private buildSearchRange(attributeStats: BattleAttributeStats, skillPreview: BattleSkillSourceRuntime['skillPreview']) {
        if (this.configSearchRange <= 0) {
            throw new Error(`[LightningStrike] 索敌范围必须大于0: range=${this.configSearchRange}`);
        }
        return attributeStats.buildSkillRangeValue(this.configSearchRange, skillPreview);
    }

    /** 构建最终落雷数量 */
    private buildStrikeCount(
        attributeStats: BattleAttributeStats,
        skillPreview: BattleSkillSourceRuntime['skillPreview'],
        skillLevel: number,
    ) {
        if (skillLevel <= 0) {
            throw new Error(`[LightningStrike] 技能等级必须大于0: level=${skillLevel}`);
        }
        if (this.configBaseStrikeCount <= 0) {
            throw new Error(`[LightningStrike] 基础落雷数量必须大于0: count=${this.configBaseStrikeCount}`);
        }
        return attributeStats.buildSkillCountValue(skillPreview, this.configBaseStrikeCount);
    }

    /** 构建最终范围伤害半径 */
    private buildAoeRadius(attributeStats: BattleAttributeStats, skillPreview: BattleSkillSourceRuntime['skillPreview']) {
        if (this.configAoeRadius <= 0) {
            throw new Error(`[LightningStrike] 落雷伤害半径必须大于0: radius=${this.configAoeRadius}`);
        }
        return attributeStats.buildSkillRangeValue(this.configAoeRadius, skillPreview);
    }

    /** 构建伤害延迟秒数 */
    private buildDamageDelay() {
        if (this.configDamageDelay < 0) {
            throw new Error(`[LightningStrike] 落雷伤害延迟不能小于0: delay=${this.configDamageDelay}`);
        }
        return this.configDamageDelay;
    }

    /** 构建单道落雷实际延迟秒数 */
    private buildStrikeDelay() {
        if (this.configRandomDelay < 0) {
            throw new Error(`[LightningStrike] 单道随机延迟不能小于0: delay=${this.configRandomDelay}`);
        }
        return this.buildDamageDelay() + Math.random() * this.configRandomDelay;
    }

    /** 构建当前等级冷却时长 */
    private buildCooldownDuration(skillSource: BattleSkillSourceRuntime) {
        const casterRuntime = this.getCasterRuntime(skillSource);
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        const baseCooldown = this.readLevelNumberConfigValue(this.configCooldownByLevel, skillSource.skillLevel, 'cooldownByLevel');
        if (baseCooldown <= 0) {
            return 0;
        }
        return attributeStats.buildActiveSkillCooldown(baseCooldown, skillSource.skillPreview);
    }

    /** 构建伤害效果上下文 */
    private buildEffectContext(skillSource: BattleSkillSourceRuntime) {
        const effectContext: EffectApplyContext = {
            sourceType: 'skill',
            sourceId: skillSource.skillId,
            casterNode: skillSource.casterNode,
        };
        return effectContext;
    }

    /** 获取施法者运行时 */
    private getCasterRuntime(skillSource: BattleSkillSourceRuntime) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[LightningStrike] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        return casterRuntime;
    }

    /** 获取支持战斗属性计算的数值脚本 */
    private getAttributeStats(stats: unknown, skillId: number) {
        if (!(stats instanceof BattleAttributeStats)) {
            throw new Error(`[LightningStrike] 技能施法者数值脚本不支持战斗属性计算: skillId=${skillId}`);
        }
        return stats;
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

    /** 读取落雷表现生命周期 */
    private readEffectLifeSeconds(effectNode: Node) {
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

    /** 延迟销毁落雷表现节点 */
    private async destroyEffectNodeLater(effectNode: Node, delaySeconds: number) {
        const hasWaitCompleted = await this.waitForSeconds(delaySeconds);
        if (!hasWaitCompleted) {
            return;
        }
        if (effectNode.isValid) {
            effectNode.destroy();
        }
    }

    /** 判断自动施法循环是否仍然有效 */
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
