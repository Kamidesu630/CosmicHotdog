import { _decorator, Vec3 } from 'cc';
import app from '../../../app';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { BattleUnitRuntime } from '../../battle/systems/unitRegistrySystem';
import type { WorldPathResult } from '../../battle/systems/pathfindingSystems/pathfindingTypes';
import { UnitStats } from './unitStats';
import { clampWorldPositionInsidePolygon, isWorldPositionInsidePolygon } from '../../battle/common/bossArenaUtils';

const { ccclass } = _decorator;

/** 怪物建筑与地图阻塞判定半径，始终按怪物中心点通行 */
const OBSTACLE_COLLISION_RADIUS = 0;

/**
 * UnitMove - 通用单位移动组件
 *
 * 用途
 * - 为单位提供基于网格 A* 的路径跟随能力；
 * - 使用 PathfindingSystems 计算世界坐标路径，逐点前进；
 * - 在 2D 战斗场景中基于 XY 平面计算位移与朝向。
 *
 * 依赖
 * - app.combatData.mapPathfindingSystems：用于网格寻路；
 * - UnitStats：提供移动速度；
 * - app.commonModel.gameStatus：为 false 时暂停 update 计算。
 */
@ccclass('UnitMove')
export class UnitMove extends BaseWindow {
    /** 邻居分离计算间隔 */
    private readonly _avoidanceInterval: number = 0.12;

    /** 邻居分离作用半径倍率 */
    private readonly _avoidanceRadiusScale: number = 2.2;

    /** 持续受阻后触发脱困的等待时长 */
    private readonly _stuckRecoveryDelay: number = 0.6;

    /** 脱困时搜索最近合法点的最大网格半径 */
    private readonly _stuckRecoverySearchRadius: number = 8;

    /** 邻居分离权重 */
    private readonly _avoidanceWeight: number = 0.65;

    /** 邻居避障有效邻居数上限，超过后直接熔断本轮避障 */
    private readonly _maxAvoidanceNeighborCount: number = 30;

    /** 是否正在移动 */
    private _isMoving: boolean = false;

    /** 当前移动目标点（父节点本地坐标） */
    private _targetPosition: Vec3 = new Vec3();

    /** 到达最终目标后的回调 */
    private _onArriveCallback: () => void = null;

    /** 寻路得到的路径点数组（世界坐标） */
    private _path: Vec3[] = [];

    /** 当前路径点索引 */
    private _pathIndex: number = 0;

    /** 当前是否处于直线追击模式 */
    private _isDirectChase: boolean = false;

    /** 是否已收到移动目标 */
    private _hasMoveTarget: boolean = false;

    /** 是否正在等待寻路队列执行 A* */
    private _isPathfindingQueued: boolean = false;

    /** 移动请求版本，用于丢弃目标更新前的旧寻路结果 */
    private _pathfindingRequestVersion: number = 0;

    /** 当前活动寻路对应的移动请求版本 */
    private _activePathfindingRequestVersion: number = 0;

    /** 追击时允许抵达的攻击范围，0 表示必须抵达目标点 */
    private _attackRange: number = 0;

    /** 是否启用邻居分离计算 */
    private _isAvoidanceEnabled: boolean = true;

    /** 关联的单位数值脚本 */
    public unitStats: UnitStats = null;

    /** 单位下一帧位置复用缓存 */
    private _nextPosition: Vec3 = new Vec3();

    /** 单位当前世界坐标复用缓存 */
    private _worldPosition: Vec3 = new Vec3();

    /** 邻居世界坐标复用缓存 */
    private _otherWorldPosition: Vec3 = new Vec3();

    /** 移动方向复用缓存 */
    private _moveDirection: Vec3 = new Vec3();

    /** 本帧位移复用缓存 */
    private _moveOffset: Vec3 = new Vec3();

    /** 邻居分离方向复用缓存 */
    private _avoidanceDirection: Vec3 = new Vec3();

    /** 缓存的邻居分离方向 */
    private _cachedAvoidanceDirection: Vec3 = new Vec3();

    /** 纯路径方向缓存，用于边缘回退移动 */
    private _pathDirection: Vec3 = new Vec3();

    /** 候选世界坐标缓存，用于边缘可走性校验 */
    private _candidateWorldPosition: Vec3 = new Vec3();
    /** 地图边界裁剪后的世界坐标缓存 */
    private _clampedWorldPosition: Vec3 = new Vec3();
    /** 地图边界裁剪后的本地坐标缓存 */
    private _clampedLocalPosition: Vec3 = new Vec3();
    /** Boss 战区域裁剪后的世界坐标缓存 */
    private _bossArenaClampedWorldPosition: Vec3 = new Vec3();

    /** 最近一次请求的目标世界坐标缓存 */
    private _requestedTargetWorldPosition: Vec3 = new Vec3();

    /** 脱困目标世界坐标缓存 */
    private _stuckRecoveryWorldPosition: Vec3 = new Vec3();

    /** 邻居分离计时器 */
    private _avoidanceTimer: number = 0;

    /** 连续受阻累计时间 */
    private _stuckElapsed: number = 0;
    constructor(){
        super();
        this.views['enemy'] = null;
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }

    public addListener() {
    }

    update(dt: number) {
        if (!app.commonModel.gameStatus) {
            return;
        }
        if (app.combatData.battleEffectSystem.isUnitKnockedBack(this.node)) {
            return;
        }
        if (!this._isMoving) {
            return;
        }
        if (this._isDirectChase) {
            this._setTargetWorldPositionAsLocal(this._requestedTargetWorldPosition);
        }

        const currentPos = this.node.position;
        const direction = this._moveDirection;
        Vec3.subtract(direction, this._targetPosition, currentPos);
        const distance = direction.length();
        if (distance <= 0.0001) {
            if (this._isDirectChase) {
                this._applyUnitPosition(this._targetPosition);
                return;
            }
            this._advancePath();
            return;
        }

        const moveSpeed = this.unitStats.speed;
        this._pathDirection.set(direction);
        direction.multiplyScalar(1 / distance);
        this._pathDirection.multiplyScalar(1 / distance);

        /** 可见单位使用邻居分离避免移动重叠，离屏单位不参与计算 */
        const avoidanceDirection = this._isAvoidanceEnabled ? this._computeAvoidanceDirection(dt) : null;
        if (avoidanceDirection !== null) {
            direction.x += avoidanceDirection.x * this._avoidanceWeight;
            direction.y += avoidanceDirection.y * this._avoidanceWeight;
            const adjustedLength = direction.length();
            if (adjustedLength > 0.0001) {
                direction.multiplyScalar(1 / adjustedLength);
            } else {
                Vec3.subtract(direction, this._targetPosition, currentPos);
                direction.multiplyScalar(1 / distance);
            }
        }

        const offset = this._moveOffset;
        offset.set(direction);
        offset.multiplyScalar(moveSpeed * dt);

        const nextPos = this._nextPosition;
        nextPos.set(currentPos);

        if (this._moveOffset.length() >= distance) {
            nextPos.set(this._targetPosition);
        } else {
            nextPos.add(offset);
        }

        const pathfindingSystems = app.combatData.mapPathfindingSystems;
        if (pathfindingSystems) {
            const canMoveWithAvoidance = this._tryMoveToCandidateLocalPos(nextPos);
            if (!canMoveWithAvoidance) {
                nextPos.set(currentPos);
                direction.set(this._pathDirection);
                offset.set(this._pathDirection);
                offset.multiplyScalar(moveSpeed * dt);
                if (offset.length() >= distance) {
                    nextPos.set(this._targetPosition);
                } else {
                    nextPos.add(offset);
                }

                if (!this._tryMoveToCandidateLocalPos(nextPos)) {
                    if (this._tryRecoverFromStuck(dt)) {
                        return;
                    }
                    if (this._isDirectChase) {
                        this._requestPathfinding();
                        return;
                    }
                    this._path.length = 0;
                    this._pathIndex = 0;
                    this._isMoving = false;
                    this._requestPathfinding();
                    return;
                }
            }
        }

        this._updateFacingByDirection(direction);
        this._applyUnitPosition(nextPos);
        this._stuckElapsed = 0;

        if (this._isDirectChase) {
            return;
        }
        if (Vec3.distance(this.node.position, this._targetPosition) <= 0.01) {
            this._advancePath();
        }
    }

    /** 执行一次受地图边界与障碍约束的击退位移 */
    public moveByKnockback(direction: Vec3, distance: number) {
        if (distance <= 0) {
            throw new Error(`[UnitMove] 击退距离必须大于0: distance=${distance}`);
        }
        const currentPosition = this.node.position;
        const nextPosition = this._nextPosition;
        nextPosition.set(direction);
        nextPosition.multiplyScalar(distance);
        nextPosition.add(currentPosition);

        const pathfindingSystems = app.combatData.mapPathfindingSystems;
        if (pathfindingSystems && !this._tryMoveToCandidateLocalPos(nextPosition)) {
            return false;
        }

        this._applyUnitPosition(nextPosition);
        return true;
    }

    /** 更新追击目标；直线可达则直追，否则复用已有路径或申请一次 A* */
    public moveTo(targetWorldPosition: Vec3, onArrive?: () => void) {
        this._attackRange = 0;
        this._moveTo(targetWorldPosition, onArrive);
    }

    /** 追击到攻击范围内的任意可达位置 */
    public moveToAttackRange(targetWorldPosition: Vec3, attackRange: number) {
        if (attackRange <= 0) {
            throw new Error(`[UnitMove] 攻击范围必须大于0: attackRange=${attackRange}`);
        }
        this._attackRange = attackRange;
        this._moveTo(targetWorldPosition);
    }

    /** 更新移动目标；直线可达则直追，否则复用已有路径或申请一次 A* */
    private _moveTo(targetWorldPosition: Vec3, onArrive?: () => void) {
        const pathfindingSystems = app.combatData.mapPathfindingSystems;
        if (!pathfindingSystems) {
            console.error('[UnitMove] mapPathfindingSystems 未初始化，无法执行寻路');
            return;
        }

        this._pathfindingRequestVersion += 1;

        this._requestedTargetWorldPosition.set(targetWorldPosition);
        if (this.shouldRestrictInsideBossArena()) {
            clampWorldPositionInsidePolygon(
                this._requestedTargetWorldPosition,
                app.combatData.bossArenaWorldPointList,
                this._requestedTargetWorldPosition,
            );
        }
        if (onArrive !== undefined) {
            this._onArriveCallback = onArrive;
        }
        this._hasMoveTarget = true;

        this.node.getWorldPosition(this._worldPosition);
        if (pathfindingSystems.hasLineOfSightByWorldWithRadius(this._worldPosition, this._requestedTargetWorldPosition, OBSTACLE_COLLISION_RADIUS)) {
            pathfindingSystems.cancelUnitPathfinding(this);
            this._isPathfindingQueued = false;
            this._isDirectChase = true;
            this._path.length = 0;
            this._pathIndex = 0;
            this._setTargetWorldPositionAsLocal(this._requestedTargetWorldPosition);
            this._isMoving = true;
            return;
        }

        if (this._isDirectChase || !this._isMoving || this._pathIndex >= this._path.length) {
            this._isDirectChase = false;
            this._requestPathfinding();
        }
    }

    /** 立即按目标点朝向 */
    public faceTarget(targetWorldPosition: Vec3) {
        const currentPos = this.node.getWorldPosition();
        const direction = Vec3.subtract(new Vec3(), targetWorldPosition, currentPos);
        this._updateFacingByDirection(direction);
    }

    /** 朝向目标点 */
    public faceTargetSmooth(targetWorldPosition: Vec3) {
        const currentPos = this.node.getWorldPosition();
        const direction = Vec3.subtract(new Vec3(), targetWorldPosition, currentPos);
        if (direction.lengthSqr() <= 0.000001) {
            return;
        }
        this._updateFacingByX(direction.x);
    }

    /** 立即停止当前移动 */
    public stop() {
        this._isMoving = false;
        this._isDirectChase = false;
        this._hasMoveTarget = false;
        app.combatData.mapPathfindingSystems.cancelUnitPathfinding(this);
        this._isPathfindingQueued = false;
        this._path = [];
        this._pathIndex = 0;
        this._onArriveCallback = null;
        this._attackRange = 0;
        this._avoidanceTimer = 0;
        this._cachedAvoidanceDirection.set(0, 0, 0);
        this._stuckElapsed = 0;
    }

    /** 立即传送单位并同步战斗空间索引 */
    public teleportToWorldPosition(worldPosition: Vec3) {
        this._pathfindingRequestVersion += 1;
        this.stop();

        const parent = this.node.parent;
        if (parent) {
            parent.inverseTransformPoint(this._nextPosition, worldPosition);
            this._applyUnitPosition(this._nextPosition);
            return;
        }
        this._applyUnitPosition(worldPosition);
    }

    /** 控制邻居分离计算开关，远距离怪物无需参与局部拥挤避让 */
    public setAvoidanceEnabled(enabled: boolean) {
        if (this._isAvoidanceEnabled === enabled) {
            return;
        }
        this._isAvoidanceEnabled = enabled;
        this._avoidanceTimer = 0;
        this._cachedAvoidanceDirection.set(0, 0, 0);
    }

    /** 设置当前路径点为本地移动目标 */
    private _setNextWaypointAsTarget() {
        if (this._pathIndex >= this._path.length) {
            this._isMoving = false;
            return;
        }

        const targetWorldPos = this._path[this._pathIndex];
        const parent = this.node.parent;
        if (parent) {
            parent.inverseTransformPoint(this._targetPosition, targetWorldPos);
            return;
        }
        this._targetPosition.set(targetWorldPos);
    }

    /** 推进到下一个路径点或结束移动 */
    private _advancePath() {
        this._pathIndex += 1;
        if (this._pathIndex >= this._path.length) {
            this._isMoving = false;
            this._applyUnitPosition(this._targetPosition);
            const callback = this._onArriveCallback;
            this._onArriveCallback = null;
            if (callback) {
                callback();
            }
            return;
        }

        this._setNextWaypointAsTarget();
    }

    /** 向全局队列申请一次 A*，等待期间同一怪物不会重复入队 */
    private _requestPathfinding() {
        if (this._isPathfindingQueued) {
            return;
        }
        this._isPathfindingQueued = true;
        app.combatData.mapPathfindingSystems.requestUnitPathfinding(this);
    }

    /** 由全局寻路队列启动一次 A*，未完成时交由后续帧续跑 */
    public beginQueuedPathfinding() {
        if (!this._isPathfindingQueued || !this._hasMoveTarget || !this.node.activeInHierarchy) {
            this._isPathfindingQueued = false;
            return;
        }
        this._isPathfindingQueued = false;
        this._activePathfindingRequestVersion = this._pathfindingRequestVersion;
        const pathfindingSystems = app.combatData.mapPathfindingSystems;
        this.node.getWorldPosition(this._worldPosition);

        if (pathfindingSystems.hasLineOfSightByWorldWithRadius(this._worldPosition, this._requestedTargetWorldPosition, OBSTACLE_COLLISION_RADIUS)) {
            this._isDirectChase = true;
            this._path = [];
            this._pathIndex = 0;
            this._setTargetWorldPositionAsLocal(this._requestedTargetWorldPosition);
            this._isMoving = true;
            return;
        }

        const result = this._attackRange > 0
            ? pathfindingSystems.beginUnitPathfindingToAttackRange(
                this._worldPosition,
                this._requestedTargetWorldPosition,
                this._attackRange,
                OBSTACLE_COLLISION_RADIUS,
                this,
            )
            : pathfindingSystems.beginUnitPathfinding(
                this._worldPosition,
                this._requestedTargetWorldPosition,
                OBSTACLE_COLLISION_RADIUS,
                this,
            );
        if (result === null) {
            return;
        }
        this.completeQueuedPathfinding(result);
    }

    /** 应用可续跑 A* 的完成结果 */
    public completeQueuedPathfinding(result: WorldPathResult) {
        if (this._activePathfindingRequestVersion !== this._pathfindingRequestVersion) {
            return;
        }
        if (!result.success || result.worldPath.length === 0) {
            this._isDirectChase = false;
            this._isMoving = false;
            this._path.length = 0;
            this._pathIndex = 0;
            return;
        }

        this._isDirectChase = false;
        this._path = result.worldPath;
        this._pathIndex = this._path.length > 1 ? 1 : 0;
        this._setNextWaypointAsTarget();
        this._isMoving = true;
    }

    /** 将目标世界坐标设置为当前本地移动目标 */
    private _setTargetWorldPositionAsLocal(targetWorldPos: Vec3) {
        const parent = this.node.parent;
        if (parent) {
            parent.inverseTransformPoint(this._targetPosition, targetWorldPos);
            return;
        }
        this._targetPosition.set(targetWorldPos);
    }

    /** 按当前移动方向更新朝向 */
    private _updateFacingByDirection(direction: Vec3) {
        if (direction.lengthSqr() <= 0.000001) {
            return;
        }
        this._updateFacingByX(direction.x);
    }

    /** 通过缩放翻转 2D 朝向 */
    private _updateFacingByX(dirX: number) {
        if (Math.abs(dirX) <= 0.000001) {
            return;
        }

        const scale = this.views['enemy'].scale;
        const absScaleX = Math.abs(scale.x);
        if (dirX > 0) {
            this.views['enemy'].setScale(absScaleX, scale.y, scale.z);
            return;
        }
        this.views['enemy'].setScale(-absScaleX, scale.y, scale.z);
    }

    /** 应用单位位置并刷新渲染排序 */
    private _applyUnitPosition(localPos: Vec3) {
        this.node.setPosition(localPos);
        this.node.getWorldPosition(this._worldPosition);
        if (this.shouldRestrictInsideBossArena()) {
            clampWorldPositionInsidePolygon(
                this._worldPosition,
                app.combatData.bossArenaWorldPointList,
                this._bossArenaClampedWorldPosition,
            );
            if (this._bossArenaClampedWorldPosition.x !== this._worldPosition.x || this._bossArenaClampedWorldPosition.y !== this._worldPosition.y) {
                const parent = this.node.parent;
                if (parent) {
                    parent.inverseTransformPoint(localPos, this._bossArenaClampedWorldPosition);
                    this.node.setPosition(localPos);
                } else {
                    this.node.setWorldPosition(this._bossArenaClampedWorldPosition);
                }
                this._worldPosition.set(this._bossArenaClampedWorldPosition);
            }
        }
        app.combatData.unitRegistrySystem.updateUnitWorldPositionByNode(this.node, this._worldPosition);
        app.combatData.sorting2DSystem.markSiblingOrderDirty(this.node);
    }

    /** 判断本地坐标映射到世界后是否仍在可走区域内 */
    private _isLocalPositionWalkable(localPos: Vec3) {
        const pathfindingSystems = app.combatData.mapPathfindingSystems;
        if (!pathfindingSystems) {
            return true;
        }

        const parent = this.node.parent;
        if (parent) {
            Vec3.transformMat4(this._candidateWorldPosition, localPos, parent.worldMatrix);
        } else {
            this._candidateWorldPosition.set(localPos);
        }
        return pathfindingSystems.isWalkableWorldWithRadius(this._candidateWorldPosition, OBSTACLE_COLLISION_RADIUS);
    }

    /** 尝试将候选本地坐标裁到地图边界内，再判断是否可走 */
    private _tryMoveToCandidateLocalPos(candidateLocalPos: Vec3) {
        this._clampCandidateLocalPosInsideMap(candidateLocalPos, this._clampedLocalPosition);
        if (!this._isLocalPositionWalkable(this._clampedLocalPosition)) {
            return false;
        }
        candidateLocalPos.set(this._clampedLocalPosition);
        return true;
    }

    /** 在当前位置不可走或持续受阻时传送到最近合法位置 */
    private _tryRecoverFromStuck(deltaTime: number) {
        const pathfindingSystems = app.combatData.mapPathfindingSystems;
        this.node.getWorldPosition(this._worldPosition);
        const isCurrentPositionWalkable = pathfindingSystems.isWalkableWorldWithRadius(this._worldPosition, OBSTACLE_COLLISION_RADIUS);
        if (isCurrentPositionWalkable) {
            this._stuckElapsed += deltaTime;
            if (this._stuckElapsed < this._stuckRecoveryDelay) {
                return false;
            }
        }

        const minSearchRadius = isCurrentPositionWalkable ? 1 : 0;
        const recoveryFilter = this.shouldRestrictInsideBossArena()
            ? (worldPosition: Vec3) => isWorldPositionInsidePolygon(worldPosition, app.combatData.bossArenaWorldPointList)
            : undefined;
        const hasRecoveryPosition = pathfindingSystems.findNearestWalkableWorldPositionWithRadius(
            this._worldPosition,
            OBSTACLE_COLLISION_RADIUS,
            this._stuckRecoveryWorldPosition,
            this._stuckRecoverySearchRadius,
            minSearchRadius,
            recoveryFilter,
        );
        this._stuckElapsed = 0;
        if (!hasRecoveryPosition) {
            console.warn(`[UnitMove] 单位脱困失败：附近不存在合法位置: node=${this.node.name}`);
            return false;
        }

        this.teleportToWorldPosition(this._stuckRecoveryWorldPosition);
        return true;
    }

    /** 将候选本地坐标映射到世界坐标后裁到地图边界内 */
    private _clampCandidateLocalPosInsideMap(candidateLocalPos: Vec3, outLocalPos: Vec3) {
        const pathfindingSystems = app.combatData.mapPathfindingSystems;
        if (!pathfindingSystems) {
            outLocalPos.set(candidateLocalPos);
            return;
        }

        const parent = this.node.parent;
        if (parent) {
            Vec3.transformMat4(this._candidateWorldPosition, candidateLocalPos, parent.worldMatrix);
        } else {
            this._candidateWorldPosition.set(candidateLocalPos);
        }

        pathfindingSystems.clampWorldPosInsideMapBounds(
            this._candidateWorldPosition,
            OBSTACLE_COLLISION_RADIUS,
            this._clampedWorldPosition
        );

        if (parent) {
            parent.inverseTransformPoint(outLocalPos, this._clampedWorldPosition);
            return;
        }
        outLocalPos.set(this._clampedWorldPosition);
    }

    /**
     * 计算邻居分离方向
     * - 只处理敌方单位桶，避免扫描全量单位；
     * - 使用定时缓存降低高密度场景下的重复计算开销。
     */
    private _computeAvoidanceDirection(dt: number): Vec3 | null {
        this._avoidanceTimer -= dt;
        if (this._avoidanceTimer > 0) {
            if (this._cachedAvoidanceDirection.lengthSqr() <= 0.000001) {
                return null;
            }
            return this._cachedAvoidanceDirection;
        }

        this._avoidanceTimer = this._avoidanceInterval;
        this.node.getWorldPosition(this._worldPosition);

        const selfSize = this.unitStats.size;
        const queryRadius = selfSize * this._avoidanceRadiusScale * 2;
        const queryRadiusSq = queryRadius * queryRadius;
        const avoidanceDirection = this._avoidanceDirection;
        avoidanceDirection.set(0, 0, 0);

        const selfRuntime = app.combatData.unitRegistrySystem.getUnitByNode(this.node);
        if (selfRuntime === null) {
            throw new Error('[UnitMove] 当前单位未注册到单位系统，无法执行邻居避让');
        }

        const sameTypeUnits = app.combatData.unitRegistrySystem.getUnitsByTypeNearWorldPosition(
            this._worldPosition,
            queryRadius,
            selfRuntime.unitType,
        ) as BattleUnitRuntime[];
        let neighborCount = 0;
        for (const runtime of sameTypeUnits) {
            if (runtime.node === this.node) {
                continue;
            }

            if (!runtime.node.active) {
                continue;
            }

            const otherStats = runtime.stats as UnitStats;
            app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(runtime.node, this._otherWorldPosition);

            const deltaX = this._worldPosition.x - this._otherWorldPosition.x;
            const deltaY = this._worldPosition.y - this._otherWorldPosition.y;
            const distanceSq = deltaX * deltaX + deltaY * deltaY;
            if (distanceSq <= 0.0001 || distanceSq > queryRadiusSq) {
                continue;
            }

            const distance = Math.sqrt(distanceSq);
            const otherSize = otherStats.size;
            const separationRadius = (selfSize + otherSize) * this._avoidanceRadiusScale;
            if (distance >= separationRadius) {
                continue;
            }

            const weight = (separationRadius - distance) / separationRadius;
            avoidanceDirection.x += (deltaX / distance) * weight;
            avoidanceDirection.y += (deltaY / distance) * weight;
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

        avoidanceDirection.multiplyScalar(1 / neighborCount);
        const avoidanceLength = avoidanceDirection.length();
        if (avoidanceLength <= 0.0001) {
            this._cachedAvoidanceDirection.set(0, 0, 0);
            return null;
        }

        this._cachedAvoidanceDirection.set(avoidanceDirection);
        this._cachedAvoidanceDirection.multiplyScalar(1 / avoidanceLength);
        return this._cachedAvoidanceDirection;
    }

    /** 当前单位是否需要受 Boss 战区域限制 */
    private shouldRestrictInsideBossArena() {
        if (!app.combatData.isBossArenaActive) {
            return false;
        }
        return this.unitStats.unitController.unitType === 'boss';
    }
}
