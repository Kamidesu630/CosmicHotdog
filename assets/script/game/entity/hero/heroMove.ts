import { _decorator, Animation, Component, instantiate, Node, Prefab, Quat, SkeletalAnimation, Vec2, Vec3 } from 'cc';
import { HeroEventType } from './heroEvent';
import { HeroStats } from './heroStats';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';

const { ccclass, property } = _decorator;


@ccclass('HeroMove')
export class HeroMove extends BaseWindow {
    /**
     * HeroMove - 英雄移动控制
     *
     * 用途
     * - 读取全局摇杆输入（含力度）并映射到世界 XZ 方向；
     * - 基于 `HeroStats.moveSpeed` 进行动态速度计算；
     * - 可选使用 `NavMeshMgr.getClosestPoint` 做位置吸附，避免走出网格；
     * - 在移动/停止/战斗切换时广播对应的 `HeroEventType` 事件。
     */
    /** 是否正在移动 */
    private _isMoving: boolean = false;

    /**攻击状态*/
    private _isBattle: boolean = false;

    private _lastBattleState: boolean = false;

    /** 是否处于暂停（GAME_PAUSE）状态 */
    private _isPaused: boolean = false;

    /** 数值脚本（由 HeroController 注入） */
    public heroStatsScript: HeroStats = null;

    /** 玩家世界坐标缓存，避免重复创建 Vec3 */
    private _heroWorldPosition: Vec3 = new Vec3();


    constructor(){
        super();
        this.views["heroAnim"] = null;
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }

    public addListener(){
        app.notification.on(HeroEventType.HERO_ENTER_BATTLE, this.onEnterBattle, this);
        app.notification.on(HeroEventType.HERO_EXIT_BATTLE, this.onExitBattle, this);
        // app.notification.on(AppEventType.GAME_MONSTER_KILL, this.onExitBattle, this);
        app.notification.on(AppEventType.GAME_PAUSE, this.onGamePause, this);
        app.notification.on(AppEventType.GAME_START, this.onGameStart, this);
    }

    update(deltaTime: number) {
        this.execute(deltaTime);
    }

    /**监听玩家进入战斗状态*/
    private onEnterBattle(){
        this._isBattle = true;
    }
    /**监听玩家退出战斗状态*/
    private onExitBattle(){
        this._isBattle = false;
    }

    /** 暂停与恢复 */
    private onGamePause(){
        this._isPaused = true;
    }
    private onGameStart(){
        this._isPaused = false;
    }
    /**
     * 每帧执行玩家状态判断与移动调用
     * @param deltaTime 帧间隔时间
     */
    public execute(deltaTime: number) {
        // 从模型中取出“含力度”的原始方向向量（长度 ∈ [0,1]）
        const moveDir = app.combatData.joystickData.joystickRawDir;
        const isInput = moveDir && moveDir.length() > 0.01;

        // 玩家进入/退出移动状态时发送一次事件，避免重复
        if (isInput) {
            if (!this._isMoving) {
                this._isMoving = true;
                app.notification.emit(
                    this._isBattle ? HeroEventType.HERO_RUN_ATTACK : HeroEventType.HERO_RUN
                );
            } else {
                // 如果中途战斗状态切换，发对应跑动事件
                if (this._isBattle && !this._lastBattleState) {
                    app.notification.emit(HeroEventType.HERO_RUN_ATTACK);
                } else if (!this._isBattle && this._lastBattleState) {
                    app.notification.emit(HeroEventType.HERO_RUN);
                }
            }

            // 真正调用移动逻辑
            this.executeMove(deltaTime, moveDir);
        } else {
            // 松开摇杆后，若之前在移动，则触发站立或战斗站立
            if (this._isMoving) {
                this._isMoving = false;
                app.notification.emit(
                    this._isBattle ? HeroEventType.HERO_ATTACK : HeroEventType.HERO_STAND
                );
            }
        }

        // 记录本帧战斗状态，用于下次对比
        this._lastBattleState = this._isBattle;
    }



    /**
     * 执行角色移动（2D版）
     * @param deltaTime 帧间隔时间
     * @param moveDir   从摇杆获取的 Vec2(方向×力度)，length ∈ [0,1]
     */
    public executeMove(deltaTime: number, moveDir: Vec3) {
        const moveDirX = moveDir.x;
        const hero = this.views["heroAnim"];
        const heroScale = hero.getScale();
        if(moveDirX < 0){
            hero.setScale(new Vec3(-(Math.abs(heroScale.x)), heroScale.y, heroScale.z));
        }
        else if(moveDirX > 0){
            hero.setScale(new Vec3(Math.abs(heroScale.x), heroScale.y, heroScale.z));
        }

        // 1. 输入力度
        const inputStrength = moveDir.length();

        // 摇杆力度过小
        if (inputStrength < 0.01) {
            return;
        }

        // 2. 方向归一化
        const dir2D = moveDir.clone().normalize();

        const maxSpeed = this.heroStatsScript.speed;

        // 4. 本帧位移
        const offset = dir2D.multiplyScalar(maxSpeed * deltaTime);

        // 5. 当前坐标
        const currentPos = this.node.getPosition();

        // 6. 目标坐标
        const desiredPos = new Vec3(
            currentPos.x + offset.x,
            currentPos.y + offset.y,
            currentPos.z
        );

        const pathfindingSystems = app.combatData.mapPathfindingSystems;
        if (pathfindingSystems) {
            if (this._canMoveToWorld(desiredPos)) {
                this._applyHeroPosition(desiredPos);
                return;
            }

            const slideXPos = new Vec3(
                currentPos.x + offset.x,
                currentPos.y,
                currentPos.z
            );
            if (this._canMoveToWorld(slideXPos)) {
                this._applyHeroPosition(slideXPos);
                return;
            }

            const slideYPos = new Vec3(
                currentPos.x,
                currentPos.y + offset.y,
                currentPos.z
            );
            if (this._canMoveToWorld(slideYPos)) {
                this._applyHeroPosition(slideYPos);
                return;
            }

            return;
        }

        // 7. 应用移动
        this._applyHeroPosition(desiredPos);


        // （可选）动画状态
        // this.setAnimState(inputStrength);
    }

    /** 判断目标本地坐标对应的世界位置是否可移动 */
    private _canMoveToWorld(localPos: Vec3): boolean {
        const pathfindingSystems = app.combatData.mapPathfindingSystems;
        if (!pathfindingSystems) {
            return true;
        }

        const parent = this.node.parent;
        let worldPos: Vec3;
        if (parent) {
            worldPos = Vec3.transformMat4(new Vec3(), localPos, parent.worldMatrix);
        } else {
            worldPos = localPos.clone();
        }
        return pathfindingSystems.isWalkableWorld(worldPos);
    }

    /** 应用玩家位置并同步到单位注册表缓存 */
    private _applyHeroPosition(localPos: Vec3): void {
        this.node.setPosition(localPos);
        this.node.getWorldPosition(this._heroWorldPosition);
        app.combatData.unitRegistrySystem.updateUnitWorldPositionByNode(this.node, this._heroWorldPosition);
        app.combatData.sorting2DSystem.markSiblingOrderDirty();
    }


}


