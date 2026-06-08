import { _decorator, Node } from 'cc';
import app from '../../../app';
import { SkillRuntime } from '../../../cfg/skillRuntimeData';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { EffectApplyContext } from './battleEffectSystem';

const { ccclass } = _decorator;

@ccclass('BattleSkillSystem')
export class BattleSkillSystem extends BaseWindow {
    constructor() {
        super();
    }

    public initUI(data?: any): void {
        super.initUI(data);
    }

    /**
     * 按技能编号执行技能效果入口
     * 当前阶段只打通技能效果执行链路，目标选择后续再扩展
     * @param skillId 技能编号
     * @param casterNode 施法者节点
     * @param targetNode 生效目标节点
     */
    public async applySkillById(
        /** 技能编号 */
        skillId: number,
        /** 施法者节点 */
        casterNode: Node,
        /** 生效目标节点 */
        targetNode: Node,
    ) {
        await app.skillRuntimeData.ensureInitialized();

        /** 目标技能运行时数据 */
        const skillRuntime = app.skillRuntimeData.getSkillRuntime(skillId);
        this.applySkillRuntime(skillRuntime, casterNode, targetNode);
    }

    /**
     * 按技能运行时数据执行技能效果入口
     * 当前阶段只负责把技能效果列表交给效果执行系统
     * @param skillRuntime 技能运行时数据
     * @param casterNode 施法者节点
     * @param targetNode 生效目标节点
     */
    public applySkillRuntime(
        /** 技能运行时数据 */
        skillRuntime: SkillRuntime,
        /** 施法者节点 */
        casterNode: Node,
        /** 生效目标节点 */
        targetNode: Node,
    ) {
        /** 技能效果执行上下文 */
        const context: EffectApplyContext = {
            sourceType: 'skill',
            sourceId: skillRuntime.skillId,
            casterNode: casterNode,
        };
        app.combatData.battleEffectSystem.applyEffectList(skillRuntime.effectList, context, targetNode);
    }
}
