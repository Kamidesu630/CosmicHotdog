import { _decorator, Node, Prefab, Vec3 } from 'cc';
import app from '../../../app';
import { BaseEnemySkill } from '../../battle/systems/battleSkillSystem/bossSkill/baseEnemySkill';
import { EnemySkillBrainBase } from './enemySkillBrainBase';
import { UnitStatus } from './unitStatus';
import { BattleFrameTaskCategory } from '../../battle/systems/battleFrameScheduler';
import type { BattleFrameScheduler } from '../../battle/systems/battleFrameScheduler';

const { ccclass } = _decorator;

/** 敌方技能配置 */
interface EnemySkillConfig {
    /** 技能名称 */
    name: string;
    /** 技能资源分包 */
    skillBundle: string;
    /** 默认反应时长 */
    reaction: number;
    /** 技能资源路径 */
    skillPath: string;
}

/** 精英技能运行时 */
interface EliteSkillRuntime {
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
    /** 技能组件 */
    component: BaseEnemySkill;
}

/** 敌方技能配置表名 */
const ENEMY_SKILL_TABLE_NAME = 'enemySkillData';

/**
 * EliteBrain - 精英单位决策脚本
 *
 * 用途：
 * - 负责精英单位的索敌、追击、普攻与技能释放；
 * - 技能按自身冷却驱动，到时后朝当前目标释放一次；
 * - 技能释放完成后，再继续回到常规追击与普攻流程。
 */
@ccclass('EliteBrain')
export class EliteBrain extends EnemySkillBrainBase {
    /** 攻击行为计时器 */
    private _attackTimer: number = 0;

    /** 精英技能运行时列表 */
    private _eliteSkillRuntimeList: EliteSkillRuntime[] = [];

    /** 当前技能轮询下标 */
    private _nextSkillIndex: number = 0;

    /** 当前是否正在执行精英技能 */
    private _isCastingEliteSkill: boolean = false;

    /** 是否已完成技能初始化 */
    private _isEliteSkillReady: boolean = false;

    /** 当前运行时版本号 */
    private _runtimeVersion: number = 0;
    /** 当前绑定的精英 AI 分帧调度器 */
    private _registeredBattleFrameScheduler: BattleFrameScheduler = null;

    public initUI(data?: unknown) {
        super.initUI(data);
        this.addListener();
    }

    /** 初始化精英决策上下文 */
    public addListener() {
        this._heroNode = app.combatData.heroData.node;
        this._useHeroFallback = this.readUseHeroFallback();
        this._attackTarget = null;
        this._attackTimer = this.unitStats.attackInterval;
        this._nextSkillIndex = 0;
        this._isCastingEliteSkill = false;
        this._isEliteSkillReady = false;
        this._runtimeVersion += 1;
        this.cancelExistingEnemySkillComponents();
        this._eliteSkillRuntimeList.length = 0;
        void this.initializeEliteSkillRuntime(this._runtimeVersion);
        this.registerToCurrentBattleFrameScheduler();
    }

    /** 执行一次精英怪 AI 决策 */
    public processFrameTask(deltaTime: number) {
        if (!this.node.activeInHierarchy) {
            return;
        }
        if (this.unitController.getCurrentStatus() === UnitStatus.DIE) {
            return;
        }
        if (!app.commonModel.gameStatus) {
            return;
        }

        this._attackTimer += deltaTime;
        /** 硬控仅中断普通行为，技能冷却与释放流程保持运行 */
        const isHardControlled = app.combatData.battleEffectSystem.isUnitHardControlled(this.node);
        if (isHardControlled) {
            this.unitController.forceStunIdleState();
        }
        if (this._isCastingEliteSkill) {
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

        if (this._isEliteSkillReady) {
            void this.tryCastReadyEliteSkill();
            if (this._isCastingEliteSkill) {
                return;
            }
        }

        if (isHardControlled) {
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

    protected onDestroy() {
        if (this._registeredBattleFrameScheduler !== null && this._registeredBattleFrameScheduler.isValid) {
            this._registeredBattleFrameScheduler.unregisterTask(BattleFrameTaskCategory.ELITE_AI, this);
        }
        this._registeredBattleFrameScheduler = null;
        if (this._eliteSkillRuntimeList.length > 0) {
            for (let i = 0; i < this._eliteSkillRuntimeList.length; i++) {
                this._eliteSkillRuntimeList[i].component.cancelSkill();
            }
            this._eliteSkillRuntimeList.length = 0;
        }
        this._isCastingEliteSkill = false;
        super.onDestroy();
    }

    /** 绑定当前战斗的精英 AI 分帧调度器 */
    private registerToCurrentBattleFrameScheduler() {
        /** 当前战斗的分帧调度器 */
        const currentBattleFrameScheduler = app.combatData.battleFrameScheduler;
        if (this._registeredBattleFrameScheduler === currentBattleFrameScheduler) {
            return;
        }
        if (this._registeredBattleFrameScheduler !== null && this._registeredBattleFrameScheduler.isValid) {
            this._registeredBattleFrameScheduler.unregisterTask(BattleFrameTaskCategory.ELITE_AI, this);
        }
        currentBattleFrameScheduler.registerTask(BattleFrameTaskCategory.ELITE_AI, this);
        this._registeredBattleFrameScheduler = currentBattleFrameScheduler;
    }

    /** 初始化精英技能运行时 */
    private async initializeEliteSkillRuntime(runtimeVersion: number) {
        const skillIdList = this.readUseSkillIdList();
        const eliteSkillRuntimeList: EliteSkillRuntime[] = [];
        for (let i = 0; i < skillIdList.length; i++) {
            const skillRuntime = await this.loadEliteSkillRuntime(skillIdList[i]);
            eliteSkillRuntimeList.push(skillRuntime);
        }
        if (runtimeVersion !== this._runtimeVersion) {
            return;
        }
        this._eliteSkillRuntimeList = eliteSkillRuntimeList;
        this._nextSkillIndex = 0;
        this._isEliteSkillReady = true;
    }

    /** 尝试释放一个已就绪的精英技能 */
    private async tryCastReadyEliteSkill() {
        if (this._eliteSkillRuntimeList.length <= 0) {
            return;
        }

        const skillCount = this._eliteSkillRuntimeList.length;
        for (let i = 0; i < skillCount; i++) {
            const skillIndex = (this._nextSkillIndex + i) % skillCount;
            const skillRuntime = this._eliteSkillRuntimeList[skillIndex];
            if (!skillRuntime.component.isSkillReady()) {
                continue;
            }
            const castTarget = this.resolveEnemySkillTarget();
            if (castTarget === null) {
                return;
            }
            if (!this.isTargetInEliteSkillSearchRange(skillRuntime.component, castTarget)) {
                continue;
            }
            this._isCastingEliteSkill = true;
            try {
                const hasCastCompleted = await skillRuntime.component.triggerByTargetNode(
                    castTarget,
                    skillRuntime.reaction,
                    false,
                );
                if (!hasCastCompleted) {
                    continue;
                }
                this._nextSkillIndex = (skillIndex + 1) % skillCount;
                return;
            } finally {
                this._isCastingEliteSkill = false;
            }
        }
    }

    /** 判断目标是否进入当前技能索敌范围 */
    private isTargetInEliteSkillSearchRange(skillComponent: BaseEnemySkill, targetNode: Node) {
        const skillSearchRange = skillComponent.configSearchRange;
        if (skillSearchRange <= 0) {
            return true;
        }
        const targetWorldPosition = this.readTargetWorldPosition(targetNode);
        const distanceToTarget = Vec3.distance(this.node.worldPosition, targetWorldPosition);
        return distanceToTarget <= skillSearchRange;
    }

    /** 读取当前精英技能编号列表 */
    private readUseSkillIdList() {
        const rawSkillList = this.unitController.unitData.useSkill;
        if (rawSkillList === undefined || rawSkillList === null) {
            return [];
        }
        if (!Array.isArray(rawSkillList)) {
            throw new Error(`[EliteBrain] 精英技能配置必须为数组: unit=${this.unitController.unitData.name}`);
        }

        const skillIdList: number[] = [];
        for (let i = 0; i < rawSkillList.length; i++) {
            const skillId = Number(rawSkillList[i]);
            if (!Number.isFinite(skillId)) {
                throw new Error(`[EliteBrain] 精英技能编号不是数字: unit=${this.unitController.unitData.name}, index=${i}, value=${rawSkillList[i]}`);
            }
            const safeSkillId = Math.floor(skillId);
            if (safeSkillId <= 0) {
                throw new Error(`[EliteBrain] 精英技能编号必须大于0: unit=${this.unitController.unitData.name}, index=${i}, value=${rawSkillList[i]}`);
            }
            skillIdList.push(safeSkillId);
        }
        return skillIdList;
    }

    /** 加载单个精英技能运行时 */
    private async loadEliteSkillRuntime(skillId: number) {
        const enemySkillTable = app.dataConfig.getTable<Record<string, EnemySkillConfig>>(ENEMY_SKILL_TABLE_NAME);
        const skillRow = enemySkillTable[String(skillId)];
        if (skillRow === undefined) {
            throw new Error(`[EliteBrain] 敌方技能配置不存在: skillId=${skillId}`);
        }

        const skillBundle = this.readRequiredStringField(skillRow.skillBundle, ENEMY_SKILL_TABLE_NAME, String(skillId), 'skillBundle');
        const skillReaction = this.parseNonNegativeNumber(skillRow.reaction, ENEMY_SKILL_TABLE_NAME, String(skillId), 'reaction');
        const skillPath = this.readRequiredStringField(skillRow.skillPath, ENEMY_SKILL_TABLE_NAME, String(skillId), 'skillPath');
        const skillName = this.readRequiredStringField(skillRow.name, ENEMY_SKILL_TABLE_NAME, String(skillId), 'name');

        await app.loadResMgr.loadBundle(skillBundle);
        const skillPrefab = await app.loadResMgr.loadAsset<Prefab>(skillPath, Prefab, skillBundle);
        const component = this.buildEnemySkillComponent(skillPrefab, skillId, skillReaction, skillPath, 'EliteBrain');
        return {
            skillId: skillId,
            name: skillName,
            skillBundle: skillBundle,
            skillPath: skillPath,
            reaction: skillReaction,
            component: component,
        } as EliteSkillRuntime;
    }
}
