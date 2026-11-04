import { _decorator, Node, Vec3 } from 'cc';
import app from '../../../app';
import type { EnemyAiScheduler } from '../../battle/systems/enemyAiScheduler';
import { BaseEnemySkill } from '../../battle/systems/battleSkillSystem/bossSkill/baseEnemySkill';
import { enemySkillFactory } from './enemySkillFactory';
import { clampEnemySkillLevel, getEnemySkillConfig } from './enemySkillConfig';
import { UnitBrainBase } from './unitBrainBase';
import { UnitStatus } from './unitStatus';

const { ccclass } = _decorator;

/** 敌方共用战斗AI：技能优先，未施法时继续普攻和追击。 */
@ccclass('EnemyBrain')
export class EnemyBrain extends UnitBrainBase {

    /** AI 的仇恨目标 */
    protected _attackTarget: Node = null;
    /** 玩家节点缓存 */
    protected _heroNode: Node = null;
    /** 是否启用玩家兜底目标 */
    private _useHeroFallback: boolean = false;
    /** 攻击行为的计时器 */
    protected _attackTimer: number = 0;
    /** 目标世界坐标复用缓存 */
    private _attackTargetWorldPosition: Vec3 = new Vec3();
    /** 当前怪物世界坐标复用缓存 */
    private _selfWorldPosition: Vec3 = new Vec3();
    /** 当前绑定的普通怪 AI 调度器 */
    private _registeredEnemyAiScheduler: EnemyAiScheduler = null;

    /** 本次出生持有的主动技能 */
    protected _skills: BaseEnemySkill[] = [];
    /** 主动技能是否全部准备就绪 */
    protected _skillsReady = false;
    /** 单位出生版本，隔离对象池复用和异步完成 */
    protected _runtimeVersion = 0;

    /** 精英保留忙碌期间普攻计时及独立调度规则 */
    protected get usesEliteCombatRules() {
        return false;
    }

    /** 初始化共用战斗上下文 */
    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }

    public addListener() {
        /** 通过全局数据获取玩家节点 */
        this._heroNode = app.combatData.heroData.node;
        this._useHeroFallback = this.readUseHeroFallback();
        this._attackTarget = null;
        this._attackTimer = this.unitStats.attackInterval;
        this.unitController.unitMove.setLocalFlowNavigationEnabled(!this.usesEliteCombatRules && this.unitController.unitData.flying !== true);
        this._runtimeVersion += 1;
        this._skillsReady = false;
        this._skills.length = 0;
        this.enabled = false;
        /** 清理同一对象上次出生残留的技能状态 */
        const existingSkills = this.node.getComponents(BaseEnemySkill);
        for (const skill of existingSkills) skill.cancelSkill();
        this.initializeSkills(this._runtimeVersion)
            .catch(error => console.error('[EnemyBrain] 初始化怪物技能失败', error));
        this.registerToCurrentAiScheduler();
    }

    /** 单位回收时统一使异步技能初始化失效并注销调度。 */
    public onRecycle() {
        this._runtimeVersion += 1;
        this._skillsReady = false;
        this._skills.length = 0;
        this.unitController.unitMove.setLocalFlowNavigationEnabled(false);
        this.unregisterFromCurrentAiScheduler();
    }

    /** 普通怪、精英和首领共用主动技能装配，不持有技能的单位无需加载。 */
    private async initializeSkills(version: number) {
        /** 配表允许基础单位不配置技能 */
        const ids = this.unitController.unitData.useSkill as number[];
        if (ids === undefined) {
            this._skillsReady = true;
            return;
        }
        if (!Array.isArray(ids)) throw new Error('[EnemyBrain] useSkill必须为技能编号数组');
        /** 本次出生装配的主动技能 */
        const skills: BaseEnemySkill[] = [];
        /** 本次技能准备所属战斗 */
        const registry = app.combatData.unitRegistrySystem;
        /** 跨帧资源准备后只允许写入原出生实例 */
        const isCurrent = () => this.node.isValid && version === this._runtimeVersion
            && registry === app.combatData.unitRegistrySystem && !this.unitStats.isDead;
        for (const id of ids) {
            /** 未配置新节点时沿用既有环形弹幕成长与其他技能一级行为 */
            let level = id === 108 ? Number(this.unitController.unitData.barrageLevel) : 1;
            /** 新节点出生时已经确定的等级，不修改存档结构 */
            const levels = this.unitController.unitData.bossSkillLevels;
            if (levels !== undefined && levels[id] !== undefined) level = clampEnemySkillLevel(id, levels[id]);
            if (getEnemySkillConfig(id, level).index.activationType === 'PASSIVE') continue;
            /** 同一工厂统一解析编号、等级与脚本 */
            const definition = enemySkillFactory.getEnemySkillDefinition(id, 'EnemyBrain', level);
            /** 准备完成且仍属于本次出生的技能实例 */
            const component = await enemySkillFactory.buildEnemySkillRuntimeComponent(this.node, definition, isCurrent);
            if (!isCurrent()) return;
            skills.push(component);
        }
        this._skills = skills;
        this._skillsReady = true;
    }

    /** 精英覆盖此处推进忙碌期间仍累计的计时。 */
    protected updateDecisionTimers(deltaTime: number) {
    }

    /** 所有敌方单位共用一次技能、普攻和追击决策。 */
    public processFrameTask(deltaTime: number) {
        // 胜利退散期间即使被命中重新激活仇恨，也不再启动追击与攻击。
        if (app.combatData.isEnemyRetreating && this.unitController.campId === 2) return;
        if (!this.node.activeInHierarchy || this.unitStats.isDead || !app.commonModel.gameStatus
            || this.unitController.getCurrentStatus() === UnitStatus.DIE) return;
        this.updateDecisionTimers(deltaTime);
        /** 普通怪、精英和首领受硬控时统一停止施法与攻击 */
        const hardControlled = app.combatData.battleEffectSystem.isUnitHardControlled(this.node);
        if (hardControlled) {
            this.unitController.forceStunIdleState();
            return;
        }
        for (const skill of this._skills) {
            if (skill.isCasting && skill.shouldBlockOtherSkillsDuringCasting) return;
        }
        if (!this.usesEliteCombatRules) this.unitController.unitMove.processStationarySeparation(deltaTime);
        if (this.unitController.isBusy()) return;
        this.refreshAttackTarget();
        if (!this.usesEliteCombatRules) {
            this.unitController.unitMove.setPlayerFlowTargetActive(this._attackTarget === this._heroNode);
        }
        if (this._skillsReady && this.tryCastReadySkill()) return;
        if (!this.usesEliteCombatRules) this._attackTimer += deltaTime;
        if (this._attackTarget === null) {
            this.unitController.setStatus(UnitStatus.IDLE);
            return;
        }
        /** 普攻与追击统一使用实际受击锚点，保持平方距离比较 */
        const targetWorldPosition = this._getAttackTargetWorldPosition();
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(this.node, this._selfWorldPosition);
        /** 当前攻击目标距离平方 */
        const distanceSq = Vec3.squaredDistance(targetWorldPosition, this._selfWorldPosition);
        if (distanceSq <= this.unitStats.attackRange * this.unitStats.attackRange) {
            if (this._attackTimer >= this.unitStats.attackInterval) {
                this.unitController.setStatus(UnitStatus.ATTACK);
                this._attackTimer = 0;
            } else this.unitController.setStatus(UnitStatus.IDLE);
            return;
        }
        this.unitController.setStatus(this.shouldChaseCurrentTarget(distanceSq) ? UnitStatus.CHASE : UnitStatus.IDLE);
    }

    /** 普通单位沿用面向玩家、按配置顺序优先释放技能的规则。 */
    protected tryCastReadySkill() {
        if (this._skills.length === 0 || app.combatData.heroData.stats.isDead) return false;
        /** 普通技能的玩家目标 */
        const target = app.combatData.heroData.node;
        /** 普通技能沿用节点坐标距离判定 */
        const distanceSq = Vec3.squaredDistance(this.node.worldPosition, target.worldPosition);
        for (const skill of this._skills) {
            if (skill.isCasting || !skill.isSkillReady() || distanceSq > skill.configSearchRange * skill.configSearchRange) continue;
            this.unitController.setStatus(UnitStatus.IDLE);
            this.castSkill(skill, target);
            return true;
        }
        return false;
    }

    /** 统一技能调用与异步收尾，旧出生的结果不得影响复用后的单位。 */
    protected castSkill(skill: BaseEnemySkill, target: Node) {
        /** 本次施法所属出生版本 */
        const version = this._runtimeVersion;
        skill.triggerByTargetNode(target).then(completed => {
            if (version === this._runtimeVersion && !this.unitStats.isDead) this.onSkillFinished(completed, skill);
        }).catch(error => {
            if (version === this._runtimeVersion && !this.unitStats.isDead) this.onSkillFinished(false);
            console.error('[EnemyBrain] 释放怪物技能失败: skillId=' + skill.configSkillId, error);
        });
    }

    /** 普通技能依赖自身冷却；精英在此增加既有施法间隔。 */
    protected onSkillFinished(completed: boolean, skill?: BaseEnemySkill) {
    }

    /** 获取当前锁定目标 */
    public get attackTarget(): Node {
        return this._attackTarget;
    }

    /**
     * 获取AI当前锁定的目标坐标
     */
    public get attackTargetPosition(): Vec3 {
        return this._getAttackTargetWorldPosition();
    }

    /** 获取当前攻击目标的受击点世界坐标 */
    protected _getAttackTargetWorldPosition() {
        const targetRuntime = this._readCurrentAttackTargetRuntime();
        if (targetRuntime === null) {
            this._attackTarget = null;
            return this.node.getWorldPosition(this._attackTargetWorldPosition);
        }

        return this.readTargetWorldPosition(this._attackTarget, targetRuntime);
    }

    /** 读取任意目标受击坐标，供精英判断技能范围复用。 */
    protected readTargetWorldPosition(target: Node, runtime = app.combatData.unitRegistrySystem.getUnitByNode(target)) {
        if (runtime === null) return target.getWorldPosition(this._attackTargetWorldPosition);
        if (target === this._heroNode) return runtime.hitAreaNode.getWorldPosition(this._attackTargetWorldPosition);
        if (runtime.body !== null) return runtime.body.getWorldPosition(this._attackTargetWorldPosition);
        return app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(target, this._attackTargetWorldPosition);
    }

    /** 刷新当前攻击目标 */
    private refreshAttackTarget() {
        const nearestTarget = app.combatData.unitRegistrySystem.findNearestEnemyNode(
            this.node,
            this.unitStats.chaseRange,
        );
        if (nearestTarget !== null) {
            this._attackTarget = nearestTarget;
            return;
        }

        if (this.canUseHeroFallback()) {
            this._attackTarget = this._heroNode;
            return;
        }

        this._attackTarget = null;
    }

    /** 判断当前目标是否应继续追击 */
    private shouldChaseCurrentTarget(distanceSq: number) {
        if (this._attackTarget === this._heroNode) {
            return this.canUseHeroFallback();
        }
        return distanceSq <= this.unitStats.chaseRange * this.unitStats.chaseRange;
    }

    /** 判断是否可使用玩家兜底目标 */
    private canUseHeroFallback() {
        if (!this._useHeroFallback) {
            return false;
        }
        if (!this._heroNode) {
            return false;
        }

        const heroRuntime = app.combatData.unitRegistrySystem.getUnitByNode(this._heroNode);
        if (heroRuntime === null) {
            return false;
        }
        if (heroRuntime.campId === this.unitController.campId) {
            return false;
        }
        return this._heroNode.active;
    }

    /** 读取是否启用玩家兜底目标 */
    private readUseHeroFallback() {
        return this.unitController.unitData.useHeroFallback === true;
    }

    /** 绑定当前战斗的普通怪 AI 调度器 */
    protected registerToCurrentAiScheduler() {
        /** 当前战斗的普通怪 AI 调度器 */
        const currentEnemyAiScheduler = app.combatData.enemyAiScheduler;
        if (this._registeredEnemyAiScheduler === currentEnemyAiScheduler) {
            return;
        }
        if (this._registeredEnemyAiScheduler !== null && this._registeredEnemyAiScheduler.isValid) {
            this._registeredEnemyAiScheduler.unregisterEnemyBrain(this);
        }
        currentEnemyAiScheduler.registerEnemyBrain(this);
        this._registeredEnemyAiScheduler = currentEnemyAiScheduler;
    }

    /** 普通怪回收时释放普通AI分帧任务。 */
    protected unregisterFromCurrentAiScheduler() {
        if (this._registeredEnemyAiScheduler !== null) {
            this._registeredEnemyAiScheduler.unregisterEnemyBrain(this);
            this._registeredEnemyAiScheduler = null;
        }
    }

    /** 读取当前攻击目标运行时缓存，兼容目标在攻击命中前已被注销的竞态 */
    private _readCurrentAttackTargetRuntime() {
        if (this._attackTarget === null) {
            return null;
        }
        return app.combatData.unitRegistrySystem.getUnitByNode(this._attackTarget);
    }

} 
