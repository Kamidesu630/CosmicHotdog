import { _decorator, Component, Vec3, Node, Quat, CCFloat } from 'cc';
import app from '../../../app';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { EnemyStats} from './enemyStats';

const { ccclass, property } = _decorator;

/**
 * AIMove - 通用 AI 移动组件
 *
 * 用途
 * - 为怪物/非玩家单位提供"路径跟随 + 动态避障 + 朝向"能力；
 * - 基于 NavMeshMgr.findPath 计算折线路径，逐点前进；
 * - 结合 app.combatData.enemyMap 实现简单的"分离（Separation）"避障；
 * - 使用几何碰撞检测（Circle vs OBB）实现建筑物避障。
 *
 * 使用方法
 * - 挂在怪物根节点上，并在控制器（如 MobController）中：
 *   - 设置 this.MoveScript.stats = MonsterStats；
 *   - 调用 moveTo(worldPos, onArrive?) 以启动移动；
 *   - 需要时调用 stop() 立即停止；
 *   - 可用 faceTarget 或 faceTargetSmooth 进行就地朝向调整。
 *
 * 依赖
 * - app.combatData.navMeshMgr：用于寻路；
 * - app.combatData.buildingCollisionMgr：用于几何碰撞检测；
 * - MonsterStats：提供 moveSpeed/radius 等参数；
 * - app.commonModel.gameStatus：为 false 时暂停 update 计算（统一暂停）。
 */
@ccclass('EnemyMove')
export class EnemyMove extends BaseWindow {

    /**是否正在移动的标志位*/
    private _isMoving: boolean = false;

    /**当前移动的目标点（本地坐标）*/
    private _targetPosition: Vec3 = null;

    /**到达最终目标后的回调函数*/
    private _onArriveCallback: () => void = null;
    
    /**寻路得到的路径点数组（世界坐标）*/
    private _path: Vec3[] = [];

    /**当前路径点索引*/
    private _pathIndex: number = 0;

    /** 关联的怪物数值脚本（由 Controller 注入） */
    public stats: EnemyStats = null;

    /**
     * @description: 初始化，由框架自动调用
     */
    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }

    public addListener(){
    }


    update(dt: number) {

        if (!this._isMoving || !this._targetPosition || !app.commonModel.gameStatus) {
            return;
        }

        // --- 1. 计算朝向和位移 ---
        const currentPos = this.node.position;
        Vec3.subtract(this._tempDirection, this._targetPosition, currentPos);
        this._tempDirection.normalize();

        const moveSpeed = this.stats.speed;
        this._tempOffset.set(this._tempDirection);
        this._tempOffset.multiplyScalar(moveSpeed * dt);

        // --- 3. 更新位置 ---
        this.node.setPosition(this._tempNewPos);
 
        // --- 5. 到达检测 ---
        const distance = Vec3.distance(this.node.position, this._targetPosition);
        if (distance < 0.1) {
            this._pathIndex++;
            if (this._pathIndex >= this._path.length) {
                this._isMoving = false;
                this.node.setPosition(this._targetPosition);
                if (this._onArriveCallback) {
                    this._onArriveCallback();
                }
            } else {
                this.setNextWaypointAsTarget();
            }
        }
    }
    
    /**
     * @description 命令角色使用 寻路到指定的世界坐标
     * @param targetWorldPosition 目标点的世界坐标
     * @param onArrive 到达目标点后执行的可选回调函数
     */
    public moveTo(targetWorldPosition: Vec3, onArrive?: () => void) {
        // @ts-ignore
        const navMeshMgr: NavMeshMgr = app.combatData.navMeshMgr;
        if (!navMeshMgr) {
            console.error("AIMove: NavMeshManager not found on app.combatData!");
            return;
        }
        
        const startPos = this.node.getWorldPosition();
        this._path = navMeshMgr.findPath(startPos, targetWorldPosition);

        this._onArriveCallback = onArrive;

        if (this._path && this._path.length > 0) {
            this._pathIndex = 1;
            this.setNextWaypointAsTarget();
            this._isMoving = true;
        } else {
            // console.warn("AIMove: No path found.");
            this._isMoving = false;
            // 如果找不到路径，也可以考虑直接执行回调
            if (this._onArriveCallback) {
                this._onArriveCallback();
            }
        }
    }
    
    /**
     * @description 设置路径中的下一个点为当前移动目标（_targetPosition）
     */
    private setNextWaypointAsTarget(): void {
        if (!this._path || this._pathIndex >= this._path.length) {
            this._isMoving = false;
            return;
        }
    
        const targetWorldPos = this._path[this._pathIndex];
        
        // 将世界坐标目标点转换为节点的本地坐标
        const parent = this.node.parent;
        if (parent) {
            this._targetPosition = parent.inverseTransformPoint(new Vec3(), targetWorldPos);
        } else {
            this._targetPosition = targetWorldPos;
        }
    }

    /**
     * @description 立即停止当前的一切移动
     */
    public stop() {
        this._isMoving = false;
        this._path = [];
        this._pathIndex = 0;
        this._onArriveCallback = null;
    }

}