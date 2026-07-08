import { _decorator, Animation, instantiate, Node, Prefab } from 'cc';
import app from '../../../../../app';
import { UnitController } from '../../../../entity/unit/unitController';
import { HudProgressBar } from '../../../ui/battleCommon/hudProgressBar';
import { BaseEnemySkill } from './baseEnemySkill';

const { ccclass, property } = _decorator;

/** 控制器忙碌状态桥接结构 */
interface UnitControllerBusyBridge {
    /** 控制器忙碌标记 */
    _isBusy: boolean;
}

/** 死亡处决技能组件 */
@ccclass('DeathExecution')
export class DeathExecution extends BaseEnemySkill {
    /** 技能释放进度条预制体 */
    @property({
        type: Prefab,
        displayName: '技能释放进度条',
        tooltip: '拖入危险警告进度条预制体',
    })
    public dangerBarPrefab: Prefab | null = null;

    /** 死亡处决特效 */
    @property({
        type: Prefab,
        displayName: '死亡处决特效',
        tooltip: '拖入死亡处决特效预制体',
    })
    public deathEffectPrefab: Prefab | null = null;

    /** 所属单位控制器 */
    private _unitController: UnitController = null;

    /** 当前是否处于技能流程中 */
    private _isCasting: boolean = false;

    /** 当前锁定目标节点 */
    private _targetNode: Node = null;

    /** 反应剩余时间 */
    private _reactionRemaining: number = 0;

    /** 反应总时长 */
    private _reactionTotalDuration: number = 0;

    /** 触发后锁定剩余时长 */
    private _triggeredLockRemaining: number = 0;

    /** 技能完成回调 */
    private _finishResolver: ((isCompleted: boolean) => void) | null = null;

    /** 技能是否成功完成 */
    private _isCompleted: boolean = false;

    /** 是否等待触发后锁定结束再解锁状态 */
    private _isPendingFinish: boolean = false;

    /** 延迟收尾阶段的完成结果 */
    private _pendingFinishResult: boolean = false;

    /** 技能触发前的忙碌状态 */
    private _previousBusyState: boolean = false;

    /** 技能进度条节点 */
    private _skillProgressBarNode: Node = null;

    /** 技能进度条脚本 */
    private _skillProgressBar: HudProgressBar = null;

    public initUI(data?: unknown) {
        super.initUI(data);
        this.resolveUnitController();
    }

    protected onLoad() {
        this.resolveUnitController();
    }

    /** 当前是否处于技能流程中 */
    public get isCasting() {
        return this._isCasting;
    }

    /** 按目标节点触发一次死亡处决技能 */
    public triggerByTargetNode(targetNode: Node, reactionSeconds?: number, ignoreCooldown: boolean = false) {
        if (targetNode === null) {
            throw new Error('[DeathExecution] triggerByTargetNode 的 targetNode 不能为空');
        }
        if (this._isCasting) {
            return Promise.resolve(false);
        }
        this.resolveUnitController();
        this.validateConfig();
        if (!this.canStartSkill(ignoreCooldown)) {
            return Promise.resolve(false);
        }
        this._targetNode = targetNode;
        this._reactionRemaining = this.readReactionDuration(reactionSeconds);
        this._reactionTotalDuration = this._reactionRemaining;
        this._isCasting = true;
        this._isCompleted = false;
        this._triggeredLockRemaining = 0;
        this._isPendingFinish = false;
        this._pendingFinishResult = false;
        this.lockUnitState();
        this.consumeCooldown();
        this.onCastStarted();
        return new Promise<boolean>((resolve) => {
            this._finishResolver = resolve;
        });
    }

    /** 取消当前技能流程 */
    public cancelSkill() {
        if (!this._isCasting) {
            return;
        }
        this.finalizeSkill(false);
    }

    /** 从预览组件同步配置 */
    public copyConfigFrom(previewComponent: BaseEnemySkill) {
        if (!(previewComponent instanceof DeathExecution)) {
            throw new Error(`[DeathExecution] 配置同步类型不匹配: preview=${previewComponent.constructor.name}`);
        }
        this.copyBaseConfigFrom(previewComponent);
        this.dangerBarPrefab = previewComponent.dangerBarPrefab;
        this.deathEffectPrefab = previewComponent.deathEffectPrefab;
    }

    protected update(dt: number) {
        super.update(dt);
        if (!this._isCasting) {
            return;
        }
        if (!app.commonModel.gameStatus) {
            return;
        }
        if (!this.node.active) {
            this.finalizeSkill(false);
            return;
        }
        if (dt <= 0) {
            return;
        }
        this.updateTriggeredLock(dt);
        if (this._isPendingFinish) {
            if (this._triggeredLockRemaining <= 0) {
                this.finalizeSkill(this._pendingFinishResult);
            }
            return;
        }
        this.updateReaction(dt);
    }

    protected onDestroy() {
        if (this._isCasting) {
            this.finalizeSkill(false);
        }
        super.onDestroy();
    }

    /** 推进反应阶段 */
    private updateReaction(dt: number) {
        this._reactionRemaining -= dt;
        this.onReactionProgressChanged();
        if (this._reactionRemaining > 0) {
            return;
        }
        this._reactionRemaining = 0;
        this.onReactionFinished();
    }

    /** 请求结束技能流程 */
    private requestFinishSkill(isCompleted: boolean) {
        if (this._triggeredLockRemaining > 0) {
            this._isPendingFinish = true;
            this._pendingFinishResult = isCompleted;
            return;
        }
        this.finalizeSkill(isCompleted);
    }

    /** 最终结束技能流程 */
    private finalizeSkill(isCompleted: boolean) {
        this.onCastFinished(isCompleted);
        this.unlockUnitState();
        this._isCompleted = isCompleted;
        this._isCasting = false;
        this._targetNode = null;
        this._reactionRemaining = 0;
        this._reactionTotalDuration = 0;
        this._triggeredLockRemaining = 0;
        this._isPendingFinish = false;
        this._pendingFinishResult = false;
        const finishResolver = this._finishResolver;
        this._finishResolver = null;
        if (finishResolver !== null) {
            finishResolver(this._isCompleted);
        }
    }

    /** 技能开始时的预留钩子 */
    protected onCastStarted() {
        this.playCastStageAnimation();
        this.initSkillProgressBar();
    }

    /** 反应计时推进时的预留钩子 */
    protected onReactionProgressChanged() {
        this.updateSkillProgressBar();
    }

    /** 反应阶段结束时的预留钩子 */
    protected onReactionFinished() {
        this.playTriggeredStageAnimation();
        this.startTriggeredLock();
        this.playDeathEffect();
        this.executeHeroExecution();
        this.requestFinishSkill(true);
    }

    /** 推进触发后锁定时长 */
    private updateTriggeredLock(dt: number) {
        if (this._triggeredLockRemaining <= 0) {
            return;
        }
        this._triggeredLockRemaining -= dt;
        if (this._triggeredLockRemaining < 0) {
            this._triggeredLockRemaining = 0;
        }
    }

    /** 启动触发后锁定时长 */
    private startTriggeredLock() {
        if (!this.enableTriggeredAnimationName) {
            this._triggeredLockRemaining = 0;
            return;
        }
        this._triggeredLockRemaining = this.triggeredAnimationDuration;
    }

    /** 技能结束时的预留钩子 */
    protected onCastFinished(isCompleted: boolean) {
        this.clearSkillProgressBar();
    }

    /** 获取当前反应进度 */
    protected getReactionProgress() {
        if (this._reactionTotalDuration <= 0) {
            return 1;
        }
        return (this._reactionTotalDuration - this._reactionRemaining) / this._reactionTotalDuration;
    }

    /** 获取当前目标节点 */
    protected get targetNode() {
        return this._targetNode;
    }

    /** 锁住单位常规行为 */
    private lockUnitState() {
        const busyBridge = this._unitController as unknown as UnitControllerBusyBridge;
        this._previousBusyState = busyBridge._isBusy === true;
        busyBridge._isBusy = true;
        this.unitMoveStop();
    }

    /** 解锁单位常规行为 */
    private unlockUnitState() {
        const busyBridge = this._unitController as unknown as UnitControllerBusyBridge;
        busyBridge._isBusy = this._previousBusyState;
    }

    /** 停止单位移动脚本 */
    private unitMoveStop() {
        if (this._unitController.unitMove === null) {
            throw new Error('[DeathExecution] UnitController 缺少 unitMove，无法停止常规追击');
        }
        this._unitController.unitMove.stop();
    }

    /** 读取当前反应时长 */
    private readReactionDuration(reactionSeconds?: number) {
        if (reactionSeconds === undefined) {
            return this.configReactionDuration;
        }
        const safeReactionSeconds = Number(reactionSeconds);
        if (!Number.isFinite(safeReactionSeconds)) {
            throw new Error(`[DeathExecution] reactionSeconds 非法: value=${reactionSeconds}`);
        }
        if (safeReactionSeconds < 0) {
            throw new Error(`[DeathExecution] reactionSeconds 不能小于0: value=${reactionSeconds}`);
        }
        return safeReactionSeconds;
    }

    /** 校验基础配置 */
    private validateConfig() {
        if ((this.configSkillId | 0) <= 0) {
            throw new Error(`[DeathExecution] 技能编号必须大于0: skillId=${this.configSkillId}`);
        }
        if (this.configReactionDuration < 0) {
            throw new Error(`[DeathExecution] 默认反应时长不能小于0: reaction=${this.configReactionDuration}`);
        }
        if (this.configCooldownSeconds < 0) {
            throw new Error(`[DeathExecution] 技能冷却时长不能小于0: cooldown=${this.configCooldownSeconds}`);
        }
        if (this.configSearchRange < 0) {
            throw new Error(`[DeathExecution] 技能索敌范围不能小于0: searchRange=${this.configSearchRange}`);
        }
        if (this.triggeredAnimationDuration < 0) {
            throw new Error(`[DeathExecution] 触发后动画持续时间不能小于0: duration=${this.triggeredAnimationDuration}`);
        }
        if (this.dangerBarPrefab === null) {
            throw new Error('[DeathExecution] 技能释放进度条预制体不能为空');
        }
    }

    /** 解析所属控制器 */
    private resolveUnitController() {
        const unitController = this.node.getComponent(UnitController);
        if (unitController === null) {
            throw new Error(`[DeathExecution] 当前节点缺少 UnitController: node=${this.node.name}`);
        }
        this._unitController = unitController;
    }

    /** 技能进度条初始化 */
    private initSkillProgressBar() {
        this.clearSkillProgressBar();
        const topProgressParent = app.combatData.commonBattleHUD.getTopProgressParent;
        const skillProgressBarNode = instantiate(this.dangerBarPrefab);
        topProgressParent.addChild(skillProgressBarNode);

        let skillProgressBar = skillProgressBarNode.getComponent(HudProgressBar);
        if (skillProgressBar === null) {
            skillProgressBar = skillProgressBarNode.addComponent(HudProgressBar);
        }
        skillProgressBar.initUI();
        skillProgressBar.show();

        this._skillProgressBarNode = skillProgressBarNode;
        this._skillProgressBar = skillProgressBar;
    }

    /** 刷新技能进度条 */
    private updateSkillProgressBar() {
        if (this._skillProgressBar === null) {
            return;
        }
        this._skillProgressBar.showProgress(this.getReactionProgress());
    }

    /** 清理技能进度条 */
    private clearSkillProgressBar() {
        if (this._skillProgressBarNode === null) {
            return;
        }
        this._skillProgressBarNode.destroy();
        this._skillProgressBarNode = null;
        this._skillProgressBar = null;
    }

    /** 执行玩家处决 */
    private executeHeroExecution() {
        const heroStats = app.combatData.heroData.stats;
        heroStats.currentHp = 0;
    }

    /** 播放处决特效动画 */
    private playDeathEffect() {
        if (this.deathEffectPrefab === null) {
            throw new Error('[DeathExecution] 死亡处决特效预制体不能为空');
        }

        const hudEffectParent = app.combatData.commonBattleHUD.getHudEffectParent;
        const effectNode = instantiate(this.deathEffectPrefab);
        hudEffectParent.addChild(effectNode);
        effectNode.setPosition(0, 0, 0);

        const animation = effectNode.getComponent(Animation);
        if (animation === null) {
            throw new Error(`[DeathExecution] 处决特效缺少 Animation 组件: node=${effectNode.name}`);
        }

        const onAnimationFinished = () => {
            animation.off(Animation.EventType.FINISHED, onAnimationFinished);
            effectNode.destroy();
        };
        animation.on(Animation.EventType.FINISHED, onAnimationFinished);
        animation.play();
    }
}
