import { _decorator, Animation, CCFloat, Node, Prefab, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { HeroController } from '../../../../entity/hero/heroController';
import { HeroStats } from '../../../../entity/hero/heroStats';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import {
    BattleSkillCastResult,
    BattleSkillSourceRuntime,
} from './baseSkillConfig';
import { BaseManualSkillConfig } from './baseManualSkillConfig';

const { ccclass, property } = _decorator;

/** 爆炸特效对象池预热数量 */
const GOLDEN_SHIELD_EXPLOSION_EFFECT_WARM_COUNT = 1;

/** 护盾特效对象池预热数量 */
const GOLDEN_SHIELD_SHIELD_EFFECT_WARM_COUNT = 1;

/** 无动画爆炸特效默认回收时长 */
const GOLDEN_SHIELD_EXPLOSION_EFFECT_FALLBACK_DURATION = 0.35;

/** 金钟罩主动技能 */
@ccclass('GoldenShield')
export class GoldenShield extends BaseManualSkillConfig {
    /** 施法者世界坐标缓存 */
    private _casterWorldPosition: Vec3 = new Vec3();

    /** 当前护盾常驻特效节点 */
    private _shieldEffectNode: Node | null = null;

    /** 护盾特效异步创建版本号 */
    private _shieldEffectVersion: number = 0;

    /** 是否正在异步创建护盾特效 */
    private _isShieldEffectLoading: boolean = false;

    /** 是否已注册爆炸特效对象池 */
    private _isExplosionEffectPoolRegistered: boolean = false;

    /** 是否已注册护盾特效对象池 */
    private _isShieldEffectPoolRegistered: boolean = false;

    /** 伤害范围半径 */
    @property({
        type: CCFloat,
        displayName: '伤害范围半径',
        tooltip: '以英雄自身为中心的圆形伤害范围半径',
    })
    public configDamageRadius: number = 150;

    /** 无敌持续秒数 */
    @property({
        type: CCFloat,
        displayName: '无敌持续时间',
        tooltip: '释放技能后完全免疫伤害的持续秒数',
    })
    public configInvincibleDurationSeconds: number = 1.5;

    /** 伤害转护盾比例 */
    @property({
        type: CCFloat,
        displayName: '伤害转护盾比例',
        tooltip: '造成总实际伤害转化为护盾的比例，1 表示 100%',
    })
    public configDamageToShieldRatio: number = 1;

    /** 护盾持续秒数 */
    @property({
        type: CCFloat,
        displayName: '护盾持续时间',
        tooltip: '护盾持续秒数，配置 -1 表示无限持续',
    })
    public configShieldDurationSeconds: number = 10;

    /** 爆炸特效预制体 */
    @property({
        type: Prefab,
        displayName: '爆炸特效预制体',
        tooltip: '拖入技能施放时以英雄自身为中心播放一次的爆炸特效预制体',
    })
    public configExplosionEffectPrefab: Prefab | null = null;

    /** 护盾特效预制体 */
    @property({
        type: Prefab,
        displayName: '护盾特效预制体',
        tooltip: '拖入持有数值护盾期间挂在英雄 bodyFlip 上的常驻特效预制体',
    })
    public configShieldEffectPrefab: Prefab | null = null;

    constructor() {
        super();
        this.configAutoCastSearchRange = 150;
        this.configDesc = '立即对自身周围150范围内敌人造成100点伤害，自身获得1.5秒无敌，并将造成总伤害的100%转化为持续10秒的护盾。';
        this.configAffectedAttrIdList = [];
        this.configAffectedEntryIdList = [];
        this.configCooldownByLevel = [10];
        this.configDamageByLevel = [100];
    }

    /** 构建金钟罩预览配置 */
    public buildPrefabConfigPreview() {
        return {
            ...this.buildBasePrefabConfigPreview(),
            targetRelation: 'enemy',
            targetKey: 'casterPosition',
            triggerKey: 'activeCast',
            damageRadius: this.configDamageRadius,
            invincibleDuration: this.configInvincibleDurationSeconds,
            damageToShieldRatio: this.configDamageToShieldRatio,
            shieldDuration: this.configShieldDurationSeconds,
            explosionEffectPrefab: this.configExplosionEffectPrefab,
            shieldEffectPrefab: this.configShieldEffectPrefab,
        };
    }

    /** 技能注册后初始化特效对象池并监听护盾状态 */
    public async onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        this.ensureEffectPoolRegistered(skillSource.skillId);
        /** 当前英雄数值脚本 */
        const heroStats = this.getHeroStats(skillSource);
        heroStats.registerDamageShieldStateListener(
            this.buildDamageShieldStateListenerKey(skillSource),
            (shieldValue: number) => this.onDamageShieldStateChanged(skillSource, shieldValue),
        );
        this.onDamageShieldStateChanged(skillSource, heroStats.damageShieldRemainValue);
    }

    /** 技能注销后释放护盾特效并移除监听 */
    public onSkillSourceUnregistered(skillSource: BattleSkillSourceRuntime) {
        this.getHeroStats(skillSource).unregisterDamageShieldStateListener(
            this.buildDamageShieldStateListenerKey(skillSource),
        );
        this.releaseShieldEffectNode(skillSource.skillId);
    }

    /** 释放金钟罩 */
    public async cast(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        app.audioMgr.playHero2Skill1Clip();
        /** 英雄控制器 */
        const heroController = skillSource.casterNode.getComponent(HeroController);
        /** 英雄数值脚本 */
        const heroStats = heroController.heroStatsScript;
        /** 施法者战斗属性 */
        const casterStats = this.getCasterAttributeStats(skillSource);
        /** 本次范围伤害效果 */
        const damageEffect = this.buildDamageEffect(skillSource, casterStats);
        /** 本次伤害效果上下文 */
        const effectContext = this.buildEffectContext(skillSource);
        castResult.centerNode.getWorldPosition(this._casterWorldPosition);
        this.playExplosionEffect(skillSource.skillId);
        /** 范围内敌方单位列表 */
        const targetRuntimeList = app.combatData.unitRegistrySystem.findTargetsInRangeByWorldPosition(
            this._casterWorldPosition,
            skillSource.campId,
            this.readDamageRadius(),
        );
        /** 本次造成的总实际伤害 */
        let totalDamage = 0;
        for (let i = 0; i < targetRuntimeList.length; i++) {
            totalDamage += app.combatData.battleEffectSystem.battleEffect.applyDamage(
                damageEffect,
                targetRuntimeList[i].node,
                effectContext,
            );
        }
        /** 本次无敌持续秒数 */
        const invincibleDurationSeconds = this.readInvincibleDurationSeconds();
        heroStats.applyDamageShield(
            totalDamage * this.readDamageToShieldRatio(),
            this.readShieldDurationSeconds(),
        );
        heroStats.startInvincible(invincibleDurationSeconds);
        heroController.heroEffectScript.playInvincibleEffect(invincibleDurationSeconds);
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

    /** 获取英雄数值脚本 */
    private getHeroStats(skillSource: BattleSkillSourceRuntime) {
        /** 施法者英雄控制器 */
        const heroController = skillSource.casterNode.getComponent(HeroController);
        const heroStats = heroController.heroStatsScript;
        if (!(heroStats instanceof HeroStats)) {
            throw new Error(`[GoldenShield] 技能施法者不是英雄数值脚本: skillId=${skillSource.skillId}`);
        }
        return heroStats;
    }

    /** 处理数值护盾状态变更 */
    private onDamageShieldStateChanged(skillSource: BattleSkillSourceRuntime, shieldValue: number) {
        if (shieldValue > 0) {
            this.showShieldEffect(skillSource);
            return;
        }
        this.releaseShieldEffectNode(skillSource.skillId);
    }

    /** 展示护盾常驻特效 */
    private async showShieldEffect(skillSource: BattleSkillSourceRuntime) {
        if (this.configShieldEffectPrefab === null) {
            return;
        }
        if (this._shieldEffectNode !== null || this._isShieldEffectLoading) {
            return;
        }
        this._isShieldEffectLoading = true;
        this._shieldEffectVersion += 1;
        /** 本次异步创建对应的护盾版本 */
        const shieldEffectVersion = this._shieldEffectVersion;
        const bodyFlipNode = app.combatData.heroData.bodyFlip;
        if (bodyFlipNode === null) {
            throw new Error('[GoldenShield] 玩家 bodyFlip 节点未初始化');
        }
        const shieldEffectNode = await app.objectPoolManager.spawnAndInit(
            this.buildShieldEffectPoolKey(skillSource.skillId),
            null,
            bodyFlipNode,
        );
        this._isShieldEffectLoading = false;
        if (this._shieldEffectVersion !== shieldEffectVersion || this.getHeroStats(skillSource).damageShieldRemainValue <= 0) {
            app.objectPoolManager.recycle(this.buildShieldEffectPoolKey(skillSource.skillId), shieldEffectNode);
            this.onDamageShieldStateChanged(
                skillSource,
                this.getHeroStats(skillSource).damageShieldRemainValue,
            );
            return;
        }
        shieldEffectNode.active = true;
        shieldEffectNode.angle = 0;
        shieldEffectNode.setPosition(0, 0, 0);
        shieldEffectNode.setScale(1, 1, 1);
        this._shieldEffectNode = shieldEffectNode;
        /** 护盾特效动画组件 */
        const animation = shieldEffectNode.getComponent(Animation);
        if (animation !== null) {
            animation.play();
        }
    }

    /** 释放当前护盾常驻特效 */
    private releaseShieldEffectNode(skillId: number) {
        this._shieldEffectVersion += 1;
        if (this._shieldEffectNode === null) {
            return;
        }
        /** 待回收的护盾特效节点 */
        const shieldEffectNode = this._shieldEffectNode;
        this._shieldEffectNode = null;
        if (!shieldEffectNode.isValid) {
            return;
        }
        app.objectPoolManager.recycle(this.buildShieldEffectPoolKey(skillId), shieldEffectNode);
    }

    /** 播放爆炸特效 */
    private async playExplosionEffect(skillId: number) {
        if (this.configExplosionEffectPrefab === null) {
            return;
        }
        const effectNode = await app.objectPoolManager.spawnAndInit(
            this.buildExplosionEffectPoolKey(skillId),
            null,
            app.combatData.worldRoot.effectRoot,
            this._casterWorldPosition,
        );
        effectNode.active = true;
        effectNode.angle = 0;
        effectNode.setScale(1, 1, 1);
        /** 爆炸特效回收延迟秒数 */
        const recycleDelaySeconds = this.playExplosionEffectAnimation(effectNode);
        this.recycleExplosionEffectLater(skillId, effectNode, recycleDelaySeconds);
    }

    /** 播放爆炸特效动画并返回回收时长 */
    private playExplosionEffectAnimation(effectNode: Node) {
        /** 爆炸特效动画组件 */
        const animation = effectNode.getComponent(Animation);
        if (animation === null || animation.defaultClip === null) {
            return GOLDEN_SHIELD_EXPLOSION_EFFECT_FALLBACK_DURATION;
        }
        animation.play();
        /** 默认动画状态 */
        const animationState = animation.getState(animation.defaultClip.name);
        if (animationState === null) {
            return GOLDEN_SHIELD_EXPLOSION_EFFECT_FALLBACK_DURATION;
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

    /** 确保护盾与爆炸特效对象池已注册 */
    private ensureEffectPoolRegistered(skillId: number) {
        if (!this._isExplosionEffectPoolRegistered && this.configExplosionEffectPrefab !== null) {
            app.objectPoolManager.registerConfig(
                this.buildExplosionEffectPoolKey(skillId),
                this.configExplosionEffectPrefab,
                GOLDEN_SHIELD_EXPLOSION_EFFECT_WARM_COUNT,
                4,
            );
            this._isExplosionEffectPoolRegistered = true;
        }
        if (!this._isShieldEffectPoolRegistered && this.configShieldEffectPrefab !== null) {
            app.objectPoolManager.registerConfig(
                this.buildShieldEffectPoolKey(skillId),
                this.configShieldEffectPrefab,
                GOLDEN_SHIELD_SHIELD_EFFECT_WARM_COUNT,
                2,
            );
            this._isShieldEffectPoolRegistered = true;
        }
    }

    /** 构建爆炸特效对象池键 */
    private buildExplosionEffectPoolKey(skillId: number) {
        return `skill_${skillId}_goldenShield_explosion`;
    }

    /** 构建护盾特效对象池键 */
    private buildShieldEffectPoolKey(skillId: number) {
        return `skill_${skillId}_goldenShield_shield`;
    }

    /** 构建数值护盾状态监听键 */
    private buildDamageShieldStateListenerKey(skillSource: BattleSkillSourceRuntime) {
        return `goldenShield_${skillSource.sourceKey}`;
    }

    /** 构建伤害效果 */
    private buildDamageEffect(skillSource: BattleSkillSourceRuntime, casterStats: BattleAttributeStats) {
        /** 当前等级基础伤害 */
        const damageValue = this.readLevelNumberConfigValue(
            this.configDamageByLevel,
            skillSource.skillLevel,
            'damageByLevel',
        );
        return {
            effectId: 0,
            name: 'goldenShieldDamage',
            effectKey: 'damage',
            value: casterStats.buildSkillFinalDamage(skillSource.skillPreview, damageValue),
            duration: 0,
        } as EffectRuntime;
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
