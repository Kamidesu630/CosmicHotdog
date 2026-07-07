import { _decorator, CCFloat, CCInteger, Node, Prefab, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { BaseWindow } from '../../../../../framework/base/baseWindow';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleUnitRuntime } from '../../unitRegistrySystem';
import { LinearSkillIndicator } from '../../../ui/linearSkillIndicator';
import { ShowSkillIndicator } from '../../../ui/showSkillIndicator';
import { UnitController } from '../../../../entity/unit/unitController';

const { ccclass, property } = _decorator;

/** 敌方矩形指示器对象池键 */
const ENEMY_RECT_INDICATOR_POOL_KEY = 'redRect_1';

/** 控制器忙碌状态桥接结构 */
interface UnitControllerBusyBridge {
    /** 控制器忙碌标记 */
    _isBusy: boolean;
}

/** 死亡冲撞技能组件 */
@ccclass('DeathChargeSkill')
export class DeathChargeSkill extends BaseWindow {
    /** 技能编号 */
    @property({
        type: CCInteger,
        displayName: '技能编号',
        tooltip: '用于伤害来源上下文标识当前 Boss 技能',
    })
    public configSkillId: number = 1;

    /** 技能指示器预制体 */
    @property({
        type: Prefab,
        displayName: '技能指示器预制体',
        tooltip: '技能指示器预制体，用于显示技能范围',
    })
    public indicatorPrefab: Prefab = null;

    /** 冲撞距离 */
    @property({
        type: CCFloat,
        displayName: '冲撞距离',
        tooltip: '从起点沿锁定方向冲锋的最大距离',
    })
    public configChargeDistance: number = 500;

    /** 冲撞宽度 */
    @property({
        type: CCFloat,
        displayName: '冲撞宽度',
        tooltip: '沿途伤害判定的矩形宽度',
    })
    public configChargeWidth: number = 180;

    /** 冲撞时长 */
    @property({
        type: CCFloat,
        displayName: '冲撞时长',
        tooltip: '默认 2 秒内从起点冲锋到终点',
    })
    public configChargeDuration: number = 2;

    /** 默认反应时长 */
    @property({
        type: CCFloat,
        displayName: '默认反应时长',
        tooltip: '未传入 reaction 参数时使用该预警时长',
    })
    public configReactionDuration: number = 1;

    /** 技能伤害值 */
    @property({
        type: CCFloat,
        displayName: '技能伤害',
        tooltip: '沿途命中目标时造成的单次伤害',
    })
    public configDamage: number = 100;

    /** 所属单位控制器 */
    private _unitController: UnitController = null;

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

    /** 地图边界裁剪坐标缓存 */
    private _clampedWorldPosition: Vec3 = new Vec3();

    /** 上一帧扫描起点缓存 */
    private _scanStartWorldPosition: Vec3 = new Vec3();

    /** 本帧实际位移缓存 */
    private _stepOffset: Vec3 = new Vec3();

    /** 命中过的单位编号集合 */
    private _hitUnitIdSet: Set<number> = new Set<number>();

    /** 预警指示器节点 */
    private _indicatorNode: Node = null;

    /** 预警指示器脚本 */
    private _indicatorView: ShowSkillIndicator = null;

    /** 线性预警指示器脚本 */
    private _linearIndicatorView: LinearSkillIndicator = null;

    /** 当前是否使用自定义指示器 */
    private _isUsingCustomIndicator: boolean = false;

    /** 伤害效果缓存 */
    private _damageEffectList: EffectRuntime[] = [];

    /** 效果上下文缓存 */
    private _effectContext: EffectApplyContext = null;

    /** 技能完成回调 */
    private _finishResolver: ((isCompleted: boolean) => void) | null = null;

    /** 技能是否成功完成 */
    private _isCompleted: boolean = false;

    /** 技能触发前的忙碌状态 */
    private _previousBusyState: boolean = false;

    public initUI(data?: unknown) {
        super.initUI(data);
        this.resolveUnitController();
    }

    protected onLoad() {
        this.resolveUnitController();
    }

    /** 当前是否处于技能流程中 */
    public get isCasting() {
        return this._isCasting;
    }

    /** 按目标节点触发一次冲撞技能 */
    public triggerByTargetNode(targetNode: Node, reactionSeconds?: number) {
        if (targetNode === null) {
            throw new Error('[DeathChargeSkill] triggerByTargetNode 的 targetNode 不能为空');
        }
        this.readCasterWorldPosition(this._casterWorldPosition);
        this.readTargetWorldPosition(targetNode, this._targetWorldPosition);
        Vec3.subtract(this._lockedDirection, this._targetWorldPosition, this._casterWorldPosition);
        if (this._lockedDirection.lengthSqr() <= 0) {
            throw new Error(`[DeathChargeSkill] Boss 与目标重合，无法计算冲撞方向: target=${targetNode.name}`);
        }
        this._lockedDirection.normalize();
        return this.triggerByDirection(this._lockedDirection, reactionSeconds);
    }

    /** 按指定方向触发一次冲撞技能 */
    public triggerByDirection(direction: Vec3, reactionSeconds?: number) {
        if (this._isCasting) {
            return Promise.resolve(false);
        }
        this.resolveUnitController();
        this.validateConfig();
        this._lockedDirection.set(direction);
        if (this._lockedDirection.lengthSqr() <= 0) {
            throw new Error('[DeathChargeSkill] triggerByDirection 的 direction 不能为空向量');
        }
        this._lockedDirection.normalize();
        this.readCasterWorldPosition(this._chargeStartWorldPosition);
        this._chargeEndWorldPosition.set(
            this._chargeStartWorldPosition.x + this._lockedDirection.x * this.configChargeDistance,
            this._chargeStartWorldPosition.y + this._lockedDirection.y * this.configChargeDistance,
            this._chargeStartWorldPosition.z,
        );
        this._reactionRemaining = this.readReactionDuration(reactionSeconds);
        this._reactionTotalDuration = this._reactionRemaining;
        this._chargeElapsed = 0;
        this._chargeMovedDistance = 0;
        this._isCasting = true;
        this._isCharging = false;
        this._isCompleted = false;
        this._hitUnitIdSet.clear();
        this._scanStartWorldPosition.set(this._chargeStartWorldPosition);
        this.buildDamageEffectList();
        this.buildEffectContext();
        this.lockUnitState();
        this.showIndicator();
        return new Promise<boolean>((resolve) => {
            this._finishResolver = resolve;
        });
    }

    /** 取消当前技能流程 */
    public cancelSkill() {
        if (!this._isCasting) {
            return;
        }
        this.finishSkill(false);
    }

    protected update(dt: number) {
        if (!this._isCasting) {
            return;
        }
        if (!this.node.active) {
            this.finishSkill(false);
            return;
        }
        if (dt <= 0) {
            return;
        }
        if (!this._isCharging) {
            this.updateReaction(dt);
            return;
        }
        this.updateCharge(dt);
    }

    protected onDestroy() {
        if (this._isCasting) {
            this.finishSkill(false);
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
        this._isCharging = true;
        this.hideIndicator();
        this.unitMoveStop();
        this.readCasterWorldPosition(this._scanStartWorldPosition);
    }

    /** 推进冲锋阶段 */
    private updateCharge(dt: number) {
        /** 当前总推进距离 */
        const nextMovedDistance = Math.min(
            this.configChargeDistance,
            this.configChargeDistance * ((this._chargeElapsed + dt) / this.configChargeDuration),
        );
        /** 当前本帧应移动距离 */
        const frameMoveDistance = nextMovedDistance - this._chargeMovedDistance;
        if (frameMoveDistance <= 0) {
            this._chargeElapsed += dt;
            if (this._chargeElapsed >= this.configChargeDuration) {
                this.finishSkill(true);
            }
            return;
        }

        this.readCasterWorldPosition(this._casterWorldPosition);
        this._stepOffset.set(
            this._lockedDirection.x * frameMoveDistance,
            this._lockedDirection.y * frameMoveDistance,
            0,
        );
        this._candidateWorldPosition.set(
            this._casterWorldPosition.x + this._stepOffset.x,
            this._casterWorldPosition.y + this._stepOffset.y,
            this._casterWorldPosition.z,
        );

        if (!this.tryMoveChargeStep(this._casterWorldPosition, this._candidateWorldPosition)) {
            this.finishSkill(false);
            return;
        }

        this.scanChargeHit(this._scanStartWorldPosition, frameMoveDistance);
        this._scanStartWorldPosition.set(this._candidateWorldPosition);
        this._chargeElapsed += dt;
        this._chargeMovedDistance = nextMovedDistance;
        if (this._chargeMovedDistance >= this.configChargeDistance) {
            this.finishSkill(true);
            return;
        }
        if (this._chargeElapsed >= this.configChargeDuration) {
            this.finishSkill(true);
        }
    }

    /** 尝试执行单步冲锋位移 */
    private tryMoveChargeStep(currentWorldPosition: Vec3, candidateWorldPosition: Vec3) {
        const unitRuntime = this.requireUnitRuntime();
        const pathfindingSystems = app.combatData.mapPathfindingSystems;
        if (pathfindingSystems) {
            pathfindingSystems.clampWorldPosInsideMapBounds(candidateWorldPosition, unitRuntime.stats.size, this._clampedWorldPosition);
            if (Vec3.distance(this._clampedWorldPosition, candidateWorldPosition) > 0.01) {
                return false;
            }
            if (!pathfindingSystems.hasLineOfSightByWorldWithRadius(currentWorldPosition, candidateWorldPosition, unitRuntime.stats.size)) {
                return false;
            }
            if (!pathfindingSystems.isWalkableWorldWithRadius(candidateWorldPosition, unitRuntime.stats.size)) {
                return false;
            }
        }

        this.applyWorldPosition(candidateWorldPosition);
        return true;
    }

    /** 扫描本帧沿途命中目标 */
    private scanChargeHit(startWorldPosition: Vec3, frameMoveDistance: number) {
        if (frameMoveDistance <= 0) {
            return;
        }
        const unitRuntime = this.requireUnitRuntime();
        const hitRuntimeList = app.combatData.unitRegistrySystem.findTargetsInForwardRectByWorldPosition(
            startWorldPosition,
            unitRuntime.campId,
            this._lockedDirection,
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
            );
        }
    }

    /** 显示地面预警框 */
    private async showIndicator() {
        if (this.indicatorPrefab !== null) {
            const indicatorNode = await app.objectPoolManager.spawnAndInit(
                ENEMY_RECT_INDICATOR_POOL_KEY,
                null,
                app.combatData.worldRoot.mapRoot,
            );
            if (!this._isCasting) {
                app.objectPoolManager.recycle(ENEMY_RECT_INDICATOR_POOL_KEY, indicatorNode);
                return;
            }
            this._indicatorNode = indicatorNode;
            this._linearIndicatorView = indicatorNode.getComponent(LinearSkillIndicator);
            if (this._linearIndicatorView === null) {
                throw new Error('[DeathChargeSkill] 自定义技能指示器缺少 LinearSkillIndicator 组件');
            }
            this._isUsingCustomIndicator = true;
            this._linearIndicatorView.setSize(this.configChargeDistance, this.configChargeWidth);
            this._linearIndicatorView.setProgress(0);
            this._linearIndicatorView.refreshIndicator(this._chargeStartWorldPosition, this._lockedDirection);
            return;
        }
        const indicatorNode = await app.objectPoolManager.spawnAndInit(
            'skillType_Line',
            null,
            app.combatData.worldRoot.mapRoot,
        );
        if (!this._isCasting) {
            app.objectPoolManager.recycle('skillType_Line', indicatorNode);
            return;
        }
        this._indicatorNode = indicatorNode;
        this._indicatorView = indicatorNode.getComponent(ShowSkillIndicator);
        if (this._indicatorView === null) {
            throw new Error('[DeathChargeSkill] skillType_Line 缺少 ShowSkillIndicator 组件');
        }
        this._isUsingCustomIndicator = false;
        this._indicatorView.setSize(this.configChargeDistance, this.configChargeWidth);
        this._indicatorView.refreshIndicator(this._chargeStartWorldPosition, this._lockedDirection);
    }

    /** 隐藏地面预警框 */
    private hideIndicator() {
        if (this._indicatorNode === null) {
            return;
        }
        if (this._isUsingCustomIndicator) {
            app.objectPoolManager.recycle(ENEMY_RECT_INDICATOR_POOL_KEY, this._indicatorNode);
            this._indicatorNode = null;
            this._indicatorView = null;
            this._linearIndicatorView = null;
            this._isUsingCustomIndicator = false;
            return;
        }
        app.objectPoolManager.recycle('skillType_Line', this._indicatorNode);
        this._indicatorNode = null;
        this._indicatorView = null;
        this._linearIndicatorView = null;
        this._isUsingCustomIndicator = false;
    }

    /** 结束技能流程 */
    private finishSkill(isCompleted: boolean) {
        this.hideIndicator();
        this.unlockUnitState();
        this._isCompleted = isCompleted;
        this._isCasting = false;
        this._isCharging = false;
        this._reactionRemaining = 0;
        this._reactionTotalDuration = 0;
        this._chargeElapsed = 0;
        this._chargeMovedDistance = 0;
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
        this._damageEffectList.push({
            effectId: 0,
            name: 'bossDeathChargeDamage',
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

    /** 锁住单位常规行为 */
    private lockUnitState() {
        const busyBridge = this._unitController as unknown as UnitControllerBusyBridge;
        this._previousBusyState = busyBridge._isBusy === true;
        busyBridge._isBusy = true;
        this.unitMoveStop();
    }

    /** 解锁单位常规行为 */
    private unlockUnitState() {
        const busyBridge = this._unitController as unknown as UnitControllerBusyBridge;
        busyBridge._isBusy = this._previousBusyState;
    }

    /** 停止单位移动脚本 */
    private unitMoveStop() {
        if (this._unitController.unitMove === null) {
            throw new Error('[DeathChargeSkill] UnitController 缺少 unitMove，无法停止常规追击');
        }
        this._unitController.unitMove.stop();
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
        app.combatData.sorting2DSystem.markSiblingOrderDirty();
    }

    /** 读取当前反应时长 */
    private readReactionDuration(reactionSeconds?: number) {
        if (reactionSeconds === undefined) {
            return this.configReactionDuration;
        }
        const safeReactionSeconds = Number(reactionSeconds);
        if (!Number.isFinite(safeReactionSeconds)) {
            throw new Error(`[DeathChargeSkill] reactionSeconds 非法: value=${reactionSeconds}`);
        }
        if (safeReactionSeconds < 0) {
            throw new Error(`[DeathChargeSkill] reactionSeconds 不能小于0: value=${reactionSeconds}`);
        }
        return safeReactionSeconds;
    }

    /** 校验基础配置 */
    private validateConfig() {
        if ((this.configSkillId | 0) <= 0) {
            throw new Error(`[DeathChargeSkill] 技能编号必须大于0: skillId=${this.configSkillId}`);
        }
        if (this.configChargeDistance <= 0) {
            throw new Error(`[DeathChargeSkill] 冲撞距离必须大于0: distance=${this.configChargeDistance}`);
        }
        if (this.configChargeWidth <= 0) {
            throw new Error(`[DeathChargeSkill] 冲撞宽度必须大于0: width=${this.configChargeWidth}`);
        }
        if (this.configChargeDuration <= 0) {
            throw new Error(`[DeathChargeSkill] 冲撞时长必须大于0: duration=${this.configChargeDuration}`);
        }
        if (this.configReactionDuration < 0) {
            throw new Error(`[DeathChargeSkill] 默认反应时长不能小于0: reaction=${this.configReactionDuration}`);
        }
        if (this.configDamage <= 0) {
            throw new Error(`[DeathChargeSkill] 技能伤害必须大于0: damage=${this.configDamage}`);
        }
    }

    /** 解析所属控制器 */
    private resolveUnitController() {
        const unitController = this.node.getComponent(UnitController);
        if (unitController === null) {
            throw new Error(`[DeathChargeSkill] 当前节点缺少 UnitController: node=${this.node.name}`);
        }
        this._unitController = unitController;
    }

    /** 获取当前单位运行时 */
    private requireUnitRuntime() {
        const unitRuntime = app.combatData.unitRegistrySystem.getUnitByNode(this.node);
        if (unitRuntime === null) {
            throw new Error(`[DeathChargeSkill] 当前 Boss 未注册到单位系统: node=${this.node.name}`);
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
        if (targetRuntime.damagePos !== null) {
            targetRuntime.damagePos.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(targetNode, out);
    }
}
