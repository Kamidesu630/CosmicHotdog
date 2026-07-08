import { _decorator, instantiate, Node, Prefab, Vec3 } from 'cc';
import app from '../../../app';
import { BaseEnemySkill } from '../../battle/systems/battleSkillSystem/bossSkill/baseEnemySkill';
import { UnitBrainBase } from './unitBrainBase';
import { UnitStatus } from './unitStatus';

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

/** 技能组件构造器 */
type EnemySkillComponentCtor = new () => BaseEnemySkill;

/** 敌方技能配置表名 */
const ENEMY_SKILL_TABLE_NAME = 'enemySkillData';

/**
 * EliteBrain - 精英单位决策脚本
 *
 * 用途
 * - 负责精英单位的索敌、追击、普攻与技能释放；
 * - 技能按自身冷却驱动，到时后朝当前目标释放一次；
 * - 技能释放完成后，再继续回到常规追击与普攻流程。
 */
@ccclass('EliteBrain')
export class EliteBrain extends UnitBrainBase {
    /** AI 当前目标 */
    private _attackTarget: Node = null;

    /** 玩家节点缓存 */
    private _heroNode: Node = null;

    /** 是否启用玩家兜底目标 */
    private _useHeroFallback: boolean = false;

    /** 攻击行为计时器 */
    private _attackTimer: number = 0;

    /** 目标世界坐标缓存 */
    private _attackTargetWorldPosition: Vec3 = new Vec3();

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
        this.cancelExistingEnemySkillComponent();
        this._eliteSkillRuntimeList.length = 0;
        void this.initializeEliteSkillRuntime(this._runtimeVersion);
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

        this._attackTimer += dt;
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
        if (this._eliteSkillRuntimeList.length > 0) {
            for (let i = 0; i < this._eliteSkillRuntimeList.length; i++) {
                this._eliteSkillRuntimeList[i].component.cancelSkill();
            }
            this._eliteSkillRuntimeList.length = 0;
        }
        this._isCastingEliteSkill = false;
        super.onDestroy();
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
            const castTarget = this.resolveEliteSkillTarget();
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

    /** 解析精英技能释放目标 */
    private resolveEliteSkillTarget() {
        if (this._attackTarget !== null) {
            return this._attackTarget;
        }
        return this._heroNode;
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

    /** 读取目标世界坐标 */
    private readTargetWorldPosition(targetNode: Node) {
        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (targetRuntime === null) {
            return targetNode.getWorldPosition(this._attackTargetWorldPosition);
        }
        if (targetRuntime.damagePos !== null) {
            return targetRuntime.damagePos.getWorldPosition(this._attackTargetWorldPosition);
        }
        return app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(targetRuntime.node, this._attackTargetWorldPosition);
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
        const component = this.buildEnemySkillComponent(skillPrefab, skillId, skillReaction, skillPath);
        return {
            skillId: skillId,
            name: skillName,
            skillBundle: skillBundle,
            skillPath: skillPath,
            reaction: skillReaction,
            component: component,
        } as EliteSkillRuntime;
    }

    /** 根据技能 prefab 初始化精英身上的技能组件 */
    private buildEnemySkillComponent(
        skillPrefab: Prefab,
        skillId: number,
        skillReaction: number,
        skillPath: string,
    ) {
        const previewNode = instantiate(skillPrefab);
        const previewComponent = previewNode.getComponent(BaseEnemySkill);
        if (previewComponent === null) {
            previewNode.destroy();
            throw new Error(`[EliteBrain] 敌方技能 prefab 缺少脚本组件: skillId=${skillId}, skillPath=${skillPath}`);
        }
        const componentCtor = previewComponent.constructor as EnemySkillComponentCtor;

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

    /** 取消当前节点上残留的敌方技能组件状态 */
    private cancelExistingEnemySkillComponent() {
        const enemySkillComponentList = this.node.getComponents(BaseEnemySkill);
        for (let i = 0; i < enemySkillComponentList.length; i++) {
            enemySkillComponentList[i].cancelSkill();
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

    /** 解析非负数 */
    private parseNonNegativeNumber(rawValue: unknown, tableName: string, rowKey: string, fieldName: string) {
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[EliteBrain] 配置字段不是数字: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        if (numberValue < 0) {
            throw new Error(`[EliteBrain] 配置字段不能小于0: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        return numberValue;
    }

    /** 读取必填字符串字段 */
    private readRequiredStringField(rawValue: unknown, tableName: string, rowKey: string, fieldName: string) {
        const stringValue = String(rawValue).trim();
        if (stringValue.length <= 0) {
            throw new Error(`[EliteBrain] 配置字段不能为空: table=${tableName}, row=${rowKey}, field=${fieldName}`);
        }
        return stringValue;
    }
}
