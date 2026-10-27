import { _decorator, Node, Vec3 } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { CommonStats } from './../commonStats';
import app from '../../../app';
import { Building } from '../../common/building';
import { AppEventType } from '../../../appEventType';
import { MageController } from './mageController';
import CollisionService from '../../../utils/collisionService';
import { TargetIndex } from '../../../utils/targetIndex';

const { ccclass, property } = _decorator;

/**
 * @description: 法师AI决策中心，简化版
 */
@ccclass('MageBrain')
export class MageBrain extends BaseWindow {

    /**关联控制器*/
    public controller: MageController = null;

    /**关联的法师数值*/
    public stats: CommonStats = null;
    
    /**当前攻击目标*/
    private _currentTarget: Node = null;

    /**目标检测间隔*/
    private readonly TARGET_CHECK_INTERVAL = 0.3; // 减少检测频率，提高性能
    private _targetCheckTimer = 0;

    /**攻击冷却计时器*/
    private _attackTimer: number = 0;

    /** Boss阶段简化模式：锁定目标（默认Boss），仅在目标死亡时切换 */
    public simpleLockTargetMode: boolean = false;

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }

    public addListener() {
        app.notification.on(AppEventType.GAME_BOSS_START, this.fireBoss, this);
    }

    update(dt: number) {
        if (!this.controller || !this.stats || this.stats.prisoner || !app.commonModel.gameStatus) {
            return;
        }
        
        // Boss阶段简化锁定：仅在目标死亡/无效时切换，不做距离对比选择
        if (this.simpleLockTargetMode) {
            // 若当前目标无效则锁定Boss
            if (!this._currentTarget || !this._currentTarget.isValid || !this._currentTarget.active) {
                const bossNode = app.combatData?.bossFactionData?.boss;
                this._currentTarget = (bossNode && bossNode.isValid && bossNode.active) ? bossNode : null;
            }
            // 攻击/追击最小化逻辑
            this._attackTimer += dt;
            const t = this._currentTarget;
            if (!t || !t.isValid || !t.active) {
                this.controller?.onIdleRequest();
                return;
            }
            const distance = Vec3.distance(this.node.worldPosition, t.worldPosition);
            if (distance <= this.stats.attackRange) {
                if (this._attackTimer >= this.stats.attackInterval) {
                    this.controller?.onAttackRequest(t);
                    this._attackTimer = 0;
                } else {
                    this.controller?.onIdleRequest();
                }
            } else {
                this.controller?.onMoveRequest(t);
            }
            return;
        }

        // 攻击冷却计时器
        this._attackTimer += dt;
        
        // 定期检测目标（简化：减少检测频率）
        this._targetCheckTimer += dt;
        if (this._targetCheckTimer >= this.TARGET_CHECK_INTERVAL) {
            this._targetCheckTimer = 0;
            this.findNearestTarget();
        }

        // 决策逻辑
        this.makeDecision();
    }

    /** 主动触发决策 */
    public requestReevaluate(): void {
        if (!this.controller || !this.stats || this.stats.prisoner || !app.commonModel.gameStatus) {
            return;
        }
        this.makeDecision();
    }

    /** 简化的目标检测：找到最近的敌人 */
    private findNearestTarget() {
        const selfPos = this.node.getWorldPosition();
        const detectionRange = this.stats.attackRange + 100; // 检测范围
        let nearestTarget: Node | null = null;
        let nearestDistance = Infinity;
        const candidates = CollisionService.queryEnemiesInCircle(this.stats.faction, selfPos, detectionRange);
        for (const n of candidates) {
            if (!n || !n.isValid || !n.active || n === this.node) continue;
            const info = TargetIndex.get(n);
            if ((info.building?.Invincible) || (info.stats?.isInvincible)) continue;
            const distance = Vec3.distance(selfPos, n.getWorldPosition());
            if (distance < nearestDistance) {
                nearestDistance = distance;
                nearestTarget = n;
            }
        }
        if (nearestTarget !== this._currentTarget) {
            this._currentTarget = nearestTarget;
        }
    }

    /** 简化的决策逻辑 */
    private makeDecision() {
        // 没有目标 = 待机
        if (!this._currentTarget || !this._currentTarget.isValid || !this._currentTarget.active) {
            this.controller?.onIdleRequest();
            return;
        }

        // 有目标，检查距离
        const distance = Vec3.distance(this.node.worldPosition, this._currentTarget.worldPosition);
        
        if (distance <= this.stats.attackRange) {
            // 在攻击范围内
            if (this._attackTimer >= this.stats.attackInterval) {
                // 攻击冷却完毕
                this.controller?.onAttackRequest(this._currentTarget);
                this._attackTimer = 0;
            } else {
                // 攻击冷却中
                this.controller?.onIdleRequest();
            }
        } else {
            // 超出攻击范围，移动
            this.controller?.onMoveRequest(this._currentTarget);
        }
    }

    /** 获取当前目标 */
    public getTargetNode(): Node {
        return this._currentTarget;
    }

    /** 集火BOSS */
    public fireBoss() {
        if (app.combatData.bossFactionData.boss) {
            this._currentTarget = app.combatData.bossFactionData.boss;
            
        } else {
            this._currentTarget = null;
        }
    }

    /** 清空目标 */
    public clearTargetQueue() {
        this._currentTarget = null;
    }
}