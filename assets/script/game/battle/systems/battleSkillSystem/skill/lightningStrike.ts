import { _decorator, Animation, instantiate, Node, Prefab, Vec3 } from 'cc';
import app from '../../../../../app';
import { buildSkillPreviewEffectList } from '../../../../../cfg/prefabSkillRuntimeData';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleUnitRuntime } from '../../unitRegistrySystem';
import { BattleSkillCastResult, BattleSkillSourceRuntime } from './baseSkillConfig';
import { BaseWeaponSkillConfig } from './baseWeaponSkillConfig';

const { ccclass } = _decorator;

/** 进化落雷技能编号 */
const LIGHTNING_STRIKE_SKILL_ID = 10002;

/** 技能资源分包 */
const LIGHTNING_STRIKE_BUNDLE = 'skill';

/** 落雷表现资源路径 */
const LIGHTNING_STRIKE_EFFECT_PREFAB_PATH = 'heroSkill/weapon/chainLightning/prefab/frame_3';

/** 单轮落雷的目标分配状态 */
interface LightningStrikeCycleRuntime {
    /** 各目标已分配落雷次数 */
    assignedStrikeCountByUnitId: Map<number, number>;
}

/** 雷霆之力进化技能脚本执行器 */
@ccclass('LightningStrike')
export class LightningStrike extends BaseWeaponSkillConfig {
    /** 落雷表现预制体缓存 */
    private _lightningEffectPrefab: Prefab = null;

    /** 落雷伤害延迟秒数 */
    public configDamageDelay: number = 0.3;

    /** 单道落雷附加随机延迟秒数 */
    public configRandomDelay: number = 1;

    /** 每轮基础落雷数量 */
    public configBaseStrikeCount: number = 9;

    /** 单道落雷伤害半径 */
    public configAoeRadius: number = 50;

    /** 施法结果缓存 */
    private _autoCastResult: BattleSkillCastResult;

    /** 施法者坐标缓存 */
    private _casterWorldPosition: Vec3 = new Vec3();

    /** 排序左侧目标坐标缓存 */
    private _sortLeftWorldPosition: Vec3 = new Vec3();

    /** 排序右侧目标坐标缓存 */
    private _sortRightWorldPosition: Vec3 = new Vec3();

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
        this.configEnableProjectileEffectScale = true;
        this.configExplosionEffectBasePixelDiameter = 100;
        this.configProjectileBasePixelDiameter = 0;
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
        if (skillId !== LIGHTNING_STRIKE_SKILL_ID) {
            throw new Error(`[LightningStrike] 不支持的技能编号: skillId=${skillId}`);
        }
        this.configDesc = '对玩家周围敌人落下雷霆，造成范围伤害。';
        this.configCooldownByLevel = [2.5];
        this.configDamageByLevel = [460];
        this.configSearchRange = 500;
        this.configDamageDelay = 0.3;
        this.configRandomDelay = 1;
        this.configBaseStrikeCount = 9;
        this.configAoeRadius = 50;
    }

    /** 当前技能由脚本自管自动循环 */
    public isSelfManagedAutoSkill() {
        return true;
    }

    /** 注册后启动自动循环 */
    public async onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        this._lightningEffectPrefab = await app.loadResMgr.loadAsset<Prefab>(
            LIGHTNING_STRIKE_EFFECT_PREFAB_PATH,
            Prefab,
            LIGHTNING_STRIKE_BUNDLE,
        );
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

    /** 构建预制体配置快照 */
    public buildPrefabConfigPreview() {
        return {
            ...this.buildBasePrefabConfigPreview(),
            targetRelation: 'enemy',
            targetKey: 'allEnemyInRangeByDistance',
            triggerKey: 'activeCast',
            searchRange: this.configSearchRange,
            baseStrikeCount: this.configBaseStrikeCount,
            aoeRadius: this.configAoeRadius,
            damageDelay: this.configDamageDelay,
            randomDelay: this.configRandomDelay,
        };
    }

    /** 执行一轮落雷 */
    protected async castWeaponSkill(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        const casterRuntime = this.getCasterRuntime(skillSource);
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        const searchRange = this.buildSearchRange(attributeStats, skillSource.skillPreview);
        const strikeCount = this.buildStrikeCount(attributeStats, skillSource.skillPreview, skillSource.skillLevel);
        const aoeRadius = this.buildAoeRadius(attributeStats, skillSource.skillPreview);
        const effectList = buildSkillPreviewEffectList(skillSource.skillPreview, skillSource.skillLevel);
        const effectContext = this.buildEffectContext(skillSource);

        /** 当前轮次落雷任务所属循环版本 */
        const loopVersion = this._autoCastLoopVersion;
        /** 当前轮次落雷目标分配状态 */
        const cycleRuntime: LightningStrikeCycleRuntime = {
            assignedStrikeCountByUnitId: new Map<number, number>(),
        };
        for (let strikeIndex = 0; strikeIndex < strikeCount; strikeIndex++) {
            this.executeStrikeAfterDelay(
                skillSource,
                searchRange,
                aoeRadius,
                effectList,
                effectContext,
                loopVersion,
                cycleRuntime,
            );
        }
    }

    /** 等待单道随机延迟后结算落雷 */
    private async executeStrikeAfterDelay(
        skillSource: BattleSkillSourceRuntime,
        searchRange: number,
        aoeRadius: number,
        effectList: EffectRuntime[],
        effectContext: EffectApplyContext,
        loopVersion: number,
        cycleRuntime: LightningStrikeCycleRuntime,
    ) {
        const hasWaitCompleted = await this.waitForSeconds(this.buildStrikeDelay());
        if (!hasWaitCompleted || !this.isAutoCastLoopActive(skillSource, loopVersion)) {
            return;
        }
        const impactWorldPosition = this.resolveImpactWorldPosition(skillSource, searchRange, cycleRuntime);
        app.audioMgr.playChainLightningClip();
        this.playLightningEffect(impactWorldPosition, aoeRadius);
        this.applyAoeDamage(skillSource, impactWorldPosition, aoeRadius, effectList, effectContext);
    }

    /** 在落点播放已配置的落雷表现 */
    private playLightningEffect(impactWorldPosition: Vec3, aoeRadius: number) {
        const effectNode = instantiate(this._lightningEffectPrefab);
        effectNode.parent = app.combatData.worldRoot.effectRoot;
        effectNode.setWorldPosition(impactWorldPosition);
        effectNode.active = true;
        const effectScale = this.buildExplosionEffectScale(aoeRadius);
        effectNode.setScale(effectScale, effectScale, effectScale);

        const lifeSeconds = this.readEffectLifeSeconds(effectNode);
        this.destroyEffectNodeLater(effectNode, lifeSeconds);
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

    /** 在落雷实际结算时选择当前落点 */
    private resolveImpactWorldPosition(
        skillSource: BattleSkillSourceRuntime,
        searchRange: number,
        cycleRuntime: LightningStrikeCycleRuntime,
    ) {
        const casterRuntime = this.getCasterRuntime(skillSource);
        this.readUnitWorldPosition(casterRuntime, this._casterWorldPosition);
        const targetRuntimeList = this.findTargetRuntimeList(skillSource.campId, searchRange);
        if (targetRuntimeList.length <= 0) {
            return this.buildRandomImpactWorldPosition(searchRange);
        }

        /** 当前最优目标 */
        let selectedTargetRuntime = targetRuntimeList[0];
        /** 当前最少已分配次数 */
        let minimumAssignedStrikeCount = this.readAssignedStrikeCount(cycleRuntime, selectedTargetRuntime.unitId);
        for (let targetIndex = 1; targetIndex < targetRuntimeList.length; targetIndex++) {
            const targetRuntime = targetRuntimeList[targetIndex];
            const assignedStrikeCount = this.readAssignedStrikeCount(cycleRuntime, targetRuntime.unitId);
            if (assignedStrikeCount >= minimumAssignedStrikeCount) {
                continue;
            }
            selectedTargetRuntime = targetRuntime;
            minimumAssignedStrikeCount = assignedStrikeCount;
        }

        cycleRuntime.assignedStrikeCountByUnitId.set(
            selectedTargetRuntime.unitId,
            minimumAssignedStrikeCount + 1,
        );
        const impactWorldPosition = new Vec3();
        this.readUnitWorldPosition(selectedTargetRuntime, impactWorldPosition);
        return impactWorldPosition;
    }

    /** 构建角色索敌范围内的随机落点 */
    private buildRandomImpactWorldPosition(searchRange: number) {
        /** 当前落雷随机角度 */
        const randomAngle = Math.random() * Math.PI * 2;
        /** 当前落雷随机半径 */
        const randomRadius = Math.sqrt(Math.random()) * searchRange;
        return new Vec3(
            this._casterWorldPosition.x + Math.cos(randomAngle) * randomRadius,
            this._casterWorldPosition.y + Math.sin(randomAngle) * randomRadius,
            this._casterWorldPosition.z,
        );
    }

    /** 读取目标在当前轮次已分配的落雷次数 */
    private readAssignedStrikeCount(cycleRuntime: LightningStrikeCycleRuntime, unitId: number) {
        const assignedStrikeCount = cycleRuntime.assignedStrikeCountByUnitId.get(unitId);
        if (assignedStrikeCount === undefined) {
            return 0;
        }
        return assignedStrikeCount;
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
