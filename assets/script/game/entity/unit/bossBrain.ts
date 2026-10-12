import { _decorator, Node, Tween, tween, UIOpacity, Vec3 } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseEnemySkill } from '../../battle/systems/battleSkillSystem/bossSkill/baseEnemySkill';
import { EnemySkillBrainBase } from './enemySkillBrainBase';
import { UnitStatus } from './unitStatus';
import { BattleFrameTaskCategory } from '../../battle/systems/battleFrameScheduler';
import type { BattleFrameScheduler } from '../../battle/systems/battleFrameScheduler';

const { ccclass } = _decorator;

/** 敌方技能配置表名 */

/** Boss 时间线单步配置 */
interface BossTimelineStepConfig {
    /** 时间线触发秒数 */
    timeLine: number;
    /** 反应时长覆盖值 */
    reaction?: number;
    /** Boss 技能编号 */
    bossSkill: number;
}

/** Boss 运行时时间线步骤 */
interface BossTimelineStepRuntime {
    /** 步骤编号 */
    stepId: number;
    /** 时间线触发秒数 */
    timeLine: number;
    /** 反应时长覆盖值 */
    reaction: number | null;
    /** Boss 技能编号 */
    bossSkillId: number;
}

/** Boss 技能运行时 */
interface BossSkillRuntime {
    /** 技能编号 */
    skillId: number;
    /** 技能逻辑类型 */
    skillType: string;
    /** 技能名称 */
    name: string;
    /** 默认反应时长 */
    reaction: number;
    /** Boss 技能组件 */
    component: BaseEnemySkill;
}

/** 玩家死亡伤害来源 */
interface HeroDeadEventData {
    /** 致死伤害施法者节点 */
    casterNode: Node | null;
    /** 致死技能来源编号，普通攻击为0 */
    sourceId: number;
}

/** Boss 时间线死亡回退秒数 */
const BOSS_TIMELINE_HERO_DEATH_ROLLBACK_SECONDS = 30;

/** 死亡冲撞技能逻辑类型 */
const DEATH_CHARGE_SKILL_TYPE = 'deathCharge';

/** Boss 回场淡出淡入时长 */
const BOSS_MAP_CENTER_TELEPORT_FADE_DURATION = 0.33;

/**
 * BossBrain - Boss 单位决策脚本
 *
 * 用途：
 * - 在常规追击与平A基础上，额外推进 Boss 自身时间线；
 * - 时间线按仇恨激活后经过时间触发，主动 Boss 出生即激活，不使用全局战斗时间；
 * - 技能不会打断平A，到点后先入队，待平A结束后再顺序释放。
 */
@ccclass('BossBrain')
export class BossBrain extends EnemySkillBrainBase {
    /** 是否已激活仇恨，激活后持续执行正常 Boss 决策 */
    private _hasHatred: boolean = true;

    /** 仇恨激活后的时间线累计时长 */
    private _timelineElapsedTime: number = 0;

    /** 普通攻击计时器 */
    private _attackTimer: number = 0;

    /** 是否已完成 Boss 配置初始化 */
    private _isBossReady: boolean = false;

    /** 时间线步骤列表 */
    private _timelineStepList: BossTimelineStepRuntime[] = [];

    /** 下一个待激活步骤下标 */
    private _nextTimelineStepIndex: number = 0;

    /** 待释放技能步骤队列 */
    private _pendingSkillStepQueue: BossTimelineStepRuntime[] = [];

    /** Boss 技能运行时映射 */
    private _bossSkillRuntimeMap: Map<number, BossSkillRuntime> = new Map();

    /** 最近一次实际启动的时间线技能锚点 */
    private _lastTriggeredTimelineSkillAnchorSeconds: number = 0;

    /** 按技能编号缓存最近实际启动的时间线锚点 */
    private _timelineSkillAnchorSecondsBySkillId: Map<number, number> = new Map<number, number>();

    /** 当前运行时版本号 */
    private _runtimeVersion: number = 0;
    /** 当前绑定的 Boss AI 分帧调度器 */
    private _registeredBattleFrameScheduler: BattleFrameScheduler = null;

    /** 地图中心世界坐标缓存 */
    private _mapCenterWorldPosition: Vec3 = new Vec3();

    /** Boss 回场传送透明度组件 */
    private _arenaCenterTeleportOpacity: UIOpacity = null;

    /** 是否正在淡出淡入传送至场地中心 */
    private _isTeleportingToArenaCenter: boolean = false;

    /** 传送至场地中心后待起手的时间线技能批次 */
    private _pendingCenterCastTimelineStepList: BossTimelineStepRuntime[] = [];

    public initUI(data?: unknown) {
        super.initUI(data);
        this.addListener();
    }

    /** 初始化 Boss 决策上下文 */
    public addListener() {
        this.ensureArenaCenterTeleportOpacity();
        this.resetArenaCenterTeleportState();
        this._heroNode = app.combatData.heroData.node;
        this._useHeroFallback = this.readUseHeroFallback();
        this._attackTarget = null;
        this._hasHatred = this.unitController.unitData.hatred !== false;
        this._timelineElapsedTime = 0;
        this._attackTimer = this.unitStats.attackInterval;
        this._isBossReady = false;
        this._nextTimelineStepIndex = 0;
        this._pendingSkillStepQueue.length = 0;
        this._bossSkillRuntimeMap.clear();
        this._lastTriggeredTimelineSkillAnchorSeconds = 0;
        this._timelineSkillAnchorSecondsBySkillId.clear();
        this._runtimeVersion += 1;
        this.cancelExistingEnemySkillComponents();
        this.initializeBossRuntime(this._runtimeVersion);
        if (this._hasHatred) {
            this.registerToCurrentBattleFrameScheduler();
        }
        this.registerHeroDeadListener();
    }

    /** 存档读取当前仇恨状态 */
    public get hasHatred() {
        return this._hasHatred;
    }

    /** 玩家首次攻击激活仇恨，并从此刻开始推进 Boss 时间线 */
    public activateHatredByPlayerAttack(casterNode: Node | undefined) {
        if (this._hasHatred || casterNode !== this._heroNode) {
            return;
        }
        this._hasHatred = true;
        this.registerToCurrentBattleFrameScheduler();
        app.combatData.commonBattleHUD.startBossBattleByHatred(this.unitStats);
    }

    /** 单位回收到对象池时注销 Boss AI 分帧任务 */
    public onRecycle() {
        this.resetArenaCenterTeleportState();
        this._runtimeVersion += 1;
        if (this._registeredBattleFrameScheduler !== null) {
            this._registeredBattleFrameScheduler.unregisterTask(BattleFrameTaskCategory.BOSS_AI, this);
            this._registeredBattleFrameScheduler = null;
        }
        app.notification.off(AppEventType.HERO_DEAD_EVENT, this.onHeroDead, this);
    }

    /** 执行一次 Boss AI 决策 */
    public processFrameTask(deltaTime: number) {
        if (!this.node.activeInHierarchy) {
            return;
        }
        if (this.unitController.getCurrentStatus() === UnitStatus.DIE) {
            this.resetArenaCenterTeleportState();
            return;
        }
        if (!app.commonModel.gameStatus) {
            return;
        }
        if (app.combatData.isBattleTransitionPlaying) {
            return;
        }
        this._timelineElapsedTime += deltaTime;
        this._attackTimer += deltaTime;
        if (!this._isBossReady) {
            return;
        }
        this.activateReadyTimelineStep();

        if (this._isTeleportingToArenaCenter) {
            return;
        }

        /** 硬控仅中断普通行为，已进入时间线的技能仍可继续处理 */
        const isHardControlled = app.combatData.battleEffectSystem.isUnitHardControlled(this.node);
        if (isHardControlled) {
            this.unitController.forceStunIdleState();
        }

        if (this.hasBlockingCastingBossSkill()) {
            return;
        }

        if (this._pendingSkillStepQueue.length > 0) {
            if (this.unitController.isBusy()) {
                return;
            }
            this.castNextPendingBossSkill();
            return;
        }

        if (isHardControlled) {
            return;
        }

        if (this.unitController.isBusy()) {
            return;
        }

        this.refreshAttackTarget();
        if (this._attackTarget === null) {
            this.unitController.setStatus(UnitStatus.IDLE);
            return;
        }

        const targetWorldPosition = this.getAttackTargetWorldPosition();
        const distanceToTarget = Vec3.distance(this.node.worldPosition, targetWorldPosition);
        if (distanceToTarget <= this.unitStats.attackRange) {
            if (this._attackTimer >= this.unitStats.attackInterval) {
                this.unitController.setStatus(UnitStatus.ATTACK);
                this._attackTimer = 0;
                return;
            }
            this.unitController.setStatus(UnitStatus.IDLE);
            return;
        }

        if (this.shouldChaseCurrentTarget(distanceToTarget)) {
            this.unitController.setStatus(UnitStatus.CHASE);
            return;
        }

        this.unitController.setStatus(UnitStatus.IDLE);
    }

    /** 判断是否存在会阻断常规行为的 Boss 技能 */
    private hasBlockingCastingBossSkill() {
        for (const skillRuntime of this._bossSkillRuntimeMap.values()) {
            const skillComponent = skillRuntime.component;
            if (skillComponent.isCasting && skillComponent.shouldBlockOtherSkillsDuringCasting) {
                return true;
            }
        }
        return false;
    }

    /** 注册玩家死亡监听 */
    private registerHeroDeadListener() {
        app.notification.off(AppEventType.HERO_DEAD_EVENT, this.onHeroDead, this);
        app.notification.on(AppEventType.HERO_DEAD_EVENT, this.onHeroDead, this);
    }

    /** 玩家被当前 Boss 击杀时回退时间线 */
    private onHeroDead(data: HeroDeadEventData) {
        if (data.casterNode !== this.node) {
            return;
        }
        let anchorSeconds = this._lastTriggeredTimelineSkillAnchorSeconds;
        if (data.sourceId > 0) {
            const skillAnchorSeconds = this._timelineSkillAnchorSecondsBySkillId.get(data.sourceId);
            if (skillAnchorSeconds !== undefined) {
                anchorSeconds = skillAnchorSeconds;
            }
        }
        this.rollbackTimelineByHeroDeath(anchorSeconds);
    }

    /** 按造成击杀的技能锚点回退时间线 */
    private rollbackTimelineByHeroDeath(anchorSeconds: number) {
        const rollbackTargetSeconds = Math.max(0, anchorSeconds - BOSS_TIMELINE_HERO_DEATH_ROLLBACK_SECONDS);
        this._timelineElapsedTime = rollbackTargetSeconds;
        this._pendingSkillStepQueue.length = 0;
        this._nextTimelineStepIndex = 0;
        while (this._nextTimelineStepIndex < this._timelineStepList.length) {
            if (this._timelineStepList[this._nextTimelineStepIndex].timeLine > rollbackTargetSeconds) {
                return;
            }
            this._nextTimelineStepIndex += 1;
        }
    }

    /** 绑定当前战斗的 Boss AI 分帧调度器 */
    private registerToCurrentBattleFrameScheduler() {
        /** 当前战斗的分帧调度器 */
        const currentBattleFrameScheduler = app.combatData.battleFrameScheduler;
        if (this._registeredBattleFrameScheduler === currentBattleFrameScheduler) {
            return;
        }
        if (this._registeredBattleFrameScheduler !== null && this._registeredBattleFrameScheduler.isValid) {
            this._registeredBattleFrameScheduler.unregisterTask(BattleFrameTaskCategory.BOSS_AI, this);
        }
        currentBattleFrameScheduler.registerTask(BattleFrameTaskCategory.BOSS_AI, this);
        this._registeredBattleFrameScheduler = currentBattleFrameScheduler;
    }

    /** 初始化 Boss 时间线与技能运行时 */
    private async initializeBossRuntime(runtimeVersion: number) {
        const timelineTableName = this.readTimelineTableName();
        const timelineStepList = this.buildTimelineStepList(timelineTableName);
        const bossSkillIdList = this.buildBossSkillIdList(timelineStepList);
        const bossSkillRuntimeMap: Map<number, BossSkillRuntime> = new Map();
        for (let i = 0; i < bossSkillIdList.length; i++) {
            const skillId = bossSkillIdList[i];
            const skillRuntime = await this.loadBossSkillRuntime(skillId);
            bossSkillRuntimeMap.set(skillId, skillRuntime);
        }
        if (runtimeVersion !== this._runtimeVersion) {
            return;
        }
        this._timelineStepList = timelineStepList;
        this._nextTimelineStepIndex = 0;
        this._bossSkillRuntimeMap = bossSkillRuntimeMap;
        this._isBossReady = true;
    }

    /** 激活所有到时步骤 */
    private activateReadyTimelineStep() {
        while (this._nextTimelineStepIndex < this._timelineStepList.length) {
            const timelineStep = this._timelineStepList[this._nextTimelineStepIndex];
            if (timelineStep.timeLine > this._timelineElapsedTime) {
                return;
            }
            this._pendingSkillStepQueue.push(timelineStep);
            this._nextTimelineStepIndex += 1;
        }
    }

    /** 释放队列中的下一个同秒 Boss 技能批次 */
    private castNextPendingBossSkill() {
        if (this._pendingSkillStepQueue.length <= 0) {
            return;
        }

        const timelineStepList = this.takeNextTimelineSkillBatch();
        this.validateTimelineSkillBatch(timelineStepList);
        if (this.shouldTeleportToArenaCenterBeforeCast(timelineStepList)) {
            this.teleportToArenaCenterBeforeCast(timelineStepList);
            return;
        }

        this.triggerTimelineBossSkillBatch(timelineStepList);
    }

    /** 淡出、传送至场地中心并淡入后起手非冲刺技能 */
    private teleportToArenaCenterBeforeCast(timelineStepList: BossTimelineStepRuntime[]) {
        this.resolveMapCenterWorldPosition();
        this._pendingCenterCastTimelineStepList.length = 0;
        for (let i = 0; i < timelineStepList.length; i++) {
            this._pendingCenterCastTimelineStepList.push(timelineStepList[i]);
        }
        this._isTeleportingToArenaCenter = true;
        this.unitController.setStatus(UnitStatus.IDLE);
        Tween.stopAllByTarget(this._arenaCenterTeleportOpacity);
        this._arenaCenterTeleportOpacity.opacity = 255;
        tween(this._arenaCenterTeleportOpacity)
            .to(BOSS_MAP_CENTER_TELEPORT_FADE_DURATION, { opacity: 0 })
            .call(() => {
                this.teleportBossToArenaCenter();
            })
            .to(BOSS_MAP_CENTER_TELEPORT_FADE_DURATION, { opacity: 255 })
            .call(() => {
                this.startPendingCenterCastSkill();
            })
            .start();
    }

    /** 在场地中心并行起手待释放技能批次 */
    private startPendingCenterCastSkill() {
        if (this.unitController.getCurrentStatus() === UnitStatus.DIE) {
            this.resetArenaCenterTeleportState();
            return;
        }

        if (this._pendingCenterCastTimelineStepList.length <= 0) {
            throw new Error('[BossBrain] 场地中心传送流程缺少待释放技能');
        }

        this._isTeleportingToArenaCenter = false;
        this.triggerTimelineBossSkillBatch(this._pendingCenterCastTimelineStepList);
        this._pendingCenterCastTimelineStepList.length = 0;
    }

    /** 将 Boss 瞬移至场地中心并同步战斗空间索引 */
    private teleportBossToArenaCenter() {
        if (this.unitController.getCurrentStatus() === UnitStatus.DIE) {
            return;
        }

        this.node.setWorldPosition(this._mapCenterWorldPosition);
        app.combatData.unitRegistrySystem.updateUnitWorldPositionByNode(this.node, this._mapCenterWorldPosition);
        app.combatData.sorting2DSystem.markSiblingOrderDirty();
    }

    /** 实际起手一条 Boss 时间线技能 */
    private async triggerTimelineBossSkill(timelineStep: BossTimelineStepRuntime, skillRuntime: BossSkillRuntime) {
        this.refreshAttackTarget();
        const castTarget = this.resolveEnemySkillTarget();
        this.unitController.unitMove.faceTarget(this.getAttackTargetWorldPosition());
        const finalReaction = timelineStep.reaction === null ? skillRuntime.reaction : timelineStep.reaction;
        const castPromise = skillRuntime.component.triggerByTargetNode(castTarget, finalReaction, true);
        if (skillRuntime.component.isCasting) {
            this._lastTriggeredTimelineSkillAnchorSeconds = timelineStep.timeLine;
            this._timelineSkillAnchorSecondsBySkillId.set(timelineStep.bossSkillId, timelineStep.timeLine);
        }
        await castPromise;
    }

    /** 同一帧并行起手一批 Boss 时间线技能 */
    private triggerTimelineBossSkillBatch(timelineStepList: BossTimelineStepRuntime[]) {
        for (let i = 0; i < timelineStepList.length; i++) {
            const timelineStep = timelineStepList[i];
            const skillRuntime = this._bossSkillRuntimeMap.get(timelineStep.bossSkillId);
            if (skillRuntime === undefined) {
                throw new Error(`[BossBrain] Boss 技能运行时缺失: unit=${this.unitController.unitData.name}, skillId=${timelineStep.bossSkillId}`);
            }
            this.triggerTimelineBossSkill(timelineStep, skillRuntime);
        }
    }

    /** 从待释放队列取出同一时间点的技能批次 */
    private takeNextTimelineSkillBatch() {
        const firstTimelineStep = this._pendingSkillStepQueue.shift();
        const timelineStepList: BossTimelineStepRuntime[] = [firstTimelineStep];
        while (this._pendingSkillStepQueue.length > 0) {
            const nextTimelineStep = this._pendingSkillStepQueue[0];
            if (nextTimelineStep.timeLine !== firstTimelineStep.timeLine) {
                return timelineStepList;
            }
            timelineStepList.push(this._pendingSkillStepQueue.shift());
        }
        return timelineStepList;
    }

    /** 校验同秒技能批次可并行执行 */
    private validateTimelineSkillBatch(timelineStepList: BossTimelineStepRuntime[]) {
        let containsDeathCharge = false;
        let containsNonDeathCharge = false;
        const addedSkillIdSet = new Set<number>();
        for (let i = 0; i < timelineStepList.length; i++) {
            const skillId = timelineStepList[i].bossSkillId;
            if (addedSkillIdSet.has(skillId)) {
                throw new Error(`[BossBrain] 同秒技能批次不能重复技能编号: timeLine=${timelineStepList[i].timeLine}, skillId=${skillId}`);
            }
            addedSkillIdSet.add(skillId);
            if (this.isDeathChargeSkill(skillId)) {
                containsDeathCharge = true;
            } else {
                containsNonDeathCharge = true;
            }
        }

        if (containsDeathCharge && containsNonDeathCharge) {
            throw new Error(`[BossBrain] 同秒技能批次不能混用冲刺与非冲刺技能: timeLine=${timelineStepList[0].timeLine}`);
        }
    }

    /** 判断该技能批次是否需要先传送至场地中心 */
    private shouldTeleportToArenaCenterBeforeCast(timelineStepList: BossTimelineStepRuntime[]) {
        return !this.isDeathChargeSkill(timelineStepList[0].bossSkillId);
    }

    /** 判断配置编号是否使用死亡冲撞逻辑 */
    private isDeathChargeSkill(skillId: number) {
        const skillRuntime = this._bossSkillRuntimeMap.get(skillId);
        if (skillRuntime === undefined) {
            throw new Error(`[BossBrain] Boss 技能运行时缺失: unit=${this.unitController.unitData.name}, skillId=${skillId}`);
        }
        return skillRuntime.skillType === DEATH_CHARGE_SKILL_TYPE;
    }

    /** 计算地图中心世界坐标 */
    private resolveMapCenterWorldPosition() {
        this._mapCenterWorldPosition.set(0, 0, this.node.worldPosition.z);
    }

    /** 动态挂载并缓存 Boss 回场传送透明度组件 */
    private ensureArenaCenterTeleportOpacity() {
        const cachedOpacity = this.node.getComponent(UIOpacity);
        if (cachedOpacity !== null) {
            this._arenaCenterTeleportOpacity = cachedOpacity;
            return;
        }
        this._arenaCenterTeleportOpacity = this.node.addComponent(UIOpacity);
    }

    /** 终止回场传送表现并恢复默认透明度 */
    private resetArenaCenterTeleportState() {
        Tween.stopAllByTarget(this._arenaCenterTeleportOpacity);
        this._arenaCenterTeleportOpacity.opacity = 255;
        this._isTeleportingToArenaCenter = false;
        this._pendingCenterCastTimelineStepList.length = 0;
    }

    /** 读取时间线表名 */
    private readTimelineTableName() {
        const tableName = String(this.unitController.unitData.timelineTable).trim();
        if (tableName.length <= 0) {
            throw new Error(`[BossBrain] Boss 缺少 timelineTable 配置: unit=${this.unitController.unitData.name}`);
        }
        return tableName;
    }

    /** 构建时间线步骤列表 */
    private buildTimelineStepList(tableName: string) {
        const timelineTable = app.dataConfig.getTable<Record<string, BossTimelineStepConfig>>(tableName);
        const rowKeyList = Object.keys(timelineTable);
        const timelineStepList: BossTimelineStepRuntime[] = [];
        for (let i = 0; i < rowKeyList.length; i++) {
            const rowKey = rowKeyList[i];
            const row = timelineTable[rowKey];
            if (row === undefined) {
                throw new Error(`[BossBrain] Boss 时间线配置缺失: table=${tableName}, row=${rowKey}`);
            }
            timelineStepList.push({
                stepId: this.parsePositiveInteger(rowKey, tableName, rowKey, 'stepId'),
                timeLine: this.parseNonNegativeNumber(row.timeLine, tableName, rowKey, 'timeLine'),
                reaction: this.parseOptionalNonNegativeNumber(row.reaction, tableName, rowKey, 'reaction'),
                bossSkillId: this.parsePositiveInteger(row.bossSkill, tableName, rowKey, 'bossSkill'),
            });
        }
        timelineStepList.sort((left, right) => {
            if (left.timeLine !== right.timeLine) {
                return left.timeLine - right.timeLine;
            }
            return left.stepId - right.stepId;
        });
        return timelineStepList;
    }

    /** 构建 Boss 技能编号列表 */
    private buildBossSkillIdList(timelineStepList: BossTimelineStepRuntime[]) {
        const bossSkillIdList: number[] = [];
        const addedSkillIdSet = new Set<number>();
        for (let i = 0; i < timelineStepList.length; i++) {
            const skillId = timelineStepList[i].bossSkillId;
            if (addedSkillIdSet.has(skillId)) {
                continue;
            }
            addedSkillIdSet.add(skillId);
            bossSkillIdList.push(skillId);
        }
        return bossSkillIdList;
    }

    /** 加载单个 Boss 技能运行时 */
    private async loadBossSkillRuntime(skillId: number) {
        const definition = this.getEnemySkillDefinition(skillId, 'BossBrain');
        const component = await this.buildEnemySkillRuntimeComponent(definition);
        return {
            skillId: skillId,
            skillType: definition.skillType,
            name: definition.name,
            reaction: definition.reaction,
            component: component,
        } as BossSkillRuntime;
    }

}
