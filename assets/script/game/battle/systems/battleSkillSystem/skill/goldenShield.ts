import { _decorator, Animation, Node, Prefab, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { HeroController } from '../../../../entity/hero/heroController';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import {
    BattleSkillCastResult,
    BattleSkillSourceRuntime,
} from './baseSkillConfig';
import { BaseManualSkillConfig } from './baseManualSkillConfig';

const { ccclass } = _decorator;

/** 金钟罩技能编号 */
const GOLDEN_SHIELD_SKILL_ID = 105;

/** 技能资源分包 */
const GOLDEN_SHIELD_BUNDLE = 'skill';

/** 爆炸特效资源路径 */
const GOLDEN_SHIELD_EXPLOSION_EFFECT_PREFAB_PATH = 'heroSkill/hero/goldenShield/prefab/boom';

/** 无敌特效资源路径 */
const GOLDEN_SHIELD_INVINCIBLE_EFFECT_PREFAB_PATH = 'heroSkill/hero/goldenShield/prefab/armor';

/** 爆炸特效对象池预热数量 */
const GOLDEN_SHIELD_EXPLOSION_EFFECT_WARM_COUNT = 1;

/** 爆炸特效对象池最大数量 */
const GOLDEN_SHIELD_EXPLOSION_EFFECT_MAX_COUNT = 4;

/** 无敌特效对象池预热数量 */
const GOLDEN_SHIELD_INVINCIBLE_EFFECT_WARM_COUNT = 1;

/** 无敌特效对象池最大数量 */
const GOLDEN_SHIELD_INVINCIBLE_EFFECT_MAX_COUNT = 2;

/** 无敌特效入场动画名称 */
const GOLDEN_SHIELD_INVINCIBLE_IN_ANIM = 'goldArmorInAnim';

/** 无敌特效循环动画名称 */
const GOLDEN_SHIELD_INVINCIBLE_LOOP_ANIM = 'goldArmorAnim';

/** 无敌特效退场动画名称 */
const GOLDEN_SHIELD_INVINCIBLE_OUT_ANIM = 'goldArmorOutAnim';

/** 金钟罩主动技能 */
@ccclass('GoldenShield')
export class GoldenShield extends BaseManualSkillConfig {
    /** 施法者世界坐标缓存 */
    private _casterWorldPosition: Vec3 = new Vec3();

    /** 当前无敌特效节点 */
    private _invincibleEffectNode: Node | null = null;

    /** 无敌特效异步播放版本号 */
    private _invincibleEffectVersion: number = 0;

    /** 是否已注册爆炸特效对象池 */
    private _isExplosionEffectPoolRegistered: boolean = false;

    /** 是否已注册无敌特效对象池 */
    private _isInvincibleEffectPoolRegistered: boolean = false;

    /** 特效资源与对象池注册任务 */
    private _effectPoolRegistrationTask: Promise<void> | null = null;

    /** 伤害范围半径 */
    public configDamageRadius: number = 0;

    /** 无敌持续秒数 */
    public configInvincibleDurationSeconds: number = 0;

    /** 伤害转护盾比例 */
    public configDamageToShieldRatio: number = 0;

    /** 护盾持续秒数 */
    public configShieldDurationSeconds: number = 0;

    constructor() {
        super();
        this.configAutoCastSearchRange = 0;
        this.configAffectedAttrIdList = [];
        this.configAffectedEntryIdList = [];
    }

    /** 按技能编号初始化表外固定配置 */
    public initializeSkillConfig(skillId: number) {
        if (skillId !== GOLDEN_SHIELD_SKILL_ID) {
            throw new Error(`[GoldenShield] 不支持的技能编号: skillId=${skillId}`);
        }
        this.configAutoCastSearchRange = 0;
        this.configNeedManualAim = false;
        this.configAffectedAttrIdList = [];
        this.configAffectedEntryIdList = [];
        this.configEnableProjectileEffectScale = false;
    }

    /** 技能注册后初始化特效对象池 */
    public async onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        await this.ensureEffectPoolRegistered(skillSource.skillId);
    }

    /** 技能注销后回收无敌特效 */
    public onSkillSourceUnregistered(skillSource: BattleSkillSourceRuntime) {
        this.recycleInvincibleEffectNode(skillSource.skillId);
    }

    /** 释放金钟罩 */
    public async cast(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        await this.ensureEffectPoolRegistered(skillSource.skillId);
        app.audioMgr.playHero2Skill1Clip();
        /** 英雄控制器 */
        const heroController = skillSource.casterNode.getComponent(HeroController);
        /** 英雄数值脚本 */
        const heroStats = heroController.heroStatsScript;
        /** 施法者战斗属性 */
        const casterStats = this.getCasterAttributeStats(skillSource);
        /** 本次范围伤害效果 */
        const damageEffect = this.buildDamageEffect(skillSource, casterStats);
        /** 无范围继承时仍应用基础范围系数，施法期间保持不变 */
        const damageRadius = casterStats.buildSkillRangeValue(this.readDamageRadius(), skillSource.skillRuntimeConfig);
        /** 本次伤害效果上下文 */
        const effectContext = this.buildEffectContext(skillSource);
        castResult.centerNode.getWorldPosition(this._casterWorldPosition);
        this.playExplosionEffect(skillSource.skillId, damageRadius);
        /** 范围内敌方单位列表 */
        const targetRuntimeList = app.combatData.unitRegistrySystem.findTargetsInRangeByWorldPosition(
            this._casterWorldPosition,
            skillSource.campId,
            damageRadius,
        );
        /** 本次造成的总实际伤害 */
        let totalDamage = 0;
        for (let i = 0; i < targetRuntimeList.length; i++) {
            /** 前一目标受击可能触发连锁击杀，结算前复核原目标实例 */
            const targetRuntime = targetRuntimeList[i];
            if (!this.isSkillTargetActive(targetRuntime)) continue;
            /** 目标战斗属性，用于读取本次实际生命变化 */
            const targetStats = targetRuntime.stats as BattleAttributeStats;
            /** 本次直接命中前的剩余生命 */
            const healthBeforeHit = targetStats.currentHp;
            /** 受击入口返回的本次直接伤害 */
            const damage = app.combatData.battleEffectSystem.battleEffect.applyDamage(
                damageEffect,
                targetRuntime.node,
                effectContext,
            );
            totalDamage += Math.min(damage, Math.max(0, healthBeforeHit - targetStats.currentHp));
        }
        /** 本次无敌持续秒数 */
        const invincibleDurationSeconds = this.readInvincibleDurationSeconds();
        /** 重施放保留较高护盾，空放与低收益命中不削减旧盾 */
        heroStats.applyDamageShield(
            Math.max(heroStats.damageShieldRemainValue, totalDamage * this.readDamageToShieldRatio()),
            this.readShieldDurationSeconds(),
        );
        heroStats.startInvincible(invincibleDurationSeconds);
        this.playInvincibleEffect(skillSource.skillId, invincibleDurationSeconds);
    }

    /** 获取施法者战斗属性 */
    private getCasterAttributeStats(skillSource: BattleSkillSourceRuntime) {
        /** 施法者单位运行时数据 */
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (!(casterRuntime.stats instanceof BattleAttributeStats)) {
            throw new Error(`[GoldenShield] 施法者数值脚本不支持战斗属性计算: skillId=${skillSource.skillId}`);
        }
        return casterRuntime.stats;
    }

    /** 播放无敌特效完整流程 */
    private async playInvincibleEffect(skillId: number, durationSeconds: number) {
        this.recycleInvincibleEffectNode(skillId);
        this._invincibleEffectVersion += 1;
        /** 本次异步播放对应的无敌版本 */
        const invincibleEffectVersion = this._invincibleEffectVersion;
        const bodyBackNode = app.combatData.heroData.bodyBack;
        const invincibleEffectNode = await app.objectPoolManager.spawnAndInit(
            this.buildInvincibleEffectPoolKey(skillId),
            null,
            bodyBackNode,
        );
        if (this._invincibleEffectVersion !== invincibleEffectVersion) {
            app.objectPoolManager.recycle(this.buildInvincibleEffectPoolKey(skillId), invincibleEffectNode);
            return;
        }
        invincibleEffectNode.active = true;
        invincibleEffectNode.angle = 0;
        invincibleEffectNode.setPosition(0, 0, 0);
        invincibleEffectNode.setScale(1, 1, 1);
        this._invincibleEffectNode = invincibleEffectNode;
        /** 无敌特效动画组件 */
        const animation = invincibleEffectNode.getComponent(Animation);
        if (animation === null) {
            throw new Error('[GoldenShield] 无敌特效缺少 Animation 组件');
        }
        const hasDurationFinished = this.waitForSeconds(durationSeconds);
        const hasInFinished = await this.playInvincibleAnimationAndWaitFinished(
            invincibleEffectNode,
            animation,
            GOLDEN_SHIELD_INVINCIBLE_IN_ANIM,
        );
        if (!hasInFinished || this._invincibleEffectVersion !== invincibleEffectVersion) {
            return;
        }
        animation.play(GOLDEN_SHIELD_INVINCIBLE_LOOP_ANIM);
        if (!(await hasDurationFinished) || this._invincibleEffectVersion !== invincibleEffectVersion) {
            return;
        }
        this._invincibleEffectVersion += 1;
        await this.playInvincibleOutAnimationAndRecycle(
            skillId,
            invincibleEffectNode,
            animation,
            this._invincibleEffectVersion,
        );
    }

    /** 播放无敌退场动画后回收 */
    private async playInvincibleOutAnimationAndRecycle(
        skillId: number,
        invincibleEffectNode: Node,
        animation: Animation,
        invincibleEffectVersion: number,
    ) {
        const hasOutFinished = await this.playInvincibleAnimationAndWaitFinished(
            invincibleEffectNode,
            animation,
            GOLDEN_SHIELD_INVINCIBLE_OUT_ANIM,
        );
        if (!hasOutFinished || !invincibleEffectNode.isValid) {
            return;
        }
        if (this._invincibleEffectVersion !== invincibleEffectVersion) {
            return;
        }
        if (this._invincibleEffectNode !== invincibleEffectNode) {
            return;
        }
        this._invincibleEffectNode = null;
        app.objectPoolManager.recycle(this.buildInvincibleEffectPoolKey(skillId), invincibleEffectNode);
    }

    /** 播放无敌指定动画并等待结束 */
    private playInvincibleAnimationAndWaitFinished(
        invincibleEffectNode: Node,
        animation: Animation,
        animationName: string,
    ) {
        return new Promise<boolean>((resolve) => {
            if (!invincibleEffectNode.isValid) {
                resolve(false);
                return;
            }
            if (animation.getState(animationName) === null) {
                throw new Error(`[GoldenShield] 无敌特效缺少动画: animationName=${animationName}`);
            }
            const onAnimationFinished = () => {
                animation.off(Animation.EventType.FINISHED, onAnimationFinished);
                resolve(invincibleEffectNode.isValid);
            };
            animation.off(Animation.EventType.FINISHED, onAnimationFinished);
            animation.on(Animation.EventType.FINISHED, onAnimationFinished);
            animation.play(animationName);
        });
    }

    /** 立即回收当前无敌特效 */
    private recycleInvincibleEffectNode(skillId: number) {
        this._invincibleEffectVersion += 1;
        if (this._invincibleEffectNode === null) {
            return;
        }
        const invincibleEffectNode = this._invincibleEffectNode;
        this._invincibleEffectNode = null;
        if (!invincibleEffectNode.isValid) {
            return;
        }
        app.objectPoolManager.recycle(this.buildInvincibleEffectPoolKey(skillId), invincibleEffectNode);
    }

    /** 播放爆炸特效 */
    private async playExplosionEffect(skillId: number, damageRadius: number) {
        const effectNode = await app.objectPoolManager.spawnAndInit(
            this.buildExplosionEffectPoolKey(skillId),
            null,
            app.combatData.worldRoot.effectRoot,
            this._casterWorldPosition,
        );
        effectNode.active = true;
        effectNode.angle = 0;
        /** 爆炸表现随实际范围同比例缩放，默认范围保持原表现 */
        const visualScale = damageRadius / this.readDamageRadius();
        effectNode.setScale(visualScale, visualScale, visualScale);
        /** 爆炸特效回收延迟秒数 */
        const recycleDelaySeconds = this.playExplosionEffectAnimation(effectNode);
        this.recycleExplosionEffectLater(skillId, effectNode, recycleDelaySeconds);
    }

    /** 播放爆炸特效动画并返回回收时长 */
    private playExplosionEffectAnimation(effectNode: Node) {
        /** 爆炸特效动画组件 */
        const animation = effectNode.getComponent(Animation);
        if (animation === null) {
            throw new Error('[GoldenShield] 爆炸特效缺少 Animation 组件');
        }
        if (animation.defaultClip === null) {
            throw new Error('[GoldenShield] 爆炸特效缺少默认动画');
        }
        animation.play();
        /** 默认动画状态 */
        const animationState = animation.getState(animation.defaultClip.name);
        if (animationState === null) {
            throw new Error(`[GoldenShield] 爆炸特效缺少动画状态: animationName=${animation.defaultClip.name}`);
        }
        return animationState.duration;
    }

    /** 延迟回收爆炸特效 */
    private async recycleExplosionEffectLater(skillId: number, effectNode: Node, delaySeconds: number) {
        /** 特效回收等待结果 */
        const hasWaitCompleted = await this.waitForSeconds(delaySeconds);
        if (!hasWaitCompleted || !effectNode.isValid) {
            return;
        }
        app.objectPoolManager.recycle(this.buildExplosionEffectPoolKey(skillId), effectNode);
    }

    /** 确保无敌与爆炸特效资源及对象池已注册 */
    private async ensureEffectPoolRegistered(skillId: number) {
        if (this._isExplosionEffectPoolRegistered && this._isInvincibleEffectPoolRegistered) {
            return;
        }
        if (this._effectPoolRegistrationTask !== null) {
            await this._effectPoolRegistrationTask;
            return;
        }
        this._effectPoolRegistrationTask = this.loadAndRegisterEffectPool(skillId);
        try {
            await this._effectPoolRegistrationTask;
        }
        finally {
            this._effectPoolRegistrationTask = null;
        }
    }

    /** 加载特效资源并注册对象池 */
    private async loadAndRegisterEffectPool(skillId: number) {
        const prefabList = await Promise.all([
            app.loadResMgr.loadAsset<Prefab>(
                GOLDEN_SHIELD_EXPLOSION_EFFECT_PREFAB_PATH,
                Prefab,
                GOLDEN_SHIELD_BUNDLE,
            ),
            app.loadResMgr.loadAsset<Prefab>(
                GOLDEN_SHIELD_INVINCIBLE_EFFECT_PREFAB_PATH,
                Prefab,
                GOLDEN_SHIELD_BUNDLE,
            ),
        ]);
        if (!this._isExplosionEffectPoolRegistered) {
            app.objectPoolManager.registerConfig(
                this.buildExplosionEffectPoolKey(skillId),
                prefabList[0],
                GOLDEN_SHIELD_EXPLOSION_EFFECT_WARM_COUNT,
                GOLDEN_SHIELD_EXPLOSION_EFFECT_MAX_COUNT,
            );
            this._isExplosionEffectPoolRegistered = true;
        }
        if (!this._isInvincibleEffectPoolRegistered) {
            app.objectPoolManager.registerConfig(
                this.buildInvincibleEffectPoolKey(skillId),
                prefabList[1],
                GOLDEN_SHIELD_INVINCIBLE_EFFECT_WARM_COUNT,
                GOLDEN_SHIELD_INVINCIBLE_EFFECT_MAX_COUNT,
            );
            this._isInvincibleEffectPoolRegistered = true;
        }
    }

    /** 构建爆炸特效对象池键 */
    private buildExplosionEffectPoolKey(skillId: number) {
        return `skill_${skillId}_goldenShield_explosion`;
    }

    /** 构建无敌特效对象池键 */
    private buildInvincibleEffectPoolKey(skillId: number) {
        return `skill_${skillId}_goldenShield_invincible`;
    }

    /** 构建伤害效果 */
    private buildDamageEffect(skillSource: BattleSkillSourceRuntime, casterStats: BattleAttributeStats) {
        /** 金钟罩改为攻击系数伤害，转盾仍取受击入口返回值 */
        const damagePercent = this.readLevelNumberConfigValue(this.configDamageByLevel, skillSource.skillLevel, 'damageByLevel');
        return casterStats.buildSkillDamageEffect(skillSource.skillRuntimeConfig, damagePercent);
    }

    /** 构建伤害效果上下文 */
    private buildEffectContext(skillSource: BattleSkillSourceRuntime) {
        return {
            sourceType: 'skill',
            sourceId: skillSource.skillId,
            casterNode: skillSource.casterNode,
        } as EffectApplyContext;
    }

    /** 读取伤害范围半径 */
    private readDamageRadius() {
        if (!Number.isFinite(this.configDamageRadius) || this.configDamageRadius <= 0) {
            throw new Error(`[GoldenShield] 伤害范围半径必须大于0: radius=${this.configDamageRadius}`);
        }
        return this.configDamageRadius;
    }

    /** 读取无敌持续秒数 */
    private readInvincibleDurationSeconds() {
        if (!Number.isFinite(this.configInvincibleDurationSeconds) || this.configInvincibleDurationSeconds <= 0) {
            throw new Error(`[GoldenShield] 无敌持续时间必须大于0: duration=${this.configInvincibleDurationSeconds}`);
        }
        return this.configInvincibleDurationSeconds;
    }

    /** 读取伤害转护盾比例 */
    private readDamageToShieldRatio() {
        if (!Number.isFinite(this.configDamageToShieldRatio) || this.configDamageToShieldRatio < 0) {
            throw new Error(`[GoldenShield] 伤害转护盾比例不能小于0: ratio=${this.configDamageToShieldRatio}`);
        }
        return this.configDamageToShieldRatio;
    }

    /** 读取护盾持续秒数 */
    private readShieldDurationSeconds() {
        if (!Number.isFinite(this.configShieldDurationSeconds)) {
            throw new Error(`[GoldenShield] 护盾持续时间非法: duration=${this.configShieldDurationSeconds}`);
        }
        if (this.configShieldDurationSeconds < -1 || this.configShieldDurationSeconds === 0) {
            throw new Error(`[GoldenShield] 护盾持续时间必须大于0或为-1: duration=${this.configShieldDurationSeconds}`);
        }
        return this.configShieldDurationSeconds;
    }
}
