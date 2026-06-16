import { _decorator } from 'cc';
import app from '../../../app';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { BattleUnitType } from '../../battle/systems/unitRegistrySystem';
import { EnemyAnimation } from './enemyAnimation';
import { EnemyAttackBase } from './enemyAttackBase';
import { EnemyBrain } from './enemyBrain';
import { EnemyMeleeAttack } from './enemyMeleeAttack';
import { EnemyMove } from './enemyMove';
import { EnemyRangedAttack } from './enemyRangedAttack';
import { EnemyStats } from './enemyStats';

const { ccclass } = _decorator;

/**
 * 怪物状态枚举
 */
export enum EnemyStatus {
    /** 待机 */
    IDLE = 0,
    /** 追击 */
    CHASE = 1,
    /** 攻击 */
    ATTACK = 2,
    /** 死亡 */
    DIE = 3,
}

/**
 * EnemyController - 怪物控制器
 *
 * 用途
 * - 协调怪物的移动、动画、AI 决策；
 * - 维护待机、追击、攻击、死亡等基础状态；
 * - 当前版本已清理 boss 和掉落相关逻辑，仅保留普通敌人控制流程。
 */
@ccclass('EnemyController')
export class EnemyController extends BaseWindow {
    /**怪物数据*/
    public enemyData:any = {};

    /** 动画脚本 */
    public enemyAnimation: EnemyAnimation = null;

    /** 移动脚本 */
    public enemyMove: EnemyMove = null;

    /** AI 决策脚本 */
    public enemyBrain: EnemyBrain = null;

    /** 数值脚本 */
    public enemyStats: EnemyStats = null;

    /** 攻击脚本 */
    public enemyAttack: EnemyAttackBase = null;

    /** 当前状态 */
    private _status: EnemyStatus = null;

    /** 行为锁 */
    private _isBusy: boolean = false;

    /** 重生次数 */
    public respawnCount: number = 0;

    /** 是否发现目标 */
    public targetLoock: boolean = false;

    /** 单位唯一编号 */
    private _unitId: number = 0;

    /** 数值基数 */
    public baseMultiplier: number = 1;

    constructor() {
        super();
        this.views['enemyAnim'] = null;
        this.views['damagePos'] = null;
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener(data);
    }

    /** 初始化各项脚本 */
    public addListener(data?: any) {
        this.enemyData = data;
        this.baseMultiplier = this.readBaseMultiplier(data);

        this.respawnCount += 1;
        this.node.active = true;
        this.targetLoock = false;
        this._isBusy = false;

        this.enemyStats = this.getComponent(EnemyStats) || this.node.addComponent(EnemyStats);
        this.enemyStats.enemyController = this;

        this.enemyAnimation = this.views['enemyAnim'].getComponent(EnemyAnimation) || this.views['enemyAnim'].addComponent(EnemyAnimation);
        this.enemyAnimation.enemyStats = this.enemyStats;
        this.enemyAnimation.enemyController = this;

        this.enemyBrain = this.getComponent(EnemyBrain) || this.node.addComponent(EnemyBrain);
        this.enemyBrain.enemyController = this;
        this.enemyBrain.enemyStats = this.enemyStats;
        this.enemyAnimation.enemyBrain = this.enemyBrain;

        this.enemyMove = this.getComponent(EnemyMove) || this.node.addComponent(EnemyMove);
        this.enemyMove.enemyStats = this.enemyStats;

        this.enemyAttack = this._resolveEnemyAttackComponent();
        this.enemyAttack.setupAttackContext(this, this.enemyStats, this.enemyBrain);
        this.enemyAttack.initUI();
        
        this.enemyStats.initUI();
        this.enemyBrain.initUI();
        this.enemyMove.initUI();
        this.enemyAnimation.initUI();
        this.registerUnit();

        this.setStatus(EnemyStatus.IDLE);
    }

    /** 注册怪物单位 */
    private registerUnit() {
        const runtime = app.combatData.unitRegistrySystem.registerUnit(
            this.node,
            BattleUnitType.ENEMY,
            2,
            this,
            this.enemyStats,
            this.enemyMove,
            this.views['damagePos'],
        );
        this._unitId = runtime.unitId;
        app.combatData.sorting2DSystem.markSiblingOrderDirty();
    }

    update(dt: number) {
        if (this._isBusy || !this.enemyBrain || !this.enemyMove) {
            return;
        }

        if (this._status === EnemyStatus.CHASE) {
            const playerPosition = this.enemyBrain.attackTargetPosition;
            this.enemyMove.moveTo(playerPosition);
            this.enemyMove.faceTargetSmooth(playerPosition);
            this.targetLoock = true;
        }
    }

    /**
     * 设置并切换怪物状态
     * @param status 要切换的状态
     */
    public setStatus(status: EnemyStatus) {
        if (this._isBusy) {
            if (status !== EnemyStatus.DIE) {
                return;
            }
        }

        if (this._status === status) {
            if (status !== EnemyStatus.ATTACK) {
                return;
            }
        }

        this._status = status;

        switch (this._status) {
            case EnemyStatus.IDLE:
                this.enemyAnimation.playIdleAnimation();
                this.enemyMove.stop();
                this.targetLoock = false;
                break;
            case EnemyStatus.CHASE:
                this.enemyMove.moveTo(this.enemyBrain.attackTargetPosition);
                this.enemyAnimation.playRunAnimation();
                break;
            case EnemyStatus.ATTACK: {
                this._isBusy = true;
                this.enemyMove.stop();

                this.enemyMove.faceTarget(this.enemyBrain.attackTargetPosition);

                this.enemyAnimation.playAttackAnimation(() => {
                    this._isBusy = false;
                    this.setStatus(EnemyStatus.IDLE);
                });
                break;
            }
            case EnemyStatus.DIE:
                this._isBusy = true;
                this.enemyAnimation.playDeathAnimation(() => {
                    this.recycle();
                });
                this.enemyMove.stop();
                this.targetLoock = false;
                break;
        }
    }

    /** 获取当前是否处于不可打断状态 */
    public isBusy(): boolean {
        return this._isBusy;
    }

    /** 获取当前状态 */
    public getCurrentStatus(): EnemyStatus {
        return this._status;
    }

    /** 怪物死亡 */
    public die() {
        this.setStatus(EnemyStatus.DIE);
    }

    /** 执行一次攻击 */
    public executeAttack() {
        this.enemyAttack.executeAttack();
    }

    /** 怪物回收 */
    public recycle() {
        // app.combatData.unitRegistrySystem.unregisterUnitByNode(this.node);
        app.objectPoolManager.recycle(this.readPoolKey(), this.node);
        this.targetLoock = false;
        this._isBusy = false;
        this._status = EnemyStatus.IDLE;
    }

    protected onDestroy() {
        app.combatData.unitRegistrySystem.unregisterUnitByNode(this.node);
    }

    /** 根据配置获取敌人攻击组件 */
    private _resolveEnemyAttackComponent() {
        const bulletId = Number(this.enemyData.useBulletId);
        if (Number.isFinite(bulletId)) {
            if (bulletId > 0) {
                return this.getComponent(EnemyRangedAttack) || this.node.addComponent(EnemyRangedAttack);
            }
        }
        return this.getComponent(EnemyMeleeAttack) || this.node.addComponent(EnemyMeleeAttack);
    }

    /** 读取怪物基础倍率 */
    private readBaseMultiplier(data: { [key: string]: unknown }) {
        const rawValue = data.baseMultiplier;
        if (rawValue === undefined || rawValue === null || rawValue === '') {
            return 1;
        }
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue) || numberValue <= 0) {
            throw new Error(`[EnemyController] 怪物基础倍率非法: enemy=${data.name}, baseMultiplier=${rawValue}`);
        }
        return numberValue;
    }

    /** 读取怪物对象池键 */
    private readPoolKey() {
        const poolKey = String(this.enemyData.key).trim();
        if (poolKey.length <= 0) {
            throw new Error(`[EnemyController] 怪物对象池键为空: enemy=${this.enemyData.name}`);
        }
        return poolKey;
    }

}
