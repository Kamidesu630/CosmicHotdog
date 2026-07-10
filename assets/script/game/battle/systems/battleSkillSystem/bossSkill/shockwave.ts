import { _decorator, CCFloat, Node, Prefab, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleUnitRuntime } from '../../unitRegistrySystem';
import { CircularSkillIndicator } from '../../../ui/indicator/circularSkillIndicator';
import { BaseEnemySkill } from './baseEnemySkill';

const { ccclass, property } = _decorator;

/** 敌方圆形指示器对象池键 */
const ENEMY_CIRCLE_INDICATOR_POOL_KEY = 'redCircle_1';

/** 震荡波技能组件 */
@ccclass('Shockwave')
export class Shockwave extends BaseEnemySkill {
    /** 技能日志名 */
    private static readonly SKILL_NAME: string = 'Shockwave';

    /** 震荡波半径 */
    @property({
        type: CCFloat,
        displayName: '震荡波半径',
        tooltip: '以自身为中心的圆形伤害半径',
    })
    public configRadius: number = 250;

    /** 震荡波伤害 */
    @property({
        type: CCFloat,
        displayName: '震荡波伤害',
        tooltip: '技能触发时对范围内目标造成的单次伤害',
    })
    public configDamage: number = 100;

    /** 触发技能特效预制体 */
    @property({
        type: Prefab,
        displayName: '技能释放特效',
    })
    public configCastEffectPrefab: Prefab | null = null;

    /** 当前是否处于技能流程中 */
    private _isCasting: boolean = false;

    /** 反应剩余时间 */
    private _reactionRemaining: number = 0;

    /** 反应总时长 */
    private _reactionTotalDuration: number = 0;

    /** 预警指示器节点 */
    private _indicatorNode: Node = null;

    /** 圆形预警指示器脚本 */
    private _circularIndicatorView: CircularSkillIndicator = null;

    /** 当前施法者世界坐标缓存 */
    private _casterWorldPosition: Vec3 = new Vec3();

    /** 伤害效果缓存 */
    private _damageEffectList: EffectRuntime[] = [];

    /** 效果上下文缓存 */
    private _effectContext: EffectApplyContext = null;

    /** 技能完成回调 */
    private _finishResolver: ((isCompleted: boolean) => void) | null = null;

    /** 技能是否成功完成 */
    private _isCompleted: boolean = false;

    /** 是否已经触发过技能实际效果 */
    private _hasTriggeredEffect: boolean = false;

    public initUI(data?: unknown) {
        super.initUI(data);
    }

    /** 当前是否处于技能流程中 */
    public get isCasting() {
        return this._isCasting;
    }

    /** 按目标节点触发一次震荡波技能 */
    public triggerByTargetNode(targetNode: Node, reactionSeconds?: number, ignoreCooldown: boolean = false) {
        if (targetNode === null) {
            throw new Error(`[${Shockwave.SKILL_NAME}] triggerByTargetNode 的 targetNode 不能为空`);
        }
        if (this._isCasting) {
            return Promise.resolve(false);
        }
        this.validateConfig();
        if (!this.canStartSkill(ignoreCooldown)) {
            return Promise.resolve(false);
        }
        this._reactionRemaining = this.readCurrentReactionDuration(reactionSeconds);
        this._reactionTotalDuration = this._reactionRemaining;
        this._isCasting = true;
        this._isCompleted = false;
        this._hasTriggeredEffect = false;
        this.resetTriggeredFinishState();
        this.buildDamageEffectList();
        this.buildEffectContext();
        this.lockSkillState();
        this.playCastStageAnimation();
        void this.showIndicator();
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
        if (!(previewComponent instanceof Shockwave)) {
            throw new Error(`[${Shockwave.SKILL_NAME}] 配置同步类型不匹配: preview=${previewComponent.constructor.name}`);
        }
        this.copyBaseConfigFrom(previewComponent);
        this.configRadius = previewComponent.configRadius;
        this.configDamage = previewComponent.configDamage;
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
        if (this._hasTriggeredEffect) {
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
        this.refreshReactionIndicatorProgress();
        if (this._reactionRemaining > 0) {
            return;
        }
        this._reactionRemaining = 0;
        this._hasTriggeredEffect = true;
        this.playTriggeredStageAnimation();
        this.startTriggeredStateLock();
        this.hideIndicator();
        this.stopUnitMove();
        this.executeShockwaveDamage();
        this.requestFinishSkill(true);
    }

    /** 显示圆形预警框 */
    private async showIndicator() {
        this.readCasterWorldPosition(this._casterWorldPosition);
        const indicatorNode = await app.objectPoolManager.spawnAndInit(
            ENEMY_CIRCLE_INDICATOR_POOL_KEY,
            null,
            app.combatData.worldRoot.mapRoot,
            this._casterWorldPosition,
        );
        if (!this._isCasting) {
            app.objectPoolManager.recycle(ENEMY_CIRCLE_INDICATOR_POOL_KEY, indicatorNode);
            return;
        }
        indicatorNode.active = false;
        this._indicatorNode = indicatorNode;
        this._circularIndicatorView = indicatorNode.getComponent(CircularSkillIndicator);
        if (this._circularIndicatorView === null) {
            throw new Error(`[${Shockwave.SKILL_NAME}] 自定义技能指示器缺少 CircularSkillIndicator 组件`);
        }
        this.readCasterWorldPosition(this._casterWorldPosition);
        this._circularIndicatorView.setRadius(this.configRadius);
        this._circularIndicatorView.setProgress(0);
        this._circularIndicatorView.refreshIndicator(this._casterWorldPosition, Vec3.UP);
        indicatorNode.active = true;
    }

    /** 隐藏圆形预警框 */
    private hideIndicator() {
        if (this._indicatorNode === null) {
            return;
        }
        this._indicatorNode.active = false;
        app.objectPoolManager.recycle(ENEMY_CIRCLE_INDICATOR_POOL_KEY, this._indicatorNode);
        this._indicatorNode = null;
        this._circularIndicatorView = null;
    }

    /** 执行震荡波伤害结算 */
    private executeShockwaveDamage() {
        const unitRuntime = this.requireUnitRuntime();
        this.readCasterWorldPosition(this._casterWorldPosition);
        const hitRuntimeList = app.combatData.unitRegistrySystem.findTargetsInRangeByWorldPosition(
            this._casterWorldPosition,
            unitRuntime.campId,
            this.configRadius,
        );
        for (let i = 0; i < hitRuntimeList.length; i++) {
            app.combatData.battleEffectSystem.applyEffectList(
                this._damageEffectList,
                this._effectContext,
                hitRuntimeList[i].node,
            );
        }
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
        this.hideIndicator();
        this.unlockSkillState();
        this.consumeCooldownOnCompleted(isCompleted);
        this._isCompleted = isCompleted;
        this._isCasting = false;
        this._hasTriggeredEffect = false;
        this._reactionRemaining = 0;
        this._reactionTotalDuration = 0;
        this.resetTriggeredFinishState();
        const finishResolver = this._finishResolver;
        this._finishResolver = null;
        if (finishResolver !== null) {
            finishResolver(this._isCompleted);
        }
    }

    /** 刷新反应阶段读条进度 */
    private refreshReactionIndicatorProgress() {
        if (this._circularIndicatorView === null) {
            return;
        }
        if (this._reactionTotalDuration <= 0) {
            this._circularIndicatorView.setProgress(1);
            return;
        }
        const progress = (this._reactionTotalDuration - this._reactionRemaining) / this._reactionTotalDuration;
        this._circularIndicatorView.setProgress(progress);
    }

    /** 构建伤害效果缓存 */
    private buildDamageEffectList() {
        this._damageEffectList.length = 0;
        this._damageEffectList.push({
            effectId: 0,
            name: 'bossShockwaveDamage',
            effectKey: 'damage',
            value: this.configDamage,
            duration: 0,
        });
    }

    /** 构建效果上下文缓存 */
    private buildEffectContext() {
        this._effectContext = {
            sourceType: 'bossSkill',
            sourceId: this.configSkillId | 0,
            casterNode: this.node,
        };
    }

    /** 读取当前反应时长 */
    private readCurrentReactionDuration(reactionSeconds?: number) {
        return super.readReactionDuration(Shockwave.SKILL_NAME, reactionSeconds);
    }

    /** 校验基础配置 */
    private validateConfig() {
        this.validateBaseConfig(Shockwave.SKILL_NAME);
        if (this.configRadius <= 0) {
            throw new Error(`[${Shockwave.SKILL_NAME}] 震荡波半径必须大于0: radius=${this.configRadius}`);
        }
        if (this.configDamage <= 0) {
            throw new Error(`[${Shockwave.SKILL_NAME}] 技能伤害必须大于0: damage=${this.configDamage}`);
        }
    }

    /** 获取当前单位运行时 */
    private requireUnitRuntime() {
        const unitRuntime = app.combatData.unitRegistrySystem.getUnitByNode(this.node);
        if (unitRuntime === null) {
            throw new Error(`[${Shockwave.SKILL_NAME}] 当前 Boss 未注册到单位系统: node=${this.node.name}`);
        }
        return unitRuntime as BattleUnitRuntime;
    }

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(out: Vec3) {
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(this.node, out);
    }
}
