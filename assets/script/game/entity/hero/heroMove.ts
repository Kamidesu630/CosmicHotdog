import { _decorator, Vec3 } from 'cc';
import { HeroStats } from './heroStats';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { clampWorldPositionInsidePolygon } from '../../battle/common/bossArenaUtils';

const { ccclass } = _decorator;


@ccclass('HeroMove')
export class HeroMove extends BaseWindow {
    /**
     * HeroMove - 英雄移动控制
     *
     * 用途
     * - 读取全局摇杆输入（含力度）并映射到世界 XY 方向；
     * - 基于 `HeroStats.moveSpeed` 进行动态速度计算；
     * - 可选使用 `NavMeshMgr.getClosestPoint` 做位置吸附，避免走出网格；
     * - 仅维护移动输入事实与实际位移，不负责动画状态切换。
     */
    /** 是否正在移动 */
    private _isMoving: boolean = false;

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
    /** 地图边界裁剪后的世界坐标缓存 */
    private _clampedWorldPosition: Vec3 = new Vec3();
    /** 地图边界裁剪后的本地坐标缓存 */
    private _clampedLocalPosition: Vec3 = new Vec3();
    /** Boss 战区域裁剪后的世界坐标缓存 */
    private _bossArenaClampedWorldPosition: Vec3 = new Vec3();
    /** 输入方向缓存，避免移动时重复创建 Vec3 */
    private _moveDirCache: Vec3 = new Vec3();
    /** 本帧位移缓存，避免移动时重复创建 Vec3 */
    private _moveOffsetCache: Vec3 = new Vec3();
    /** 分步移动缓存，减少贴边跨格导致的卡顿感 */
    private _stepOffsetCache: Vec3 = new Vec3();
    /** 目标位置缓存 */
    private _desiredPosCache: Vec3 = new Vec3();
    /** 棱形轴滑动候选缓存 A */
    private _slideAxisAPosCache: Vec3 = new Vec3();
    /** 棱形轴滑动候选缓存 B */
    private _slideAxisBPosCache: Vec3 = new Vec3();
    /** 棱形轴方向缓存 A，对应左上/右下切向 */
    private _diamondAxisACache: Vec3 = new Vec3();
    /** 棱形轴方向缓存 B，对应右上/左下切向 */
    private _diamondAxisBCache: Vec3 = new Vec3();

    /** 单次子步最大位移，避免单帧跨越多个棱形格 */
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
    }

    update(deltaTime: number) {
        this.execute(deltaTime);
    }

    /** 暂停与恢复 */
    private onGamePause(){
        this._isPaused = true;
        this._pickupCheckElapsedSeconds = 0;
    }
    private onGameStart(){
        this._isPaused = false;
    }
    /**
     * 每帧执行玩家状态判断与移动调用
     * @param deltaTime 帧间隔时间
     */
    public execute(deltaTime: number) {
        if (this._isPaused) {
            this._isMoving = false;
            return;
        }
        if (app.combatData.isBossBattleTransitionPlaying) {
            this._isMoving = false;
            return;
        }

        // 从模型中取出“含力度”的原始方向向量（长度 ∈ [0,1]）
        const moveDir = app.combatData.joystickData.joystickRawDir;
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
        const moveDirX = moveDir.x;
        const hero = this.views["root"];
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
        Vec3.copy(this._moveDirCache, moveDir);
        this._moveDirCache.normalize();
        app.combatData.heroLastMoveDirection = this._moveDirCache;

        const maxSpeed = this.heroStatsScript.speed;

        // 4. 本帧位移
        Vec3.multiplyScalar(this._moveOffsetCache, this._moveDirCache, maxSpeed * deltaTime);

        // 5. 当前坐标
        const currentPos = this.node.getPosition();

        const pathfindingSystems = app.combatData.mapPathfindingSystems;
        const playerCollisionSystem = app.combatData.playerCollisionSystem;
        if (playerCollisionSystem) {
            this._moveWithPlayerCollision(currentPos, this._moveOffsetCache, deltaTime);
            return;
        }
        if (pathfindingSystems) {
            this._moveWithDiamondSlide(currentPos, this._moveOffsetCache, deltaTime);
            return;
        }

        // 7. 应用移动
        Vec3.add(this._desiredPosCache, currentPos, this._moveOffsetCache);
        this._applyHeroPosition(this._desiredPosCache, deltaTime);


        // （可选）动画状态
        // this.setAnimState(inputStrength);
    }

    /** 判断目标本地坐标对应的世界位置是否可移动 */
    private _canMoveToWorld(localPos: Vec3) {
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
        return pathfindingSystems.isWalkableWorldWithRadius(worldPos, this.heroStatsScript.size);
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
        this.node.setPosition(localPos);
        this.node.getWorldPosition(this._heroWorldPosition);
        if (app.combatData.isBossArenaActive) {
            clampWorldPositionInsidePolygon(
                this._heroWorldPosition,
                app.combatData.bossArenaWorldPointList,
                this._bossArenaClampedWorldPosition,
            );
            if (this._bossArenaClampedWorldPosition.x !== this._heroWorldPosition.x || this._bossArenaClampedWorldPosition.y !== this._heroWorldPosition.y) {
                const parent = this.node.parent;
                if (parent) {
                    parent.inverseTransformPoint(localPos, this._bossArenaClampedWorldPosition);
                    this.node.setPosition(localPos);
                } else {
                    this.node.setWorldPosition(this._bossArenaClampedWorldPosition);
                }
                this._heroWorldPosition.set(this._bossArenaClampedWorldPosition);
            }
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

    /** 按棱形网格切向执行滑动，减少贴边时的速度损失 */
    private _moveWithDiamondSlide(startPos: Vec3, totalOffset: Vec3, deltaTime: number) {
        /** 本帧总位移长度 */
        const moveDistance = totalOffset.length();
        /** 分步次数，避免单步跨过多个棱形格造成明显减速 */
        const stepCount = Math.max(1, Math.ceil(moveDistance / this._maxMoveStepDistance));

        Vec3.copy(this._desiredPosCache, startPos);
        Vec3.multiplyScalar(this._stepOffsetCache, totalOffset, 1 / stepCount);

        for (let i = 0; i < stepCount; i++) {
            if (!this._tryMoveOneStepWithDiamondSlide(this._desiredPosCache, this._stepOffsetCache)) {
                break;
            }
        }

        if (this._desiredPosCache.x === startPos.x && this._desiredPosCache.y === startPos.y) {
            return;
        }
        this._applyHeroPosition(this._desiredPosCache, deltaTime);
    }

    /** 处理单个子步位移，优先直走，其次沿棱形边界切向滑动 */
    private _tryMoveOneStepWithDiamondSlide(currentPos: Vec3, stepOffset: Vec3) {
        Vec3.add(this._slideAxisAPosCache, currentPos, stepOffset);
        if (this._tryMoveToCandidateLocalPos(currentPos, this._slideAxisAPosCache)) {
            return true;
        }

        /** 棱形边界第一条切向，方向为左上/右下 */
        this._diamondAxisACache.set(1, 1, 0);
        this._diamondAxisACache.normalize();
        /** 棱形边界第二条切向，方向为右上/左下 */
        this._diamondAxisBCache.set(1, -1, 0);
        this._diamondAxisBCache.normalize();

        /** 沿第一条切向的投影长度 */
        const axisAProjection = stepOffset.x * this._diamondAxisACache.x + stepOffset.y * this._diamondAxisACache.y;
        /** 沿第二条切向的投影长度 */
        const axisBProjection = stepOffset.x * this._diamondAxisBCache.x + stepOffset.y * this._diamondAxisBCache.y;

        this._slideAxisAPosCache.set(
            currentPos.x + this._diamondAxisACache.x * axisAProjection,
            currentPos.y + this._diamondAxisACache.y * axisAProjection,
            currentPos.z
        );
        this._slideAxisBPosCache.set(
            currentPos.x + this._diamondAxisBCache.x * axisBProjection,
            currentPos.y + this._diamondAxisBCache.y * axisBProjection,
            currentPos.z
        );

        /** 第一条切向的保留位移平方长度 */
        const axisALengthSq = axisAProjection * axisAProjection;
        /** 第二条切向的保留位移平方长度 */
        const axisBLengthSq = axisBProjection * axisBProjection;

        if (axisALengthSq >= axisBLengthSq) {
            if (this._tryMoveToCandidateLocalPos(currentPos, this._slideAxisAPosCache)) {
                return true;
            }
            if (this._tryMoveToCandidateLocalPos(currentPos, this._slideAxisBPosCache)) {
                return true;
            }
            return false;
        }

        if (this._tryMoveToCandidateLocalPos(currentPos, this._slideAxisBPosCache)) {
            return true;
        }
        if (this._tryMoveToCandidateLocalPos(currentPos, this._slideAxisAPosCache)) {
            return true;
        }
        return false;
    }

    /** 尝试移动到候选本地坐标，若超出地图边界则先裁掉外法向分量 */
    private _tryMoveToCandidateLocalPos(currentPos: Vec3, candidateLocalPos: Vec3) {
        this._clampCandidateLocalPosInsideMap(candidateLocalPos, this._clampedLocalPosition);
        if (!this._canMoveToWorld(this._clampedLocalPosition)) {
            return false;
        }
        Vec3.copy(currentPos, this._clampedLocalPosition);
        return true;
    }

    /** 将候选本地坐标对应的世界坐标裁到地图边界内，再还原回本地坐标 */
    private _clampCandidateLocalPosInsideMap(candidateLocalPos: Vec3, outLocalPos: Vec3) {
        const pathfindingSystems = app.combatData.mapPathfindingSystems;
        if (!pathfindingSystems) {
            Vec3.copy(outLocalPos, candidateLocalPos);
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
            this.heroStatsScript.size,
            this._clampedWorldPosition
        );

        if (parent) {
            parent.inverseTransformPoint(outLocalPos, this._clampedWorldPosition);
            return;
        }
        outLocalPos.set(this._clampedWorldPosition);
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
