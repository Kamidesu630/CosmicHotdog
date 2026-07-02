import { _decorator, CCFloat, CCInteger, Enum, Prefab } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleSkillSourceRuntime } from '../battleSkillTypes';
import { BaseSkillConfig } from './baseSkillConfig';

const { ccclass, property } = _decorator;

/** 技能释放模式配置 */
enum KillingSpreeConfigCastMode {
    AUTO = 0,
    MANUAL = 1,
}

/** 杀戮加速技能配置原型 */
@ccclass('KillingSpree')
export class KillingSpree extends BaseSkillConfig {
    /** 当前累计击杀数量 */
    private _accumulatedKillCount: number = 0;

    /** 技能编号 */
    @property({
        type: CCInteger,
        displayName: '技能编号',
        tooltip: '当前配置预制体对应的技能ID，仅用于配置预览',
    })
    public configSkillId: number = 4;

    /** 技能名称 */
    @property({
        displayName: '技能名称',
        tooltip: '用于策划识别当前技能配置',
    })
    public configSkillName: string = '杀戮加速';

    /** 技能图标路径 */
    @property({
        displayName: '技能图标路径',
        tooltip: '大厅或战斗界面的技能图标资源路径',
    })
    public configIconPath: string = '';

    /** 技能说明 */
    @property({
        displayName: '技能说明',
        multiline: true,
        tooltip: '用于直接对照文案与参数是否一致',
    })
    public configDesc: string = '每击杀20个敌人，自身获得持续2秒的增益效果，移动速度提升150%，冷却缩减提升150%。';

    /** 是否可升级 */
    @property({
        displayName: '是否可升级',
        tooltip: '当前技能是否允许在局内升级',
    })
    public configIsUpgrade: boolean = false;

    /** 释放模式 */
    @property({
        displayName: '释放模式',
        type: Enum(KillingSpreeConfigCastMode),
        tooltip: '被动触发后自动生效，这里仅保留统一展示格式',
    })
    public configCastMode: KillingSpreeConfigCastMode = KillingSpreeConfigCastMode.AUTO;

    /** 图标资源分包 */
    @property({
        displayName: '图标分包',
        tooltip: '当前技能图标所在分包',
    })
    public configBundleName: string = '';

    /** 触发特效预制体 */
    @property({
        type: Prefab,
        displayName: '触发技能特效',
        tooltip: '拖入杀戮加速触发时播放的特效预制体',
    })
    public configCastEffectPrefab: Prefab | null = null;

    /** 受影响基础属性编号列表 */
    @property({
        type: [CCInteger],
        displayName: '受影响基础属性ID',
        tooltip: '当前沿用旧配表含义',
    })
    public configAffectedAttrIdList: number[] = [0];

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
        tooltip: '触发后技能冷却缩减提升百分比',
    })
    public configCooldownReducePercent: number = 150;

    /** Buff持续时间 */
    @property({
        type: CCFloat,
        displayName: '持续时间',
        tooltip: '触发增益持续的时间秒数',
    })
    public configBuffDuration: number = 2;

    /** 构建当前预制体配置快照，便于后续正式接入技能读取流程 */
    public buildPrefabConfigPreview() {
        return {
            skillId: this.configSkillId,
            skillName: this.configSkillName,
            iconPath: this.configIconPath,
            desc: this.configDesc,
            isUpgrade: this.configIsUpgrade,
            castMode: this.configCastMode === KillingSpreeConfigCastMode.MANUAL ? 'manual' : 'auto',
            targetRelation: 'self',
            targetKey: 'self',
            triggerKey: 'killEnemyCount',
            bundleName: this.configBundleName,
            castEffectPrefab: this.configCastEffectPrefab,
            affectedAttrIdList: this.configAffectedAttrIdList.slice(),
            killCountTrigger: this.configKillCountTrigger,
            moveSpeedPercent: this.configMoveSpeedPercent,
            cooldownReducePercent: this.configCooldownReducePercent,
            buffDuration: this.configBuffDuration,
        };
    }

    /** 技能注册时清空累计状态 */
    public onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        void skillSource;
        this._accumulatedKillCount = 0;
        return Promise.resolve();
    }

    /** 技能卸载时清空累计状态 */
    public onSkillSourceUnregistered(skillSource: BattleSkillSourceRuntime) {
        void skillSource;
        this._accumulatedKillCount = 0;
    }

    /** 击杀达标后自动触发增益 */
    public onKillEnemy(skillSource: BattleSkillSourceRuntime, killCount: number) {
        const safeKillCount = killCount | 0;
        if (safeKillCount <= 0) {
            throw new Error(`[KillingSpree] 击杀数量非法: killCount=${killCount}`);
        }

        const triggerCount = this.configKillCountTrigger | 0;
        if (triggerCount <= 0) {
            throw new Error(`[KillingSpree] 触发击杀数非法: triggerCount=${this.configKillCountTrigger}`);
        }

        this._accumulatedKillCount += safeKillCount;
        while (this._accumulatedKillCount >= triggerCount) {
            this._accumulatedKillCount -= triggerCount;
            this.triggerBuff(skillSource);
        }
    }

    /** 触发一次杀戮被动增益 */
    private triggerBuff(skillSource: BattleSkillSourceRuntime) {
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
}
