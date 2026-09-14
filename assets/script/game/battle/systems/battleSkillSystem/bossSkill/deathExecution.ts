import { _decorator, Animation, instantiate, Node, Prefab } from 'cc';
import app from '../../../../../app';
import { HudProgressBar } from '../../../ui/battleCommon/hudProgressBar';
import { BaseEnemySkill } from './baseEnemySkill';

const { ccclass } = _decorator;

/** 死亡处决技能编号 */
const DEATH_EXECUTION_SKILL_ID = 102;

/** 死亡处决固定资源分包 */
const DEATH_EXECUTION_BUNDLE = 'skill';

/** 技能释放进度条固定资源路径 */
const DANGER_BAR_PREFAB_PATH = 'enemySkill/deathExecution/prefab/dangerBar';

/** 死亡处决特效固定资源路径 */
const DEATH_EFFECT_PREFAB_PATH = 'enemySkill/deathExecution/prefab/deathEffect';

/** 死亡处决技能组件 */
@ccclass('DeathExecution')
export class DeathExecution extends BaseEnemySkill {
    /** 技能日志名 */
    private static readonly SKILL_NAME: string = 'DeathExecution';

    /** 技能释放进度条预制体 */
    private _dangerBarPrefab: Prefab = null;

    /** 死亡处决特效 */
    private _deathEffectPrefab: Prefab = null;

    /** 当前是否处于技能流程中 */
    private _isCasting: boolean = false;

    /** 当前锁定目标节点 */
    private _targetNode: Node = null;

    /** 反应剩余时间 */
    private _reactionRemaining: number = 0;

    /** 反应总时长 */
    private _reactionTotalDuration: number = 0;

    /** 技能完成回调 */
    private _finishResolver: ((isCompleted: boolean) => void) | null = null;

    /** 技能是否成功完成 */
    private _isCompleted: boolean = false;

    /** 技能进度条节点 */
    private _skillProgressBarNode: Node = null;

    /** 技能进度条脚本 */
    private _skillProgressBar: HudProgressBar = null;

    public initUI(data?: unknown) {
        super.initUI(data);
    }

    /** 当前是否处于技能流程中 */
    public get isCasting() {
        return this._isCasting;
    }

    /** 死亡处决流程期间不锁定施法者的追击与攻击行为 */
    public get shouldLockCasterBehaviorDuringCasting() {
        return false;
    }

    /** 死亡处决流程期间不阻断其他技能启动 */
    public get shouldBlockOtherSkillsDuringCasting() {
        return false;
    }

    /** 按技能编号写入完整硬编码默认配置 */
    public initializeEnemySkillConfig(skillId: number) {
        if (skillId !== DEATH_EXECUTION_SKILL_ID) {
            throw new Error(`[${DeathExecution.SKILL_NAME}] 不支持的技能编号: skillId=${skillId}`);
        }
        this.configSkillId = DEATH_EXECUTION_SKILL_ID;
        this.configReactionDuration = 5;
        this.configDamage = 0;
        this.configCooldownSeconds = 20;
        this.configSearchRange = 500;
        this.enableCastAnimationName = true;
        this.castAnimationName = 'idle';
        this.enableTriggeredAnimationName = true;
        this.triggeredAnimationName = 'attack';
        this.triggeredAnimationDuration = 0;
    }

    /** 提前加载固定表现资源 */
    public async prepareEnemySkillResources() {
        await app.loadResMgr.loadBundle(DEATH_EXECUTION_BUNDLE);
        const prefabList = await Promise.all([
            app.loadResMgr.loadAsset<Prefab>(DANGER_BAR_PREFAB_PATH, Prefab, DEATH_EXECUTION_BUNDLE),
            app.loadResMgr.loadAsset<Prefab>(DEATH_EFFECT_PREFAB_PATH, Prefab, DEATH_EXECUTION_BUNDLE),
        ]);
        this._dangerBarPrefab = prefabList[0];
        this._deathEffectPrefab = prefabList[1];
    }

    /** 按目标节点触发一次死亡处决技能 */
    public triggerByTargetNode(targetNode: Node, reactionSeconds?: number, ignoreCooldown: boolean = false) {
        if (targetNode === null) {
            throw new Error(`[${DeathExecution.SKILL_NAME}] triggerByTargetNode 的 targetNode 不能为空`);
        }
        if (this._isCasting) {
            return Promise.resolve(false);
        }
        this.validateConfig();
        if (!this.canStartSkill(ignoreCooldown)) {
            return Promise.resolve(false);
        }
        this._targetNode = targetNode;
        this._reactionRemaining = this.readCurrentReactionDuration(reactionSeconds);
        this._reactionTotalDuration = this._reactionRemaining;
        this._isCasting = true;
        this.clearCasterHardControlEffects();
        this._isCompleted = false;
        this.resetTriggeredFinishState();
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
            throw new Error(`[${DeathExecution.SKILL_NAME}] 配置同步类型不匹配: preview=${previewComponent.constructor.name}`);
        }
        this.copyBaseConfigFrom(previewComponent);
        this._dangerBarPrefab = previewComponent._dangerBarPrefab;
        this._deathEffectPrefab = previewComponent._deathEffectPrefab;
    }

    protected update(dt: number) {
        super.update(dt);
        if (!this._isCasting) {
            return;
        }
        if (this.shouldPauseSkillUpdate()) {
            return;
        }
        if (!this.node.active) {
            this.finalizeSkill(false);
            return;
        }
        if (dt <= 0) {
            return;
        }
        this.updateTriggeredStateLock(dt);
        if (this.shouldFinalizePendingTriggeredFinish()) {
            this.finalizeSkill(this.consumePendingTriggeredFinishResult());
            return;
        }
        if (!this._isCasting) {
            return;
        }
        this.updateReaction(dt);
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
        if (this.requestTriggeredStateLockedFinish(isCompleted)) {
            return;
        }
        this.finalizeSkill(isCompleted);
    }

    /** 最终结束技能流程 */
    private finalizeSkill(isCompleted: boolean) {
        this.onCastFinished(isCompleted);
        this.unlockSkillState();
        this.consumeCooldownOnCompleted(isCompleted);
        this._isCompleted = isCompleted;
        this._isCasting = false;
        this._targetNode = null;
        this._reactionRemaining = 0;
        this._reactionTotalDuration = 0;
        this.resetTriggeredFinishState();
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
        this.startTriggeredStateLock();
        this.playDeathEffect();
        this.executeHeroExecution();
        this.requestFinishSkill(true);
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

    /** 读取当前反应时长 */
    private readCurrentReactionDuration(reactionSeconds?: number) {
        return super.readReactionDuration(DeathExecution.SKILL_NAME, reactionSeconds);
    }

    /** 校验基础配置 */
    private validateConfig() {
        this.validateBaseConfig(DeathExecution.SKILL_NAME);
        if (this._dangerBarPrefab === null) {
            throw new Error(`[${DeathExecution.SKILL_NAME}] 技能释放进度条预制体不能为空`);
        }
        if (this._deathEffectPrefab === null) {
            throw new Error(`[${DeathExecution.SKILL_NAME}] 死亡处决特效预制体不能为空`);
        }
    }

    /** 技能进度条初始化 */
    private initSkillProgressBar() {
        this.clearSkillProgressBar();
        const topProgressParent = app.combatData.commonBattleHUD.getTopProgressParent;
        const skillProgressBarNode = instantiate(this._dangerBarPrefab);
        topProgressParent.addChild(skillProgressBarNode);

        const skillProgressBar = skillProgressBarNode.addComponent(HudProgressBar);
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
        heroStats.executeByEnemySkill(this.node, this.configSkillId);
    }

    /** 播放处决特效动画 */
    private playDeathEffect() {
        const hudEffectParent = app.combatData.commonBattleHUD.getHudEffectParent;
        const effectNode = instantiate(this._deathEffectPrefab);
        hudEffectParent.addChild(effectNode);
        effectNode.setPosition(0, 0, 0);
        app.audioMgr.playBossDeathExecutionClip();

        const animation = effectNode.getComponent(Animation);
        if (animation === null) {
            throw new Error(`[${DeathExecution.SKILL_NAME}] 处决特效缺少 Animation 组件: node=${effectNode.name}`);
        }

        const onAnimationFinished = () => {
            animation.off(Animation.EventType.FINISHED, onAnimationFinished);
            effectNode.destroy();
        };
        animation.on(Animation.EventType.FINISHED, onAnimationFinished);
        animation.play();
    }
}
