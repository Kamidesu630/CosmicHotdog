import { _decorator, instantiate, Node, Prefab, Vec3 } from 'cc';
import app from '../../../app';
import { BaseEnemySkill } from '../../battle/systems/battleSkillSystem/bossSkill/baseEnemySkill';
import { UnitBrainBase } from './unitBrainBase';
import { UnitStatus } from './unitStatus';

const { ccclass } = _decorator;

/** 敌方技能配置表名 */
const ENEMY_SKILL_TABLE_NAME = 'enemySkillData';

/** Boss 时间线单步配置 */
interface BossTimelineStepConfig {
    /** 时间线触发秒数 */
    timeLine: number;
    /** 反应时长覆盖值 */
    reaction?: number;
    /** Boss 技能编号 */
    bossSkill: number;
}

/** Boss 技能配置 */
interface BossSkillConfig {
    /** 技能名称 */
    name: string;
    /** 技能资源分包 */
    skillBundle: string;
    /** 默认反应时长 */
    reaction: number;
    /** 技能资源路径 */
    skillPath: string;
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
    /** 技能名称 */
    name: string;
    /** 技能资源分包 */
    skillBundle: string;
    /** 技能资源路径 */
    skillPath: string;
    /** 默认反应时长 */
    reaction: number;
    /** Boss 技能组件 */
    component: BaseEnemySkill;
}

/** Boss 技能组件构造器 */
type BossSkillComponentCtor = new () => BaseEnemySkill;

/**
 * BossBrain - Boss 单位决策脚本
 *
 * 用途
 * - 在常规追击与平A基础上，额外推进 Boss 自身时间线；
 * - 时间线按 Boss 出生后经过时间触发，不使用全局战斗时间；
 * - 技能不会打断平A，到点后先入队，待平A结束后再顺序释放。
 */
@ccclass('BossBrain')
export class BossBrain extends UnitBrainBase {
    /** AI 当前目标 */
    private _attackTarget: Node = null;

    /** 玩家节点缓存 */
    private _heroNode: Node = null;

    /** 是否启用玩家兜底目标 */
    private _useHeroFallback: boolean = false;

    /** 目标世界坐标缓存 */
    private _attackTargetWorldPosition: Vec3 = new Vec3();

    /** 出生后的时间线累计时长 */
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

    /** 当前是否正在执行 Boss 技能 */
    private _isCastingBossSkill: boolean = false;

    /** 当前运行时版本号 */
    private _runtimeVersion: number = 0;

    /**
     * 初始化，由框架自动调用
     */
    public initUI(data?: unknown) {
        super.initUI(data);
        this.addListener();
    }

    /** 初始化 Boss 决策上下文 */
    public addListener() {
        this._heroNode = app.combatData.heroData.node;
        this._useHeroFallback = this.readUseHeroFallback();
        this._attackTarget = null;
        this._timelineElapsedTime = 0;
        this._attackTimer = this.unitStats.attackInterval;
        this._isBossReady = false;
        this._nextTimelineStepIndex = 0;
        this._pendingSkillStepQueue.length = 0;
        this._bossSkillRuntimeMap.clear();
        this._isCastingBossSkill = false;
        this._runtimeVersion += 1;
        this.cancelExistingBossSkillComponent();
        void this.initializeBossRuntime(this._runtimeVersion);
    }

    /** 获取当前攻击目标 */
    public get attackTarget(): Node {
        return this._attackTarget;
    }

    /** 获取当前攻击目标坐标 */
    public get attackTargetPosition(): Vec3 {
        return this._getAttackTargetWorldPosition();
    }

    protected update(dt: number) {
        if (this.unitController.getCurrentStatus() === UnitStatus.DIE) {
            return;
        }
        if (!app.commonModel.gameStatus) {
            return;
        }
        this._timelineElapsedTime += dt;
        this._attackTimer += dt;
        if (!this._isBossReady) {
            return;
        }
        this.activateReadyTimelineStep();

        if (this._isCastingBossSkill) {
            return;
        }

        if (this._pendingSkillStepQueue.length > 0) {
            if (this.unitController.isBusy()) {
                return;
            }
            void this.castNextPendingBossSkill();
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

        const targetWorldPosition = this._getAttackTargetWorldPosition();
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

    protected onDestroy() {
        if (this._bossSkillRuntimeMap.size > 0) {
            const bossSkillRuntimeList = Array.from(this._bossSkillRuntimeMap.values());
            for (let i = 0; i < bossSkillRuntimeList.length; i++) {
                bossSkillRuntimeList[i].component.cancelSkill();
            }
            this._bossSkillRuntimeMap.clear();
        }
        this._pendingSkillStepQueue.length = 0;
        this._timelineStepList.length = 0;
        this._isCastingBossSkill = false;
        super.onDestroy();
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

    /** 释放队列中的下一个 Boss 技能 */
    private async castNextPendingBossSkill() {
        if (this._pendingSkillStepQueue.length <= 0) {
            return;
        }

        const timelineStep = this._pendingSkillStepQueue[0];
        const skillRuntime = this._bossSkillRuntimeMap.get(timelineStep.bossSkillId);
        if (skillRuntime === undefined) {
            throw new Error(`[BossBrain] Boss 技能运行时缺失: unit=${this.unitController.unitData.name}, skillId=${timelineStep.bossSkillId}`);
        }

        this.refreshAttackTarget();
        const castTarget = this.resolveBossSkillTarget();
        this._isCastingBossSkill = true;
        try {
            const finalReaction = timelineStep.reaction === null ? skillRuntime.reaction : timelineStep.reaction;
            await skillRuntime.component.triggerByTargetNode(castTarget, finalReaction, true);
        } finally {
            this._isCastingBossSkill = false;
            this._pendingSkillStepQueue.shift();
        }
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

    /** 获取当前攻击目标的受击点世界坐标 */
    private _getAttackTargetWorldPosition() {
        if (this._attackTarget === null) {
            return this.node.getWorldPosition(this._attackTargetWorldPosition);
        }

        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(this._attackTarget);
        if (targetRuntime === null) {
            return this._attackTarget.getWorldPosition(this._attackTargetWorldPosition);
        }
        if (targetRuntime.damagePos !== null) {
            return targetRuntime.damagePos.getWorldPosition(this._attackTargetWorldPosition);
        }
        return app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(targetRuntime.node, this._attackTargetWorldPosition);
    }

    /** 解析 Boss 技能释放目标 */
    private resolveBossSkillTarget() {
        if (this._attackTarget !== null) {
            return this._attackTarget;
        }
        return this._heroNode;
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
        const bossSkillTable = app.dataConfig.getTable<Record<string, BossSkillConfig>>(ENEMY_SKILL_TABLE_NAME);
        const skillRow = bossSkillTable[String(skillId)];
        if (skillRow === undefined) {
            throw new Error(`[BossBrain] Boss 技能配置不存在: skillId=${skillId}`);
        }

        const skillBundle = this.readRequiredStringField(skillRow.skillBundle, ENEMY_SKILL_TABLE_NAME, String(skillId), 'skillBundle');
        const skillReaction = this.parseNonNegativeNumber(skillRow.reaction, ENEMY_SKILL_TABLE_NAME, String(skillId), 'reaction');
        const skillPath = this.readRequiredStringField(skillRow.skillPath, ENEMY_SKILL_TABLE_NAME, String(skillId), 'skillPath');
        const skillName = this.readRequiredStringField(skillRow.name, ENEMY_SKILL_TABLE_NAME, String(skillId), 'name');

        await app.loadResMgr.loadBundle(skillBundle);
        const skillPrefab = await app.loadResMgr.loadAsset<Prefab>(skillPath, Prefab, skillBundle);
        const component = this.buildBossSkillComponent(skillPrefab, skillId, skillReaction, skillPath);
        return {
            skillId: skillId,
            name: skillName,
            skillBundle: skillBundle,
            skillPath: skillPath,
            reaction: skillReaction,
            component: component,
        } as BossSkillRuntime;
    }

    /** 根据技能 prefab 初始化 Boss 身上的技能组件 */
    private buildBossSkillComponent(
        skillPrefab: Prefab,
        skillId: number,
        skillReaction: number,
        skillPath: string,
    ) {
        const previewNode = instantiate(skillPrefab);
        const previewComponent = previewNode.getComponent(BaseEnemySkill);
        if (previewComponent === null) {
            previewNode.destroy();
            throw new Error(`[BossBrain] Boss 技能 prefab 缺少脚本组件: skillId=${skillId}, skillPath=${skillPath}`);
        }
        const componentCtor = previewComponent.constructor as BossSkillComponentCtor;

        const sameTypeComponentList = this.node.getComponents(componentCtor);
        let runtimeComponent: BaseEnemySkill = null;
        for (let i = 0; i < sameTypeComponentList.length; i++) {
            const currentComponent = sameTypeComponentList[i];
            if (currentComponent.configSkillId === skillId) {
                runtimeComponent = currentComponent;
                break;
            }
        }
        if (runtimeComponent === null) {
            runtimeComponent = this.node.addComponent(componentCtor);
        }

        runtimeComponent.copyConfigFrom(previewComponent);
        runtimeComponent.configSkillId = skillId;
        runtimeComponent.configReactionDuration = skillReaction;
        runtimeComponent.initUI();
        previewNode.destroy();
        return runtimeComponent;
    }

    /** 取消当前节点上残留的 Boss 技能组件状态 */
    private cancelExistingBossSkillComponent() {
        const bossSkillComponentList = this.node.getComponents(BaseEnemySkill);
        for (let i = 0; i < bossSkillComponentList.length; i++) {
            bossSkillComponentList[i].cancelSkill();
        }
    }

    /** 判断当前目标是否应继续追击 */
    private shouldChaseCurrentTarget(distanceToTarget: number) {
        if (this._attackTarget === this._heroNode) {
            return this.canUseHeroFallback();
        }
        return distanceToTarget <= this.unitStats.chaseRange;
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

    /** 解析正整数 */
    private parsePositiveInteger(rawValue: unknown, tableName: string, rowKey: string, fieldName: string) {
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[BossBrain] 配置字段不是数字: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        const safeValue = Math.floor(numberValue);
        if (safeValue <= 0) {
            throw new Error(`[BossBrain] 配置字段必须大于0: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        return safeValue;
    }

    /** 解析非负数 */
    private parseNonNegativeNumber(rawValue: unknown, tableName: string, rowKey: string, fieldName: string) {
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[BossBrain] 配置字段不是数字: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        if (numberValue < 0) {
            throw new Error(`[BossBrain] 配置字段不能小于0: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        return numberValue;
    }

    /** 解析可选非负数 */
    private parseOptionalNonNegativeNumber(rawValue: unknown, tableName: string, rowKey: string, fieldName: string) {
        if (rawValue === undefined) {
            return null;
        }
        if (rawValue === null) {
            return null;
        }
        const stringValue = String(rawValue).trim();
        if (stringValue.length <= 0) {
            return null;
        }
        return this.parseNonNegativeNumber(rawValue, tableName, rowKey, fieldName);
    }

    /** 读取必填字符串字段 */
    private readRequiredStringField(rawValue: unknown, tableName: string, rowKey: string, fieldName: string) {
        const stringValue = String(rawValue).trim();
        if (stringValue.length <= 0) {
            throw new Error(`[BossBrain] 配置字段不能为空: table=${tableName}, row=${rowKey}, field=${fieldName}`);
        }
        return stringValue;
    }
}
