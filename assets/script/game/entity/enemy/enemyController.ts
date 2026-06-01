import { _decorator, Material, Node, SkinnedMeshRenderer } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { BattleUnitType } from '../../battle/systems/unitRegistrySystem';
import { EnemyAnimation } from './enemyAnimation';
import { EnemyBrain } from './enemyBrain';
import { EnemyMove } from './enemyMove';
import { EnemyStats } from './enemyStats';

const { ccclass, property } = _decorator;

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
    /**怪物数据id*/
    public enemyId: number = 0;
    /** 动画脚本 */
    public enemyAnimation: EnemyAnimation = null;

    /** 移动脚本 */
    public enemyMove: EnemyMove = null;

    /** AI 决策脚本 */
    public enemyBrain: EnemyBrain = null;

    /** 数值脚本 */
    public enemyStats: EnemyStats = null;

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

    constructor() {
        super();
        this.views['enemyAnim'] = null;
        this.views['damagePos'] = null;
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }

    /** 初始化各项脚本 */
    public addListener() {
        this.respawnCount += 1;
        this.node.active = true;
        this.targetLoock = false;
        this._isBusy = false;

        this.enemyStats = this.getComponent(EnemyStats) || this.node.addComponent(EnemyStats);
        this.enemyStats.enemyController = this;

        this.enemyAnimation = this.views['enemyAnim'].getComponent(EnemyAnimation) || this.views['enemyAnim'].addComponent(EnemyAnimation);
        this.enemyAnimation.enemyStats = this.enemyStats;

        this.enemyBrain = this.getComponent(EnemyBrain) || this.node.addComponent(EnemyBrain);
        this.enemyBrain.enemyController = this;
        this.enemyBrain.enemyStats = this.enemyStats;
        this.enemyAnimation.enemyBrain = this.enemyBrain;

        this.enemyMove = this.getComponent(EnemyMove) || this.node.addComponent(EnemyMove);
        this.enemyMove.enemyStats = this.enemyStats;
        
        this.enemyStats.initUI();
        this.enemyBrain.initUI();
        this.enemyMove.initUI();
        this.enemyAnimation.initUI();
        this.registerUnit();

        this.setStatus(EnemyStatus.IDLE);
    }

    /** 注册怪物单位 */
    private registerUnit(): void {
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
        if (this._isBusy && status !== EnemyStatus.DIE) {
            return;
        }

        if (this._status === status && status !== EnemyStatus.ATTACK) {
            return;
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
    public die(code: string, damage: number) {

        // this.setStatus(EnemyStatus.DIE);

        // const targetMap = app.combatData.enemyMap;
        // const node = targetMap.get(code);
        // if (node) {
        //     targetMap.delete(code);
        // }

        // app.notification.off(AppEventType.GAME_MONSTER_KILL, this.die, this);
    }

    /** 怪物回收 */
    public recycle() {
        app.combatData.unitRegistrySystem.unregisterUnitByNode(this.node);
        app.combatData.sorting2DSystem.markSiblingOrderDirty();
        this.node.active = false;
        this.targetLoock = false;
        this._isBusy = false;
        this._status = EnemyStatus.IDLE;

        // const gameController: any = app.commonModel.controller.getComponent('GameController');
        // gameController.monsterPool.put(this.node);
    }

    protected onDestroy(): void {
        app.combatData.unitRegistrySystem.unregisterUnitByNode(this.node);
    }

}
