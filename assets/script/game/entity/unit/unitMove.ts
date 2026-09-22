import { _decorator, Vec3 } from 'cc';
import app from '../../../app';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { FlowFieldState, FlowQueryStatus, MONSTER_DIRECT_CHASE_PERFORMANCE_TEST, MonsterNavigationMode } from '../../battle/systems/localFlowField/localFlowFieldTypes';
import { BattleUnitRuntime } from '../../battle/systems/unitRegistrySystem';
import { UnitStats } from './unitStats';

const { ccclass } = _decorator;

/** 通用单位移动组件，普通怪追击玩家时使用共享局部流场 */
@ccclass('UnitMove')
export class UnitMove extends BaseWindow {
    /** 邻居分离计算间隔 */
    private readonly _avoidanceInterval: number = 0.12;
    /** 邻居分离作用半径倍率 */
    private readonly _avoidanceRadiusScale: number = 2.2;
    /** 邻居分离权重 */
    private readonly _avoidanceWeight: number = 0.65;
    /** 邻居避障有效邻居数上限 */
    private readonly _maxAvoidanceNeighborCount: number = 30;
    /** 是否正在移动 */
    private _isMoving: boolean = false;
    /** 是否允许使用玩家中心局部流场 */
    private _localFlowNavigationEnabled: boolean = false;
    /** 当前追击目标是否为玩家 */
    private _playerFlowTargetActive: boolean = false;
    /** 外部系统请求的邻居分离开关 */
    private _avoidanceRequested: boolean = true;
    /** 当前导航模式 */
    private _navigationMode: MonsterNavigationMode = MonsterNavigationMode.DIRECT;
    /** 追击时允许停止的攻击范围 */
    private _attackRange: number = 0;
    /** 当前移动目标世界坐标 */
    private readonly _targetWorldPosition: Vec3 = new Vec3();
    /** 到达最终目标后的回调 */
    private _onArriveCallback: () => void = null;
    /** 关联的单位数值脚本 */
    public unitStats: UnitStats = null;
    /** 单位当前世界坐标缓存 */
    private readonly _worldPosition: Vec3 = new Vec3();
    /** 单位下一世界坐标缓存 */
    private readonly _nextWorldPosition: Vec3 = new Vec3();
    /** 单位下一本地坐标缓存 */
    private readonly _nextLocalPosition: Vec3 = new Vec3();
    /** 流场主方向缓存 */
    private readonly _flowDirection: Vec3 = new Vec3();
    /** 最终移动方向缓存 */
    private readonly _moveDirection: Vec3 = new Vec3();
    /** 邻居分离方向缓存 */
    private readonly _avoidanceDirection: Vec3 = new Vec3();
    /** 缓存的邻居分离方向 */
    private readonly _cachedAvoidanceDirection: Vec3 = new Vec3();
    /** 邻居世界坐标缓存 */
    private readonly _otherWorldPosition: Vec3 = new Vec3();
    /** Recovery 目标世界坐标缓存 */
    private readonly _recoveryWorldPosition: Vec3 = new Vec3();
    /** 邻居分离计时器 */
    private _avoidanceTimer: number = 0;

    constructor() {
        super();
        this.views['enemy'] = null;
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }

    private addListener() {
        this.resetNavigationRuntime();
    }

    protected update(deltaTime: number) {
        if (!app.commonModel.gameStatus || !this._isMoving) {
            return;
        }
        if (app.combatData.battleEffectSystem.isUnitKnockedBack(this.node)) {
            return;
        }

        this.node.getWorldPosition(this._worldPosition);
        const offsetX = this._targetWorldPosition.x - this._worldPosition.x;
        const offsetY = this._targetWorldPosition.y - this._worldPosition.y;
        const targetDistance = Math.sqrt(offsetX * offsetX + offsetY * offsetY);
        if (targetDistance <= this._attackRange || targetDistance <= 0.0001) {
            this.completeMovement();
            return;
        }

        const flowField = app.combatData.localFlowFieldManager;
        const useLocalFlow = !MONSTER_DIRECT_CHASE_PERFORMANCE_TEST
            && this._localFlowNavigationEnabled
            && this._playerFlowTargetActive;
        if (!useLocalFlow) {
            this.changeNavigationMode(MonsterNavigationMode.DIRECT);
            this._flowDirection.set(offsetX / targetDistance, offsetY / targetDistance, 0);
        } else if (!this.resolveFlowDirection()) {
            return;
        }

        this._moveDirection.set(this._flowDirection);
        if (!MONSTER_DIRECT_CHASE_PERFORMANCE_TEST
            && this._navigationMode === MonsterNavigationMode.FLOW
            && this._avoidanceRequested) {
            const avoidanceDirection = this.computeAvoidanceDirection(deltaTime);
            if (avoidanceDirection !== null) {
                this._moveDirection.x += avoidanceDirection.x * this._avoidanceWeight;
                this._moveDirection.y += avoidanceDirection.y * this._avoidanceWeight;
                const adjustedLength = this._moveDirection.length();
                if (adjustedLength > 0.0001) {
                    this._moveDirection.multiplyScalar(1 / adjustedLength);
                } else {
                    this._moveDirection.set(this._flowDirection);
                }
            }
        }

        const moveDistance = this.unitStats.speed * deltaTime;
        this._nextWorldPosition.set(
            this._worldPosition.x + this._moveDirection.x * moveDistance,
            this._worldPosition.y + this._moveDirection.y * moveDistance,
            this._worldPosition.z,
        );

        if (moveDistance >= targetDistance) {
            this._nextWorldPosition.set(this._targetWorldPosition);
        }

        if (this._navigationMode === MonsterNavigationMode.FLOW
            && !flowField.isWalkableAndReachable(this._nextWorldPosition)) {
            this._moveDirection.set(this._flowDirection);
            this._nextWorldPosition.set(
                this._worldPosition.x + this._flowDirection.x * moveDistance,
                this._worldPosition.y + this._flowDirection.y * moveDistance,
                this._worldPosition.z,
            );
            if (!flowField.isWalkableAndReachable(this._nextWorldPosition)) {
                this.changeNavigationMode(MonsterNavigationMode.RECOVER);
                return;
            }
        }

        this.applyWorldPosition(this._nextWorldPosition);
        this.updateFacingByDirection(this._moveDirection);
    }

    /** 解析本帧局部流场方向与导航模式切换 */
    private resolveFlowDirection() {
        const flowField = app.combatData.localFlowFieldManager;
        if (this._navigationMode === MonsterNavigationMode.DIRECT) {
            if (!flowField.shouldEnter(this._worldPosition) || flowField.state !== FlowFieldState.READY) {
                this.setDirectDirection();
                return true;
            }
            this.changeNavigationMode(flowField.isWalkableAndReachable(this._worldPosition)
                ? MonsterNavigationMode.FLOW
                : MonsterNavigationMode.RECOVER);
        }

        if (this._navigationMode === MonsterNavigationMode.RECOVER) {
            if (flowField.findNearestValidPosition(this._worldPosition, this._recoveryWorldPosition)) {
                this.applyWorldPosition(this._recoveryWorldPosition);
                this._worldPosition.set(this._recoveryWorldPosition);
                this.changeNavigationMode(MonsterNavigationMode.FLOW);
            } else {
                this.changeNavigationMode(MonsterNavigationMode.RECOVER_FAILED);
                console.warn(`[UnitMove] 局部流场脱困失败: node=${this.node.name}`);
                return false;
            }
        }

        if (this._navigationMode === MonsterNavigationMode.RECOVER_FAILED) {
            return false;
        }
        if (flowField.shouldExit(this._worldPosition)) {
            this.changeNavigationMode(MonsterNavigationMode.DIRECT);
            this.setDirectDirection();
            return true;
        }

        const queryStatus = flowField.queryDirection(this._worldPosition, this._flowDirection);
        if (queryStatus === FlowQueryStatus.VALID_DIRECTION) {
            return true;
        }
        if (queryStatus === FlowQueryStatus.AT_TARGET) {
            this.setDirectDirection();
            return true;
        }
        if (queryStatus === FlowQueryStatus.FLOW_NOT_READY) {
            this.changeNavigationMode(MonsterNavigationMode.DIRECT);
            this.setDirectDirection();
            return true;
        }
        this.changeNavigationMode(MonsterNavigationMode.RECOVER);
        return false;
    }

    /** 设置无地形查询的直接追击方向 */
    private setDirectDirection() {
        const offsetX = this._targetWorldPosition.x - this._worldPosition.x;
        const offsetY = this._targetWorldPosition.y - this._worldPosition.y;
        const distance = Math.sqrt(offsetX * offsetX + offsetY * offsetY);
        if (distance <= 0.0001) {
            this._flowDirection.set(0, 0, 0);
            return;
        }
        this._flowDirection.set(offsetX / distance, offsetY / distance, 0);
    }

    /** 执行一次受现有地图碰撞约束的击退位移 */
    public moveByKnockback(direction: Vec3, distance: number) {
        if (distance <= 0) {
            throw new Error(`[UnitMove] 击退距离必须大于0: distance=${distance}`);
        }
        this.node.getWorldPosition(this._worldPosition);
        this._nextWorldPosition.set(
            this._worldPosition.x + direction.x * distance,
            this._worldPosition.y + direction.y * distance,
            this._worldPosition.z,
        );
        app.combatData.playerCollisionSystem.resolveWorldMovement(
            this._worldPosition,
            this._nextWorldPosition,
            this.unitStats.size,
            this._nextWorldPosition,
        );
        if (this._nextWorldPosition.equals(this._worldPosition)) {
            return false;
        }
        this.applyWorldPosition(this._nextWorldPosition);
        return true;
    }

    /** 移动到指定世界坐标 */
    public moveTo(targetWorldPosition: Vec3, onArrive?: () => void) {
        this._attackRange = 0;
        this.startMovement(targetWorldPosition, onArrive);
    }

    /** 向目标移动并在攻击范围内停止 */
    public moveToAttackRange(targetWorldPosition: Vec3, attackRange: number) {
        if (attackRange <= 0) {
            throw new Error(`[UnitMove] 攻击范围必须大于0: attackRange=${attackRange}`);
        }
        this._attackRange = attackRange;
        this.startMovement(targetWorldPosition);
    }

    /** 更新移动目标 */
    private startMovement(targetWorldPosition: Vec3, onArrive?: () => void) {
        this._targetWorldPosition.set(targetWorldPosition);
        if (onArrive !== undefined) {
            this._onArriveCallback = onArrive;
        }
        if (this._navigationMode === MonsterNavigationMode.RECOVER_FAILED) {
            this.changeNavigationMode(MonsterNavigationMode.DIRECT);
        }
        this._isMoving = true;
    }

    /** 立即按目标点朝向 */
    public faceTarget(targetWorldPosition: Vec3) {
        this.node.getWorldPosition(this._worldPosition);
        this._moveDirection.set(
            targetWorldPosition.x - this._worldPosition.x,
            targetWorldPosition.y - this._worldPosition.y,
            0,
        );
        this.updateFacingByDirection(this._moveDirection);
    }

    /** 平滑朝向入口，当前2D表现仅需要更新左右翻转 */
    public faceTargetSmooth(targetWorldPosition: Vec3) {
        this.faceTarget(targetWorldPosition);
    }

    /** 立即停止当前移动 */
    public stop() {
        this._isMoving = false;
        this._onArriveCallback = null;
        this._attackRange = 0;
        this.changeNavigationMode(MonsterNavigationMode.DIRECT);
        this._avoidanceTimer = 0;
        this._cachedAvoidanceDirection.set(0, 0, 0);
    }

    /** 立即传送单位并同步战斗空间索引 */
    public teleportToWorldPosition(worldPosition: Vec3) {
        this.stop();
        this.applyWorldPosition(worldPosition);
    }

    /** 标记该单位是否使用普通怪局部流场 */
    public setLocalFlowNavigationEnabled(enabled: boolean) {
        if (MONSTER_DIRECT_CHASE_PERFORMANCE_TEST) {
            this._localFlowNavigationEnabled = false;
            this._navigationMode = MonsterNavigationMode.DIRECT;
            return;
        }
        if (this._localFlowNavigationEnabled === enabled) {
            return;
        }
        if (enabled) {
            this._navigationMode = MonsterNavigationMode.DIRECT;
            app.combatData.localFlowFieldManager.registerMonsterMode(MonsterNavigationMode.DIRECT);
        } else {
            app.combatData.localFlowFieldManager.unregisterMonsterMode(this._navigationMode);
            this._navigationMode = MonsterNavigationMode.DIRECT;
        }
        this._localFlowNavigationEnabled = enabled;
    }

    /** 标记当前移动目标是否应由玩家中心流场接管 */
    public setPlayerFlowTargetActive(active: boolean) {
        this._playerFlowTargetActive = active;
        if (!active) {
            this.changeNavigationMode(MonsterNavigationMode.DIRECT);
        }
    }

    /** 控制邻居分离计算开关 */
    public setAvoidanceEnabled(enabled: boolean) {
        if (this._avoidanceRequested === enabled) {
            return;
        }
        this._avoidanceRequested = enabled;
        this._avoidanceTimer = 0;
        this._cachedAvoidanceDirection.set(0, 0, 0);
    }

    /** 完成当前移动 */
    private completeMovement() {
        this._isMoving = false;
        this._playerFlowTargetActive = false;
        const callback = this._onArriveCallback;
        this._onArriveCallback = null;
        if (callback !== null) {
            callback();
        }
    }

    /** 应用世界坐标并刷新空间索引与排序 */
    private applyWorldPosition(worldPosition: Vec3) {
        const parent = this.node.parent;
        if (parent !== null) {
            parent.inverseTransformPoint(this._nextLocalPosition, worldPosition);
            this.node.setPosition(this._nextLocalPosition);
        } else {
            this.node.setPosition(worldPosition);
        }
        this.node.getWorldPosition(this._worldPosition);
        app.combatData.unitRegistrySystem.updateUnitWorldPositionByNode(this.node, this._worldPosition);
        app.combatData.sorting2DSystem.markSiblingOrderDirty(this.node);
    }

    /** 按移动方向更新2D左右朝向 */
    private updateFacingByDirection(direction: Vec3) {
        if (Math.abs(direction.x) <= 0.000001) {
            return;
        }
        const scale = this.views['enemy'].scale;
        const absScaleX = Math.abs(scale.x);
        this.views['enemy'].setScale(direction.x > 0 ? absScaleX : -absScaleX, scale.y, scale.z);
    }

    /** 重置对象池复用时的导航状态 */
    private resetNavigationRuntime() {
        this._isMoving = false;
        this._avoidanceRequested = true;
        this.changeNavigationMode(MonsterNavigationMode.DIRECT);
        this._attackRange = 0;
        this._onArriveCallback = null;
        this._avoidanceTimer = 0;
        this._cachedAvoidanceDirection.set(0, 0, 0);
    }

    /** 切换导航模式并同步实时统计 */
    private changeNavigationMode(nextMode: MonsterNavigationMode) {
        if (this._navigationMode === nextMode) {
            return;
        }
        if (this._localFlowNavigationEnabled) {
            app.combatData.localFlowFieldManager.changeMonsterMode(this._navigationMode, nextMode);
        }
        this._navigationMode = nextMode;
    }

    /** 计算邻居分离方向 */
    private computeAvoidanceDirection(deltaTime: number): Vec3 | null {
        this._avoidanceTimer -= deltaTime;
        if (this._avoidanceTimer > 0) {
            return this._cachedAvoidanceDirection.lengthSqr() > 0.000001 ? this._cachedAvoidanceDirection : null;
        }
        this._avoidanceTimer = this._avoidanceInterval;
        this.node.getWorldPosition(this._worldPosition);
        const selfSize = this.unitStats.size;
        const queryRadius = selfSize * this._avoidanceRadiusScale * 2;
        const queryRadiusSq = queryRadius * queryRadius;
        this._avoidanceDirection.set(0, 0, 0);
        const selfRuntime = app.combatData.unitRegistrySystem.getUnitByNode(this.node);
        if (selfRuntime === null) {
            throw new Error('[UnitMove] 当前单位未注册到单位系统，无法执行邻居分离');
        }
        const sameTypeUnits = app.combatData.unitRegistrySystem.getUnitsByTypeNearWorldPosition(
            this._worldPosition,
            queryRadius,
            selfRuntime.unitType,
        ) as BattleUnitRuntime[];
        let neighborCount = 0;
        for (let i = 0; i < sameTypeUnits.length; i++) {
            const runtime = sameTypeUnits[i];
            if (runtime.node === this.node || !runtime.node.active) {
                continue;
            }
            app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(runtime.node, this._otherWorldPosition);
            const deltaX = this._worldPosition.x - this._otherWorldPosition.x;
            const deltaY = this._worldPosition.y - this._otherWorldPosition.y;
            const distanceSq = deltaX * deltaX + deltaY * deltaY;
            if (distanceSq <= 0.0001 || distanceSq > queryRadiusSq) {
                continue;
            }
            const distance = Math.sqrt(distanceSq);
            const separationRadius = (selfSize + (runtime.stats as UnitStats).size) * this._avoidanceRadiusScale;
            if (distance >= separationRadius) {
                continue;
            }
            const weight = (separationRadius - distance) / separationRadius;
            this._avoidanceDirection.x += deltaX / distance * weight;
            this._avoidanceDirection.y += deltaY / distance * weight;
            neighborCount += 1;
            if (neighborCount > this._maxAvoidanceNeighborCount) {
                this._cachedAvoidanceDirection.set(0, 0, 0);
                return null;
            }
        }
        if (neighborCount === 0) {
            this._cachedAvoidanceDirection.set(0, 0, 0);
            return null;
        }
        this._avoidanceDirection.multiplyScalar(1 / neighborCount);
        const length = this._avoidanceDirection.length();
        if (length <= 0.0001) {
            this._cachedAvoidanceDirection.set(0, 0, 0);
            return null;
        }
        this._cachedAvoidanceDirection.set(this._avoidanceDirection).multiplyScalar(1 / length);
        return this._cachedAvoidanceDirection;
    }
}
