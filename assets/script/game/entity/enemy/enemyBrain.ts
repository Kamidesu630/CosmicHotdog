import { _decorator, Node, Vec3 } from 'cc';
import app from '../../../app';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { MobController, MonsterStatus } from './enemyController';
import { EnemyStats } from './enemyStats';

const { ccclass, property } = _decorator;

/**
 * AIBrain - 怪物 AI 决策中心（性能优化版）
 *
 * 用途
 * - 怪物全程追击玩家，基于距离决定行为：ATTACK > CHASE > IDLE
 * - 负责与 `MobController` 的状态交互（setStatus）
 *
 * 优化策略：
 * 1. 分帧处理：根据怪物 UUID 哈希值分散到不同帧更新
 * 2. 决策节流：非关键状态下降低更新频率
 * 3. Vec3 复用：减少临时对象创建
 *
 * 简版流程：
 *   距离 <= attackRange 且 冷却就绪 -> ATTACK
 *   距离 <= chaseRange -> CHASE
 *   否则 -> IDLE
 */
@ccclass('AIBrain')
export class AIBrain extends BaseWindow {

    /**关联控制器*/
    public controller: MobController = null;

    /**关联的怪物数值*/
    public stats: EnemyStats = null;

    /**玩家节点*/
    private _playerNode: Node = null;

    /**攻击计时器*/
    private _attackTimer: number = 0;

    /**当前攻击目标（始终为玩家）*/
    public attackTarget: Node | null = null;

    // ========== 分帧处理优化 ==========

    /**分帧间隔（将怪物分散到多少帧处理）*/
    private static readonly FRAME_SPREAD: number = 3;

    /**全局帧计数器（所有 AIBrain 共享）*/
    private static _globalFrameCount: number = 0;

    /**本实例的帧偏移（基于 UUID 哈希）*/
    private _frameOffset: number = 0;

    /**决策累计时间（用于节流）*/
    private _decisionTimer: number = 0;

    /**决策间隔（秒）- 非攻击状态下的更新频率*/
    private readonly _decisionInterval: number = 0.1;

    // ========== 追击加速相关 ==========

    /**加速触发距离阈值*/
    public speedBoostDistance: number = 30;

    /**加速后的移动速度*/
    public boostedSpeed: number = 20;

    /**是否正在加速状态*/
    private _isBoosted: boolean = false;

    /**
     * @description: 初始化，由框架自动调用
     */
    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }

    public addListener(){
        this._playerNode = app.combatData.heroData.node;
        this._attackTimer = this.stats.attackInterval;
        this.attackTarget = this._playerNode;

        // 计算帧偏移（基于 UUID 哈希，分散到不同帧）
        this._frameOffset = this._hashCode(this.node.uuid) % AIBrain.FRAME_SPREAD;

        if (this.controller) {
            this.controller.setStatus(MonsterStatus.IDLE);
        }
    }

    /**
     * 简单的字符串哈希函数
     */
    private _hashCode(str: string): number {
        let hash = 0;
        for (let i = 0; i < str.length; i++) {
            hash = ((hash << 5) - hash) + str.charCodeAt(i);
            hash |= 0;
        }
        return Math.abs(hash);
    }

    update(dt: number) {
        if (!this._playerNode || !this.controller || !this.stats ||
            this.controller.getCurrentStatus() === MonsterStatus.DIE ||
            !app.commonModel.gameStatus) {
            return;
        }

        // 控制器忙碌时暂停决策
        if (this.controller.isBusy()) {
            return;
        }

        // 攻击计时器始终更新（保证攻击冷却准确）
        this._attackTimer += dt;

        // ========== 分帧处理逻辑 ==========
        // 累计决策时间
        this._decisionTimer += dt;

        // 未到决策间隔，跳过（每 0.1 秒决策一次）
        if (this._decisionTimer < this._decisionInterval) {
            return;
        }

        // 重置决策计时器
        this._decisionTimer = 0;

        // ========== AI 决策逻辑 ==========
        const myPos = this.node.worldPosition;
        const playerPos = this._playerNode.worldPosition;

        // 使用平方距离避免开方（性能优化）
        const dx = myPos.x - playerPos.x;
        const dz = myPos.z - playerPos.z;
        const distanceSq = dx * dx + dz * dz;

        const attackRangeSq = this.stats.attackRange * this.stats.attackRange;
        const chaseRangeSq = this.stats.chaseRange * this.stats.chaseRange;

        // AI决策：攻击 > 追击 > 待机
        if (distanceSq <= attackRangeSq) {
            if (this._attackTimer >= this.stats.attackInterval) {
                this.controller.setStatus(MonsterStatus.ATTACK);
                this._attackTimer = 0;
            } else {
                this.controller.setStatus(MonsterStatus.IDLE);
                // this.controller.MoveScript.faceTargetSmooth(playerPos, dt);
            }
        } else if (distanceSq <= chaseRangeSq) {
            this.controller.setStatus(MonsterStatus.CHASE);
        } else {
            this.controller.setStatus(MonsterStatus.IDLE);
        }
    }

    /**
     * @description: 获取AI当前锁定的玩家目标
     * @returns {Node} 玩家节点
     */
    public getPlayerNode(): Node {
        return this._playerNode;
    }
} 