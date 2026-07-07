import { _decorator, Node } from 'cc';
import { BaseWindow } from '../../../../../framework/base/baseWindow';

const { ccclass } = _decorator;

/** Boss 技能通用基类 */
@ccclass('BaseBossSkill')
export abstract class BaseBossSkill extends BaseWindow {
    /** 技能编号 */
    public configSkillId: number = 0;

    /** 默认反应时长 */
    public configReactionDuration: number = 0;

    /** 按目标节点触发技能 */
    public abstract triggerByTargetNode(targetNode: Node, reactionSeconds?: number): Promise<boolean>;

    /** 取消当前技能 */
    public abstract cancelSkill(): void;

    /** 从预览组件同步配置 */
    public abstract copyConfigFrom(previewComponent: BaseBossSkill): void;
}
