import { _decorator, Vec3 } from 'cc';
import app from '../../../app';
import { BaseEnemySkill } from '../../battle/systems/battleSkillSystem/bossSkill/baseEnemySkill';
import { EnemyBrain } from './enemyBrain';
import { BattleFrameTaskCategory } from '../../battle/systems/battleFrameScheduler';
import type { BattleFrameScheduler } from '../../battle/systems/battleFrameScheduler';

/** 引擎组件注册装饰器 */
const { ccclass } = _decorator;

/** 精英只保留随机选技、额外间隔与分帧调度策略，基础战斗复用普通脑。 */
@ccclass('EliteBrain')
export class EliteBrain extends EnemyBrain {
    /** 技能完成后距离下次允许施法的秒数 */
    protected _skillCastIntervalRemaining = 0;
    /** 等待上一次技能流程结束，含不阻断普通行为的技能 */
    private _isSkillCastPending = false;
    /** 当前绑定的精英AI分帧调度器 */
    private _registeredBattleFrameScheduler: BattleFrameScheduler = null;

    protected get usesEliteCombatRules() {
        return true;
    }

    /** 首领覆盖分类，继续复用精英调度和选技策略。 */
    protected get frameTaskCategory() {
        return BattleFrameTaskCategory.ELITE_AI;
    }

    public addListener() {
        this._skillCastIntervalRemaining = 0;
        this._isSkillCastPending = false;
        super.addListener();
    }

    /** 精英的普攻和施法间隔计时在忙碌、硬控期间仍继续推进。 */
    protected updateDecisionTimers(deltaTime: number) {
        this._attackTimer += deltaTime;
        this._skillCastIntervalRemaining = Math.max(0, this._skillCastIntervalRemaining - deltaTime);
    }

    /** 对当前攻击目标，从满足范围和冷却的技能中等概率选择一个。 */
    protected tryCastReadySkill() {
        if (this._skills.length === 0 || this._isSkillCastPending || this._skillCastIntervalRemaining > 0
            || this._attackTarget === null) return false;
        /** 当前目标受击锚点到施法者的距离平方，只计算一次 */
        const distanceSq = Vec3.squaredDistance(this.node.worldPosition, this.readTargetWorldPosition(this._attackTarget));
        /** 首领可先判定特殊技能，其余单位继续等概率抽样 */
        const selected = this.selectReadySkill(distanceSq);
        if (selected === null) return false;
        this.unitController.unitMove.faceTarget(this.readTargetWorldPosition(this._attackTarget));
        this._isSkillCastPending = true;
        this.castSkill(selected, this._attackTarget);
        return true;
    }

    /** 从就绪技能中等概率选取，允许首领排除单独判定的技能 */
    protected selectReadySkill(distanceSq: number, excludedSkill: BaseEnemySkill = null) {
        /** 蓄水池抽样选出的技能，不分配候选数组 */
        let selected: BaseEnemySkill = null;
        /** 满足释放条件的技能数 */
        let readyCount = 0;
        for (const skill of this._skills) {
            if (skill === excludedSkill || skill.isCasting || !skill.isSkillReady()
                || (skill.configSearchRange > 0 && distanceSq > skill.configSearchRange * skill.configSearchRange)) continue;
            readyCount += 1;
            if (Math.random() < 1 / readyCount) selected = skill;
        }
        return selected;
    }

    /** 狙击鬼卷轴连续瞄准，其余精英完成后保留三至六秒随机间隔。 */
    protected onSkillFinished(completed: boolean) {
        this._isSkillCastPending = false;
        this._skillCastIntervalRemaining = completed && this.unitController.unitData.key !== 'enemy_elite_215'
            ? 3 + Math.random() * 3 : 0;
    }

    /** 精英与首领只注册战斗分帧任务，不重复注册普通AI任务。 */
    protected registerToCurrentAiScheduler() {
        /** 本次战斗的调度器 */
        const scheduler = app.combatData.battleFrameScheduler;
        if (this._registeredBattleFrameScheduler === scheduler) return;
        this.unregisterFromCurrentAiScheduler();
        scheduler.registerTask(this.frameTaskCategory, this);
        this._registeredBattleFrameScheduler = scheduler;
    }

    protected unregisterFromCurrentAiScheduler() {
        if (this._registeredBattleFrameScheduler !== null) {
            this._registeredBattleFrameScheduler.unregisterTask(this.frameTaskCategory, this);
            this._registeredBattleFrameScheduler = null;
        }
    }
}
