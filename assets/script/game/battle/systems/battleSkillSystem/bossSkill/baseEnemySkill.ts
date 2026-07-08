import { _decorator, CCFloat, Node } from 'cc';
import { BaseWindow } from '../../../../../framework/base/baseWindow';
import { UnitController } from '../../../../entity/unit/unitController';

const { ccclass, property } = _decorator;

/** 敌方技能通用基类 */
@ccclass('BaseEnemySkill')
export abstract class BaseEnemySkill extends BaseWindow {
    /** 技能编号 */
    public configSkillId: number = 0;

    /** 默认反应时长 */
    public configReactionDuration: number = 0;

    /** 技能冷却时长 */
    @property({
        displayName: '技能冷却时长',
        tooltip: '单位秒，非时间线触发时生效',
    })
    public configCooldownSeconds: number = 0;

    /** 技能索敌范围 */
    @property({
        type: CCFloat,
        displayName: '技能索敌范围',
        tooltip: '单位像素，非时间线触发时用于判定目标是否可释放；小于等于0表示不额外限制',
    })
    public configSearchRange: number = 0;

    /** 剩余冷却时间 */
    private _cooldownRemaining: number = 0;

    public initUI(data?: unknown) {
        super.initUI(data);
        this.resetCooldownState();
    }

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
        visible(this: BaseEnemySkill) {
            return this.enableCastAnimationName;
        },
    })
    public castAnimationName: string = 'idle';

    /** 自定义施法动画持续时间 */
    @property({
        type: CCFloat,
        displayName: '施法动画持续时间',
        tooltip: '单位秒，仅在启用施法动画名后生效',
        visible(this: BaseEnemySkill) {
            return this.enableCastAnimationName;
        },
    })
    public castAnimationDuration: number = 0;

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
        visible(this: BaseEnemySkill) {
            return this.enableTriggeredAnimationName;
        },
    })
    public triggeredAnimationName: string = 'run';

    /** 自定义触发后动画持续时间 */
    @property({
        type: CCFloat,
        displayName: '触发后动画持续时间',
        tooltip: '单位秒，仅在启用触发后动画名后生效',
        visible(this: BaseEnemySkill) {
            return this.enableTriggeredAnimationName;
        },
    })
    public triggeredAnimationDuration: number = 0;

    /** 按目标节点触发技能 */
    public abstract triggerByTargetNode(targetNode: Node, reactionSeconds?: number, ignoreCooldown?: boolean): Promise<boolean>;

    /** 取消当前技能 */
    public abstract cancelSkill(): void;

    /** 从预览组件同步配置 */
    public abstract copyConfigFrom(previewComponent: BaseEnemySkill): void;

    /** 同步通用配置字段 */
    protected copyBaseConfigFrom(previewComponent: BaseEnemySkill) {
        this.configReactionDuration = previewComponent.configReactionDuration;
        this.configCooldownSeconds = previewComponent.configCooldownSeconds;
        this.configSearchRange = previewComponent.configSearchRange;
        this.enableCastAnimationName = previewComponent.enableCastAnimationName;
        this.castAnimationName = previewComponent.castAnimationName;
        this.castAnimationDuration = previewComponent.castAnimationDuration;
        this.enableTriggeredAnimationName = previewComponent.enableTriggeredAnimationName;
        this.triggeredAnimationName = previewComponent.triggeredAnimationName;
        this.triggeredAnimationDuration = previewComponent.triggeredAnimationDuration;
    }

    /** 推进技能冷却 */
    protected update(dt: number) {
        if (dt <= 0) {
            return;
        }
        if (this._cooldownRemaining <= 0) {
            return;
        }
        this._cooldownRemaining -= dt;
        if (this._cooldownRemaining < 0) {
            this._cooldownRemaining = 0;
        }
    }

    /** 判断当前是否允许开始技能 */
    protected canStartSkill(ignoreCooldown: boolean) {
        if (ignoreCooldown) {
            return true;
        }
        return this._cooldownRemaining <= 0;
    }

    /** 消耗一次技能冷却 */
    protected consumeCooldown() {
        if (this.configCooldownSeconds <= 0) {
            this._cooldownRemaining = 0;
            return;
        }
        this._cooldownRemaining = this.configCooldownSeconds;
    }

    /** 重置技能冷却状态 */
    protected resetCooldownState() {
        this._cooldownRemaining = 0;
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
