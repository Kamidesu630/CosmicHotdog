import { _decorator, CCFloat, Node, Prefab, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { hasPreviewAffectedEntryId } from '../../../../../cfg/prefabSkillRuntimeData';
import { EffectPlayAnim } from '../../../../common/effectPlayAnim';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { HeroStats } from '../../../../entity/hero/heroStats';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleUnitRuntime, BattleUnitType } from '../../unitRegistrySystem';
import type { UnitController } from '../../../../entity/unit/unitController';
import type { UnitStats } from '../../../../entity/unit/unitStats';
import {
    BattleSkillCastResult,
    BattleSkillPrefabConfigPreview,
    BattleSkillSourceRuntime,
} from './baseSkillConfig';
import { BaseWeaponSkillConfig } from './baseWeaponSkillConfig';

const { ccclass, property } = _decorator;

/** 整圆弧度 */
const FULL_CIRCLE_RADIAN = Math.PI * 2;

/** 轨道炮默认爆炸次数 */
const ORBITAL_CANNON_BASE_EXPLOSION_COUNT = 1;

/** 轨道炮爆炸特效对象池预热数量 */
const ORBITAL_CANNON_EXPLOSION_EFFECT_WARM_COUNT = 6;

/** 轨道炮爆炸镜头抖动持续时间 */
const ORBITAL_CANNON_SHAKE_DURATION = 0.50;

/** 轨道炮爆炸镜头横向抖动振幅 */
const ORBITAL_CANNON_SHAKE_AMPLITUDE_X = 60;

/** 轨道炮爆炸镜头纵向抖动振幅 */
const ORBITAL_CANNON_SHAKE_AMPLITUDE_Y = 60;

/** 轨道炮爆炸镜头抖动频率 */
const ORBITAL_CANNON_SHAKE_FREQUENCY = 20;

/** 经验词条编号 */
const ORBITAL_CANNON_EXP_GAIN_ENTRY_ID = 110;

/** 进化轨道炮经验掉落替换物品编号 */
const ADVANCED_ORBITAL_CANNON_EXP_DROP_ITEM_ID = 504;

/** 轨道炮技能脚本 */
@ccclass('OrbitalCannon')
export class OrbitalCannon extends BaseWeaponSkillConfig {
    /** 爆炸表现预制体，当前可为空 */
    @property({
        type: Prefab,
        displayName: '爆炸特效预制体',
        tooltip: '拖入轨道炮落点爆炸时播放的特效预制体',
    })
    public configExplosionEffectPrefab: Prefab | null = null;

    /** 爆炸伤害半径 */
    @property({
        type: CCFloat,
        displayName: '爆炸半径',
        tooltip: '轨道炮单次爆炸的圆形伤害范围半径',
    })
    public configExplosionRadius: number = 800;

    /** 累计经验转伤害比例 */
    @property({
        type: CCFloat,
        displayName: '经验转伤比例',
        tooltip: '本局累计获得经验总数转成额外伤害的比例，0.1 表示取累计经验的 10% 叠加到技能伤害',
    })
    public configExperienceBonusDamageRatio: number = 0.1;

    /** 是否为进化武器 */
    @property({
        displayName: '进化武器',
        tooltip: '勾选后启用进化轨道炮效果，并显示进化专属配置',
    })
    public configIsAdvancedWeapon: boolean = false;

    /** 进化普通怪经验掉落倍率 */
    @property({
        type: CCFloat,
        displayName: '进化经验掉落倍率',
        tooltip: '进化轨道炮秒杀普通怪物后，其经验掉落拾取时的倍率',
        visible: function (this: OrbitalCannon) {
            return this.configIsAdvancedWeapon;
        },
    })
    public configAdvancedExperienceDropMultiplier: number = 1.5;

    /** 自动施法结果缓存 */
    private _autoCastResult: BattleSkillCastResult;

    /** 施法者世界坐标缓存 */
    private _casterWorldPosition: Vec3 = new Vec3();

    /** 单次爆炸中心缓存 */
    private _impactCenterWorldPosition: Vec3 = new Vec3();

    /** 当前自动循环版本号 */
    private _autoCastLoopVersion: number = 0;

    /** 当前是否正在自动施法 */
    private _isAutoCasting: boolean = false;

    /** 已注册爆炸特效对象池键集合 */
    private _registeredExplosionEffectPoolKeySet: Set<string> = new Set<string>();

    constructor() {
        super();
        this.configDesc = '每10秒，在自身周围随机区域引发轨道轰炸，对爆炸范围内的全部敌人造成高额伤害。';
        this.configAffectedAttrIdList = [1];
        this.configAffectedEntryIdList = [101, 103, 108, 109, 110];
        this.configCooldownByLevel = [10, 10, 10, 10, 10];
        this.configDamageByLevel = [1000, 1100, 1200, 1300, 1400];
        this.configSearchRange = 500;
        this._autoCastResult = {
            centerNode: null,
            centerWorldPosition: new Vec3(),
            targetNode: null,
            targetWorldPosition: new Vec3(),
            castDirection: new Vec3(1, 0, 0),
        };
    }

    /** 当前技能是否由脚本自管自动循环 */
    public isSelfManagedAutoSkill() {
        return true;
    }

    /** 注册后启动自动循环 */
    public async onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        this.ensureExplosionEffectPoolRegistered(skillSource.skillId);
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

    /** 构建当前预制体配置快照 */
    public buildPrefabConfigPreview() {
        return {
            ...this.buildBasePrefabConfigPreview(),
            targetRelation: 'enemy',
            targetKey: 'randomAreaAroundCaster',
            triggerKey: 'activeCast',
            impactRadius: this.configSearchRange,
            explosionRadius: this.configExplosionRadius,
            experienceBonusDamageRatio: this.configExperienceBonusDamageRatio,
            explosionEffectPrefab: this.configExplosionEffectPrefab,
        };
    }

    /** 执行一次轨道轰炸 */
    protected async castWeaponSkill(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        app.audioMgr.playOrbitalCannonCastClip();
        const casterRuntime = this.getCasterRuntime(skillSource);
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        const heroStats = this.getHeroStats(skillSource);
        const explosionCount = this.buildExplosionCount();
        const explosionRadius = this.buildExplosionRadius(attributeStats, skillSource.skillPreview);
        const damageEffectList = this.buildDamageEffectList(skillSource, attributeStats, heroStats);
        const effectContext = this.buildEffectContext(skillSource);

        this.readCasterWorldPosition(casterRuntime, this._casterWorldPosition);
        for (let explosionIndex = 0; explosionIndex < explosionCount; explosionIndex++) {
            this.buildRandomImpactCenter(this._casterWorldPosition, this._impactCenterWorldPosition);
            const impactCenterWorldPosition = new Vec3(
                this._impactCenterWorldPosition.x,
                this._impactCenterWorldPosition.y,
                this._impactCenterWorldPosition.z,
            );
            this.playExplosionEffect(
                skillSource,
                impactCenterWorldPosition,
                explosionRadius,
                damageEffectList,
                effectContext,
            );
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
            await this.cast(skillSource, castResult);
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
        this.readCasterWorldPosition(casterRuntime, this._autoCastResult.centerWorldPosition);
        this._autoCastResult.centerNode = skillSource.casterNode;
        this._autoCastResult.targetNode = null;
        this._autoCastResult.targetWorldPosition.set(this._autoCastResult.centerWorldPosition);
        this._autoCastResult.castDirection.set(1, 0, 0);
        return this._autoCastResult;
    }

    /** 结算一次爆炸范围伤害 */
    private applyExplosionDamage(
        skillSource: BattleSkillSourceRuntime,
        impactCenterWorldPosition: Vec3,
        explosionRadius: number,
        damageEffectList: EffectRuntime[],
        effectContext: EffectApplyContext,
    ) {
        const targetRuntimeList = app.combatData.unitRegistrySystem.findTargetsInRangeByWorldPosition(
            impactCenterWorldPosition,
            skillSource.campId,
            explosionRadius,
        );
        for (let i = 0; i < targetRuntimeList.length; i++) {
            app.combatData.battleEffectSystem.applyEffectList(
                damageEffectList,
                effectContext,
                targetRuntimeList[i].node,
            );
        }
    }

    /** 构建最终伤害效果列表 */
    private buildDamageEffectList(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        heroStats: HeroStats,
    ) {
        const baseDamage = this.readLevelNumberConfigValue(this.configDamageByLevel, skillSource.skillLevel, 'damageByLevel');
        const finalDamage = attributeStats.buildSkillFinalDamage(skillSource.skillPreview, baseDamage)
            + this.buildExperienceBonusDamage(heroStats, skillSource.skillPreview);
        const effectList: EffectRuntime[] = [{
            effectId: 0,
            name: 'orbitalCannonDamage',
            effectKey: 'damage',
            value: finalDamage,
            duration: 0,
        }];
        return effectList;
    }

    /** 构建效果上下文 */
    private buildEffectContext(skillSource: BattleSkillSourceRuntime) {
        const effectContext: EffectApplyContext = {
            sourceType: 'skill',
            sourceId: skillSource.skillId,
            casterNode: skillSource.casterNode,
        };
        return effectContext;
    }

    /** 构建最终爆炸次数 */
    private buildExplosionCount() {
        return ORBITAL_CANNON_BASE_EXPLOSION_COUNT;
    }

    /** 构建最终爆炸半径 */
    private buildExplosionRadius(attributeStats: BattleAttributeStats, skillPreview: BattleSkillPrefabConfigPreview) {
        const explosionRadius = this.configExplosionRadius;
        if (explosionRadius <= 0) {
            throw new Error(`[OrbitalCannon] 爆炸半径必须大于0: radius=${explosionRadius}`);
        }
        return attributeStats.buildSkillRangeValue(explosionRadius, skillPreview);
    }

    /** 构建累计经验带来的额外伤害 */
    private buildExperienceBonusDamage(
        heroStats: HeroStats,
        skillPreview: BattleSkillPrefabConfigPreview,
    ) {
        if (!hasPreviewAffectedEntryId(skillPreview, ORBITAL_CANNON_EXP_GAIN_ENTRY_ID)) {
            return 0;
        }
        return heroStats.currentTotalBattleExperience * this.readExperienceBonusDamageRatio();
    }

    /** 读取累计经验转伤害比例 */
    private readExperienceBonusDamageRatio() {
        const ratio = this.configExperienceBonusDamageRatio;
        if (!Number.isFinite(ratio)) {
            throw new Error(`[OrbitalCannon] 经验转伤比例非法: ratio=${ratio}`);
        }
        if (ratio < 0) {
            throw new Error(`[OrbitalCannon] 经验转伤比例不能小于0: ratio=${ratio}`);
        }
        return ratio;
    }

    /** 构建最终冷却 */
    private buildCooldownDuration(skillSource: BattleSkillSourceRuntime) {
        const casterRuntime = this.getCasterRuntime(skillSource);
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        const baseCooldown = this.readLevelNumberConfigValue(this.configCooldownByLevel, skillSource.skillLevel, 'cooldownByLevel');
        if (baseCooldown < 0) {
            throw new Error(`[OrbitalCannon] 技能冷却时间不能小于0: cooldown=${baseCooldown}`);
        }
        if (baseCooldown <= 0) {
            return 0;
        }
        return attributeStats.buildActiveSkillCooldown(baseCooldown, skillSource.skillPreview);
    }

    /** 构建随机爆炸中心 */
    private buildRandomImpactCenter(casterWorldPosition: Vec3, out: Vec3) {
        const impactRadius = this.configSearchRange;
        if (impactRadius <= 0) {
            throw new Error(`[OrbitalCannon] 随机落点半径必须大于0: radius=${impactRadius}`);
        }
        const randomAngle = Math.random() * FULL_CIRCLE_RADIAN;
        const randomRadius = Math.sqrt(Math.random()) * impactRadius;
        out.set(
            casterWorldPosition.x + Math.cos(randomAngle) * randomRadius,
            casterWorldPosition.y + Math.sin(randomAngle) * randomRadius,
            0,
        );
    }

    /** 获取施法者运行时 */
    private getCasterRuntime(skillSource: BattleSkillSourceRuntime) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[OrbitalCannon] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        return casterRuntime;
    }

    /** 获取英雄数值脚本 */
    private getHeroStats(skillSource: BattleSkillSourceRuntime) {
        const casterRuntime = this.getCasterRuntime(skillSource);
        if (!(casterRuntime.stats instanceof HeroStats)) {
            throw new Error(`[OrbitalCannon] 技能施法者不是 HeroStats: skillId=${skillSource.skillId}`);
        }
        return casterRuntime.stats as HeroStats;
    }

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(casterRuntime: BattleUnitRuntime, out: Vec3) {
        if (casterRuntime.body !== null) {
            if (!casterRuntime.body.isValid) {
                app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(casterRuntime.node, out);
                return;
            }
            casterRuntime.body.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(casterRuntime.node, out);
    }

    /** 播放爆炸特效 */
    private async playExplosionEffect(
        skillSource: BattleSkillSourceRuntime,
        impactCenterWorldPosition: Vec3,
        explosionRadius: number,
        damageEffectList: EffectRuntime[],
        effectContext: EffectApplyContext,
    ) {
        if (this.configExplosionEffectPrefab === null) {
            throw new Error(`[OrbitalCannon] 爆炸特效预制体未配置: skillId=${skillSource.skillId}`);
        }
        const effectScale = this.buildExplosionEffectScale(explosionRadius);
        const effectNode = await app.objectPoolManager.spawnAndInit(
            this.buildExplosionEffectPoolKey(skillSource.skillId),
            {
                poolKey: this.buildExplosionEffectPoolKey(skillSource.skillId),
                autoRecycleOnFinished: true,
                onDamageCallback: () => {
                    app.audioMgr.playOrbitalCannonExplodeClip();
                    this.playExplosionCameraShake();
                    this.executeGlobalNormalEnemy(skillSource);
                    this.applyExplosionDamage(
                        skillSource,
                        impactCenterWorldPosition,
                        explosionRadius,
                        damageEffectList,
                        effectContext,
                    );
                },
            },
            app.combatData.worldRoot.effectRoot,
            impactCenterWorldPosition,
        );
        effectNode.active = true;
        effectNode.angle = 0;
        effectNode.setScale(1, 1, 1);
        this.applyExplosionEffectScale(effectNode, effectScale);
        const effectPlayAnim = app.objectPoolManager.getCachedScript<EffectPlayAnim>(effectNode);
        effectPlayAnim.playAnimation();
    }

    /** 进化轨道炮处决全图普通怪物 */
    private executeGlobalNormalEnemy(skillSource: BattleSkillSourceRuntime) {
        if (!this.configIsAdvancedWeapon) {
            return;
        }
        const experienceDropMultiplier = this.readAdvancedExperienceDropMultiplier();
        const enemyRuntimeList = app.combatData.unitRegistrySystem.getUnitsByType(BattleUnitType.ENEMY);
        for (let i = 0; i < enemyRuntimeList.length; i++) {
            const enemyRuntime = enemyRuntimeList[i];
            const unitController = enemyRuntime.controller as UnitController;
            if (unitController.unitType !== 'enemy') {
                continue;
            }
            const unitStats = enemyRuntime.stats as UnitStats;
            unitStats.executeBySkill(
                skillSource.casterNode,
                experienceDropMultiplier,
                ADVANCED_ORBITAL_CANNON_EXP_DROP_ITEM_ID,
            );
        }
    }

    /** 读取进化普通怪经验掉落倍率 */
    private readAdvancedExperienceDropMultiplier() {
        const multiplier = this.configAdvancedExperienceDropMultiplier;
        if (!Number.isFinite(multiplier) || multiplier <= 0) {
            throw new Error(`[OrbitalCannon] 进化经验掉落倍率非法: multiplier=${multiplier}`);
        }
        return multiplier;
    }

    /** 确保爆炸特效对象池已注册 */
    private ensureExplosionEffectPoolRegistered(skillId: number) {
        const effectPoolKey = this.buildExplosionEffectPoolKey(skillId);
        if (this._registeredExplosionEffectPoolKeySet.has(effectPoolKey)) {
            return;
        }
        if (this.configExplosionEffectPrefab === null) {
            throw new Error(`[OrbitalCannon] 爆炸特效预制体未配置: skillId=${skillId}`);
        }
        app.objectPoolManager.registerConfig(
            effectPoolKey,
            this.configExplosionEffectPrefab,
            ORBITAL_CANNON_EXPLOSION_EFFECT_WARM_COUNT,
            12,
            'EffectPlayAnim',
        );
        this._registeredExplosionEffectPoolKeySet.add(effectPoolKey);
    }

    /** 构建爆炸特效对象池键 */
    private buildExplosionEffectPoolKey(skillId: number) {
        return `skill_${skillId}_orbitalCannon_explosion`;
    }

    /** 对爆炸特效图片节点应用等比缩放 */
    private applyExplosionEffectScale(effectNode: Node, effectScale: number) {
        const imgNode = effectNode.getChildByName('img');
        if (imgNode === null) {
            throw new Error(`[OrbitalCannon] 爆炸特效缺少 img 子节点: node=${effectNode.name}`);
        }
        imgNode.setScale(effectScale, effectScale, effectScale);
    }

    /** 播放爆炸镜头抖动 */
    private playExplosionCameraShake() {
        app.combatData.battleCameraSystem.playShake({
            duration: ORBITAL_CANNON_SHAKE_DURATION,
            amplitudeX: ORBITAL_CANNON_SHAKE_AMPLITUDE_X,
            amplitudeY: ORBITAL_CANNON_SHAKE_AMPLITUDE_Y,
            frequency: ORBITAL_CANNON_SHAKE_FREQUENCY,
            fadeOut: true,
        });
    }

    /** 获取支持战斗属性计算的数值脚本 */
    private getAttributeStats(stats: unknown, skillId: number) {
        if (!(stats instanceof BattleAttributeStats)) {
            throw new Error(`[OrbitalCannon] 技能施法者数值脚本不支持战斗属性计算: skillId=${skillId}`);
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
