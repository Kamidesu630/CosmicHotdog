import { _decorator, Prefab, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleUnitRuntime } from '../../unitRegistrySystem';
import {
    BattleSkillCastResult,
    BattleSkillPrefabConfigPreview,
    BattleSkillSourceRuntime,
} from './baseSkillConfig';
import { BaseAutoSkillConfig } from './baseAutoSkillConfig';

const { ccclass } = _decorator;

/** 整圆弧度 */
const FULL_CIRCLE_RADIAN = Math.PI * 2;

/** 轨道炮随机落点半径 */
const ORBITAL_CANNON_IMPACT_RADIUS = 500;

/** 轨道炮爆炸伤害半径 */
const ORBITAL_CANNON_EXPLOSION_RADIUS = 800;

/** 轨道炮默认爆炸次数 */
const ORBITAL_CANNON_BASE_EXPLOSION_COUNT = 1;

/** 轨道炮技能脚本 */
@ccclass('OrbitalCannon')
export class OrbitalCannon extends BaseAutoSkillConfig {
    /** 爆炸表现预制体，当前可为空 */
    public configExplosionEffectPrefab: Prefab | null = null;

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

    constructor() {
        super();
        this.configDesc = '每10秒，在自身周围随机区域引发轨道轰炸，对爆炸范围内的全部敌人造成高额伤害。';
        this.configAffectedAttrIdList = [1];
        this.configAffectedEntryIdList = [101, 108, 103, 109];
        this.configCooldownByLevel = [10, 10, 10, 10, 10];
        this.configDamageByLevel = [1000, 1100, 1200, 1300, 1400];
        this.configSearchRange = 0;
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

    /** 构建当前预制体配置快照 */
    public buildPrefabConfigPreview() {
        return {
            ...this.buildBasePrefabConfigPreview(),
            targetRelation: 'enemy',
            targetKey: 'randomAreaAroundCaster',
            triggerKey: 'activeCast',
            impactRadius: ORBITAL_CANNON_IMPACT_RADIUS,
            explosionRadius: ORBITAL_CANNON_EXPLOSION_RADIUS,
            explosionEffectPrefab: this.configExplosionEffectPrefab,
        };
    }

    /** 执行一次轨道轰炸 */
    public async cast(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        void castResult;
        const casterRuntime = this.getCasterRuntime(skillSource);
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        const explosionCount = this.buildExplosionCount(attributeStats, skillSource.skillPreview);
        const explosionRadius = this.buildExplosionRadius(attributeStats, skillSource.skillPreview);
        const damageEffectList = this.buildDamageEffectList(skillSource, attributeStats);
        const effectContext = this.buildEffectContext(skillSource);

        this.readCasterWorldPosition(casterRuntime, this._casterWorldPosition);
        for (let explosionIndex = 0; explosionIndex < explosionCount; explosionIndex++) {
            this.buildRandomImpactCenter(this._casterWorldPosition, this._impactCenterWorldPosition);
            this.applyExplosionDamage(
                skillSource,
                this._impactCenterWorldPosition,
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
    private buildDamageEffectList(skillSource: BattleSkillSourceRuntime, attributeStats: BattleAttributeStats) {
        const baseDamage = this.readLevelNumberConfigValue(this.configDamageByLevel, skillSource.skillLevel, 'damageByLevel');
        const finalDamage = attributeStats.buildSkillFinalDamage(skillSource.skillPreview, baseDamage);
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
    private buildExplosionCount(attributeStats: BattleAttributeStats, skillPreview: BattleSkillPrefabConfigPreview) {
        return attributeStats.buildSkillCountValue(skillPreview, ORBITAL_CANNON_BASE_EXPLOSION_COUNT);
    }

    /** 构建最终爆炸半径 */
    private buildExplosionRadius(attributeStats: BattleAttributeStats, skillPreview: BattleSkillPrefabConfigPreview) {
        return attributeStats.buildSkillRangeValue(ORBITAL_CANNON_EXPLOSION_RADIUS, skillPreview);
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
        const randomAngle = Math.random() * FULL_CIRCLE_RADIAN;
        const randomRadius = Math.sqrt(Math.random()) * ORBITAL_CANNON_IMPACT_RADIUS;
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

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(casterRuntime: BattleUnitRuntime, out: Vec3) {
        if (casterRuntime.damagePos !== null) {
            if (!casterRuntime.damagePos.isValid) {
                app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(casterRuntime.node, out);
                return;
            }
            casterRuntime.damagePos.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(casterRuntime.node, out);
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
