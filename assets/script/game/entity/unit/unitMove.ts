import { _decorator, Vec3 } from 'cc';
import app from '../../../app';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { FlowFieldState, FlowQueryStatus, MonsterNavigationMode } from '../../battle/systems/localFlowField/localFlowFieldTypes';
import { BattleUnitRuntime } from '../../battle/systems/unitRegistrySystem';
import type { UnitMovementSystem } from '../../battle/systems/unitMovementSystem';
import type { CrowdRvoCandidate, CrowdRvoGroup } from '../../battle/systems/crowdRvoGroups';
import { UNIT_RVO_AVOIDANCE_ENABLED } from '../../battle/systems/crowdRvoGroups';
import { UnitStats } from './unitStats';

const { ccclass } = _decorator;

/** RVO 微转向角度余弦表 */
const RVO_MICRO_ANGLE_COS = new Float32Array([
    Math.cos(Math.PI / 36),
    Math.cos(Math.PI / 18),
    Math.cos(Math.PI / 12),
]);
/** RVO 微转向角度正弦表 */
const RVO_MICRO_ANGLE_SIN = new Float32Array([
    Math.sin(Math.PI / 36),
    Math.sin(Math.PI / 18),
    Math.sin(Math.PI / 12),
]);
/** RVO 全方向采样余弦表 */
const RVO_DIRECTION_COS = new Float32Array(16);
/** RVO 全方向采样正弦表 */
const RVO_DIRECTION_SIN = new Float32Array(16);
for (let directionIndex = 0; directionIndex < 16; directionIndex++) {
    const angle = directionIndex * Math.PI * 2 / 16;
    RVO_DIRECTION_COS[directionIndex] = Math.cos(angle);
    RVO_DIRECTION_SIN[directionIndex] = Math.sin(angle);
}

/** 通用单位移动组件，普通怪追击玩家时使用共享局部流场 */
@ccclass('UnitMove')
export class UnitMove extends BaseWindow {
    /** RVO 安全速度刷新间隔 */
    private readonly _rvoUpdateInterval: number = 0.1;
    /** RVO 预测时间范围 */
    private readonly _rvoTimeHorizon: number = 0.8;
    /** RVO 邻居搜索半径倍率 */
    private readonly _rvoNeighborRadiusScale: number = 7;
    /** RVO 最多参与求解的最近邻数量 */
    private readonly _rvoMaxNeighborCount: number = 12;
    /** RVO 圆形代理间距倍率 */
    private readonly _rvoRadiusScale: number = 1.25;
    /** 多成员代理允许有限交叠，避免包围圆互推过强 */
    private readonly _crowdGroupRadiusScale: number = 0.75;
    /** 最长拦截预判时间 */
    private readonly _maxInterceptSeconds: number = 2;
    /** 最远拦截预判距离 */
    private readonly _maxInterceptDistance: number = 240;
    /** RVO 方向采样数量 */
    private readonly _rvoDirectionSampleCount: number = 16;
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
    /** 缓存的 RVO 安全速度 */
    private readonly _cachedRvoVelocity: Vec3 = new Vec3();
    /** RVO 完全重叠恢复方向 */
    private readonly _rvoEscapeDirection: Vec3 = new Vec3();
    /** RVO 同向绕行的固定侧向 */
    private _rvoPassingSide: number = 1;
    /** 本次 RVO 求解是否需要主动错开纵向队列 */
    private _rvoSideBiasActive: boolean = false;
    /** RVO 邻居查询复用列表 */
    private readonly _rvoQueryRuntimeList: BattleUnitRuntime[] = [];
    /** RVO 最近邻运行时缓存 */
    private readonly _rvoNeighborRuntimeList: Array<BattleUnitRuntime | CrowdRvoGroup> = [];
    /** 小组代理邻居查询复用列表 */
    private readonly _rvoQueryGroupList: CrowdRvoGroup[] = [];
    /** 当前临时避让小组 */
    private _crowdRvoGroup: CrowdRvoGroup = null;
    /** 小组求解时暂存个体世界坐标 */
    private readonly _savedIndividualWorldPosition: Vec3 = new Vec3();
    /** 小组求解时暂存个体实际速度 */
    private readonly _savedIndividualVelocity: Vec3 = new Vec3();
    /** 小组求解时可修改的期望速度副本 */
    private readonly _groupSolvePreferredVelocity: Vec3 = new Vec3();
    /** RVO 最近邻距离平方缓存 */
    private readonly _rvoNeighborDistanceSqList: number[] = [];
    /** RVO 邻居横向相对坐标缓存 */
    private readonly _rvoNeighborOffsetXList: number[] = [];
    /** RVO 邻居纵向相对坐标缓存 */
    private readonly _rvoNeighborOffsetYList: number[] = [];
    /** RVO 邻居横向速度缓存 */
    private readonly _rvoNeighborVelocityXList: number[] = [];
    /** RVO 邻居纵向速度缓存 */
    private readonly _rvoNeighborVelocityYList: number[] = [];
    /** RVO 邻居合并半径缓存 */
    private readonly _rvoNeighborRadiusList: number[] = [];
    /** RVO 邻居合并半径平方缓存 */
    private readonly _rvoNeighborRadiusSqList: number[] = [];
    /** RVO 邻居当前距离平方缓存 */
    private readonly _rvoNeighborOffsetSqList: number[] = [];
    /** RVO 邻居互惠速度中心横坐标缓存 */
    private readonly _rvoNeighborReciprocalXList: number[] = [];
    /** RVO 邻居互惠速度中心纵坐标缓存 */
    private readonly _rvoNeighborReciprocalYList: number[] = [];
    /** RVO 未重叠近邻下标缓存，重叠近邻的固定惩罚不影响速度排序 */
    private readonly _rvoNonOverlappingNeighborIndexList: number[] = [];
    /** 本次 RVO 首选方向横坐标 */
    private _rvoPreferredDirectionX: number = 0;
    /** 本次 RVO 首选方向纵坐标 */
    private _rvoPreferredDirectionY: number = 0;
    /** 本次 RVO 首选速度平方的安全分母 */
    private _rvoPreferredSpeedDenominator: number = 1;
    /** 本次 RVO 首选速度的安全分母 */
    private _rvoPreferredSpeedSafe: number = 1;
    /** 邻居世界坐标缓存 */
    private readonly _otherWorldPosition: Vec3 = new Vec3();
    /** Recovery 目标世界坐标缓存 */
    private readonly _recoveryWorldPosition: Vec3 = new Vec3();
    /** RVO 安全速度刷新计时器 */
    private _rvoUpdateTimer: number = 0;
    /** 是否已经安排首次 RVO 错峰更新 */
    private _rvoFirstUpdateScheduled: boolean = false;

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
    }

    /** 写入当前怪物参与临时分组所需的导航数据 */
    public writeCrowdRvoCandidate(out: CrowdRvoCandidate) {
        if (!this._isMoving || !this._localFlowNavigationEnabled || !this._playerFlowTargetActive
            || !this._isInsideRvoCameraRange || this._flowDirection.lengthSqr() < 0.5) {
            return false;
        }
        this.node.getWorldPosition(out.position);
        out.preferredVelocity.set(this._flowDirection).multiplyScalar(this.unitStats.speed);
        out.currentVelocity.set(this._currentVelocity);
        out.radius = this.unitStats.size;
        out.unitId = this._unitRuntime.unitId;
        return true;
    }

    /** 写入怪物当前位置，供小组计算代理覆盖范围 */
    public writeCrowdWorldPosition(out: Vec3) {
        this.readRuntimeWorldPosition(this._unitRuntime, out);
    }

    /** 绑定本轮临时避让小组 */
    public setCrowdRvoGroup(group: CrowdRvoGroup) {
        this._crowdRvoGroup = group;
    }

    /** 当前临时避让小组 */
    public get crowdRvoGroup() {
        return this._crowdRvoGroup;
    }

    /** 由统一调度器推进一次活跃移动 */
    public processMovement(deltaTime: number) {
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
        if (!useLocalFlow) {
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
        if (UNIT_RVO_AVOIDANCE_ENABLED && this._localFlowNavigationEnabled
            && this._playerFlowTargetActive) {
            this._isInsideRvoCameraRange = app.combatData.battleVisualCullingSystem.isWorldPositionInsideRvoRange(
                this._worldPosition,
                this._isInsideRvoCameraRange,
            );
            if (this._isInsideRvoCameraRange) {
                this.computeRvoVelocity(deltaTime, this._moveDirection);
            }
        }

        this._nextWorldPosition.set(
            this._worldPosition.x + this._moveDirection.x * deltaTime,
            this._worldPosition.y + this._moveDirection.y * deltaTime,
            this._worldPosition.z,
        );

        const forwardDistance = (this._moveDirection.x * offsetX + this._moveDirection.y * offsetY)
            / targetDistance * deltaTime;
        if (forwardDistance >= targetDistance) {
            this._nextWorldPosition.set(this._targetWorldPosition);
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
        this.changeNavigationMode(MonsterNavigationMode.DIRECT);
        this._rvoUpdateTimer = 0;
        this._rvoFirstUpdateScheduled = false;
        this._currentVelocity.set(0, 0, 0);
        this._cachedRvoVelocity.set(0, 0, 0);
        this.resetDirectPathCache();
    }

    /** 立即传送单位并同步战斗空间索引 */
    public teleportToWorldPosition(worldPosition: Vec3) {
        this.stop();
        this.applyWorldPosition(worldPosition);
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
        if (!enabled && this._crowdRvoGroup !== null) {
            this._registeredMovementSystem.crowdRvoGroups.removeMove(this);
        }
        this.resetDirectPathCache();
    }

    /** 标记当前移动目标是否应由玩家中心流场接管 */
    public setPlayerFlowTargetActive(active: boolean) {
        if (this._playerFlowTargetActive && !active) {
            this.resetDirectPathCache();
            if (this._crowdRvoGroup !== null) {
                this._registeredMovementSystem.crowdRvoGroups.removeMove(this);
            }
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

    /** 完成当前移动 */
    private completeMovement() {
        this.unregisterMovement();
        this._isMoving = false;
        this._playerFlowTargetActive = false;
        this._faceTargetWhileMoving = false;
        this._offscreenMovementElapsed = 0;
        this._currentVelocity.set(0, 0, 0);
        this._cachedRvoVelocity.set(0, 0, 0);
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
        this._isMoving = false;
        this._offscreenMovementElapsed = 0;
        this._faceTargetWhileMoving = false;
        this._isInsideRvoCameraRange = true;
        this.changeNavigationMode(MonsterNavigationMode.DIRECT);
        this._attackRange = 0;
        this._onArriveCallback = null;
        this._rvoUpdateTimer = 0;
        this._rvoFirstUpdateScheduled = false;
        this._currentVelocity.set(0, 0, 0);
        this._cachedRvoVelocity.set(0, 0, 0);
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

    /** 计算并缓存 RVO 安全速度 */
    private computeRvoVelocity(deltaTime: number, preferredVelocity: Vec3) {
        /** 当前单位的临时避让代理 */
        const group = this._crowdRvoGroup;
        if (group !== null) {
            /** 当前单位的期望速度大小 */
            const preferredSpeed = preferredVelocity.length();
            /** 小组的期望速度大小 */
            const groupSpeed = group.preferredVelocity.length();
            /** 当前方向与小组方向的相似度 */
            const directionDot = Vec3.dot(preferredVelocity, group.preferredVelocity)
                / (preferredSpeed * groupSpeed);
            if (preferredSpeed > 0.0001 && groupSpeed > 0.0001
                && directionDot >= this._registeredMovementSystem.crowdRvoGroups.stayDirectionDot
                && Math.abs(preferredSpeed - groupSpeed) <= Math.max(preferredSpeed, groupSpeed)
                    * this._registeredMovementSystem.crowdRvoGroups.staySpeedTolerance) {
                if (!group.solved) {
                    this.solveCrowdGroupRvo(group);
                }
                preferredVelocity.x += group.safeVelocity.x - group.preferredVelocity.x;
                preferredVelocity.y += group.safeVelocity.y - group.preferredVelocity.y;
                /** 应用共享修正后的速度大小 */
                const correctedSpeed = preferredVelocity.length();
                if (correctedSpeed > preferredSpeed) {
                    preferredVelocity.multiplyScalar(preferredSpeed / correctedSpeed);
                }
                this.applyCrowdMemberSeparation(group, preferredVelocity, preferredSpeed);
                return;
            }
            /** 障碍两侧导航方向分离时立即改用独立求解 */
            this._registeredMovementSystem.crowdRvoGroups.removeMove(this);
        }
        this._rvoUpdateTimer -= deltaTime;
        if (this._rvoUpdateTimer > 0) {
            preferredVelocity.set(this._cachedRvoVelocity);
            return;
        }
        const selfRuntime = this._unitRuntime;
        if (!this._rvoFirstUpdateScheduled) {
            this._rvoFirstUpdateScheduled = true;
            this._rvoUpdateTimer = selfRuntime.unitId % 6 * this._rvoUpdateInterval / 6;
            this._cachedRvoVelocity.set(preferredVelocity);
            if (this._rvoUpdateTimer > 0) {
                return;
            }
        }
        this._rvoUpdateTimer = this._rvoUpdateInterval;
        const selfSize = this.unitStats.size;
        const preferredSpeed = preferredVelocity.length();
        const queryRadius = Math.max(
            selfSize * this._rvoNeighborRadiusScale,
            preferredSpeed * this._rvoTimeHorizon + selfSize * 2,
        );
        const queryRadiusSq = queryRadius * queryRadius;
        const sameTypeUnits = app.combatData.unitRegistrySystem.getRvoNeighborsNearWorldPosition(
            this._worldPosition,
            queryRadius,
            selfRuntime.unitType,
            this._rvoQueryRuntimeList,
        );
        this._rvoNeighborRuntimeList.length = 0;
        this._rvoNeighborDistanceSqList.length = 0;
        for (let i = 0; i < sameTypeUnits.length; i++) {
            const runtime = sameTypeUnits[i];
            if (runtime.node === this.node || !runtime.node.active) {
                continue;
            }
            this.readRuntimeWorldPosition(runtime, this._otherWorldPosition);
            const deltaX = this._worldPosition.x - this._otherWorldPosition.x;
            const deltaY = this._worldPosition.y - this._otherWorldPosition.y;
            const distanceSq = deltaX * deltaX + deltaY * deltaY;
            if (distanceSq > queryRadiusSq) {
                continue;
            }
            this.insertNearestRvoNeighbor(runtime, distanceSq);
        }
        if (this._rvoNeighborRuntimeList.length === 0) {
            this._cachedRvoVelocity.set(preferredVelocity);
            return;
        }
        this.prepareRvoNeighborData(selfRuntime.unitId, selfSize);
        this.applyCrowdFlankDirection(preferredVelocity, preferredSpeed);
        this.solveRvoVelocity(preferredVelocity, preferredSpeed);
        preferredVelocity.set(this._cachedRvoVelocity);
    }

    /** 复用现有 RVO 采样器对小组代理进行一次求解 */
    private solveCrowdGroupRvo(group: CrowdRvoGroup) {
        group.solved = true;
        this._savedIndividualWorldPosition.set(this._worldPosition);
        this._savedIndividualVelocity.set(this._currentVelocity);
        this._worldPosition.set(group.position);
        this._currentVelocity.set(group.currentVelocity);
        /** 小组的期望速度大小 */
        const preferredSpeed = group.preferredVelocity.length();
        /** 包含最大代理尺寸的邻居查询半径 */
        const queryRadius = preferredSpeed * this._rvoTimeHorizon + group.radius
            + this._registeredMovementSystem.crowdRvoGroups.maxGroupRadius;
        /** 邻居查询半径平方 */
        const queryRadiusSq = queryRadius * queryRadius;
        /** 附近的小组代理 */
        const neighbors = this._registeredMovementSystem.crowdRvoGroups.queryGroups(
            group, queryRadius, this._rvoQueryGroupList);
        this._rvoNeighborRuntimeList.length = 0;
        this._rvoNeighborDistanceSqList.length = 0;
        /** 按中心距离选择最近的小组 */
        for (const neighbor of neighbors) {
            /** 邻组中心的横向偏移 */
            const dx = neighbor.position.x - group.position.x;
            /** 邻组中心的纵向偏移 */
            const dy = neighbor.position.y - group.position.y;
            /** 邻组中心距离平方 */
            const distanceSq = dx * dx + dy * dy;
            if (distanceSq <= queryRadiusSq) {
                this.insertNearestRvoNeighbor(neighbor, distanceSq);
            }
        }
        if (this._rvoNeighborRuntimeList.length === 0) {
            group.safeVelocity.set(group.preferredVelocity);
        } else {
            this.prepareRvoNeighborData(group.id, group.radius, group.members.length);
            this._groupSolvePreferredVelocity.set(group.preferredVelocity);
            this.applyCrowdFlankDirection(this._groupSolvePreferredVelocity, preferredSpeed);
            this.solveRvoVelocity(this._groupSolvePreferredVelocity, preferredSpeed);
            group.safeVelocity.set(this._cachedRvoVelocity);
        }
        this._worldPosition.set(this._savedIndividualWorldPosition);
        this._currentVelocity.set(this._savedIndividualVelocity);
    }

    /** 仅在小组内部执行有限的近邻推开，避免成员完全堆叠 */
    private applyCrowdMemberSeparation(group: CrowdRvoGroup, velocity: Vec3, preferredSpeed: number) {
        if (group.members.length < 2) {
            return;
        }
        /** 组内横向推开量 */
        let pushX = 0;
        /** 组内纵向推开量 */
        let pushY = 0;
        /** 逐个成员计算有限推开 */
        for (const member of group.members) {
            if (member === this) {
                continue;
            }
            member.writeCrowdWorldPosition(this._otherWorldPosition);
            /** 当前成员与邻居的横向距离 */
            const dx = this._worldPosition.x - this._otherWorldPosition.x;
            /** 当前成员与邻居的纵向距离 */
            const dy = this._worldPosition.y - this._otherWorldPosition.y;
            /** 当前成员与邻居的距离平方 */
            const distanceSq = dx * dx + dy * dy;
            /** 触发轻量推开的距离 */
            const separationDistance = (this.unitStats.size + member.unitStats.size) * 0.8;
            if (distanceSq >= separationDistance * separationDistance) {
                continue;
            }
            if (distanceSq <= 0.0001) {
                /** 当前成员编号 */
                const selfId = this._unitRuntime.unitId;
                /** 重叠邻居编号 */
                const otherId = member._unitRuntime.unitId;
                /** 成对成员共用的方向种子 */
                const pairSeed = ((Math.min(selfId, otherId) * 73856093)
                    ^ (Math.max(selfId, otherId) * 19349663)) >>> 0;
                /** 重叠成员的固定分离角度 */
                const angle = pairSeed % 1024 / 1024 * Math.PI * 2;
                /** 成对成员相反的推开侧向 */
                const side = selfId < otherId ? -1 : 1;
                pushX += Math.cos(angle) * side;
                pushY += Math.sin(angle) * side;
            } else {
                /** 当前成员与邻居的实际距离 */
                const distance = Math.sqrt(distanceSq);
                /** 根据重叠程度缩放的推开权重 */
                const weight = (separationDistance - distance) / separationDistance;
                pushX += dx / distance * weight;
                pushY += dy / distance * weight;
            }
        }
        /** 合成后的组内推开方向长度 */
        const pushLength = Math.sqrt(pushX * pushX + pushY * pushY);
        if (pushLength > 0.0001) {
            /** 受限的组内推开速度 */
            const pushSpeed = Math.min(pushLength, 1) * preferredSpeed * 0.25;
            velocity.x += pushX / pushLength * pushSpeed;
            velocity.y += pushY / pushLength * pushSpeed;
            /** 推开后的实际速度大小 */
            const correctedSpeed = velocity.length();
            if (correctedSpeed > preferredSpeed) {
                velocity.multiplyScalar(preferredSpeed / correctedSpeed);
            }
        }
    }

    /** 前方拥堵时沿固定侧向绕行，避免后排怪物持续挤向同一位置 */
    private applyCrowdFlankDirection(preferredVelocity: Vec3, preferredSpeed: number) {
        if (preferredSpeed <= 0.0001) {
            return;
        }
        /** 朝追击目标的单位方向 */
        const forwardX = preferredVelocity.x / preferredSpeed;
        const forwardY = preferredVelocity.y / preferredSpeed;
        /** 位于追击方向前方的近邻数量 */
        let blockingNeighborCount = 0;
        for (let i = 0; i < this._rvoNeighborRuntimeList.length; i++) {
            const offsetX = this._rvoNeighborOffsetXList[i];
            const offsetY = this._rvoNeighborOffsetYList[i];
            const combinedRadius = this._rvoNeighborRadiusList[i];
            const forwardDistance = offsetX * forwardX + offsetY * forwardY;
            if (forwardDistance <= 0 || forwardDistance >= combinedRadius * 3) {
                continue;
            }
            const lateralDistance = Math.abs(offsetX * -forwardY + offsetY * forwardX);
            if (lateralDistance >= combinedRadius * 1.25) {
                continue;
            }
            blockingNeighborCount += 1;
            if (blockingNeighborCount >= 2) {
                break;
            }
        }
        if (blockingNeighborCount < 2) {
            return;
        }
        /** 按单位编号固定绕行侧，避免每次 RVO 更新时左右摆动 */
        const side = this._rvoPassingSide;
        /** 绕行时保留向目标推进的分量 */
        const flankVelocityX = (forwardX * 0.8 - forwardY * side * 0.6) * preferredSpeed;
        const flankVelocityY = (forwardY * 0.8 + forwardX * side * 0.6) * preferredSpeed;
        /** 绕行方向下一次 RVO 更新前预计到达的位置 */
        this._nextWorldPosition.set(
            this._worldPosition.x + flankVelocityX * this._rvoUpdateInterval,
            this._worldPosition.y + flankVelocityY * this._rvoUpdateInterval,
            this._worldPosition.z,
        );
        if (!app.combatData.playerCollisionSystem.isWorldPositionWalkable(this._nextWorldPosition, this.unitStats.size)) {
            return;
        }
        preferredVelocity.set(flankVelocityX, flankVelocityY, 0);
    }

    /** 从单位运行时直接读取位置，跳过按节点查询注册表 */
    private readRuntimeWorldPosition(runtime: BattleUnitRuntime, out: Vec3) {
        if (runtime.useWorldPositionCache) {
            out.set(runtime.worldPosition);
            return;
        }
        runtime.node.getWorldPosition(out);
    }

    /** 按距离插入固定容量的 RVO 最近邻列表 */
    private insertNearestRvoNeighbor(runtime: BattleUnitRuntime | CrowdRvoGroup, distanceSq: number) {
        let insertIndex = this._rvoNeighborDistanceSqList.length;
        while (insertIndex > 0 && distanceSq < this._rvoNeighborDistanceSqList[insertIndex - 1]) {
            insertIndex -= 1;
        }
        if (insertIndex >= this._rvoMaxNeighborCount) {
            return;
        }
        const previousCount = this._rvoNeighborRuntimeList.length;
        const nextCount = Math.min(previousCount + 1, this._rvoMaxNeighborCount);
        this._rvoNeighborRuntimeList.length = nextCount;
        this._rvoNeighborDistanceSqList.length = nextCount;
        for (let i = nextCount - 1; i > insertIndex; i--) {
            this._rvoNeighborRuntimeList[i] = this._rvoNeighborRuntimeList[i - 1];
            this._rvoNeighborDistanceSqList[i] = this._rvoNeighborDistanceSqList[i - 1];
        }
        this._rvoNeighborRuntimeList[insertIndex] = runtime;
        this._rvoNeighborDistanceSqList[insertIndex] = distanceSq;
    }

    /** 缓存 RVO 求解需要的邻居位置、速度与代理半径 */
    private prepareRvoNeighborData(selfId: number, selfSize: number, groupMemberCount: number = 0) {
        const neighborCount = this._rvoNeighborRuntimeList.length;
        this._rvoNonOverlappingNeighborIndexList.length = 0;
        this._rvoPassingSide = (selfId & 1) === 0 ? 1 : -1;
        this._rvoEscapeDirection.set(0, 0, 0);
        let hasOverlap = false;
        for (let i = 0; i < neighborCount; i++) {
            const runtime = this._rvoNeighborRuntimeList[i];
            if ('members' in runtime) {
                this._otherWorldPosition.set(runtime.position);
            } else {
                this.readRuntimeWorldPosition(runtime, this._otherWorldPosition);
            }
            let offsetX = this._otherWorldPosition.x - this._worldPosition.x;
            let offsetY = this._otherWorldPosition.y - this._worldPosition.y;
            /** 邻居代理或个体的碰撞半径 */
            const neighborRadius = 'members' in runtime ? runtime.radius : (runtime.stats as UnitStats).size;
            /** 邻组包含的独立单位数量 */
            const neighborMemberCount = 'members' in runtime ? runtime.members.length : 0;
            /** 多成员代理使用较软的避让边界 */
            const radiusScale = groupMemberCount > 1 || neighborMemberCount > 1
                ? this._crowdGroupRadiusScale : this._rvoRadiusScale;
            const combinedRadius = (selfSize + neighborRadius) * radiusScale;
            const distanceSq = offsetX * offsetX + offsetY * offsetY;
            if (distanceSq <= 0.0001) {
                /** 邻居代理或个体的稳定编号 */
                const neighborId = 'members' in runtime ? runtime.id : runtime.unitId;
                const pairSeed = ((Math.min(selfId, neighborId) * 73856093)
                    ^ (Math.max(selfId, neighborId) * 19349663)) >>> 0;
                const angle = pairSeed % 1024 / 1024 * Math.PI * 2;
                const side = selfId < neighborId ? -1 : 1;
                offsetX = Math.cos(angle) * side * 0.01;
                offsetY = Math.sin(angle) * side * 0.01;
            }
            const distance = Math.sqrt(offsetX * offsetX + offsetY * offsetY);
            if (distance < combinedRadius) {
                hasOverlap = true;
                const penetrationWeight = (combinedRadius - distance) / combinedRadius;
                this._rvoEscapeDirection.x -= offsetX / distance * penetrationWeight;
                this._rvoEscapeDirection.y -= offsetY / distance * penetrationWeight;
            }
            if ('members' in runtime) {
                this._otherWorldPosition.set(runtime.currentVelocity);
            } else {
                const neighborMove = runtime.move as UnitMove;
                neighborMove.writeCurrentVelocity(this._otherWorldPosition);
            }
            const combinedRadiusSq = combinedRadius * combinedRadius;
            if (distanceSq >= combinedRadiusSq) {
                this._rvoNonOverlappingNeighborIndexList.push(i);
            }
            this._rvoNeighborOffsetXList[i] = offsetX;
            this._rvoNeighborOffsetYList[i] = offsetY;
            this._rvoNeighborVelocityXList[i] = this._otherWorldPosition.x;
            this._rvoNeighborVelocityYList[i] = this._otherWorldPosition.y;
            this._rvoNeighborRadiusList[i] = combinedRadius;
            this._rvoNeighborRadiusSqList[i] = combinedRadiusSq;
            this._rvoNeighborOffsetSqList[i] = distanceSq;
            this._rvoNeighborReciprocalXList[i] = (this._currentVelocity.x + this._otherWorldPosition.x) * 0.5;
            this._rvoNeighborReciprocalYList[i] = (this._currentVelocity.y + this._otherWorldPosition.y) * 0.5;
        }
        this._rvoNeighborOffsetXList.length = neighborCount;
        this._rvoNeighborOffsetYList.length = neighborCount;
        this._rvoNeighborVelocityXList.length = neighborCount;
        this._rvoNeighborVelocityYList.length = neighborCount;
        this._rvoNeighborRadiusList.length = neighborCount;
        this._rvoNeighborRadiusSqList.length = neighborCount;
        this._rvoNeighborOffsetSqList.length = neighborCount;
        this._rvoNeighborReciprocalXList.length = neighborCount;
        this._rvoNeighborReciprocalYList.length = neighborCount;
        const escapeLength = this._rvoEscapeDirection.length();
        if (escapeLength > 0.0001) {
            this._rvoEscapeDirection.multiplyScalar(1 / escapeLength);
        } else if (hasOverlap) {
            const fallbackAngle = selfId % 1024 / 1024 * Math.PI * 2;
            this._rvoEscapeDirection.set(Math.cos(fallbackAngle), Math.sin(fallbackAngle), 0);
        }
    }

    /** 从固定速度样本中选择碰撞风险最低的 RVO 安全速度 */
    private solveRvoVelocity(preferredVelocity: Vec3, preferredSpeed: number) {
        this._rvoSideBiasActive = this.shouldApplyRvoSideBias(preferredVelocity, preferredSpeed);
        const hasEscapeDirection = this._rvoEscapeDirection.lengthSqr() > 0.0001;
        if (!this._rvoSideBiasActive
            && !hasEscapeDirection
            && !this.hasRvoCollisionRisk(preferredVelocity.x, preferredVelocity.y)) {
            this._cachedRvoVelocity.set(preferredVelocity);
            return;
        }

        this._rvoPreferredSpeedSafe = Math.max(preferredSpeed, 0.0001);
        this._rvoPreferredSpeedDenominator = Math.max(preferredSpeed * preferredSpeed, 0.0001);
        this._rvoPreferredDirectionX = preferredVelocity.x / this._rvoPreferredSpeedSafe;
        this._rvoPreferredDirectionY = preferredVelocity.y / this._rvoPreferredSpeedSafe;
        const preferredDirectionX = this._rvoPreferredDirectionX;
        const preferredDirectionY = this._rvoPreferredDirectionY;
        let bestVelocityX = preferredVelocity.x;
        let bestVelocityY = preferredVelocity.y;
        let bestScore = this.evaluateRvoVelocity(bestVelocityX, bestVelocityY, preferredVelocity, preferredSpeed);
        let bestMicroVelocityX = preferredVelocity.x;
        let bestMicroVelocityY = preferredVelocity.y;
        let bestMicroScore = Number.MAX_SAFE_INTEGER;
        for (let angleIndex = 0; angleIndex < RVO_MICRO_ANGLE_COS.length; angleIndex++) {
            const angleCos = RVO_MICRO_ANGLE_COS[angleIndex];
            const angleSin = RVO_MICRO_ANGLE_SIN[angleIndex];
            for (let side = -1; side <= 1; side += 2) {
                const signedSin = angleSin * side;
                const candidateX = (preferredDirectionX * angleCos - preferredDirectionY * signedSin) * preferredSpeed;
                const candidateY = (preferredDirectionX * signedSin + preferredDirectionY * angleCos) * preferredSpeed;
                const score = this.evaluateRvoVelocity(candidateX, candidateY, preferredVelocity, preferredSpeed);
                if (score < bestScore) {
                    bestScore = score;
                    bestVelocityX = candidateX;
                    bestVelocityY = candidateY;
                }
                if (score < bestMicroScore) {
                    bestMicroScore = score;
                    bestMicroVelocityX = candidateX;
                    bestMicroVelocityY = candidateY;
                }
            }
        }
        if (!hasEscapeDirection && !this.hasRvoCollisionRisk(bestMicroVelocityX, bestMicroVelocityY)) {
            this._cachedRvoVelocity.set(bestMicroVelocityX, bestMicroVelocityY, 0);
            return;
        }

        for (let speedLevel = 0; speedLevel < 3; speedLevel++) {
            const speedScale = speedLevel === 0 ? 1 : speedLevel === 1 ? 0.65 : 0.3;
            const candidateSpeed = preferredSpeed * speedScale;
            for (let directionIndex = 0; directionIndex < this._rvoDirectionSampleCount; directionIndex++) {
                const directionCos = RVO_DIRECTION_COS[directionIndex];
                const directionSin = RVO_DIRECTION_SIN[directionIndex];
                const candidateX = (preferredDirectionX * directionCos - preferredDirectionY * directionSin) * candidateSpeed;
                const candidateY = (preferredDirectionX * directionSin + preferredDirectionY * directionCos) * candidateSpeed;
                const score = this.evaluateRvoVelocity(candidateX, candidateY, preferredVelocity, preferredSpeed);
                if (score < bestScore) {
                    bestScore = score;
                    bestVelocityX = candidateX;
                    bestVelocityY = candidateY;
                }
            }
        }
        const stopScore = this.evaluateRvoVelocity(0, 0, preferredVelocity, preferredSpeed);
        if (stopScore < bestScore) {
            bestVelocityX = 0;
            bestVelocityY = 0;
        }
        this._cachedRvoVelocity.set(bestVelocityX, bestVelocityY, 0);
    }

    /** 判断候选速度在预测时间内是否存在邻居碰撞风险 */
    private hasRvoCollisionRisk(candidateX: number, candidateY: number) {
        if (this._rvoNonOverlappingNeighborIndexList.length !== this._rvoNeighborRuntimeList.length) {
            return true;
        }
        const horizon = this._rvoTimeHorizon;
        for (let i = 0; i < this._rvoNonOverlappingNeighborIndexList.length; i++) {
            const offsetX = this._rvoNeighborOffsetXList[i];
            const offsetY = this._rvoNeighborOffsetYList[i];
            const radiusSq = this._rvoNeighborRadiusSqList[i];
            const reciprocalCenterX = this._rvoNeighborReciprocalXList[i];
            const reciprocalCenterY = this._rvoNeighborReciprocalYList[i];
            const relativeVelocityX = candidateX - reciprocalCenterX;
            const relativeVelocityY = candidateY - reciprocalCenterY;
            const relativeSpeedSq = relativeVelocityX * relativeVelocityX + relativeVelocityY * relativeVelocityY;
            if (relativeSpeedSq <= 0.0001) {
                continue;
            }
            const approachDistance = offsetX * relativeVelocityX + offsetY * relativeVelocityY;
            if (approachDistance <= 0) {
                continue;
            }
            const closestTime = Math.min(horizon, approachDistance / relativeSpeedSq);
            const closestX = offsetX - relativeVelocityX * closestTime;
            const closestY = offsetY - relativeVelocityY * closestTime;
            if (closestX * closestX + closestY * closestY < radiusSq) {
                return true;
            }
        }
        return false;
    }

    /** 判断当前是否存在需要主动横向错开的同向近邻 */
    private shouldApplyRvoSideBias(preferredVelocity: Vec3, preferredSpeed: number) {
        if (preferredSpeed <= 0.0001) {
            return false;
        }
        const directionX = preferredVelocity.x / preferredSpeed;
        const directionY = preferredVelocity.y / preferredSpeed;
        for (let i = 0; i < this._rvoNeighborRuntimeList.length; i++) {
            const offsetX = this._rvoNeighborOffsetXList[i];
            const offsetY = this._rvoNeighborOffsetYList[i];
            const combinedRadius = this._rvoNeighborRadiusList[i];
            const forwardDistance = offsetX * directionX + offsetY * directionY;
            if (forwardDistance <= 0 || forwardDistance >= combinedRadius * 3) {
                continue;
            }
            const lateralDistance = Math.abs(offsetX * -directionY + offsetY * directionX);
            if (lateralDistance >= combinedRadius * 1.3) {
                continue;
            }
            const neighborForwardSpeed = this._rvoNeighborVelocityXList[i] * directionX
                + this._rvoNeighborVelocityYList[i] * directionY;
            if (neighborForwardSpeed >= -preferredSpeed * 0.2) {
                return true;
            }
        }
        return false;
    }

    /** 评估一个候选速度的目标偏差与预测碰撞风险 */
    private evaluateRvoVelocity(candidateX: number, candidateY: number, preferredVelocity: Vec3, preferredSpeed: number) {
        const deviationX = candidateX - preferredVelocity.x;
        const deviationY = candidateY - preferredVelocity.y;
        /** 重叠近邻的惩罚对所有候选速度相同，不参与最优速度排序 */
        let score = (deviationX * deviationX + deviationY * deviationY) / this._rvoPreferredSpeedDenominator;
        const candidateLength = this._rvoSideBiasActive || this._rvoEscapeDirection.lengthSqr() > 0.0001
            ? Math.sqrt(candidateX * candidateX + candidateY * candidateY)
            : 0;
        const preferredDirectionX = this._rvoPreferredDirectionX;
        const preferredDirectionY = this._rvoPreferredDirectionY;
        const forwardSpeed = candidateX * preferredDirectionX + candidateY * preferredDirectionY;
        const speedLoss = Math.max(0, preferredSpeed - forwardSpeed) / this._rvoPreferredSpeedSafe;
        score += speedLoss * speedLoss * 1.5;
        if (this._rvoSideBiasActive && candidateLength > 0.0001) {
            const rightDirectionX = -preferredDirectionY;
            const rightDirectionY = preferredDirectionX;
            const signedSideSpeed = (candidateX * rightDirectionX + candidateY * rightDirectionY)
                / candidateLength * this._rvoPassingSide;
            if (signedSideSpeed >= 0) {
                score -= signedSideSpeed * 0.18;
            } else {
                score += -signedSideSpeed * 0.35;
            }
        }
        if (this._rvoEscapeDirection.lengthSqr() > 0.0001) {
            const escapeAlignment = candidateLength > 0.0001
                ? (candidateX * this._rvoEscapeDirection.x + candidateY * this._rvoEscapeDirection.y) / candidateLength
                : 0;
            score += (1 - escapeAlignment) * 30;
        }
        const horizon = this._rvoTimeHorizon;
        const nonOverlappingNeighborIndexList = this._rvoNonOverlappingNeighborIndexList;
        for (let neighborIndex = 0; neighborIndex < nonOverlappingNeighborIndexList.length; neighborIndex++) {
            const i = nonOverlappingNeighborIndexList[neighborIndex];
            const offsetX = this._rvoNeighborOffsetXList[i];
            const offsetY = this._rvoNeighborOffsetYList[i];
            const reciprocalCenterX = this._rvoNeighborReciprocalXList[i];
            const reciprocalCenterY = this._rvoNeighborReciprocalYList[i];
            const relativeVelocityX = candidateX - reciprocalCenterX;
            const relativeVelocityY = candidateY - reciprocalCenterY;
            const approachDistance = offsetX * relativeVelocityX + offsetY * relativeVelocityY;
            if (approachDistance <= 0) {
                continue;
            }
            const relativeSpeedSq = relativeVelocityX * relativeVelocityX + relativeVelocityY * relativeVelocityY;
            if (relativeSpeedSq <= 0.0001) {
                continue;
            }
            const radiusSq = this._rvoNeighborRadiusSqList[i];
            const crossDistance = offsetX * relativeVelocityY - offsetY * relativeVelocityX;
            if (crossDistance * crossDistance >= radiusSq * relativeSpeedSq) {
                continue;
            }
            const closestTime = Math.min(horizon, approachDistance / relativeSpeedSq);
            const closestX = offsetX - relativeVelocityX * closestTime;
            const closestY = offsetY - relativeVelocityY * closestTime;
            const closestDistanceSq = closestX * closestX + closestY * closestY;
            if (closestDistanceSq >= radiusSq) {
                continue;
            }
            score += (horizon - closestTime) / horizon * 24
                + (radiusSq - closestDistanceSq) / radiusSq * 12;
        }
        return score;
    }
}
