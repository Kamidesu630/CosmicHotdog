import { _decorator, Vec3 } from 'cc';
import { HeroStats } from './heroStats';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';

const { ccclass } = _decorator;


@ccclass('HeroMove')
export class HeroMove extends BaseWindow {
    /**
     * HeroMove - 英雄移动控制
     *
     * 用途
     * - 读取全局摇杆输入（含力度）并映射到世界 XY 方向；
     * - 基于 `HeroStats.moveSpeed` 进行动态速度计算；
     * - 使用动态世界几何碰撞解算移动与贴墙滑动；
     * - 仅维护移动输入事实与实际位移，不负责动画状态切换。
     */
    /** 是否正在移动 */
    private _isMoving: boolean = false;

    /** 射击后短暂保持面向敌人，允许边退边打。 */
    private shotFacingTime = 0;

    public faceShot(dx: number) {
        this.shotFacingTime = 0.35;
        this.faceDirection(dx);
    }

    private faceDirection(dx: number) {
        /** 仅改变美术根节点，不翻转世界移动向量。 */
        const root = this.views['root'];
        if (dx * root.scale.x < 0) root.setScale(-root.scale.x, root.scale.y, root.scale.z);
    }

    /** 是否处于暂停（GAME_PAUSE）状态 */
    private _isPaused: boolean = false;

    /** 数值脚本（由 HeroController 注入） */
    public heroStatsScript: HeroStats = null;

    /** 玩家世界坐标缓存，避免重复创建 Vec3 */
    private _heroWorldPosition: Vec3 = new Vec3();
    /** 玩家当前本地坐标对应世界坐标缓存 */
    private _currentWorldPosition: Vec3 = new Vec3();
    /** 候选本地坐标对应的世界坐标缓存 */
    private _candidateWorldPosition: Vec3 = new Vec3();
    /** 玩家碰撞修正后的世界坐标缓存 */
    private _resolvedWorldPosition: Vec3 = new Vec3();
    /** 玩家碰撞修正后的本地坐标缓存 */
    private _resolvedLocalPosition: Vec3 = new Vec3();
    /** 输入方向缓存，避免移动时重复创建 Vec3 */
    private _moveDirCache: Vec3 = new Vec3();
    /** 本帧位移缓存，避免移动时重复创建 Vec3 */
    private _moveOffsetCache: Vec3 = new Vec3();
    /** 分步移动缓存，减少贴边跨格导致的卡顿感 */
    private _stepOffsetCache: Vec3 = new Vec3();
    /** 目标位置缓存 */
    private _desiredPosCache: Vec3 = new Vec3();

    /** 单次子步最大位移，避免高速移动穿过薄障碍 */
    private _maxMoveStepDistance: number = 8;

    /** 掉落物拾取检测间隔秒数 */
    private readonly _pickupCheckIntervalSeconds: number = 0.1;

    /** 掉落物拾取检测累计时间 */
    private _pickupCheckElapsedSeconds: number = 0;


    constructor(){
        super();
        this.views["root"] = null;
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }

    public addListener(){
        app.notification.on(AppEventType.GAME_PAUSE, this.onGamePause, this);
        app.notification.on(AppEventType.GAME_START, this.onGameStart, this);
        this.node.getWorldPosition(this._heroWorldPosition);
        app.combatData.heroWorldVelocity.set(0, 0, 0);
    }

    update(deltaTime: number) {
        this.execute(deltaTime);
    }

    /** 暂停与恢复 */
    private onGamePause(){
        this._isPaused = true;
        app.combatData.autoPlay.suspend();
        this._pickupCheckElapsedSeconds = 0;
        app.combatData.heroWorldVelocity.set(0, 0, 0);
    }
    private onGameStart(){
        this._isPaused = false;
    }
    /**
     * 每帧执行玩家状态判断与移动调用
     * @param deltaTime 帧间隔时间
     */
    public execute(deltaTime: number) {
        app.combatData.heroWorldVelocity.set(0, 0, 0);
        if (this._isPaused || app.combatData.isEvacuationCharging) {
            this._isMoving = false;
            app.combatData.autoPlay.suspend();
            return;
        }
        if (app.combatData.isBattleTransitionPlaying) {
            app.combatData.autoPlay.suspend();
            this._isMoving = false;
            return;
        }

        // 从模型中取出“含力度”的原始方向向量（长度 ∈ [0,1]）
        if (this.shotFacingTime > 0) this.shotFacingTime -= deltaTime;
        const moveDir = app.combatData.autoPlay.isRunning
            ? app.combatData.autoPlay.getDirection(deltaTime, this.heroStatsScript)
            : app.combatData.joystickData.joystickRawDir;
        const isInput = moveDir.length() > 0.01;

        if (isInput) {
            this._isMoving = true;
            // 真正调用移动逻辑
            this.executeMove(deltaTime, moveDir);
        } else {
            this._isMoving = false;
        }
    }



    /**
     * 执行角色移动（2D版）
     * @param deltaTime 帧间隔时间
     * @param moveDir   从摇杆获取的 Vec2(方向×力度)，length ∈ [0,1]
     */
    public executeMove(deltaTime: number, moveDir: Vec3) {
        if (this.shotFacingTime <= 0) this.faceDirection(moveDir.x);

        // 1. 输入力度
        const inputStrength = moveDir.length();

        // 摇杆力度过小
        if (inputStrength < 0.01) {
            return;
        }

        // 2. 方向归一化
        Vec3.copy(this._moveDirCache, moveDir);
        this._moveDirCache.normalize();
        app.combatData.heroLastMoveDirection = this._moveDirCache;

        const maxSpeed = this.heroStatsScript.speed;

        // 4. 本帧位移
        Vec3.multiplyScalar(this._moveOffsetCache, this._moveDirCache, maxSpeed * deltaTime);

        // 5. 当前坐标
        const currentPos = this.node.getPosition();

        this._moveWithPlayerCollision(currentPos, this._moveOffsetCache, deltaTime);
    }

    /** 使用玩家几何碰撞系统执行平滑滑墙 */
    private _moveWithPlayerCollision(startPos: Vec3, totalOffset: Vec3, deltaTime: number) {
        /** 本帧总位移长度 */
        const moveDistance = totalOffset.length();
        /** 分步次数，避免单步穿入过深导致贴边抖动 */
        const stepCount = Math.max(1, Math.ceil(moveDistance / this._maxMoveStepDistance));

        Vec3.copy(this._desiredPosCache, startPos);
        Vec3.multiplyScalar(this._stepOffsetCache, totalOffset, 1 / stepCount);

        for (let i = 0; i < stepCount; i++) {
            this._resolveOneStepByPlayerCollision(this._desiredPosCache, this._stepOffsetCache);
        }

        if (this._desiredPosCache.x === startPos.x && this._desiredPosCache.y === startPos.y) {
            return;
        }
        this._applyHeroPosition(this._desiredPosCache, deltaTime);
    }

    /** 使用玩家碰撞系统解析单个子步位移 */
    private _resolveOneStepByPlayerCollision(currentLocalPos: Vec3, stepOffset: Vec3) {
        /** 玩家碰撞系统实例 */
        const playerCollisionSystem = app.combatData.playerCollisionSystem;
        const parent = this.node.parent;
        if (parent) {
            Vec3.transformMat4(this._currentWorldPosition, currentLocalPos, parent.worldMatrix);
        } else {
            this._currentWorldPosition.set(currentLocalPos);
        }

        this._candidateWorldPosition.set(
            this._currentWorldPosition.x + stepOffset.x,
            this._currentWorldPosition.y + stepOffset.y,
            this._currentWorldPosition.z
        );
        playerCollisionSystem.resolveWorldMovement(
            this._currentWorldPosition,
            this._candidateWorldPosition,
            this.heroStatsScript.size,
            this._resolvedWorldPosition
        );

        if (parent) {
            parent.inverseTransformPoint(this._resolvedLocalPosition, this._resolvedWorldPosition);
        } else {
            this._resolvedLocalPosition.set(this._resolvedWorldPosition);
        }
        Vec3.copy(currentLocalPos, this._resolvedLocalPosition);
    }

    /** 应用玩家位置并同步到单位注册表缓存 */
    private _applyHeroPosition(localPos: Vec3, pickupCheckDeltaTime?: number) {
        /** 本次位移前的玩家世界坐标 */
        const previousX = this._heroWorldPosition.x;
        const previousY = this._heroWorldPosition.y;
        app.combatData.heroWorldVelocity.set(0, 0, 0);
        this.node.setPosition(localPos);
        this.node.getWorldPosition(this._heroWorldPosition);
        if (pickupCheckDeltaTime !== undefined && pickupCheckDeltaTime > 0) {
            /** 根据碰撞修正后的实际位移更新玩家世界速度 */
            app.combatData.heroWorldVelocity.set(
                (this._heroWorldPosition.x - previousX) / pickupCheckDeltaTime,
                (this._heroWorldPosition.y - previousY) / pickupCheckDeltaTime,
                0,
            );
        }
        app.combatData.unitRegistrySystem.updateUnitWorldPositionByNode(this.node, this._heroWorldPosition);
        this.tryPickupNearbyAfterPositionUpdated(pickupCheckDeltaTime);
        app.combatData.sorting2DSystem.markSiblingOrderDirty(this.node);
    }

    /** 按移动间隔执行掉落物拾取检测，传送等即时位置更新直接检测 */
    private tryPickupNearbyAfterPositionUpdated(pickupCheckDeltaTime?: number) {
        if (pickupCheckDeltaTime === undefined) {
            this._pickupCheckElapsedSeconds = 0;
            app.combatData.dropRegistrySystem.tryPickupNearbyByHero(this.node, this._heroWorldPosition);
            return;
        }
        this._pickupCheckElapsedSeconds += pickupCheckDeltaTime;
        if (this._pickupCheckElapsedSeconds < this._pickupCheckIntervalSeconds) {
            return;
        }
        this._pickupCheckElapsedSeconds = 0;
        app.combatData.dropRegistrySystem.tryPickupNearbyByHero(this.node, this._heroWorldPosition);
    }

    /** 当前是否处于移动输入状态 */
    public get isMoving(): boolean {
        return this._isMoving;
    }

    /** 传送到指定世界坐标 */
    public teleportToWorldPosition(worldPosition: Vec3) {
        /** 父节点 */
        const parent = this.node.parent;
        if (parent) {
            parent.inverseTransformPoint(this._resolvedLocalPosition, worldPosition);
            this._applyHeroPosition(this._resolvedLocalPosition);
            return;
        }
        this._applyHeroPosition(worldPosition);
    }


}
