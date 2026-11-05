import { _decorator, Node, Vec3 } from 'cc';
import type { BattleDangerZones } from '../../battleDangerZones';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleUnitRuntime } from '../../unitRegistrySystem';
import { LinearSkillIndicator } from '../../../ui/indicator/linearSkillIndicator';
import { BaseEnemySkill } from './baseEnemySkill';

const { ccclass } = _decorator;

/** 死亡冲撞技能编号 */
const DEATH_CHARGE_SKILL_ID = 101;

/** 敌方矩形指示器对象池键 */
const ENEMY_RECT_INDICATOR_POOL_KEY = 'redRect_1';

/** 死亡冲撞技能组件 */
@ccclass('DeathCharge')
export class DeathCharge extends BaseEnemySkill {
    /** 本次施法连续冲锋段数 */
    public configChargeCount = 1;
    /** 后续冲锋相对首段的蓄力倍率 */
    public configFollowupReactionScale = 0.5;
    /** 已完成冲锋段数 */
    private _chargeRound = 0;
    /** 首段实际反应时间 */
    private _firstReactionDuration = 0;
    /** 连段重新瞄准的目标 */
    private _chargeTarget: Node = null;
    /** 连段锁定的原单位实例，避免节点回收后改追新单位 */
    private _chargeTargetRuntime: BattleUnitRuntime = null;
    /** 预警异步版本，区分连段和对象池复用 */
    private _indicatorVersion = 0;
    /** 技能日志名 */
    private static readonly SKILL_NAME: string = 'DeathCharge';

    /** 冲锋碰撞解算单步的最大距离，防止高速穿越薄障碍 */
    private readonly _maxChargeStepDistance: number = 16;

    /** 冲撞距离 */
    public configChargeDistance: number = 500;

    /** 冲撞宽度 */
    public configChargeWidth: number = 180;

    /** 冲撞时长 */
    public configChargeDuration: number = 2;

    /** 当前是否处于技能流程中 */
    private _isCasting: boolean = false;

    /** 当前是否已经进入冲锋阶段 */
    private _isCharging: boolean = false;

    /** 反应剩余时间 */
    private _reactionRemaining: number = 0;

    /** 反应总时长 */
    private _reactionTotalDuration: number = 0;

    /** 冲锋已推进时间 */
    private _chargeElapsed: number = 0;

    /** 冲锋已推进距离 */
    private _chargeMovedDistance: number = 0;

    /** 当前锁定方向缓存 */
    private _lockedDirection: Vec3 = new Vec3(1, 0, 0);

    /** 冲锋起点缓存 */
    private _chargeStartWorldPosition: Vec3 = new Vec3();

    /** 冲锋终点缓存 */
    private _chargeEndWorldPosition: Vec3 = new Vec3();

    /** 当前施法者世界坐标缓存 */
    private _casterWorldPosition: Vec3 = new Vec3();

    /** 当前目标世界坐标缓存 */
    private _targetWorldPosition: Vec3 = new Vec3();

    /** 当前候选位移终点缓存 */
    private _candidateWorldPosition: Vec3 = new Vec3();

    /** 本帧实际位移方向缓存 */
    private _stepDirection: Vec3 = new Vec3();

    /** 本帧实际位移缓存 */
    private _stepOffset: Vec3 = new Vec3();

    /** 命中过的单位编号集合 */
    private _hitUnitIdSet: Set<number> = new Set<number>();

    /** 预警指示器节点 */
    private _indicatorNode: Node = null;

    /** 线性预警指示器脚本 */
    private _linearIndicatorView: LinearSkillIndicator = null;

    /** 伤害效果缓存 */
    private _damageEffectList: EffectRuntime[] = [];

    /** 效果上下文缓存 */
    private _effectContext: EffectApplyContext = null;

    /** 技能完成回调 */
    private _finishResolver: ((isCompleted: boolean) => void) | null = null;

    /** 技能是否成功完成 */
    private _isCompleted: boolean = false;

    /** 预警阶段使用锁定路线，冲锋阶段只保留尚未经过的路线 */
    public collectAutoPlayDangers(zones: BattleDangerZones) {
        if (!this._isCasting || !this._isCharging && this._reactionRemaining <= 0) return;
        /** 当前段剩余冲锋长度 */
        const length = this._isCharging ? Math.max(0, this.configChargeDistance - this._chargeMovedDistance) : this.configChargeDistance;
        this.readCasterWorldPosition(this._casterWorldPosition);
        zones.box(this._casterWorldPosition.x + this._lockedDirection.x * length * 0.5,
            this._casterWorldPosition.y + this._lockedDirection.y * length * 0.5,
            this._lockedDirection.x, this._lockedDirection.y, length, this.configChargeWidth, this._reactionRemaining);
    }

    public initUI(data?: unknown) {
        super.initUI(data);
    }

    /** 当前是否处于技能流程中 */
    public get isCasting() {
        return this._isCasting;
    }

    /** 按技能编号初始化表外固定配置 */
    public initializeEnemySkillConfig(skillId: number) {
        if (skillId !== DEATH_CHARGE_SKILL_ID) {
            throw new Error(`[${DeathCharge.SKILL_NAME}] 不支持的技能编号: skillId=${skillId}`);
        }
        this.configSkillId = DEATH_CHARGE_SKILL_ID;
        this.configChargeCount = 1;
        this.configFollowupReactionScale = 0.5;
        this.configReactionDuration = 1.5;
        this.configDamage = 1000;
        this.configCooldownSeconds = 5;
        this.configSearchRange = 500;
        this.enableCastAnimationName = true;
        this.castAnimationName = 'idle';
        this.enableTriggeredAnimationName = true;
        this.triggeredAnimationName = 'attack';
        this.triggeredAnimationDuration = 0.5;
        this.configChargeDistance = 600;
        this.configChargeWidth = 200;
        this.configChargeDuration = 0.5;
    }

    /** 按目标节点触发一次冲撞技能 */
    public triggerByTargetNode(targetNode: Node, reactionSeconds?: number, ignoreCooldown: boolean = false) {
        if (this._isCasting || !this.canStartSkill(ignoreCooldown)) return Promise.resolve(false);
        if (targetNode === null) {
            throw new Error(`[${DeathCharge.SKILL_NAME}] triggerByTargetNode 的 targetNode 不能为空`);
        }
        /** 先验证目标，再建立本次连段锁定 */
        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (targetRuntime === null || targetRuntime.stats.isDead) return Promise.resolve(false);
        this._chargeTarget = targetNode;
        this._chargeTargetRuntime = targetRuntime;
        this.readCasterWorldPosition(this._casterWorldPosition);
        this.readTargetWorldPosition(targetNode, this._targetWorldPosition);
        this.resolveCastDirectionByTarget(
            DeathCharge.SKILL_NAME,
            this._casterWorldPosition,
            this._targetWorldPosition,
            this._lockedDirection,
        );
        return this.triggerByDirection(this._lockedDirection, reactionSeconds, ignoreCooldown);
    }

    /** 按指定方向触发一次冲撞技能 */
    public triggerByDirection(direction: Vec3, reactionSeconds?: number, ignoreCooldown: boolean = false) {
        if (this._isCasting) {
            return Promise.resolve(false);
        }
        this.validateConfig();
        if (!this.canStartSkill(ignoreCooldown)) {
            return Promise.resolve(false);
        }
        this._lockedDirection.set(direction);
        if (this._lockedDirection.lengthSqr() <= 0) {
            throw new Error(`[${DeathCharge.SKILL_NAME}] triggerByDirection 的 direction 不能为空向量`);
        }
        this._lockedDirection.normalize();
        this.readCasterWorldPosition(this._chargeStartWorldPosition);
        this._chargeEndWorldPosition.set(
            this._chargeStartWorldPosition.x + this._lockedDirection.x * this.configChargeDistance,
            this._chargeStartWorldPosition.y + this._lockedDirection.y * this.configChargeDistance,
            this._chargeStartWorldPosition.z,
        );
        this._reactionRemaining = this.readCurrentReactionDuration(reactionSeconds);
        this._reactionTotalDuration = this._reactionRemaining;
        this._firstReactionDuration = this._reactionRemaining;
        this._chargeRound = 0;
        this._chargeElapsed = 0;
        this._chargeMovedDistance = 0;
        this._isCasting = true;
        this._isCharging = false;
        this._isCompleted = false;
        this.resetTriggeredFinishState();
        this._hitUnitIdSet.clear();
        this.buildDamageEffectList();
        this.buildEffectContext();
        this.lockSkillState();
        this.playCastStageAnimation();
        this.showIndicator();
        return new Promise<boolean>((resolve) => {
            this._finishResolver = resolve;
        });
    }

    /** 取消当前技能流程 */
    public cancelSkill() {
        this.invalidateBarrage();
        if (!this._isCasting) {
            return;
        }
        this.finalizeSkill(false);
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
        if (!this._isCharging) {
            this.updateReaction(dt);
            return;
        }
        this.updateCharge(dt);
    }

    /** 推进反应阶段 */
    private updateReaction(dt: number) {
        this._reactionRemaining -= dt;
        this.refreshReactionIndicatorPosition();
        this.refreshReactionIndicatorProgress();
        if (this._reactionRemaining > 0) {
            return;
        }
        this._reactionRemaining = 0;
        this.playTriggeredStageAnimation();
        this.startTriggeredStateLock();
        this.hideIndicator();
        this.stopUnitMove();
        this.caster.setDebuffImmunity(this, true);
        this._isCharging = true;
        app.audioMgr.playBossDeathChargeCastClip();
    }

    /** 推进冲锋阶段 */
    private updateCharge(dt: number) {
        const nextMovedDistance = Math.min(
            this.configChargeDistance,
            this.configChargeDistance * ((this._chargeElapsed + dt) / this.configChargeDuration),
        );
        const frameMoveDistance = nextMovedDistance - this._chargeMovedDistance;
        if (frameMoveDistance <= 0) {
            this._chargeElapsed += dt;
            if (this._chargeElapsed >= this.configChargeDuration) {
                this.requestFinishSkill(true);
            }
            return;
        }

        /** 施法单位体积 */
        const radius = this.requireUnitRuntime().stats.size;
        /** 单次位移不超过单位半径和固定上限 */
        const maxStepDistance = Math.max(1, Math.min(radius, this._maxChargeStepDistance));
        /** 本帧需要解算的位移段数 */
        const stepCount = Math.max(1, Math.ceil(frameMoveDistance / maxStepDistance));
        /** 每段沿锁定方向推进的距离 */
        const stepDistance = frameMoveDistance / stepCount;
        for (let i = 0; i < stepCount; i++) {
            this.readCasterWorldPosition(this._casterWorldPosition);
            this._candidateWorldPosition.set(
                this._casterWorldPosition.x + this._lockedDirection.x * stepDistance,
                this._casterWorldPosition.y + this._lockedDirection.y * stepDistance,
                this._casterWorldPosition.z,
            );
            this.tryMoveChargeStep(this._casterWorldPosition, this._candidateWorldPosition);
            this._stepOffset.set(
                this._candidateWorldPosition.x - this._casterWorldPosition.x,
                this._candidateWorldPosition.y - this._casterWorldPosition.y,
                0,
            );
            /** 当前小步实际移动距离 */
            const actualMoveDistance = this._stepOffset.length();
            if (actualMoveDistance <= 0.01) {
                break;
            }
            this._stepDirection.set(this._stepOffset).normalize();
            this.scanChargeHit(this._casterWorldPosition, this._stepDirection, actualMoveDistance);
        }
        this._chargeElapsed += dt;
        this._chargeMovedDistance = nextMovedDistance;
        if (this._chargeMovedDistance >= this.configChargeDistance) {
            this.requestFinishSkill(true);
            return;
        }
        if (this._chargeElapsed >= this.configChargeDuration) {
            this.requestFinishSkill(true);
        }
    }

    /** 使用当前地图多边形碰撞解算冲锋位移，沿障碍切向滑动 */
    private tryMoveChargeStep(currentWorldPosition: Vec3, candidateWorldPosition: Vec3) {
        /** 施法单位的碰撞半径 */
        const radius = this.requireUnitRuntime().stats.size;
        // 动态地块使用世界坐标，仅解算实际障碍，不能裁剪到原点附近的单地块范围。
        app.combatData.playerCollisionSystem.resolveWorldMovement(
            currentWorldPosition,
            candidateWorldPosition,
            radius,
            candidateWorldPosition,
        );
        this.applyWorldPosition(candidateWorldPosition);
    }

    /** 扫描本帧沿途命中目标 */
    private scanChargeHit(startWorldPosition: Vec3, moveDirection: Vec3, frameMoveDistance: number) {
        if (frameMoveDistance <= 0) {
            return;
        }
        const unitRuntime = this.requireUnitRuntime();
        const hitRuntimeList = app.combatData.unitRegistrySystem.findTargetsInForwardRectByWorldPosition(
            startWorldPosition,
            unitRuntime.campId,
            moveDirection,
            frameMoveDistance,
            this.configChargeWidth,
        );
        for (let i = 0; i < hitRuntimeList.length; i++) {
            const targetRuntime = hitRuntimeList[i];
            if (this._hitUnitIdSet.has(targetRuntime.unitId)) {
                continue;
            }
            this._hitUnitIdSet.add(targetRuntime.unitId);
            app.combatData.battleEffectSystem.applyEffectList(
                this._damageEffectList,
                this._effectContext,
                targetRuntime.node,
                targetRuntime,
            );
        }
    }

    /** 显示地面预警框 */
    private async showIndicator() {
        /** 当前冲锋段的预警版本 */
        const version = ++this._indicatorVersion;
        const indicatorNode = await app.objectPoolManager.spawnAndInit(
            ENEMY_RECT_INDICATOR_POOL_KEY,
            null,
            app.combatData.worldRoot.mapRoot,
            this._chargeStartWorldPosition,
        );
        if (!this._isCasting || this._isCharging || version !== this._indicatorVersion) {
            app.objectPoolManager.recycle(ENEMY_RECT_INDICATOR_POOL_KEY, indicatorNode);
            return;
        }
        indicatorNode.active = false;
        this._indicatorNode = indicatorNode;
        this._linearIndicatorView = app.objectPoolManager.getCachedScript<LinearSkillIndicator>(indicatorNode);
        this._linearIndicatorView.setSize(this.configChargeDistance, this.configChargeWidth);
        this._linearIndicatorView.setProgress(0);
        this._linearIndicatorView.refreshIndicator(this._chargeStartWorldPosition, this._lockedDirection);
        indicatorNode.active = true;
    }

    /** 隐藏地面预警框 */
    private hideIndicator() {
        if (this._indicatorNode === null) {
            return;
        }
        this._indicatorNode.active = false;
        app.objectPoolManager.recycle(ENEMY_RECT_INDICATOR_POOL_KEY, this._indicatorNode);
        this._indicatorNode = null;
        this._linearIndicatorView = null;
    }

    /** 刷新冲锋预警起点，只平移位置并保持锁定方向 */
    private refreshReactionIndicatorPosition() {
        this.readCasterWorldPosition(this._chargeStartWorldPosition);
        this._chargeEndWorldPosition.set(
            this._chargeStartWorldPosition.x + this._lockedDirection.x * this.configChargeDistance,
            this._chargeStartWorldPosition.y + this._lockedDirection.y * this.configChargeDistance,
            this._chargeStartWorldPosition.z,
        );
        if (this._linearIndicatorView === null) {
            return;
        }
        this._linearIndicatorView.setAnchorWorldPosition(this._chargeStartWorldPosition);
    }

    /** 请求结束技能流程 */
    private requestFinishSkill(isCompleted: boolean) {
        this.caster.setDebuffImmunity(this, false);
        if (!isCompleted) {
            this.finalizeSkill(false);
            return;
        }
        this.emitExtraBarrage();
        this._chargeRound += 1;
        if (this._chargeRound < this.configChargeCount) {
            this.resetTriggeredFinishState();
            this._isCharging = false;
            this._chargeElapsed = 0;
            this._chargeMovedDistance = 0;
            this._hitUnitIdSet.clear();
            this.readCasterWorldPosition(this._chargeStartWorldPosition);
            if (this._chargeTarget !== null) {
                // 目标可能在前段冲锋期间死亡或回收，停止后续动作。
                if (!this._chargeTarget.isValid || !this._chargeTarget.activeInHierarchy
                    || app.combatData.unitRegistrySystem.getUnitByNode(this._chargeTarget) !== this._chargeTargetRuntime
                    || this._chargeTargetRuntime.stats.isDead) {
                    this.finalizeSkill(false);
                    return;
                }
                this.readTargetWorldPosition(this._chargeTarget, this._targetWorldPosition);
                this.resolveCastDirectionByTarget(DeathCharge.SKILL_NAME, this._chargeStartWorldPosition,
                    this._targetWorldPosition, this._lockedDirection);
            }
            this._reactionRemaining = this._firstReactionDuration * this.configFollowupReactionScale;
            this._reactionTotalDuration = this._reactionRemaining;
            this.playCastStageAnimation();
            /** 当前段请求预期取得的预警版本 */
            const indicatorVersion = this._indicatorVersion + 1;
            this.showIndicator().catch(error => {
                if (indicatorVersion === this._indicatorVersion) this.cancelSkill();
                console.error('[DeathCharge] 连段预警生成失败', error);
            });
            return;
        }
        if (this.requestTriggeredStateLockedFinish(isCompleted)) {
            this._isCharging = false;
            return;
        }
        this.finalizeSkill(isCompleted);
    }

    /** 最终结束技能流程 */
    private finalizeSkill(isCompleted: boolean) {
        this._indicatorVersion += 1;
        this._chargeTarget = null;
        this._chargeTargetRuntime = null;
        this.caster.setDebuffImmunity(this, false);
        this.hideIndicator();
        this.unlockSkillState();
        this.consumeCooldownOnCompleted(isCompleted);
        this._isCompleted = isCompleted;
        this._isCasting = false;
        this._isCharging = false;
        this._reactionRemaining = 0;
        this._reactionTotalDuration = 0;
        this._chargeElapsed = 0;
        this._chargeMovedDistance = 0;
        this.resetTriggeredFinishState();
        this._hitUnitIdSet.clear();
        const finishResolver = this._finishResolver;
        this._finishResolver = null;
        if (finishResolver !== null) {
            finishResolver(this._isCompleted);
        }
    }

    /** 刷新反应阶段读条进度 */
    private refreshReactionIndicatorProgress() {
        if (this._linearIndicatorView === null) {
            return;
        }
        if (this._reactionTotalDuration <= 0) {
            this._linearIndicatorView.setProgress(1);
            return;
        }
        const progress = (this._reactionTotalDuration - this._reactionRemaining) / this._reactionTotalDuration;
        this._linearIndicatorView.setProgress(progress);
    }

    /** 构建伤害效果缓存 */
    private buildDamageEffectList() {
        this._damageEffectList.length = 0;
        this._damageEffectList.push(this.buildDamageEffect('bossDeathChargeDamage'));
    }

    /** 构建效果上下文缓存 */
    private buildEffectContext() {
        this._effectContext = {
            sourceType: 'bossSkill',
            sourceId: this.configSkillId | 0,
            casterNode: this.node,
        };
    }

    /** 应用世界坐标到 Boss 本体 */
    private applyWorldPosition(worldPosition: Vec3) {
        const parent = this.node.parent;
        if (parent !== null) {
            parent.inverseTransformPoint(this._targetWorldPosition, worldPosition);
            this.node.setPosition(this._targetWorldPosition);
        } else {
            this.node.setWorldPosition(worldPosition);
        }
        app.combatData.unitRegistrySystem.updateUnitWorldPositionByNode(this.node, worldPosition);
        app.combatData.sorting2DSystem.markSiblingOrderDirty(this.node);
    }

    /** 读取当前反应时长 */
    private readCurrentReactionDuration(reactionSeconds?: number) {
        return super.readReactionDuration(DeathCharge.SKILL_NAME, reactionSeconds);
    }

    /** 校验基础配置 */
    private validateConfig() {
        if (!Number.isInteger(this.configChargeCount) || this.configChargeCount < 1 || this.configChargeCount > 3
            || !Number.isFinite(this.configFollowupReactionScale) || this.configFollowupReactionScale <= 0) {
            throw new Error('[DeathCharge] 连续冲锋参数非法');
        }
        this.validateBaseConfig(DeathCharge.SKILL_NAME);
        if (this.configChargeDistance <= 0) {
            throw new Error(`[${DeathCharge.SKILL_NAME}] 冲撞距离必须大于0: distance=${this.configChargeDistance}`);
        }
        if (this.configChargeWidth <= 0) {
            throw new Error(`[${DeathCharge.SKILL_NAME}] 冲撞宽度必须大于0: width=${this.configChargeWidth}`);
        }
        if (this.configChargeDuration <= 0) {
            throw new Error(`[${DeathCharge.SKILL_NAME}] 冲撞时长必须大于0: duration=${this.configChargeDuration}`);
        }
    }

    /** 获取当前单位运行时 */
    private requireUnitRuntime() {
        const unitRuntime = app.combatData.unitRegistrySystem.getUnitByNode(this.node);
        if (unitRuntime === null) {
            throw new Error(`[${DeathCharge.SKILL_NAME}] 当前 Boss 未注册到单位系统: node=${this.node.name}`);
        }
        return unitRuntime as BattleUnitRuntime;
    }

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(out: Vec3) {
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(this.node, out);
    }

    /** 读取目标世界坐标 */
    private readTargetWorldPosition(targetNode: Node, out: Vec3) {
        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (targetRuntime === null) {
            targetNode.getWorldPosition(out);
            return;
        }
        if (targetRuntime.body !== null) {
            targetRuntime.body.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(targetNode, out);
    }
}
