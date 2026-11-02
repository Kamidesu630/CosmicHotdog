import { _decorator, Node, ParticleSystem2D } from 'cc';
import app from '../../../../../app';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleSkillSourceRuntime } from './baseSkillConfig';
import { BaseHeroPassiveSkillConfig } from './baseHeroPassiveSkillConfig';

const { ccclass } = _decorator;

/** 杀戮加速技能编号 */
const KILLING_SPREE_SKILL_ID = 103;
/** 技能资源分包 */
const KILLING_SPREE_BUNDLE = 'tutorial';
/** 杀戮加速触发特效资源路径 */
const KILLING_SPREE_CAST_EFFECT_PREFAB_PATH = 'heroSkill/hero/killingSpree/prefab/massacre';

/** 杀戮加速触发特效对象池键 */
const KILLING_SPREE_CAST_EFFECT_POOL_KEY = 'killingSpreeCastEffect';
/** 杀戮加速触发特效预热数量 */
const KILLING_SPREE_CAST_EFFECT_WARM_COUNT = 2;
/** 杀戮加速触发特效最大数量 */
const KILLING_SPREE_CAST_EFFECT_MAX_COUNT = 8;

interface KillingSpreeEffectRuntime {
    /** 特效节点 */
    effectNode: Node;
    /** 循环播放的杀戮粒子 */
    particle: ParticleSystem2D;
}

/** 杀戮加速技能配置原型 */
@ccclass('KillingSpree')
export class KillingSpree extends BaseHeroPassiveSkillConfig {
    /** 当前激活中的触发特效列表 */
    private _activeEffectRuntimeList: KillingSpreeEffectRuntime[] = [];

    /** 触发击杀数 */
    public configKillCountTrigger: number = 0;

    /** 主动技能冷却倒计时速度提升百分比 */
    public configCooldownCountdownSpeedPercent: number = 0;

    /** Buff持续时间 */
    public configBuffDuration: number = 0;

    /** 触发特效对象池是否已注册 */
    private _isCastEffectPoolRegistered: boolean = false;

    /** 触发特效对象池注册任务 */
    private _castEffectPoolRegistrationTask: Promise<void> | null = null;

    /** 技能来源生命周期版本，取消卸载前尚未完成的触发请求 */
    private _skillSourceVersion = 0;

    constructor() {
        super();
        this.configEnablePassiveSkillProgress = true;
        this.configEnablePassiveSkillProgressText = true;
    }

    /** 按技能编号初始化表外固定配置 */
    public initializeSkillConfig(skillId: number) {
        if (skillId !== KILLING_SPREE_SKILL_ID) {
            throw new Error(`[KillingSpree] 不支持的技能编号: skillId=${skillId}`);
        }
        this.configAffectedEntryIdList = [];
        this.configCooldownByLevel = [];
        this.configDamageByLevel = [];
        this.configEffectiveDamageRangeScaleBase = 1;
        this.configEnableProjectileEffectScale = false;
        this.configSearchRange = 0;
        this.configEnablePassiveSkillProgress = true;
        this.configEnablePassiveSkillProgressText = true;
    }

    /** 获取 HUD 被动技能进度文本 */
    public getPassiveSkillHudProgressText() {
        return `击杀:${this.getPassiveSkillHudProgressValueText()}`;
    }

    /** 技能注册时清空累计状态 */
    public async onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        this._skillSourceVersion++;
        this.initPassiveSkillProgress(skillSource, this.configKillCountTrigger);
        await this.ensureCastEffectPoolRegistered();
    }

    /** 技能卸载时清空累计状态 */
    public onSkillSourceUnregistered(skillSource: BattleSkillSourceRuntime) {
        this._skillSourceVersion++;
        this.resetPassiveSkillProgress(skillSource);
        this.recycleAllActiveCastEffects();
    }

    /** 击杀达标后自动触发增益 */
    public async onKillEnemy(skillSource: BattleSkillSourceRuntime, killCount: number) {
        const isProgressFull = this.accumulatePassiveSkillProgress(skillSource, killCount);
        if (!isProgressFull) {
            return;
        }
        /** 等待资源前记录本次技能来源版本 */
        const sourceVersion = this._skillSourceVersion;
        await this.ensureCastEffectPoolRegistered();
        if (sourceVersion === this._skillSourceVersion) {
            this.triggerBuff(skillSource);
        }
    }

    /** 触发一次杀戮被动增益 */
    private triggerBuff(skillSource: BattleSkillSourceRuntime) {
        app.audioMgr.playHero1Skill3Clip();
        const effectList = this.buildBuffEffectList();
        /** 原被动持续时间由目标属性修正，表现与实际生命周期使用同一结果 */
        const attributeStats = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode).stats as BattleAttributeStats;
        const finalDuration = attributeStats.buildTimedEffectDuration(effectList[0].duration);
        for (const effect of effectList) {
            effect.duration = finalDuration;
            effect.durationIsFinal = true;
        }
        const effectContext: EffectApplyContext = {
            sourceType: 'skill',
            sourceId: skillSource.skillId,
            casterNode: skillSource.casterNode,
        };
        app.combatData.battleEffectSystem.applyEffectList(
            effectList,
            effectContext,
            skillSource.casterNode,
        );
        const buffDuration = effectList[0].duration;
        this.playCastEffectForDuration(skillSource, buffDuration);
        this.resetBuffStateAfterDuration(skillSource, buffDuration);
    }

    /** 增益持续结束后重置击杀累计与 HUD 进度 */
    private async resetBuffStateAfterDuration(skillSource: BattleSkillSourceRuntime, duration: number) {
        const hasWaitCompleted = await this.waitForSeconds(duration);
        if (!hasWaitCompleted) {
            return;
        }
        this.resetPassiveSkillProgress(skillSource);
    }

    /** 构建被动增益效果列表 */
    private buildBuffEffectList() {
        const buffDuration = this.configBuffDuration;
        if (buffDuration <= 0) {
            throw new Error(`[KillingSpree] Buff 持续时间必须大于0: duration=${buffDuration}`);
        }

        const cooldownCountdownSpeedPercent = this.configCooldownCountdownSpeedPercent;
        const effectList: EffectRuntime[] = [];
        if (cooldownCountdownSpeedPercent !== 0) {
            effectList.push({
                effectId: 0,
                name: 'killingSpreeCooldown',
                effectKey: 'addSkillCooldownPct',
                value: cooldownCountdownSpeedPercent,
                duration: buffDuration,
            });
        }
        if (effectList.length <= 0) {
            throw new Error('[KillingSpree] 被动增益效果列表为空');
        }
        return effectList;
    }

    /** 确保触发特效对象池已注册 */
    private async ensureCastEffectPoolRegistered() {
        if (this._isCastEffectPoolRegistered) {
            return;
        }
        if (this._castEffectPoolRegistrationTask !== null) {
            await this._castEffectPoolRegistrationTask;
            return;
        }
        this._castEffectPoolRegistrationTask = app.objectPoolManager.registerConfigByPath(
            KILLING_SPREE_CAST_EFFECT_POOL_KEY,
            KILLING_SPREE_CAST_EFFECT_PREFAB_PATH,
            KILLING_SPREE_CAST_EFFECT_WARM_COUNT,
            KILLING_SPREE_CAST_EFFECT_MAX_COUNT,
            KILLING_SPREE_BUNDLE,
        );
        try {
            await this._castEffectPoolRegistrationTask;
            this._isCastEffectPoolRegistered = true;
        }
        finally {
            this._castEffectPoolRegistrationTask = null;
        }
    }

    /** 播放触发特效并在持续时间结束后回收 */
    private async playCastEffectForDuration(skillSource: BattleSkillSourceRuntime, duration: number) {
        /** 单位注册时缓存的 hero/anchors/body，施法节点为外层 player */
        const bodyNode = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode).body;

        /** 特效节点 */
        const effectNode = app.objectPoolManager.spawnImmediately(
            KILLING_SPREE_CAST_EFFECT_POOL_KEY,
            bodyNode,
        );
        effectNode.active = true;
        effectNode.angle = 0;
        effectNode.setPosition(0, 0, 0);
        effectNode.setScale(1, 1, 1);
        /** 预制体固定子节点上的循环粒子，每次出池重新播放 */
        const particle = effectNode.getChildByName('particle').getComponent(ParticleSystem2D);
        particle.resetSystem();

        /** 当前特效运行时 */
        const effectRuntime: KillingSpreeEffectRuntime = {
            effectNode: effectNode,
            particle,
        };
        this._activeEffectRuntimeList.push(effectRuntime);

        await this.waitForSeconds(duration);
        this.recycleCastEffectRuntime(effectRuntime);
    }

    /** 回收全部激活中的触发特效 */
    private recycleAllActiveCastEffects() {
        for (let i = this._activeEffectRuntimeList.length - 1; i >= 0; i--) {
            this.recycleCastEffectRuntime(this._activeEffectRuntimeList[i]);
        }
    }

    /** 回收单个触发特效运行时 */
    private recycleCastEffectRuntime(effectRuntime: KillingSpreeEffectRuntime) {
        const effectIndex = this._activeEffectRuntimeList.indexOf(effectRuntime);
        if (effectIndex < 0) {
            return;
        }
        this._activeEffectRuntimeList.splice(effectIndex, 1);
        effectRuntime.particle.stopSystem();
        app.objectPoolManager.recycle(KILLING_SPREE_CAST_EFFECT_POOL_KEY, effectRuntime.effectNode);
    }
}
