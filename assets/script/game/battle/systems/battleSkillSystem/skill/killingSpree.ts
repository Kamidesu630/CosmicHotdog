import { _decorator, Animation, Node } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleSkillSourceRuntime } from './baseSkillConfig';
import { BaseHeroPassiveSkillConfig } from './baseHeroPassiveSkillConfig';

const { ccclass } = _decorator;

/** 杀戮加速技能编号 */
const KILLING_SPREE_SKILL_ID = 103;
/** 技能资源分包 */
const KILLING_SPREE_BUNDLE = 'skill';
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
}

/** 杀戮加速技能配置原型 */
@ccclass('KillingSpree')
export class KillingSpree extends BaseHeroPassiveSkillConfig {
    /** 当前激活中的触发特效列表 */
    private _activeEffectRuntimeList: KillingSpreeEffectRuntime[] = [];

    /** 触发击杀数 */
    public configKillCountTrigger: number = 20;

    /** 移速提升百分比 */
    public configMoveSpeedPercent: number = 150;

    /** 主动技能冷却倒计时速度提升百分比 */
    public configCooldownCountdownSpeedPercent: number = 300;

    /** Buff持续时间 */
    public configBuffDuration: number = 2;

    /** 触发特效对象池是否已注册 */
    private _isCastEffectPoolRegistered: boolean = false;

    /** 触发特效对象池注册任务 */
    private _castEffectPoolRegistrationTask: Promise<void> | null = null;

    constructor() {
        super();
        this.configDesc = '每击杀20个敌人，自身获得持续2秒的增益效果，移动速度提升150%，主动冷却倒计时速度提升300%。';
        this.configAffectedAttrIdList = [0];
        this.configEnablePassiveSkillProgress = true;
        this.configEnablePassiveSkillProgressText = true;
    }

    /** 按技能编号写入完整硬编码默认配置 */
    public initializeSkillConfig(skillId: number) {
        if (skillId !== KILLING_SPREE_SKILL_ID) {
            throw new Error(`[KillingSpree] 不支持的技能编号: skillId=${skillId}`);
        }
        this.configDesc = '每击杀20个敌人，自身获得持续2秒的增益效果，移动速度提升150%，主动冷却倒计时速度提升300%。';
        this.configAffectedAttrIdList = [0];
        this.configAffectedEntryIdList = [];
        this.configCooldownByLevel = [];
        this.configDamageByLevel = [];
        this.configEffectiveDamageRangeScaleBase = 1;
        this.configEnableProjectileEffectScale = false;
        this.configEnableProjectileDurationSpeed = false;
        this.configSearchRange = 0;
        this.configEnablePassiveSkillProgress = true;
        this.configEnablePassiveSkillProgressText = true;
        this.configKillCountTrigger = 20;
        this.configMoveSpeedPercent = 150;
        this.configCooldownCountdownSpeedPercent = 300;
        this.configBuffDuration = 2;
    }

    /** 构建当前预制体配置快照，便于后续正式接入技能读取流程 */
    public buildPrefabConfigPreview() {
        return {
            ...this.buildBasePrefabConfigPreview(),
            targetRelation: 'self',
            targetKey: 'self',
            triggerKey: 'killEnemyCount',
            killCountTrigger: this.configKillCountTrigger,
            moveSpeedPercent: this.configMoveSpeedPercent,
            cooldownCountdownSpeedPercent: this.configCooldownCountdownSpeedPercent,
            buffDuration: this.configBuffDuration,
        };
    }

    /** 获取 HUD 被动技能进度文本 */
    public getPassiveSkillHudProgressText() {
        return `击杀:${this.getPassiveSkillHudProgressValueText()}`;
    }

    /** 技能注册时清空累计状态 */
    public async onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        this.initPassiveSkillProgress(skillSource, this.configKillCountTrigger);
        await this.ensureCastEffectPoolRegistered();
    }

    /** 技能卸载时清空累计状态 */
    public onSkillSourceUnregistered(skillSource: BattleSkillSourceRuntime) {
        this.resetPassiveSkillProgress(skillSource);
        this.recycleAllActiveCastEffects();
    }

    /** 击杀达标后自动触发增益 */
    public async onKillEnemy(skillSource: BattleSkillSourceRuntime, killCount: number) {
        const isProgressFull = this.accumulatePassiveSkillProgress(skillSource, killCount);
        if (!isProgressFull) {
            return;
        }
        await this.ensureCastEffectPoolRegistered();
        this.triggerBuff(skillSource);
    }

    /** 触发一次杀戮被动增益 */
    private triggerBuff(skillSource: BattleSkillSourceRuntime) {
        app.audioMgr.playHero1Skill3Clip();
        const effectList = this.buildBuffEffectList();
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

        const moveSpeedPercent = this.configMoveSpeedPercent;
        const cooldownCountdownSpeedPercent = this.configCooldownCountdownSpeedPercent;
        const effectList: EffectRuntime[] = [];
        if (moveSpeedPercent !== 0) {
            effectList.push({
                effectId: 0,
                name: 'killingSpreeMoveSpeed',
                effectKey: 'addMoveSpeedPct',
                value: moveSpeedPercent,
                duration: buffDuration,
            });
        }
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
        /** 玩家身体翻转层节点 */
        const bodyFlipNode = app.combatData.heroData.bodyFlip;
        if (bodyFlipNode === null) {
            throw new Error('[KillingSpree] 玩家 bodyFlip 节点未初始化');
        }

        /** 特效节点 */
        const effectNode = await app.objectPoolManager.spawnAndInit(
            KILLING_SPREE_CAST_EFFECT_POOL_KEY,
            undefined,
            bodyFlipNode,
        );
        effectNode.active = true;
        effectNode.angle = 0;
        effectNode.setPosition(0, 0, 0);
        effectNode.setScale(1, 1, 1);
        this.playCastEffectAnimation(effectNode);

        /** 当前特效运行时 */
        const effectRuntime: KillingSpreeEffectRuntime = {
            effectNode: effectNode,
        };
        this._activeEffectRuntimeList.push(effectRuntime);

        const hasWaitCompleted = await this.waitForSeconds(duration);
        if (!hasWaitCompleted) {
            return;
        }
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
        app.objectPoolManager.recycle(KILLING_SPREE_CAST_EFFECT_POOL_KEY, effectRuntime.effectNode);
    }

    /** 播放触发特效动画 */
    private playCastEffectAnimation(effectNode: Node) {
        const animation = effectNode.getComponent(Animation);
        if (animation === null) {
            throw new Error('[KillingSpree] 触发特效缺少 Animation 组件');
        }
        if (animation.defaultClip === null) {
            throw new Error('[KillingSpree] 触发特效缺少默认动画');
        }
        animation.play();
    }
}
