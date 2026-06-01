import { _decorator, Vec3 } from 'cc';
import app from '../../../app';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { EnemyStats } from './enemyStats';

const { ccclass } = _decorator;

/**
 * EnemyMove - 怪物移动组件
 *
 * 用途
 * - 为怪物提供基于网格 A* 的路径跟随能力；
 * - 使用 PathfindingSystems 计算世界坐标路径，逐点前进；
 * - 在 2D 战斗场景中基于 XY 平面计算位移与朝向。
 *
 * 依赖
 * - app.combatData.mapPathfindingSystems：用于网格寻路；
 * - EnemyStats：提供移动速度；
 * - app.commonModel.gameStatus：为 false 时暂停 update 计算。
 */
@ccclass('EnemyMove')
export class EnemyMove extends BaseWindow {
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

    /** 关联的怪物数值脚本 */
    public enemyStats: EnemyStats = null;

    /** 怪物下一帧位置复用缓存 */
    private _nextPosition: Vec3 = new Vec3();

    constructor(){
        super();
        this.views['enemyAnim'] = null;
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }

    public addListener() {
    }

    update(dt: number) {
        if (!this._isMoving || !app.commonModel.gameStatus) {
            return;
        }

        const currentPos = this.node.position;
        const direction = Vec3.subtract(new Vec3(), this._targetPosition, currentPos);
        const distance = direction.length();
        if (distance <= 0.0001) {
            this._advancePath();
            return;
        }

        const moveSpeed = this.enemyStats.speed;
        direction.multiplyScalar(1 / distance);
        const offset = direction.clone().multiplyScalar(moveSpeed * dt);
        const nextPos = this._nextPosition;
        nextPos.set(currentPos);

        if (offset.length() >= distance) {
            nextPos.set(this._targetPosition);
        } else {
            nextPos.add(offset);
        }

        this._updateFacingByDirection(direction);
        this._applyEnemyPosition(nextPos);

        if (Vec3.distance(this.node.position, this._targetPosition) <= 0.01) {
            this._advancePath();
        }
    }

    /** 发起一次到世界坐标的寻路移动 */
    public moveTo(targetWorldPosition: Vec3, onArrive?: () => void) {
        const pathfindingSystems = app.combatData.mapPathfindingSystems;
        if (!pathfindingSystems) {
            console.error('[EnemyMove] mapPathfindingSystems 未初始化，无法执行寻路');
            return;
        }

        const startPos = this.node.getWorldPosition();
        const result = pathfindingSystems.queryPathByWorld(startPos, targetWorldPosition);
        this._onArriveCallback = onArrive;

        if (!result.success || result.worldPath.length === 0) {
            this._isMoving = false;
            if (this._onArriveCallback) {
                this._onArriveCallback();
            }
            return;
        }

        this._path = result.worldPath;
        this._pathIndex = this._path.length > 1 ? 1 : 0;
        this._setNextWaypointAsTarget();
        this._isMoving = true;
    }

    /** 立即按目标点朝向 */
    public faceTarget(targetWorldPosition: Vec3): void {
        const currentPos = this.node.getWorldPosition();
        const direction = Vec3.subtract(new Vec3(), targetWorldPosition, currentPos);
        this._updateFacingByDirection(direction);
    }

    /** 朝向目标点 */
    public faceTargetSmooth(targetWorldPosition: Vec3): void {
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
        this._path = [];
        this._pathIndex = 0;
        this._onArriveCallback = null;
    }

    /** 设置当前路径点为本地移动目标 */
    private _setNextWaypointAsTarget(): void {
        if (!this._path || this._pathIndex >= this._path.length) {
            this._isMoving = false;
            return;
        }

        const targetWorldPos = this._path[this._pathIndex];
        const parent = this.node.parent;
        if (parent) {
            this._targetPosition = parent.inverseTransformPoint(new Vec3(), targetWorldPos);
            return;
        }
        this._targetPosition = targetWorldPos.clone();
    }

    /** 推进到下一个路径点或结束移动 */
    private _advancePath(): void {
        this._pathIndex += 1;
        if (this._pathIndex >= this._path.length) {
            this._isMoving = false;
            this._applyEnemyPosition(this._targetPosition);
            const callback = this._onArriveCallback;
            this._onArriveCallback = null;
            if (callback) {
                callback();
            }
            return;
        }

        this._setNextWaypointAsTarget();
    }

    /** 按当前移动方向更新朝向 */
    private _updateFacingByDirection(direction: Vec3): void {
        if (direction.lengthSqr() <= 0.000001) {
            return;
        }
        this._updateFacingByX(direction.x);
    }

    /** 通过缩放翻转 2D 朝向 */
    private _updateFacingByX(dirX: number): void {
        if (Math.abs(dirX) <= 0.000001) {
            return;
        }

        const scale = this.views['enemyAnim'].scale;
        const absScaleX = Math.abs(scale.x);
        if (dirX > 0) {
            this.views['enemyAnim'].setScale(-absScaleX, scale.y, scale.z);
            return;
        }
        this.views['enemyAnim'].setScale(absScaleX, scale.y, scale.z);
    }

    /** 应用怪物位置并刷新渲染排序 */
    private _applyEnemyPosition(localPos: Vec3): void {
        this.node.setPosition(localPos);
        app.combatData.sorting2DSystem.markSiblingOrderDirty();
    }
}
