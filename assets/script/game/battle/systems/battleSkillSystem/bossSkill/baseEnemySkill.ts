import { _decorator, Node, Vec3 } from 'cc';
import app from '../../../../../app';
import { BattleMode } from '../../../../../model/combatData';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import type { BattleDangerZones } from '../../battleDangerZones';
import { BaseWindow } from '../../../../../framework/base/baseWindow';
import { UnitController } from '../../../../entity/unit/unitController';
import { getEnemySkillConfig } from '../../../../entity/unit/enemySkillConfig';
import { emitEnemyBarrage } from './enemyBarrageEmitter';

const { ccclass, property } = _decorator;

/** 敌方技能通用基类 */
@ccclass('BaseEnemySkill')
export abstract class BaseEnemySkill extends BaseWindow {
    /** 重叠施法时使用的默认方向 */
    private static readonly DEFAULT_OVERLAP_CAST_DIRECTION: Vec3 = new Vec3(1, 0, 0);

    /** 技能编号 */
    public configSkillId: number = 0;
    /** 当前配置等级 */
    public configLevel = 1;
    /** 附加弹幕编号，零表示不触发 */
    public configExtraBarrageId = 0;
    /** 附加弹幕固定等级 */
    public configExtraBarrageLevel = 1;
    /** 附加弹幕的局部数量倍率 */
    public configExtraBarrageCountScale = 1;
    /** 弹幕异步版本，取消后使未生成弹丸与后续分裂失效 */
    protected barrageVersion = 0;

    /** 默认反应时长 */
    public configReactionDuration: number = 0;

    /** 技能基础伤害 */

    public configDamage: number = 1000;

    /** 技能冷却时长 */

    public configCooldownSeconds: number = 0;

    /** 技能索敌范围 */

    public configSearchRange: number = 0;

    /** 剩余冷却时间 */
    private _cooldownRemaining: number = 0;

    /** 所属单位控制器 */
    private _unitController: UnitController = null;

    /** 前五关首领与精英技能的逐关伤害保留比例，统一技能系数另乘零点二。 */
    private readonly _earlyStageSkillDamageMultipliers = [0.75, 0.35, 0.55, 0.65, 0.85];

    /** 当前技能流程是否实际锁定了施法者状态 */
    private _isSkillStateLocked: boolean = false;

    /** 触发后锁定剩余时间 */
    private _triggeredLockRemaining: number = 0;

    /** 是否等待触发后锁定结束再完成技能 */
    private _isPendingTriggeredFinish: boolean = false;

    /** 延迟收尾阶段的完成结果 */
    private _pendingTriggeredFinishResult: boolean = false;

    public initUI(data?: unknown) {
        super.initUI(data);
        this.addListener();
    }

    /** 初始化本次技能运行状态 */
    protected addListener() {
        this.invalidateBarrage();
        this.resolveUnitController();
        this.resetCooldownState();
        this.resetTriggeredFinishState();
        this._isSkillStateLocked = false;
    }

    /** 供独立技能读取所属单位，不重复查找组件 */
    protected get caster() {
        return this._unitController;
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

    /** 是否启用自定义触发后动画名称 */
    @property({
        displayName: '启用触发后动画名',
        tooltip: '开启后使用下方自定义技能触发后动画名称',
    })
    public enableTriggeredAnimationName: boolean = true;

    /** 自定义技能触发后动画名称 */
    @property({
        displayName: '触发后动画名称',
        tooltip: '仅在启用触发后动画名后生效',
        visible(this: BaseEnemySkill) {
            return this.enableTriggeredAnimationName;
        },
    })
    public triggeredAnimationName: string = 'attack';

    /** 自定义触发后动画持续时间 */

    public triggeredAnimationDuration: number = 0.5;

    /** 按目标节点触发技能 */
    public abstract triggerByTargetNode(targetNode: Node, reactionSeconds?: number, ignoreCooldown?: boolean): Promise<boolean>;

    /** 当前技能是否仍在自身运行流程中 */
    public get isCasting() {
        return false;
    }

    /** 技能流程期间是否锁定施法者的追击与攻击行为 */
    public get shouldLockCasterBehaviorDuringCasting() {
        return true;
    }

    /** 技能流程期间是否阻断其他技能启动 */
    public get shouldBlockOtherSkillsDuringCasting() {
        return true;
    }

    /** 取消当前技能 */
    public abstract cancelSkill(): void;

    /** 施法单位死亡时的技能处理 */
    public onCasterDeath() {
        this.invalidateBarrage();
        this.cancelSkill();
    }

    /** 取消异步附加动作，普通施法结束不影响已发射母弹。 */
    protected invalidateBarrage() {
        this.barrageVersion += 1;
    }

    /** 固定等级附加弹幕不锁定状态、不消费独立冷却或全局间隔。 */
    protected emitExtraBarrage(center = this.node.worldPosition) {
        if (this.configExtraBarrageId === 0) return;
        /** 被触发技能使用独立指定的固定等级 */
        const row = getEnemySkillConfig(this.configExtraBarrageId, this.configExtraBarrageLevel).row;
        this.emitBarrage(row, center, this.configExtraBarrageCountScale)
            .catch(error => console.error('[BaseEnemySkill] 附加弹幕生成失败', error));
    }

    /** 统一捕获出生、战斗与取消版本，防止对象池复用后的异步动作。 */
    protected emitBarrage(row: ReturnType<typeof getEnemySkillConfig>['row'], center: Vec3, countScale = 1, angleOffset = 0) {
        /** 发射请求所属版本 */
        const version = this.barrageVersion;
        /** 发射请求所属战斗 */
        const registry = app.combatData.unitRegistrySystem;
        /** 发射请求所属出生数据 */
        const spawnData = this.caster.unitData;
        /** 前五关已在公共伤害入口统一削弱，后续关卡保留首领环形弹幕独立倍率。 */
        let damage = this.buildScaledSkillDamage(Number(row.damage));
        if (row.skillId === 108 && spawnData.unitType === 'boss' && app.combatData.battleMode === BattleMode.NORMAL
            && (app.combatData.mapId < 1 || app.combatData.mapId > 5)) {
            /** 当前关卡环形弹幕伤害倍率 */
            const multiplier = app.dataConfig.getTable('mapData')[String(app.combatData.mapId)].bossRadialBarrageDamageMultiplier;
            if (!Number.isFinite(multiplier) || multiplier < 0) {
                throw new Error(`[BaseEnemySkill] 首领环形弹幕伤害倍率非法: mapId=${app.combatData.mapId}, value=${multiplier}`);
            }
            damage *= multiplier;
        }
        return emitEnemyBarrage(this.node, center, this.caster.campId, damage, row,
            () => this.isValid && this.node.isValid && this.node.activeInHierarchy
                && version === this.barrageVersion && registry === app.combatData.unitRegistrySystem
                && spawnData === this.caster.unitData && !this.caster.unitStats.isDead
                && app.combatData.isBattleFlowActive && !app.combatData.isEnemyRetreating,
            countScale, angleOffset);
    }

    /** 推进技能冷却 */
    protected update(dt: number) {
        if (this.shouldPauseSkillUpdate()) {
            return;
        }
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
        if (app.combatData.battleEffectSystem.isUnitHardControlled(this.node)) {
            return false;
        }
        if (ignoreCooldown) {
            return true;
        }
        return this._cooldownRemaining <= 0;
    }

    /** 当前技能冷却是否结束，可用于 AI 在施法前决定是否进入技能分支 */
    public isSkillReady(): boolean {
        return this.canStartSkill(false);
    }

    /** 消耗一次技能冷却 */
    protected consumeCooldown() {
        if (this.configCooldownSeconds <= 0) {
            this._cooldownRemaining = 0;
            return;
        }
        this._cooldownRemaining = this.configCooldownSeconds;
    }

    /** 技能成功完成后消耗一次冷却 */
    protected consumeCooldownOnCompleted(isCompleted: boolean) {
        if (!isCompleted) {
            return;
        }
        this.consumeCooldown();
    }

    /** 重置技能冷却状态 */
    protected resetCooldownState() {
        this._cooldownRemaining = 0;
    }

    /** 由首领技能联动清零独立冷却，不改变施法运行状态 */
    public resetSkillCooldown() {
        this.resetCooldownState();
    }

    /** 播放反应阶段动画 */
    protected playCastStageAnimation() {
        if (!this.enableCastAnimationName) {
            return;
        }
        this._unitController.unitAnimation.playCustomLoopAnimation(this.castAnimationName);
    }

    /** 播放技能生效阶段动画 */
    protected playTriggeredStageAnimation() {
        if (!this.enableTriggeredAnimationName) {
            return;
        }
        this._unitController.unitAnimation.playCustomOnceAnimation(this.triggeredAnimationName);
    }

    /** 无直接伤害区域的技能不提供危险区，具体伤害技能按真实参数覆盖 */
    public collectAutoPlayDangers(zones: BattleDangerZones) {
    }

    /** 锁定单位技能状态 */
    protected lockSkillState() {
        if (this.caster.campId === 2) app.combatData.autoPlay.sources.add(this);
        if (!this.shouldLockCasterBehaviorDuringCasting) {
            return;
        }
        this._unitController.lockEnemySkillBehavior();
        this._isSkillStateLocked = true;
        this.stopUnitMove();
    }

    /** 解锁单位技能状态 */
    protected unlockSkillState() {
        app.combatData.autoPlay.sources.delete(this);
        if (!this._isSkillStateLocked) {
            return;
        }
        this._isSkillStateLocked = false;
        /** 当前施法者控制器 */
        const unitController = this._unitController;
        if (unitController === null || !unitController.isValid) {
            return;
        }

        if (unitController.unlockEnemySkillBehavior()) {
            return;
        }
        /** 销毁阶段只恢复忙碌状态，不再回写动画，避免访问已拆除的动画引用 */
        if (unitController.node === null || !unitController.node.isValid || unitController.unitAnimation === null) {
            return;
        }

        unitController.refreshCurrentStatusAnimation();
    }

    /** 推进触发后锁定时长 */
    protected updateTriggeredStateLock(dt: number) {
        if (this._triggeredLockRemaining <= 0) {
            return;
        }
        this._triggeredLockRemaining -= dt;
        if (this._triggeredLockRemaining < 0) {
            this._triggeredLockRemaining = 0;
        }
    }

    /** 启动触发后锁定时长 */
    protected startTriggeredStateLock() {
        if (!this.enableTriggeredAnimationName) {
            this._triggeredLockRemaining = 0;
            return;
        }
        this._triggeredLockRemaining = this.triggeredAnimationDuration;
    }

    /** 请求按触发后锁定时长延迟结束技能 */
    protected requestTriggeredStateLockedFinish(isCompleted: boolean) {
        if (this._triggeredLockRemaining <= 0) {
            return false;
        }
        this._isPendingTriggeredFinish = true;
        this._pendingTriggeredFinishResult = isCompleted;
        return true;
    }

    /** 当前是否可执行延迟收尾 */
    protected shouldFinalizePendingTriggeredFinish() {
        if (!this._isPendingTriggeredFinish) {
            return false;
        }
        return this._triggeredLockRemaining <= 0;
    }

    /** 读取延迟收尾结果 */
    protected consumePendingTriggeredFinishResult() {
        return this._pendingTriggeredFinishResult;
    }

    /** 重置触发后锁定状态 */
    protected resetTriggeredFinishState() {
        this._triggeredLockRemaining = 0;
        this._isPendingTriggeredFinish = false;
        this._pendingTriggeredFinishResult = false;
    }

    /** 读取当前反应时长 */
    protected readReactionDuration(skillName: string, reactionSeconds?: number) {
        if (reactionSeconds === undefined) {
            return this.configReactionDuration;
        }
        const safeReactionSeconds = Number(reactionSeconds);
        if (!Number.isFinite(safeReactionSeconds)) {
            throw new Error(`[${skillName}] reactionSeconds 非法: value=${reactionSeconds}`);
        }
        if (safeReactionSeconds < 0) {
            throw new Error(`[${skillName}] reactionSeconds 不能小于0: value=${reactionSeconds}`);
        }
        return safeReactionSeconds;
    }

    /** 校验敌方技能通用配置 */
    protected validateBaseConfig(skillName: string) {
        if ((this.configSkillId | 0) <= 0) {
            throw new Error(`[${skillName}] 技能编号必须大于0: skillId=${this.configSkillId}`);
        }
        if (this.configReactionDuration < 0) {
            throw new Error(`[${skillName}] 默认反应时长不能小于0: reaction=${this.configReactionDuration}`);
        }
        if (this.configCooldownSeconds < 0) {
            throw new Error(`[${skillName}] 技能冷却时长不能小于0: cooldown=${this.configCooldownSeconds}`);
        }
        if (this.configDamage <= 0) {
            throw new Error(`[${skillName}] 技能伤害必须大于0: damage=${this.configDamage}`);
        }
        if (this.configSearchRange < 0) {
            throw new Error(`[${skillName}] 技能索敌范围不能小于0: searchRange=${this.configSearchRange}`);
        }
        if (this.triggeredAnimationDuration < 0) {
            throw new Error(`[${skillName}] 触发后动画持续时间不能小于0: duration=${this.triggeredAnimationDuration}`);
        }
    }

    /** 按所属怪物的波次基础倍率修正技能伤害 */
    protected buildScaledSkillDamage(baseDamage: number) {
        /** 所属怪物的波次基础倍率 */
        const baseMultiplier = this._unitController.baseMultiplier;
        /** 老入口及友军没有半场字段，敌方出生时锁定的攻击倍率只应用一次。 */
        const scaling = this._unitController.unitData.spawnScaling;
        /** 前五关首领与精英共用技能削弱，不改变普攻及其他关卡。 */
        const unitType = this._unitController.unitData.unitType;
        /** 当前关卡编号，用于读取一次逐关保留比例。 */
        const mapId = app.combatData.mapId;
        /** 统一技能系数与逐关弱化仅结算一次，弹幕与直接伤害共用。 */
        const skillDamageMultiplier = (unitType === 'boss' || unitType === 'elites')
            && app.combatData.battleMode === BattleMode.NORMAL && mapId >= 1 && mapId <= 5
            ? 0.2 * this._earlyStageSkillDamageMultipliers[mapId - 1] : 1;
        return baseDamage * baseMultiplier * this._unitController.stageAttributeMultiplier
            * (scaling === undefined ? 1 : scaling.attack) * skillDamageMultiplier;
    }

    /** 构建标准伤害效果 */
    protected buildDamageEffect(effectName: string): EffectRuntime {
        return {
            effectId: 0,
            name: effectName,
            effectKey: 'damage',
            value: this.buildScaledSkillDamage(this.configDamage),
            duration: 0,
        };
    }

    /** 解析所属控制器 */
    protected resolveUnitController() {
        const unitController = this.node.getComponent(UnitController);
        if (unitController === null) {
            throw new Error(`[${this.constructor.name}] 当前节点缺少 UnitController: node=${this.node.name}`);
        }
        this._unitController = unitController;
    }

    /** 停止单位移动脚本 */
    protected stopUnitMove() {
        if (this._unitController.unitMove === null) {
            throw new Error(`[${this.constructor.name}] UnitController 缺少 unitMove，无法停止常规追击`);
        }
        this._unitController.unitMove.stop();
    }

    /** 当前是否应暂停技能流程推进 */
    protected shouldPauseSkillUpdate() {
        return !app.commonModel.gameStatus;
    }

    /** 解析朝目标释放时的方向，重叠时回退到玩家最后一次有效移动方向 */
    protected resolveCastDirectionByTarget(
        skillName: string,
        casterWorldPosition: Vec3,
        targetWorldPosition: Vec3,
        outDirection: Vec3,
    ) {
        Vec3.subtract(outDirection, targetWorldPosition, casterWorldPosition);
        if (outDirection.lengthSqr() > 0) {
            outDirection.normalize();
            return outDirection;
        }

        outDirection.set(app.combatData.heroLastMoveDirection);
        if (outDirection.lengthSqr() > 0) {
            outDirection.normalize();
            return outDirection;
        }

        outDirection.set(BaseEnemySkill.DEFAULT_OVERLAP_CAST_DIRECTION);
        if (outDirection.lengthSqr() <= 0) {
            throw new Error(`[${skillName}] 重叠施法默认方向非法`);
        }
        outDirection.normalize();
        return outDirection;
    }
}
