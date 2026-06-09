import { _decorator, Node } from 'cc';
import app from '../../../../app';
import { SkillRuntime } from '../../../../cfg/skillRuntimeData';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import { EffectApplyContext } from '../battleEffectSystem';
import { BattleSkillCastMode, BattleSkillSourceConfig, BattleSkillSourceRuntime } from './battleSkillTypes';
import { SkillTriggerResolver } from './skillTriggerResolver';
import { SkillCastResolver } from './skillCastResolver';
import { SkillHitResolver } from './skillHitResolver';

const { ccclass } = _decorator;

@ccclass('BattleSkillSystem')
export class BattleSkillSystem extends BaseWindow {
    /** 技能来源索引 */
    private _skillSourceMap: Map<string, BattleSkillSourceRuntime> = new Map();

    /** 技能触发解析器 */
    private _skillTriggerResolver: SkillTriggerResolver = new SkillTriggerResolver();

    /** 技能施法解析器 */
    private _skillCastResolver: SkillCastResolver = new SkillCastResolver();

    /** 技能命中解析器 */
    private _skillHitResolver: SkillHitResolver = new SkillHitResolver();

    constructor() {
        super();
    }

    public initUI(data?: any): void {
        super.initUI(data);
    }

    /**
     * 按技能编号注册一个技能来源
     * @param casterNode 施法者节点
     * @param campId 施法者阵营
     * @param skillId 技能编号
     */
    public registerSkillById(casterNode: Node, campId: number, skillId: number) {
        const skillRuntime = app.skillRuntimeData.getSkillRuntime(skillId);
        this.registerSkillSource({
            casterNode: casterNode,
            campId: campId,
            skillRuntime: skillRuntime,
        });
    }

    /**
     * 按技能编号注销一个技能来源
     * @param casterNode 施法者节点
     * @param skillId 技能编号
     */
    public unregisterSkillById(casterNode: Node, skillId: number) {
        const sourceKey = this.buildSourceKey(casterNode, skillId);
        this._skillSourceMap.delete(sourceKey);
    }

    /**
     * 注册一个技能来源
     * @param config 技能来源注册参数
     */
    private registerSkillSource(config: BattleSkillSourceConfig) {
        this.ensureSupportedCastMode(config.skillRuntime);
        const sourceKey = this.buildSourceKey(config.casterNode, config.skillRuntime.skillId);
        this._skillSourceMap.set(sourceKey, {
            sourceKey: sourceKey,
            casterNode: config.casterNode,
            campId: config.campId,
            skillRuntime: config.skillRuntime,
            triggerState: {
                elapsedTime: 0,
                killEnemyCount: 0,
                readyCastCount: 0,
            },
        });
    }

    /**
     * 通知指定施法者完成一次击杀
     * 当前项目的伤害来源链路还未贯通，调用方接通后再喂入这里
     * @param casterNode 施法者节点
     * @param addCount 新增击杀数
     */
    public notifyEnemyKilled(casterNode: Node, addCount: number = 1) {
        const runtimeIterator = this._skillSourceMap.values();
        for (const skillSource of runtimeIterator) {
            if (skillSource.casterNode !== casterNode) {
                continue;
            }
            this._skillTriggerResolver.notifyEnemyKilled(skillSource, addCount);
        }
    }

    /**
     * 判断手动技能当前是否可释放
     * @param casterNode 施法者节点
     * @param skillId 技能编号
     */
    public canManualCast(casterNode: Node, skillId: number) {
        const skillSource = this.getRegisteredSkillSource(casterNode, skillId);
        if (skillSource.skillRuntime.castMode !== BattleSkillCastMode.MANUAL) {
            return false;
        }
        return skillSource.triggerState.readyCastCount > 0;
    }

    /**
     * 释放一次手动技能
     * @param casterNode 施法者节点
     * @param skillId 技能编号
     */
    public castManualSkill(casterNode: Node, skillId: number) {
        const skillSource = this.getRegisteredSkillSource(casterNode, skillId);
        if (skillSource.skillRuntime.castMode !== BattleSkillCastMode.MANUAL) {
            throw new Error(`[BattleSkillSystem] 当前技能不是手动施法模式: skillId=${skillId}, castMode=${skillSource.skillRuntime.castMode}`);
        }
        if (skillSource.triggerState.readyCastCount <= 0) {
            throw new Error(`[BattleSkillSystem] 手动技能尚未准备完成: skillId=${skillId}`);
        }
        this.castReadySkill(skillSource);
    }

    /**
     * 获取手动技能当前冷却遮罩进度，0 表示冷却完成
     * @param casterNode 施法者节点
     * @param skillId 技能编号
     */
    public getManualSkillCooldownProgress(casterNode: Node, skillId: number) {
        const skillSource = this.getRegisteredSkillSource(casterNode, skillId);
        if (skillSource.skillRuntime.castMode !== BattleSkillCastMode.MANUAL) {
            throw new Error(`[BattleSkillSystem] 当前技能不是手动施法模式: skillId=${skillId}, castMode=${skillSource.skillRuntime.castMode}`);
        }
        return this._skillTriggerResolver.getManualCooldownProgress(skillSource);
    }

    /**
     * 按技能编号执行技能效果入口
     * 当前入口用于主动立即施法，不参与自动触发计时
     * @param skillId 技能编号
     * @param casterNode 施法者节点
     * @param campId 施法者阵营
     */
    public async applySkillById(
        /** 技能编号 */
        skillId: number,
        /** 施法者节点 */
        casterNode: Node,
        /** 施法者阵营 */
        campId: number,
    ) {
        await app.skillRuntimeData.ensureInitialized();

        /** 目标技能运行时数据 */
        const skillRuntime = app.skillRuntimeData.getSkillRuntime(skillId);
        this.applySkillRuntime(skillRuntime, casterNode, campId);
    }

    /**
     * 按技能运行时数据执行技能效果入口
     * @param skillRuntime 技能运行时数据
     * @param casterNode 施法者节点
     * @param campId 施法者阵营
     */
    public applySkillRuntime(
        /** 技能运行时数据 */
        skillRuntime: SkillRuntime,
        /** 施法者节点 */
        casterNode: Node,
        /** 施法者阵营 */
        campId: number,
    ) {
        this.ensureSupportedCastMode(skillRuntime);
        const sourceKey = this.buildSourceKey(casterNode, skillRuntime.skillId);
        const tempSkillSource: BattleSkillSourceRuntime = {
            sourceKey: sourceKey,
            casterNode: casterNode,
            campId: campId,
            skillRuntime: skillRuntime,
            triggerState: {
                elapsedTime: 0,
                killEnemyCount: 0,
                readyCastCount: 1,
            },
        };
        this.castReadySkill(tempSkillSource);
    }

    protected update(deltaTime: number) {
        const runtimeIterator = this._skillSourceMap.values();
        for (const skillSource of runtimeIterator) {
            this._skillTriggerResolver.updateTriggerState(skillSource, deltaTime);
            if (skillSource.skillRuntime.castMode !== BattleSkillCastMode.AUTO) {
                continue;
            }
            while (skillSource.triggerState.readyCastCount > 0) {
                this.castReadySkill(skillSource);
            }
        }
    }

    /** 执行一次已就绪技能 */
    private castReadySkill(skillSource: BattleSkillSourceRuntime) {
        const castResult = this._skillCastResolver.resolveCastResult(skillSource);
        if (castResult === null) {
            this._skillTriggerResolver.consumeReadyCast(skillSource);
            return;
        }

        const targetNodeList = this._skillHitResolver.resolveHitTargetList(skillSource, castResult);
        this._skillTriggerResolver.consumeReadyCast(skillSource);
        for (let i = 0; i < targetNodeList.length; i++) {
            const targetNode = targetNodeList[i];
            const context: EffectApplyContext = {
                sourceType: 'skill',
                sourceId: skillSource.skillRuntime.skillId,
                casterNode: skillSource.casterNode,
            };
            app.combatData.battleEffectSystem.applyEffectList(skillSource.skillRuntime.effectList, context, targetNode);
        }
    }

    /** 构建技能来源唯一键 */
    private buildSourceKey(casterNode: Node, skillId: number) {
        return `${casterNode.uuid}_${skillId}`;
    }

    /** 获取已注册技能来源 */
    private getRegisteredSkillSource(casterNode: Node, skillId: number) {
        const sourceKey = this.buildSourceKey(casterNode, skillId);
        const skillSource = this._skillSourceMap.get(sourceKey);
        if (!skillSource) {
            throw new Error(`[BattleSkillSystem] 技能来源未注册: skillId=${skillId}, node=${casterNode.name}`);
        }
        return skillSource;
    }

    /** 检查施法模式是否受支持 */
    private ensureSupportedCastMode(skillRuntime: SkillRuntime) {
        if (skillRuntime.castMode === BattleSkillCastMode.AUTO) {
            return;
        }
        if (skillRuntime.castMode === BattleSkillCastMode.MANUAL) {
            return;
        }
        throw new Error(`[BattleSkillSystem] 未支持的施法模式: skillId=${skillRuntime.skillId}, castMode=${skillRuntime.castMode}`);
    }
}
