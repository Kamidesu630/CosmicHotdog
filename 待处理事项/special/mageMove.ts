import { _decorator, Node, Vec3 } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';
import { CommonStats } from './../commonStats';
import { MageController } from './mageController';
import { AppEventType } from '../../../appEventType';

const { ccclass, property } = _decorator;

@ccclass('MageMove')
export class MageMove extends BaseWindow {
    speed: number = 20;

    /** 是否正在移动 */
    public _isMoving: boolean = false;

    /**数值脚本*/
    StatsScript: CommonStats = null;

    /**法师控制脚本*/
    MageController: MageController = null;

    /** 移动检测相关参数 */
    private lastPosition: Vec3 = new Vec3();
    private isMoving: boolean = false;
    private moveCheckTimer: number = 0;
    private readonly MOVE_CHECK_INTERVAL: number = 0.1; // 检测间隔0.1秒
    private readonly MOVE_THRESHOLD: number = 0.5; // 移动阈值

    /** 移动状态变化回调 */
    public onMoveStateChanged: (isMoving: boolean) => void = null;

    /** 法师索引（用于区分不同法师的跟随位置）*/
    public mageIndex: number = 0;

    /** 是否需要传送 */
    private m_needTransale: boolean = false;

    /** 跟随距离配置 */
    private readonly FOLLOW_CONFIG = {
        baseFollowDistance: 150,    // 基础跟随距离
        leftRightOffset: 120,       // 左右偏移距离
        stopDistance: 220,          // 靠近主角时停止
        bufferDistance: 120,         // 停止的缓冲
        teleportDistance: 550       // 更远时直接传送
    };

    /** 避障配置 */
    private readonly AVOIDANCE_CONFIG = {
        avoidanceRadius: 60,        // 避障检测半径
        avoidanceForce: 30,         // 避障力度
        separationDistance: 50      // 法师之间的分离距离
    };

    /** 翻转控制配置 */
    private readonly FLIP_CONFIG = {
        minFlipInterval: 0.3,       // 最短翻转间隔（秒）
        flipThreshold: 0.05          // 翻转阈值（避免微小移动导致翻转）
    };

    /** 翻转控制相关 */
    private lastFlipTime: number = 0;
    private currentFacingDirection: number = 1; // 1=右, -1=左

    /** 跟随方向向量 */
    private m_followDir: Vec3 = new Vec3();

    /** 避障计算节流与缓存 */
    private _lastAvoidanceTime: number = 0;
    private _avoidanceCooldownSec: number = 0.1; // 100ms 计算一次
    private _cachedAvoidance: Vec3 = new Vec3(0, 0, 0);
    private _lastAvoidancePos: Vec3 = new Vec3();
    private _avoidancePosThreshold: number = 10; // 位置变更阈值

    // 缓存其它节点的 CommonStats，避免每帧 getComponent
    private _statsCache: WeakMap<Node, CommonStats> = new WeakMap();

    constructor() {
        super();
        this.views["body"] = null;
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
        // 缓存自身的 CommonStats（若未在外部注入）
        if (!this.StatsScript) {
            this.StatsScript = this.node.getComponent(CommonStats);
        }
    }

    public addListener() {
        // 初始化移动检测
        this.initMoveDetection();
        
        // 监听玩家复活事件
        app.notification.on(AppEventType.GAME_PLAYER_RESPAWN, this.onPlayerRespawn, this);
    }

    /**
     * @description 初始化移动检测
     */
    public initMoveDetection(): void {
        this.lastPosition = this.node.getWorldPosition().clone();
        this.isMoving = false;
        this.moveCheckTimer = 0;
    }

    update(deltaTime: number) {
        if (!app.commonModel.gameStatus) {
            return;
        }

        // 只有法师被解救成功后才处理移动逻辑
        if (this.StatsScript.prisoner) {
            return;
        }

        // 执行跟随逻辑（计算方向向量）- 始终优先
        this.executePlayerFollowMove(deltaTime);
        
        // 使用方向向量移动
        this.moveWithDirection(deltaTime);
        
        // 检测移动状态
        this.detectMovement(deltaTime);
    }

    /**
     * @description 检测移动状态
     */
    private detectMovement(deltaTime: number) {
        this.moveCheckTimer += deltaTime;
        
        // 每0.1秒检测一次位置变化
        if (this.moveCheckTimer >= this.MOVE_CHECK_INTERVAL) {
            this.moveCheckTimer = 0;
            
            const currentPos = this.node.getWorldPosition();
            const distance = Vec3.distance(currentPos, this.lastPosition);
            
            const wasMoving = this.isMoving;
            this.isMoving = distance > this.MOVE_THRESHOLD;
            
            // 更新记录的位置
            this.lastPosition = currentPos.clone();
            
            // 移动状态变化时通知控制器
            if (wasMoving !== this.isMoving) {
                this.onMoveStateChanged?.(this.isMoving);
            }
        }
    }

    /**
     * @description 执行2D移动（传统移动方式）
     */
    public executeMove2D(deltaTime: number, targetWorldPosition: Vec3 | null, moveType: string = "playerFollow") {
        // 基本检查
        if (this.StatsScript.prisoner) return;
        if (!targetWorldPosition) {
            this._isMoving = false;
            return;
        }

        const currentPos = this.node.getWorldPosition();
        const dirVec3 = targetWorldPosition.clone().subtract(currentPos);
        const distance = dirVec3.length();

        // 处理停止条件
        if (distance < this.FOLLOW_CONFIG.bufferDistance) {
            this._isMoving = false;
            return;
        }

        // 归一化方向
        if (distance > 0) {
            dirVec3.normalize();
        } else {
            this._isMoving = false;
            return;
        }

        // 计算移动距离
        const moveDistance = this.speed * deltaTime;
        
        // 限制移动距离不超过到目标的距离
        const actualMoveDistance = Math.min(moveDistance, distance);
        
        // 计算新位置
        const newPosition = currentPos.clone().add(dirVec3.clone().multiplyScalar(actualMoveDistance));
        
        // 设置新位置
        this.node.setWorldPosition(newPosition);
        this._isMoving = true;

        // 通知位置变化事件（用于触发排序）
        app.notification.emit(AppEventType.GAME_NODE_POSITION_CHANGED, this.node.uuid);

        // 使用新的翻转控制
        this.controlFlip(dirVec3.x, deltaTime);
    }

    /**
     * @description 使用方向向量移动（参考图片逻辑）
     */
    public moveWithDirection(deltaTime: number) {
        if (this.StatsScript.prisoner) return;
        
        // 如果没有跟随方向，不移动
        if (this.m_followDir.length() === 0) {
            this._isMoving = false;
            return;
        }

        // 计算移动距离
        const moveDistance = this.speed * deltaTime;
        
        // 计算新位置
        const currentPos = this.node.getWorldPosition();
        const newPosition = currentPos.clone().add(this.m_followDir.clone().multiplyScalar(moveDistance));
        
        // 设置新位置
        this.node.setWorldPosition(newPosition);
        this._isMoving = true;

        // 通知位置变化事件（用于触发排序）
        app.notification.emit(AppEventType.GAME_NODE_POSITION_CHANGED, this.node.uuid);

        // 使用新的翻转控制
        this.controlFlip(this.m_followDir.x, deltaTime);
    }

    /**
     * @description 获取当前是否在移动
     */
    public getIsMoving(): boolean {
        return this.isMoving;
    }

    /**
     * @description 获取是否正在跟随移动
     */
    public isFollowingPlayer(): boolean {
        if (this.StatsScript.prisoner) {
            return false;
        }

        const mainHeroNode = app.combatData?.heroData?.node;
        if (!mainHeroNode) {
            return false;
        }

        const selfPos = this.node.getWorldPosition();
        const heroPos = mainHeroNode.getWorldPosition();
        const distance = Vec3.distance(selfPos, heroPos);

        const { stopDistance, bufferDistance } = this.FOLLOW_CONFIG;

        // 如果距离超过缓冲距离，说明正在跟随移动
        return distance > bufferDistance;
    }

    /**
     * @description 获取实际的移动状态（用于动画判断）
     */
    public getActualMoveState(): boolean {
        // 如果正在跟随玩家，返回跟随状态
        if (this.isFollowingPlayer()) {
            return true;
        }
        
        // 否则返回检测到的移动状态
        return this.isMoving;
    }

    /**
     * @description 执行跟随玩家身后的移动逻辑
     */
    private executePlayerFollowMove(deltaTime: number) {
        const mainHeroNode = app.combatData?.heroData?.node;
        if (!mainHeroNode) {
            return;
        }

        const selfPos = this.node.getWorldPosition();
        const heroPos = mainHeroNode.getWorldPosition();
        const distance = Vec3.distance(selfPos, heroPos);

        // 距离阈值（根据是否被阻挡动态调整）
        const { teleportDistance } = this.FOLLOW_CONFIG;
        const { stopDistance, bufferDistance } = this.getDynamicFollowThresholds(heroPos);

        // 距离太远，传送
        if (distance > teleportDistance) {
            // 解救后不直接传送，而是正常跟随
            if (this.m_needTransale) {
                // 如果刚被解救，重置传送状态，正常跟随
                this.m_needTransale = false;
            } else {
                // 非解救情况，距离太远才传送
                this.m_needTransale = true;
                this.m_followDir.set(0, 0, 0);
                const targetPos = this.calculateBehindPosition(heroPos);
                this.node.setWorldPosition(targetPos);
                
                // 通知位置变化事件（用于触发排序）
                app.notification.emit(AppEventType.GAME_NODE_POSITION_CHANGED, this.node.uuid);
            }
        } 
        // 距离超过停止距离，跟随移动
        else if (distance > stopDistance) {
            // 计算方向,跟随主角
            Vec3.subtract(this.m_followDir, heroPos, selfPos);
            // 这里不直接移动,只给出方向
            this.m_followDir.normalize();
            
            // 应用避障逻辑
            this.m_followDir = this.applyAvoidanceToDirection(this.m_followDir);
            
            // 计算跟随目标位置
            const targetPos = this.calculateBehindPosition(heroPos);
            this.executeMove2D(deltaTime, targetPos, "playerFollow");
        } 
        // 缓冲区域，减速跟随
        else if (distance > bufferDistance) {
            Vec3.subtract(this.m_followDir, heroPos, selfPos);
            this.m_followDir.normalize().multiplyScalar((distance - bufferDistance) / (stopDistance - bufferDistance));
            
            // 应用避障逻辑
            this.m_followDir = this.applyAvoidanceToDirection(this.m_followDir);
            
            // 计算跟随目标位置
            const targetPos = this.calculateBehindPosition(heroPos);
            this.executeMove2D(deltaTime, targetPos, "playerFollow");
        } 
        // 距离足够近，停止移动
        else {
            // 停止移动
            this.m_followDir.set(0, 0, 0);
            this._isMoving = false;
        }
    }

    /**
     * @description 计算动态的跟随阈值：尽量靠近主角；若前方被单位顶住则扩大停止距离
     */
    private getDynamicFollowThresholds(heroPos: Vec3): { stopDistance: number, bufferDistance: number } {
        // 基础（尽可能靠近主角）
        const baseStop = 110;   // 更靠近主角
        const baseBuffer = 60;  // 小缓冲，避免抖动

        // 被阻挡时使用更大的阈值
        const blockedStop = 180;
        const blockedBuffer = 150;

        const isBlocked = this.isFrontBlocked(heroPos);
        return isBlocked ? { stopDistance: blockedStop, bufferDistance: blockedBuffer } : { stopDistance: baseStop, bufferDistance: baseBuffer };
    }

    /**
     * @description 判断前方是否被其它单位顶住（简单锥形/距离检测）
     */
    private isFrontBlocked(heroPos: Vec3): boolean {
        const selfPos = this.node.getWorldPosition();
        const toHero = heroPos.clone().subtract(selfPos);
        if (toHero.length() === 0) return false;
        toHero.normalize();

        // 使用法师之间的分离和前方锥形检测作为“被阻挡”的依据
        const mageMap = app.combatData?.mageMap;
        let blocked = false;
        if (mageMap) {
            for (const [uuid, mageNode] of mageMap) {
                if (blocked) break;
                if (mageNode === this.node) continue;
                if (!mageNode?.isValid || !mageNode.active) continue;

                let mageStats = this._statsCache.get(mageNode);
                if (!mageStats || !mageStats.isValid) {
                    mageStats = mageNode.getComponent(CommonStats);
                    if (mageStats) this._statsCache.set(mageNode, mageStats);
                }
                if (!mageStats || mageStats.prisoner) continue;

                const otherPos = mageNode.getWorldPosition();
                const toOther = otherPos.clone().subtract(selfPos);
                const dist = toOther.length();
                if (dist === 0) continue;
                toOther.normalize();

                // 前方锥形（约60度内）、且距离较近则认为被阻挡
                const cosAngle = toOther.dot(toHero);
                if (cosAngle > 0.5 && dist < 120) {
                    blocked = true;
                }
            }
        }

        if (blocked) return true;

        // 辅助依据：分离向量较强也视作被阻挡
        const avoidanceVector = this.computeAvoidanceVector();
        return avoidanceVector.length() > 10;
    }

    /**
     * @description 计算法师在英雄身后的位置
     */
    private calculateBehindPosition(heroPos: Vec3): Vec3 {
        const { baseFollowDistance, leftRightOffset } = this.FOLLOW_CONFIG;
        
        // 使用固定的向下方向作为身后位置基准
        const behindDirection = new Vec3(0, -1, 0);
        const behindOffset = behindDirection.clone().multiplyScalar(baseFollowDistance);
        
        let finalOffset = new Vec3();
        
        // 根据法师索引计算偏移
        switch (this.mageIndex) {
            case 0: // 正后方
                finalOffset = behindOffset;
                break;
            case 1: // 左后方
                const leftOffset = new Vec3(-1, 0, 0).normalize().multiplyScalar(leftRightOffset);
                finalOffset = behindOffset.clone().add(leftOffset);
                break;
            case 2: // 右后方
                const rightOffset = new Vec3(1, 0, 0).normalize().multiplyScalar(leftRightOffset);
                finalOffset = behindOffset.clone().add(rightOffset);
                break;
            case 3: // 最后方
                finalOffset = behindOffset.clone().multiplyScalar(1.5);
                break;
            default:
                finalOffset = behindOffset;
                break;
        }
        
        // 添加少量随机偏移避免重叠
        const randomOffset = new Vec3(
            (Math.random() - 0.5) * 10,
            (Math.random() - 0.5) * 10,
            0
        );
        
        return heroPos.clone().add(finalOffset).add(randomOffset);
    }

    /**
     * @description 玩家复活事件处理
     */
    private onPlayerRespawn(): void {
        if (this.StatsScript.prisoner) {
            return;
        }
        
        // 延迟执行传送
        this.scheduleOnce(() => {
            this.performRespawnTeleport();
        }, 0.2);
    }

    /**
     * @description 执行复活传送
     */
    private performRespawnTeleport(): void {
        const mainHeroNode = app.combatData?.heroData?.node;
        if (!mainHeroNode) {
            return;
        }

        const heroPos = mainHeroNode.getWorldPosition();
        const selfPos = this.node.getWorldPosition();
        const distance = Vec3.distance(selfPos, heroPos);

        // 如果距离太远才传送，否则正常跟随
        if (distance > this.FOLLOW_CONFIG.teleportDistance) {
            const targetPos = this.calculateBehindPosition(heroPos);
            this.node.setWorldPosition(targetPos);
            
            // 通知位置变化事件（用于触发排序）
            app.notification.emit(AppEventType.GAME_NODE_POSITION_CHANGED, this.node.uuid);
        } else {
            
        }
        
        this.m_needTransale = false; // 重置传送状态
        this._isMoving = false;
    }

    /**
     * @description 获取传送状态
     */
    get needTransale(): boolean {
        return this.m_needTransale;
    }

    /**
     * @description 设置传送状态
     */
    set needTransale(value: boolean) {
        this.m_needTransale = value;
    }

    /**
     * @description 立即停止当前移动（仅停止AI控制的移动，不影响跟随）
     */
    public stop() {
        // 只停止AI控制的移动，不影响跟随逻辑
        // 跟随逻辑会在update中自动处理
        this._isMoving = false;
        // 清空AI控制的方向向量，让跟随逻辑接管
        this.m_followDir.set(0, 0, 0);
    }

    /**
     * @description 移动到目标位置（用于AI控制）
     * @param target 目标节点
     */
    public moveTo(target: Node) {
        if (target && target.isValid && target.active) {
            // 计算到目标的方向
            const selfPos = this.node.getWorldPosition();
            const targetPos = target.getWorldPosition();
            Vec3.subtract(this.m_followDir, targetPos, selfPos);
            this.m_followDir.normalize();
            
            // 应用避障逻辑
            this.m_followDir = this.applyAvoidanceToDirection(this.m_followDir);
            
            // 设置移动状态
            this._isMoving = true;
        }
    }

    /**
     * @description 计算避障向量（与其他法师分离）
     */
    private computeAvoidanceVector(): Vec3 {
        const avoidanceVector = new Vec3(0, 0, 0);
        const selfPos = this.node.getWorldPosition();
        const { avoidanceRadius, avoidanceForce } = this.AVOIDANCE_CONFIG;

        // 获取所有法师
        const mageMap = app.combatData?.mageMap;
        if (!mageMap) {
            return avoidanceVector;
        }

        let neighborCount = 0;
        let totalAvoidanceForce = 0;

        // 遍历所有法师（限制最大检查数量，降低 O(N^2) 压力）
        let checked = 0;
        const MAX_CHECK = 16; // 每次最多检查 16 个邻居
        for (const [uuid, mageNode] of mageMap) {
            // 跳过自己
            if (mageNode === this.node) {
                continue;
            }

            // 检查法师是否有效
            if (!mageNode?.isValid || !mageNode.active) {
                continue;
            }

            // 检查法师是否已被解救（使用缓存避免频繁 getComponent）
            let mageStats = this._statsCache.get(mageNode);
            if (!mageStats || !mageStats.isValid) {
                mageStats = mageNode.getComponent(CommonStats);
                if (mageStats) this._statsCache.set(mageNode, mageStats);
            }
            if (!mageStats || mageStats.prisoner) {
                continue;
            }

            const magePos = mageNode.getWorldPosition();
            const distance = Vec3.distance(selfPos, magePos);

            // 如果距离小于避障半径，计算分离向量
            if (distance < avoidanceRadius && distance > 0) {
                // 计算分离方向（从其他法师指向自己）
                const separationDir = new Vec3();
                Vec3.subtract(separationDir, selfPos, magePos);
                separationDir.normalize();

                // 根据距离计算分离力度（距离越近，力度越大）
                const force = (avoidanceRadius - distance) / avoidanceRadius * avoidanceForce;
                separationDir.multiplyScalar(force);

                // 累加分离向量
                avoidanceVector.add(separationDir);
                neighborCount++;
                totalAvoidanceForce += force;
            }

            checked++;
            if (checked >= MAX_CHECK) break;
        }

        // 如果有邻居，平均分离向量
        if (neighborCount > 0) {
            avoidanceVector.multiplyScalar(1 / neighborCount);
            
            // 调试信息（可选）
            if (totalAvoidanceForce > 10) {
            }
        }

        return avoidanceVector;
    }

    /**
     * @description 应用避障逻辑到移动方向
     */
    private applyAvoidanceToDirection(direction: Vec3): Vec3 {
        // 节流与位置变更检测
        const nowSec = Date.now() / 1000;
        const pos = this.node.getWorldPosition();
        const posMoved = Vec3.distance(pos, this._lastAvoidancePos) >= this._avoidancePosThreshold;

        if ((nowSec - this._lastAvoidanceTime) >= this._avoidanceCooldownSec && posMoved) {
            this._cachedAvoidance = this.computeAvoidanceVector();
            this._lastAvoidanceTime = nowSec;
            this._lastAvoidancePos = pos.clone();
        }

        // 如果避障向量不为零，将其添加到移动方向
        if (this._cachedAvoidance.length() > 0) {
            const adjustedDirection = direction.clone().add(this._cachedAvoidance);
            if (adjustedDirection.length() > 0) {
                adjustedDirection.normalize();
                return adjustedDirection;
            }
        }

        return direction;
    }

    /**
     * @description 控制翻转（防止频繁翻转）
     */
    private controlFlip(directionX: number, deltaTime: number): void {
        // 如果方向变化很小，不翻转
        if (Math.abs(directionX) < this.FLIP_CONFIG.flipThreshold) {
            return;
        }

        // 计算目标朝向
        const targetDirection = directionX > 0 ? 1 : -1;

        // 如果朝向没有变化，不需要翻转
        if (targetDirection === this.currentFacingDirection) {
            return;
        }

        // 检查翻转时间间隔
        const currentTime = Date.now() / 1000; // 转换为秒
        if (currentTime - this.lastFlipTime < this.FLIP_CONFIG.minFlipInterval) {
            return; // 翻转间隔太短，跳过
        }

        // 执行翻转
        const scale = this.views["body"]?.getScale();
        if (scale) {
            if (targetDirection > 0) {
                scale.x = Math.abs(scale.x);
            } else {
                scale.x = -Math.abs(scale.x);
            }
            this.views["body"].setScale(scale);
            
            // 更新朝向和时间
            this.currentFacingDirection = targetDirection;
            this.lastFlipTime = currentTime;
        }
    }

    /**
     * @description 销毁时清理事件监听
     */
    protected onDestroy(): void {
        app.notification.off(AppEventType.GAME_PLAYER_RESPAWN, this.onPlayerRespawn, this);
        super.onDestroy();
    }
}