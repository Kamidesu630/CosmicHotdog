import { _decorator, Animation, CCFloat, CCInteger, Node, Prefab } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleSkillSourceRuntime } from './baseSkillConfig';
import { BaseHeroPassiveSkillConfig } from './baseHeroPassiveSkillConfig';

const { ccclass, property } = _decorator;

/** 杀戮加速触发特效对象池键 */
const KILLING_SPREE_CAST_EFFECT_POOL_KEY = 'killingSpreeCastEffect';
/** 杀戮加速触发特效预热数量 */
const KILLING_SPREE_CAST_EFFECT_WARM_COUNT = 2;

interface KillingSpreeEffectRuntime {
    /** 特效节点 */
    effectNode: Node;
}

/** 杀戮加速技能配置原型 */
@ccclass('KillingSpree')
export class KillingSpree extends BaseHeroPassiveSkillConfig {
    /** 当前累计击杀数量 */
    private _accumulatedKillCount: number = 0;

    /** 当前是否处于增益持续状态 */
    private _isBuffActive: boolean = false;

    /** 当前激活中的触发特效列表 */
    private _activeEffectRuntimeList: KillingSpreeEffectRuntime[] = [];

    /** 触发特效预制体 */
    @property({
        type: Prefab,
        displayName: '触发技能特效',
        tooltip: '拖入杀戮加速触发时播放的特效预制体',
    })
    public configCastEffectPrefab: Prefab | null = null;

    /** 触发击杀数 */
    @property({
        type: CCInteger,
        displayName: '触发击杀数',
        tooltip: '累计击杀达到该数量后触发一次效果',
    })
    public configKillCountTrigger: number = 20;

    /** 移速提升百分比 */
    @property({
        type: CCFloat,
        displayName: '移速提升%',
        tooltip: '触发后移动速度提升百分比',
    })
    public configMoveSpeedPercent: number = 150;

    /** 冷却缩减百分比 */
    @property({
        type: CCFloat,
        displayName: '冷却缩减%',
        tooltip: '触发后主动技能冷却缩减提升百分比',
    })
    public configCooldownReducePercent: number = 150;

    /** Buff持续时间 */
    @property({
        type: CCFloat,
        displayName: '持续时间',
        tooltip: '触发增益持续的时间秒数',
    })
    public configBuffDuration: number = 2;

    constructor() {
        super();
        this.configDesc = '每击杀20个敌人，自身获得持续2秒的增益效果，移动速度提升150%，冷却缩减提升150%。';
        this.configAffectedAttrIdList = [0];
        this.configEnablePassiveSkillProgress = true;
    }

    /** 构建当前预制体配置快照，便于后续正式接入技能读取流程 */
    public buildPrefabConfigPreview() {
        return {
            ...this.buildBasePrefabConfigPreview(),
            targetRelation: 'self',
            targetKey: 'self',
            triggerKey: 'killEnemyCount',
            castEffectPrefab: this.configCastEffectPrefab,
            killCountTrigger: this.configKillCountTrigger,
            moveSpeedPercent: this.configMoveSpeedPercent,
            cooldownReducePercent: this.configCooldownReducePercent,
            buffDuration: this.configBuffDuration,
        };
    }

    /** 技能注册时清空累计状态 */
    public onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        this._accumulatedKillCount = 0;
        this._isBuffActive = false;
        this.ensureCastEffectPoolRegistered();
        return Promise.resolve();
    }

    /** 技能卸载时清空累计状态 */
    public onSkillSourceUnregistered(skillSource: BattleSkillSourceRuntime) {
        this._accumulatedKillCount = 0;
        this._isBuffActive = false;
        this.recycleAllActiveCastEffects();
    }

    /** 获取 HUD 被动技能进度 */
    public getPassiveSkillHudProgress() {
        if (this._isBuffActive) {
            return 1;
        }
        const triggerCount = this.configKillCountTrigger | 0;
        if (triggerCount <= 0) {
            throw new Error(`[KillingSpree] 触发击杀数非法: triggerCount=${this.configKillCountTrigger}`);
        }
        return this._accumulatedKillCount / triggerCount;
    }

    /** 击杀达标后自动触发增益 */
    public onKillEnemy(skillSource: BattleSkillSourceRuntime, killCount: number) {
        if (this._isBuffActive) {
            return;
        }
        const safeKillCount = killCount | 0;
        if (safeKillCount <= 0) {
            throw new Error(`[KillingSpree] 击杀数量非法: killCount=${killCount}`);
        }

        const triggerCount = this.configKillCountTrigger | 0;
        if (triggerCount <= 0) {
            throw new Error(`[KillingSpree] 触发击杀数非法: triggerCount=${this.configKillCountTrigger}`);
        }

        this._accumulatedKillCount += safeKillCount;
        if (this._accumulatedKillCount >= triggerCount) {
            this._accumulatedKillCount = 0;
            this._isBuffActive = true;
            this.notifyPassiveSkillHudProgressChanged(skillSource);
            this.triggerBuff(skillSource);
            return;
        }
        this.notifyPassiveSkillHudProgressChanged(skillSource);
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
        this._isBuffActive = false;
        this._accumulatedKillCount = 0;
        this.notifyPassiveSkillHudProgressChanged(skillSource);
    }

    /** 构建被动增益效果列表 */
    private buildBuffEffectList() {
        const buffDuration = this.configBuffDuration;
        if (buffDuration <= 0) {
            throw new Error(`[KillingSpree] Buff 持续时间必须大于0: duration=${buffDuration}`);
        }

        const moveSpeedPercent = this.configMoveSpeedPercent;
        const cooldownReducePercent = this.configCooldownReducePercent;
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
        if (cooldownReducePercent !== 0) {
            effectList.push({
                effectId: 0,
                name: 'killingSpreeCooldown',
                effectKey: 'addSkillCooldownPct',
                value: cooldownReducePercent,
                duration: buffDuration,
            });
        }
        if (effectList.length <= 0) {
            throw new Error('[KillingSpree] 被动增益效果列表为空');
        }
        return effectList;
    }

    /** 确保触发特效对象池已注册 */
    private ensureCastEffectPoolRegistered() {
        const effectPrefab = this.configCastEffectPrefab;
        if (effectPrefab === null) {
            return;
        }
        app.objectPoolManager.registerConfig(
            KILLING_SPREE_CAST_EFFECT_POOL_KEY,
            effectPrefab,
            KILLING_SPREE_CAST_EFFECT_WARM_COUNT,
            8,
        );
    }

    /** 播放触发特效并在持续时间结束后回收 */
    private async playCastEffectForDuration(skillSource: BattleSkillSourceRuntime, duration: number) {
        const effectPrefab = this.configCastEffectPrefab;
        if (effectPrefab === null) {
            throw new Error(`[KillingSpree] 触发技能特效预制体未配置: skillId=${skillSource.skillId}`);
        }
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
            return;
        }
        animation.play();
    }
}
