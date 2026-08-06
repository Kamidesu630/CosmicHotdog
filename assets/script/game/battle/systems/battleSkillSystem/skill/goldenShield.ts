import { _decorator, CCFloat, Vec3 } from 'cc';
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

const { ccclass, property } = _decorator;

/** 金钟罩主动技能 */
@ccclass('GoldenShield')
export class GoldenShield extends BaseManualSkillConfig {
    /** 施法者世界坐标缓存 */
    private _casterWorldPosition: Vec3 = new Vec3();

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

    constructor() {
        super();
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
        };
    }

    /** 释放金钟罩 */
    public async cast(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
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
