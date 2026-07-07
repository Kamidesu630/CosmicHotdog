import { _decorator, Node } from 'cc';
import { BaseWindow } from '../../../../../framework/base/baseWindow';
import { UnitController } from '../../../../entity/unit/unitController';

const { ccclass, property } = _decorator;

/** Boss 技能通用基类 */
@ccclass('BaseBossSkill')
export abstract class BaseBossSkill extends BaseWindow {
    /** 技能编号 */
    public configSkillId: number = 0;

    /** 默认反应时长 */
    public configReactionDuration: number = 0;

    /** 是否启用自定义施法动画名称 */
    @property({
        displayName: '启用施法动画名',
        tooltip: '开启后使用下方自定义施法动画名称',
    })
    public enableCastAnimationName: boolean = false;

    /** 自定义施法动画名称 */
    @property({
        displayName: '施法动画名称',
        tooltip: '仅在启用施法动画名后生效',
        visible(this: BaseBossSkill) {
            return this.enableCastAnimationName;
        },
    })
    public castAnimationName: string = 'idle';

    /** 是否启用自定义触发后动画名称 */
    @property({
        displayName: '启用触发后动画名',
        tooltip: '开启后使用下方自定义技能触发后动画名称',
    })
    public enableTriggeredAnimationName: boolean = false;

    /** 自定义技能触发后动画名称 */
    @property({
        displayName: '触发后动画名称',
        tooltip: '仅在启用触发后动画名后生效',
        visible(this: BaseBossSkill) {
            return this.enableTriggeredAnimationName;
        },
    })
    public triggeredAnimationName: string = 'run';

    /** 按目标节点触发技能 */
    public abstract triggerByTargetNode(targetNode: Node, reactionSeconds?: number): Promise<boolean>;

    /** 取消当前技能 */
    public abstract cancelSkill(): void;

    /** 从预览组件同步配置 */
    public abstract copyConfigFrom(previewComponent: BaseBossSkill): void;

    /** 同步通用配置字段 */
    protected copyBaseConfigFrom(previewComponent: BaseBossSkill) {
        this.configSkillId = previewComponent.configSkillId;
        this.configReactionDuration = previewComponent.configReactionDuration;
        this.enableCastAnimationName = previewComponent.enableCastAnimationName;
        this.castAnimationName = previewComponent.castAnimationName;
        this.enableTriggeredAnimationName = previewComponent.enableTriggeredAnimationName;
        this.triggeredAnimationName = previewComponent.triggeredAnimationName;
    }

    /** 播放反应阶段动画 */
    protected playCastStageAnimation() {
        if (!this.enableCastAnimationName) {
            return;
        }
        const unitController = this.node.getComponent(UnitController);

        unitController.unitAnimation.playCustomLoopAnimation(this.castAnimationName);
    }

    /** 播放技能生效阶段动画 */
    protected playTriggeredStageAnimation() {
        if (!this.enableTriggeredAnimationName) {
            return;
        }
        const unitController = this.node.getComponent(UnitController);

        unitController.unitAnimation.playCustomLoopAnimation(this.triggeredAnimationName);
    }
}
