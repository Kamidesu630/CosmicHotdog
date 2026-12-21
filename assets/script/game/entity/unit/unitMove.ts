import { _decorator, Vec3 } from 'cc';
import app from '../../../app';
import type { UnitController } from './unitController';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { FlowFieldState, FlowQueryStatus, MonsterNavigationMode } from '../../battle/systems/localFlowField/localFlowFieldTypes';
import { BattleUnitRuntime } from '../../battle/systems/unitRegistrySystem';
import type { UnitMovementSystem } from '../../battle/systems/unitMovementSystem';
import { UnitStats } from './unitStats';
import type { RadialCrowdAgent } from '../../battle/systems/radialCrowdSolver';

const { ccclass } = _decorator;

/** 通用单位移动组件，普通怪追击玩家时使用共享局部流场 */
@ccclass('UnitMove')
export class UnitMove extends BaseWindow {
    /** 普通怪代理间距倍率 */
    private readonly _crowdRadiusScale = 1.5;
    /** 分帧结果允许复用的最长时长 */
    private readonly _crowdResultLifetime = 0.35;
    /** 最近一轮已完成圈层的速度修正 */
    private readonly _crowdCorrection = new Vec3();
    /** 最近一次圈层结果对应的移动系统时间 */
    private _crowdResultTime = Number.NEGATIVE_INFINITY;
    /** 本次出生的避让组：普通敌人零、狼一、飞龙二、玩家召唤物三。 */
    private _crowdGroup = 0;
    /** 最长拦截预判时间 */
    private readonly _maxInterceptSeconds: number = 2;
    /** 最远拦截预判距离 */
    private readonly _maxInterceptDistance: number = 240;
    /** 是否正在移动 */
    private _isMoving: boolean = false;
    /** 当前登记的统一移动调度器 */
    private _registeredMovementSystem: UnitMovementSystem = null;
    /** 离屏单位移动累计时间 */
    private _offscreenMovementElapsed: number = 0;
    /** 追击时是否始终朝向目标 */
    private _faceTargetWhileMoving: boolean = false;
    /** 离屏单位移动更新间隔 */
    private readonly _offscreenMovementInterval: number = 1 / 30;
    /** 障碍通道复查间隔 */
    private readonly _directPathCheckInterval: number = 0.2;
    /** 缓存直追通道允许的端点位移 */
    private readonly _directPathAnchorRange: number = 16;
    /** 缓存直追通道允许的端点位移平方 */
    private readonly _directPathAnchorRangeSq: number = 16 * 16;
    /** 是否允许使用玩家中心局部流场 */
    private _localFlowNavigationEnabled: boolean = false;
    /** 当前追击目标是否为玩家 */
    private _playerFlowTargetActive: boolean = false;
    /** 当前是否位于 RVO 相机范围 */
    private _isInsideRvoCameraRange: boolean = true;
    /** 当前导航模式 */
    private _navigationMode: MonsterNavigationMode = MonsterNavigationMode.DIRECT;
    /** 当前直追通道是否已确认畅通 */
    private _directPathClear: boolean = false;
    /** 直追通道复查倒计时 */
    private _directPathCheckTimer: number = 0;
    /** 上次直追通道查询的障碍版本 */
    private _directPathNavigationRevision: number = -1;
    /** 上次直追通道查询的怪物坐标 */
    private readonly _directPathStartAnchor: Vec3 = new Vec3();
    /** 上次直追通道查询的目标坐标 */
    private readonly _directPathTargetAnchor: Vec3 = new Vec3();
    /** 追击时允许停止的攻击范围 */
    private _attackRange: number = 0;
    /** 当前移动目标世界坐标 */
    private readonly _targetWorldPosition: Vec3 = new Vec3();
    /** 玩家移动时的拦截目标世界坐标 */
    private readonly _interceptWorldPosition: Vec3 = new Vec3();
    /** 到达最终目标后的回调 */
    private _onArriveCallback: () => void = null;
    /** 关联的单位数值脚本 */
    public unitStats: UnitStats = null;
    /** 当前对象池生命周期对应的单位运行时 */
    private _unitRuntime: BattleUnitRuntime = null;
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
    /** 当前实际移动速度 */
    private readonly _currentVelocity: Vec3 = new Vec3();
    /** Recovery 目标世界坐标缓存 */
    private readonly _recoveryWorldPosition: Vec3 = new Vec3();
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

    /** 绑定本次对象池取出后新注册的单位运行时 */
    public bindUnitRuntime(runtime: BattleUnitRuntime) {
        this._unitRuntime = runtime;
        /** 出生时缓存分组，避免每帧重复读取配置。 */
        const data = this.unitStats.unitController.unitData;
        this._crowdGroup = this.unitStats.unitController.campId === 1 && data.brainTypeOverride === 'summon'
            ? 3 : data.behaviorType === 'wolf' ? 1 : data.flying === true ? 2 : 0;
    }

    /** 城市追击的下一处路口及受道路约束的实际落点。 */
    private readonly _cityWaypoint = new Vec3();
    /** 本次建筑绕行所追踪的目标位置。 */
    private readonly _cityRouteTarget = new Vec3();
    /** 还有未抵达的城市绕行拐点。 */
    private _cityWaypointActive = false;
    private readonly _cityMovePosition = new Vec3();

    /** 由统一调度器推进一次活跃移动 */
    public processMovement(deltaTime: number) {
        if (app.combatData.isEnemyRetreating && this.unitStats.unitController.campId === 2) {
            this.processSunriseFlee(deltaTime);
            return;
        }
        if (this.unitStats.unitController.isVisualCulled) {
            this._offscreenMovementElapsed += deltaTime;
            if (this._offscreenMovementElapsed < this._offscreenMovementInterval) {
                return;
            }
            deltaTime = this._offscreenMovementElapsed;
            this._offscreenMovementElapsed = 0;
        } else {
            this._offscreenMovementElapsed = 0;
        }
        if (app.combatData.battleEffectSystem.isUnitHardControlled(this.node)) {
            this.unitStats.unitController.forceStunIdleState();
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
        const useLocalFlow = this._localFlowNavigationEnabled
            && this._playerFlowTargetActive;
        /** 当前是否允许检查通往拦截点的直追通道 */
        const canCheckDirectPath = useLocalFlow
            && flowField.state === FlowFieldState.READY
            && flowField.shouldEnter(this._worldPosition)
            && this._navigationMode !== MonsterNavigationMode.RECOVER
            && this._navigationMode !== MonsterNavigationMode.RECOVER_FAILED;
        /** 本次直追通道使用的目标点 */
        const directTarget = canCheckDirectPath && targetDistance > this._attackRange + 10
            && this.buildInterceptWorldPosition(offsetX, offsetY, targetDistance)
            ? this._interceptWorldPosition
            : this._targetWorldPosition;
        /** 城市单位沿十字路网追击，离屏后使用相同的路缘边界。 */
        const roads = app.combatData.playerCollisionSystem.cityRoads;
        let movementTarget = this._targetWorldPosition;
        if (roads) {
            const radius = this.unitStats.size;
            if (roads.travelFraction(this._worldPosition.x, this._worldPosition.y,
                movementTarget.x, movementTarget.y, radius) < 1) {
                if (!this._cityWaypointActive
                    || Vec3.distance(this._worldPosition, this._cityWaypoint) < 1
                    || Vec3.distance(movementTarget, this._cityRouteTarget) >= 48
                    || roads.travelFraction(this._worldPosition.x, this._worldPosition.y,
                        this._cityWaypoint.x, this._cityWaypoint.y, radius) < 1) {
                    roads.nextWaypoint(this._worldPosition.x, this._worldPosition.y,
                        movementTarget.x, movementTarget.y, radius, this._cityWaypoint);
                    this._cityWaypoint.z = this._worldPosition.z;
                    this._cityRouteTarget.set(movementTarget);
                    this._cityWaypointActive = true;
                }
                movementTarget = this._cityWaypoint;
            } else {
                this._cityWaypointActive = false;
            }
            this.changeNavigationMode(MonsterNavigationMode.DIRECT);
            this._flowDirection.set(movementTarget).subtract(this._worldPosition).normalize();
        } else if (!useLocalFlow) {
            this.changeNavigationMode(MonsterNavigationMode.DIRECT);
            this._flowDirection.set(offsetX / targetDistance, offsetY / targetDistance, 0);
        } else if (canCheckDirectPath
            && this.isDirectPathAvailable(deltaTime, this.unitStats.speed, directTarget)) {
            this.changeNavigationMode(MonsterNavigationMode.DIRECT);
            /** 到拦截点的横向距离 */
            const directOffsetX = directTarget.x - this._worldPosition.x;
            /** 到拦截点的纵向距离 */
            const directOffsetY = directTarget.y - this._worldPosition.y;
            /** 到拦截点的距离 */
            const directDistance = Math.sqrt(directOffsetX * directOffsetX + directOffsetY * directOffsetY);
            this._flowDirection.set(directOffsetX / directDistance, directOffsetY / directDistance, 0);
        } else if (!this.resolveFlowDirection()) {
            return;
        }

        const moveSpeed = this.unitStats.speed;
        this._moveDirection.set(this._flowDirection).multiplyScalar(moveSpeed);
        // 避让不依赖玩家流场，追击骷髅兵等非玩家目标时同样保持间距。
        if (this._crowdGroup === 3 || this._localFlowNavigationEnabled || this._crowdGroup === 2) {
            // 召唤物数量较少，离屏跟随时也维持间距，敌群继续按相机范围裁剪。
            if (this._crowdGroup !== 3) {
                this._isInsideRvoCameraRange = app.combatData.battleVisualCullingSystem.isWorldPositionInsideRvoRange(
                    this._worldPosition, this._isInsideRvoCameraRange);
            }
            if (this._crowdGroup === 3 || this._isInsideRvoCameraRange) {
                this.applyRadialCrowdVelocity(this._moveDirection, deltaTime);
            }
        }

        this._nextWorldPosition.set(
            this._worldPosition.x + this._moveDirection.x * deltaTime,
            this._worldPosition.y + this._moveDirection.y * deltaTime,
            this._worldPosition.z,
        );

        /** 转弯时以拐点为本帧上限，防止一步越过。 */
        const remainingX = movementTarget.x - this._worldPosition.x;
        const remainingY = movementTarget.y - this._worldPosition.y;
        const remainingSq = remainingX * remainingX + remainingY * remainingY;
        if ((this._moveDirection.x * remainingX + this._moveDirection.y * remainingY) * deltaTime >= remainingSq) {
            this._nextWorldPosition.set(movementTarget);
        }

        if (this._navigationMode === MonsterNavigationMode.FLOW
            && !flowField.isWalkableAndReachable(this._nextWorldPosition)) {
            this._moveDirection.set(this._flowDirection).multiplyScalar(moveSpeed);
            this._nextWorldPosition.set(
                this._worldPosition.x + this._moveDirection.x * deltaTime,
                this._worldPosition.y + this._moveDirection.y * deltaTime,
                this._worldPosition.z,
            );
            if (!flowField.isWalkableAndReachable(this._nextWorldPosition)) {
                this.changeNavigationMode(MonsterNavigationMode.RECOVER);
                return;
            }
        }

        this.applyWorldPosition(this._nextWorldPosition);
        this.updateFacingByX(this._faceTargetWhileMoving ? offsetX : this._moveDirection.x);
        this._currentVelocity.set(this._moveDirection);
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

    /** 根据玩家实际速度求抵达攻击范围的拦截点 */
    private buildInterceptWorldPosition(offsetX: number, offsetY: number, targetDistance: number) {
        /** 玩家实际世界速度 */
        const heroVelocity = app.combatData.heroWorldVelocity;
        /** 玩家速度平方 */
        const heroSpeedSq = heroVelocity.x * heroVelocity.x + heroVelocity.y * heroVelocity.y;
        if (heroSpeedSq <= 0.0001) {
            return false;
        }
        /** 怪物移动速度 */
        const moveSpeed = this.unitStats.speed;
        /** 到达攻击范围的相遇方程二次项 */
        const a = heroSpeedSq - moveSpeed * moveSpeed;
        /** 到达攻击范围的相遇方程一次项 */
        const b = 2 * (offsetX * heroVelocity.x + offsetY * heroVelocity.y - moveSpeed * this._attackRange);
        /** 到达攻击范围的相遇方程常数项 */
        const c = targetDistance * targetDistance - this._attackRange * this._attackRange;
        /** 预计相遇时间；无正解时采用受限前瞻 */
        let interceptSeconds = this._maxInterceptSeconds;
        if (Math.abs(a) <= 0.0001) {
            if (b < 0) {
                interceptSeconds = -c / b;
            }
        } else {
            const discriminant = b * b - 4 * a * c;
            if (discriminant >= 0) {
                const root = Math.sqrt(discriminant);
                const firstTime = (-b - root) / (2 * a);
                const secondTime = (-b + root) / (2 * a);
                if (firstTime > 0 && secondTime > 0) {
                    interceptSeconds = Math.min(firstTime, secondTime);
                } else if (firstTime > 0) {
                    interceptSeconds = firstTime;
                } else if (secondTime > 0) {
                    interceptSeconds = secondTime;
                }
            }
        }
        /** 预测时间和距离均有限制，避免朝地图远处追逐 */
        interceptSeconds = Math.min(
            interceptSeconds,
            this._maxInterceptSeconds,
            this._maxInterceptDistance / Math.sqrt(heroSpeedSq),
        );
        this._interceptWorldPosition.set(
            this._targetWorldPosition.x + heroVelocity.x * interceptSeconds,
            this._targetWorldPosition.y + heroVelocity.y * interceptSeconds,
            this._targetWorldPosition.z,
        );
        return true;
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

    /** 错峰检查并复用安全的直追通道 */
    private isDirectPathAvailable(deltaTime: number, moveSpeed: number, directTarget: Vec3) {
        /** 当前障碍系统 */
        const collisionSystem = app.combatData.playerCollisionSystem;
        /** 当前障碍版本 */
        const navigationRevision = collisionSystem.navigationRevision;
        if (this._directPathNavigationRevision !== navigationRevision) {
            this._directPathNavigationRevision = navigationRevision;
            this._directPathClear = false;
            this._directPathCheckTimer = this._unitRuntime.unitId % 12
                * this._directPathCheckInterval / 12;
        }
        this._directPathCheckTimer -= deltaTime;
        if (!this._directPathClear && this._directPathCheckTimer > 0) {
            return false;
        }
        /** 怪物离上次查询位置的横向位移 */
        const startOffsetX = this._worldPosition.x - this._directPathStartAnchor.x;
        /** 怪物离上次查询位置的纵向位移 */
        const startOffsetY = this._worldPosition.y - this._directPathStartAnchor.y;
        /** 目标离上次查询位置的横向位移 */
        const targetOffsetX = directTarget.x - this._directPathTargetAnchor.x;
        /** 目标离上次查询位置的纵向位移 */
        const targetOffsetY = directTarget.y - this._directPathTargetAnchor.y;
        /** 直追通道缓存是否仍覆盖当前两端位置 */
        const anchorsInsideRange = startOffsetX * startOffsetX + startOffsetY * startOffsetY
            <= this._directPathAnchorRangeSq
            && targetOffsetX * targetOffsetX + targetOffsetY * targetOffsetY
            <= this._directPathAnchorRangeSq;
        if (this._directPathClear && anchorsInsideRange
            && moveSpeed * deltaTime <= this._directPathAnchorRange) {
            return true;
        }
        if (moveSpeed * deltaTime > this._directPathAnchorRange) {
            return false;
        }
        /** 通道半径包含怪物体积、端点位移和本帧移动余量 */
        const corridorRadius = this.unitStats.size + this._directPathAnchorRange * 2;
        this._directPathClear = collisionSystem.isDirectPathClear(
            this._worldPosition,
            directTarget,
            corridorRadius,
        );
        this._directPathStartAnchor.set(this._worldPosition);
        this._directPathTargetAnchor.set(directTarget);
        this._directPathCheckTimer = this._directPathCheckInterval;
        return this._directPathClear;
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
        if ((this.node.getComponent('UnitController') as UnitController).unitData.flying === true) {
            this.applyWorldPosition(this._nextWorldPosition);
            return true;
        }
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
        this._faceTargetWhileMoving = false;
        this.startMovement(targetWorldPosition, onArrive);
    }

    /** 向目标移动并在攻击范围内停止 */
    public moveToAttackRange(targetWorldPosition: Vec3, attackRange: number) {
        if (attackRange <= 0) {
            throw new Error(`[UnitMove] 攻击范围必须大于0: attackRange=${attackRange}`);
        }
        this._attackRange = attackRange;
        this._faceTargetWhileMoving = true;
        this.startMovement(targetWorldPosition);
    }

    /** 更新移动目标 */
    private startMovement(targetWorldPosition: Vec3, onArrive?: () => void) {
        this._targetWorldPosition.set(targetWorldPosition);
        const roads = app.combatData.playerCollisionSystem.cityRoads;
        if (roads) roads.snapToWalkable(targetWorldPosition.x, targetWorldPosition.y, this.unitStats.size, this._targetWorldPosition);
        if (onArrive !== undefined) {
            this._onArriveCallback = onArrive;
        }
        if (this._navigationMode === MonsterNavigationMode.RECOVER_FAILED) {
            this.changeNavigationMode(MonsterNavigationMode.DIRECT);
        }
        if (!this._isMoving) {
            this._isMoving = true;
            this._registeredMovementSystem = app.combatData.unitMovementSystem;
            this._registeredMovementSystem.registerMove(this);
        }
    }

    /** 立即按目标点朝向 */
    public faceTarget(targetWorldPosition: Vec3) {
        this.node.getWorldPosition(this._worldPosition);
        this.updateFacingByX(targetWorldPosition.x - this._worldPosition.x);
    }

    /** 立即停止当前移动 */
    public stop() {
        this.unregisterMovement();
        this._isMoving = false;
        this._onArriveCallback = null;
        this._attackRange = 0;
        this._faceTargetWhileMoving = false;
        this._offscreenMovementElapsed = 0;
        this._cityWaypointActive = false;
        this.changeNavigationMode(MonsterNavigationMode.DIRECT);
        this._currentVelocity.set(0, 0, 0);
        this._crowdCorrection.set(0, 0, 0);
        this.resetDirectPathCache();
    }

    /** 立即传送单位并同步战斗空间索引 */
    public teleportToWorldPosition(worldPosition: Vec3) {
        this.stop();
        this.applyWorldPosition(worldPosition, true);
    }

    /** 标记该单位是否使用普通怪局部流场 */
    public setLocalFlowNavigationEnabled(enabled: boolean) {
        if (this._localFlowNavigationEnabled === enabled) {
            return;
        }
        if (enabled) {
            this._navigationMode = MonsterNavigationMode.DIRECT;
        } else {
            this._navigationMode = MonsterNavigationMode.DIRECT;
        }
        this._localFlowNavigationEnabled = enabled;
        this.resetDirectPathCache();
    }

    /** 标记当前移动目标是否应由玩家中心流场接管 */
    public setPlayerFlowTargetActive(active: boolean) {
        if (this._playerFlowTargetActive && !active) {
            this.resetDirectPathCache();
        }
        this._playerFlowTargetActive = active;
        if (!active) {
            this.changeNavigationMode(MonsterNavigationMode.DIRECT);
        }
    }

    /** 将当前实际速度写入调用方缓存 */
    public writeCurrentVelocity(outVelocity: Vec3) {
        outVelocity.set(this._currentVelocity);
        return outVelocity;
    }

    /** 当前是否正在主动移动 */
    public get isMoving() {
        return this._isMoving;
    }

    /** 攻击或待机只应用统一圈层计算的分离量，不重复搜索邻居 */
    public processStationarySeparation(deltaTime: number) {
        if (this._isMoving || this._crowdCorrection.lengthSqr() <= 0.0001
            || !this.canApplyCrowdCorrection()) return;
        this.node.getWorldPosition(this._worldPosition);
        if (this._crowdGroup !== 3) {
            this._isInsideRvoCameraRange = app.combatData.battleVisualCullingSystem.isWorldPositionInsideRvoRange(
                this._worldPosition, this._isInsideRvoCameraRange);
            if (!this._isInsideRvoCameraRange) return;
        }
        this._nextWorldPosition.set(
            this._worldPosition.x + this._crowdCorrection.x * Math.min(deltaTime, 0.1),
            this._worldPosition.y + this._crowdCorrection.y * Math.min(deltaTime, 0.1),
            this._worldPosition.z,
        );
        if (this._crowdGroup === 2 || app.combatData.playerCollisionSystem.isDirectPathClear(
            this._worldPosition, this._nextWorldPosition, this.unitStats.size)) {
            this.applyWorldPosition(this._nextWorldPosition);
        }
    }

    /** 完成当前移动 */
    private completeMovement() {
        this.unregisterMovement();
        this._isMoving = false;
        this._playerFlowTargetActive = false;
        this._faceTargetWhileMoving = false;
        this._offscreenMovementElapsed = 0;
        this._cityWaypointActive = false;
        this._currentVelocity.set(0, 0, 0);
        this._crowdCorrection.set(0, 0, 0);
        const callback = this._onArriveCallback;
        this._onArriveCallback = null;
        if (callback !== null) {
            callback();
        }
    }

    /** 胜利退散绕过攻击、硬控和追击流场，持续沿玩家反方向移动 */
    private processSunriseFlee(deltaTime: number) {
        this.node.getWorldPosition(this._worldPosition);
        app.combatData.heroData.node.getWorldPosition(this._targetWorldPosition);
        this._moveDirection.set(this._worldPosition).subtract(this._targetWorldPosition);
        this._moveDirection.z = 0;
        // 完全重叠时按单位编号分散方向，避免零向量无法移动。
        if (this._moveDirection.lengthSqr() < 0.0001) {
            this._moveDirection.set(Math.cos(this._unitRuntime.unitId), Math.sin(this._unitRuntime.unitId), 0);
        }
        this._moveDirection.normalize();
        this._nextWorldPosition.set(this._moveDirection).multiplyScalar(this.unitStats.speed * deltaTime).add(this._worldPosition);
        this.applyWorldPosition(this._nextWorldPosition);
        this.updateFacingByX(this._moveDirection.x);
    }

    /** 应用世界坐标并刷新空间索引与排序 */
    private applyWorldPosition(worldPosition: Vec3, teleport = false) {
        const roads = app.combatData.playerCollisionSystem.cityRoads;
        if (roads) {
            /** 飞行、退散、击退和普通移动都受路缘限制，传送只约束落点。 */
            const origin = this.node.worldPosition;
            const radius = this.unitStats.size;
            if (teleport) roads.snapToWalkable(worldPosition.x, worldPosition.y, radius, this._cityMovePosition);
            else roads.constrainMovement(origin.x, origin.y, worldPosition.x, worldPosition.y, radius, this._cityMovePosition);
            this._cityMovePosition.z = worldPosition.z;
            worldPosition = this._cityMovePosition;
        }
        const parent = this.node.parent;
        if (parent !== null) {
            parent.inverseTransformPoint(this._nextLocalPosition, worldPosition);
            this.node.setPosition(this._nextLocalPosition);
        } else {
            this.node.setPosition(worldPosition);
        }
        this._worldPosition.set(worldPosition);
        app.combatData.unitRegistrySystem.updateUnitWorldPositionByRuntime(this._unitRuntime, this._worldPosition);
        app.combatData.sorting2DSystem.markSiblingOrderDirty(this.node);
    }

    /** 按移动方向更新2D左右朝向 */
    private updateFacingByX(directionX: number) {
        if (Math.abs(directionX) <= 0.000001) {
            return;
        }
        const scale = this.views['enemy'].scale;
        const absScaleX = Math.abs(scale.x);
        /** 当前目标朝向对应的水平缩放 */
        const nextScaleX = directionX > 0 ? absScaleX : -absScaleX;
        if (scale.x !== nextScaleX) {
            this.views['enemy'].setScale(nextScaleX, scale.y, scale.z);
        }
    }

    /** 重置对象池复用时的导航状态 */
    private resetNavigationRuntime() {
        this.unregisterMovement();
        this._crowdGroup = 0;
        this._isMoving = false;
        this._offscreenMovementElapsed = 0;
        this._faceTargetWhileMoving = false;
        this._isInsideRvoCameraRange = true;
        this.changeNavigationMode(MonsterNavigationMode.DIRECT);
        this._attackRange = 0;
        this._onArriveCallback = null;
        this._currentVelocity.set(0, 0, 0);
        this._crowdCorrection.set(0, 0, 0);
        this.resetDirectPathCache();
    }

    /** 清空对象池复用与目标切换留下的通道判定 */
    private resetDirectPathCache() {
        this._directPathClear = false;
        this._directPathCheckTimer = 0;
        this._directPathNavigationRevision = -1;
    }

    /** 从统一调度器移除当前移动单位 */
    private unregisterMovement() {
        if (this._registeredMovementSystem === null) {
            return;
        }
        this._registeredMovementSystem.unregisterMove(this);
        this._registeredMovementSystem = null;
    }

    protected onDestroy() {
        if (this._registeredMovementSystem !== null && this._registeredMovementSystem.isValid) {
            this.unregisterMovement();
        }
        super.onDestroy();
    }

    /** 切换导航模式 */
    private changeNavigationMode(nextMode: MonsterNavigationMode) {
        if (this._navigationMode === nextMode) {
            return;
        }
        this._navigationMode = nextMode;
    }

    /** 为玩家中心分帧避让写入当前出生的快照，施法与强控单位作为不可推动障碍 */
    public writeRadialCrowdAgent(agent: RadialCrowdAgent) {
        if (this._crowdGroup !== 3 && ((!this._localFlowNavigationEnabled && this._crowdGroup !== 2)
            || this.unitStats.unitController.unitType !== 'enemy' || this.unitStats.unitController.campId !== 2)
            || this.unitStats.isDead || !this.node.activeInHierarchy) return false;
        this.node.getWorldPosition(this._worldPosition);
        if (this._crowdGroup !== 3) {
            this._isInsideRvoCameraRange = app.combatData.battleVisualCullingSystem.isWorldPositionInsideRvoRange(
                this._worldPosition, this._isInsideRvoCameraRange);
            if (!this._isInsideRvoCameraRange) return false;
        }
        agent.id = this._unitRuntime.unitId;
        agent.group = this._crowdGroup;
        agent.x = this._worldPosition.x;
        agent.y = this._worldPosition.y;
        agent.radius = this.unitStats.size * this._crowdRadiusScale;
        agent.speed = this.unitStats.speed;
        agent.mobility = this.unitStats.unitController.isEnemySkillBehaviorLocked
            || app.combatData.battleEffectSystem.isUnitHardControlled(this.node)
            || app.combatData.battleEffectSystem.isUnitKnockedBack(this.node)
            ? 0 : this._isMoving ? 1 : 0.2;
        agent.preferredX = this._isMoving ? this._flowDirection.x * agent.speed : 0;
        agent.preferredY = this._isMoving ? this._flowDirection.y * agent.speed : 0;
        return true;
    }

    /** 接收已完成圈层的速度修正，由调用方校验跨帧出生身份 */
    public acceptRadialCrowdResult(agent: RadialCrowdAgent) {
        this._crowdCorrection.set(agent.correctionX, agent.correctionY, 0);
        this._crowdResultTime = app.combatData.unitMovementSystem.elapsedSeconds;
    }

    /** 仅对仍在普通追击或待机的单位应用有效修正，强制移动不受影响 */
    private canApplyCrowdCorrection() {
        return (this._localFlowNavigationEnabled || this._crowdGroup === 2 || this._crowdGroup === 3)
            && app.combatData.unitMovementSystem.elapsedSeconds - this._crowdResultTime <= this._crowdResultLifetime
            && !this.unitStats.unitController.isEnemySkillBehaviorLocked
            && !app.combatData.battleEffectSystem.isUnitHardControlled(this.node)
            && !app.combatData.battleEffectSystem.isUnitKnockedBack(this.node);
    }

    /** 在当前导航速度上叠加圈层修正，最终速度不超过单位移速 */
    private applyRadialCrowdVelocity(preferredVelocity: Vec3, deltaTime: number) {
        if (!this.canApplyCrowdCorrection() || this._crowdCorrection.lengthSqr() <= 0.0001) return;
        /** 未叠加避让时的导航横向速度 */
        const navigationVelocityX = preferredVelocity.x;
        /** 未叠加避让时的导航纵向速度 */
        const navigationVelocityY = preferredVelocity.y;
        preferredVelocity.add(this._crowdCorrection);
        /** 合成速度的长度平方 */
        const speedSq = preferredVelocity.lengthSqr();
        if (speedSq > this.unitStats.speed * this.unitStats.speed) {
            preferredVelocity.multiplyScalar(this.unitStats.speed / Math.sqrt(speedSq));
        }
        // 地面单位的绕行与分离仍验证地图障碍，飞龙保留原有飞行通行规则。
        this._nextWorldPosition.set(this._worldPosition).add(
            this._recoveryWorldPosition.set(preferredVelocity).multiplyScalar(deltaTime));
        if (this._crowdGroup !== 2 && !app.combatData.playerCollisionSystem.isDirectPathClear(
            this._worldPosition, this._nextWorldPosition, this.unitStats.size)) {
            // 避让将单位推向障碍时，优先沿原导航方向通过窄路，两条路径都阻塞才停止。
            this._nextWorldPosition.set(
                this._worldPosition.x + navigationVelocityX * deltaTime,
                this._worldPosition.y + navigationVelocityY * deltaTime,
                this._worldPosition.z,
            );
            if (app.combatData.playerCollisionSystem.isDirectPathClear(
                this._worldPosition, this._nextWorldPosition, this.unitStats.size)) {
                preferredVelocity.set(navigationVelocityX, navigationVelocityY, 0);
            } else {
                preferredVelocity.set(0, 0, 0);
            }
        }
    }
}
