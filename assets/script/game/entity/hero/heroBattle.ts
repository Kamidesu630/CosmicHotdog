import { _decorator, Node, Vec3 } from 'cc';
import { HeroEventType } from './heroEvent';
import { HeroWeapon } from './heroWeapon';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';
import { HeroController } from './heroController';
import { AppEventType } from '../../../appEventType';
const { ccclass, property } = _decorator;

/**
 * HeroBattle - 英雄战斗驱动
 *
 * 用途
 * - 负责玩家自动索敌、攻击范围判定、脱锁清理；
 * - 负责武器冷却检查，并在满足条件时请求 `HeroController` 进入攻击状态；
 * - 负责等待 Spine 攻击事件，在命中开火帧时真正通知武器发射子弹；
 * - 负责缓存本轮攻击起手时的目标快照，避免目标在前摇期间脱锁后出现空挥无子弹。
 *
 * 当前职责边界
 * - 不负责移动与待机动画切换，这部分统一交给 `HeroController`；
 * - 不直接驱动普通 `RUN/STAND` 状态，只在攻击起手时调用 `enterAttackState(...)`；
 * - 不直接播放动画，只消费 `HERO_SHOOT_START` 事件并完成真正的开火。
 *
 * 当前攻击流程
 * 1. 每帧执行 `autoTargetLock()`，没有目标时自动索敌；
 * 2. 找到目标后，持续检测目标是否有效、是否仍在武器攻击范围内；
 * 3. 冷却完成后缓存本轮攻击目标与目标坐标，并请求总控进入攻击动画；
 * 4. 等待 `HeroAnimation` 在 Spine 攻击事件帧发出 `HERO_SHOOT_START`；
 * 5. 收到事件后优先对缓存目标开火；若目标已失效，则退回到缓存坐标发射这一发子弹；
 * 6. 当目标死亡、失活或跑出攻击范围时，清空当前锁定目标并退出战斗状态。
 */
@ccclass('HeroBattle')
export class HeroBattle extends BaseWindow {
    /**锁定目标*/
    public target:Node = null;

    /**关联武器脚本*/
    public heroWeaponScript:HeroWeapon = null;

    /**关联控制器*/
    public heroControllerScript: HeroController = null;

    /** 当前是否正在等待攻击动画开火事件 */
    private _isWaitingShootEvent: boolean = false;

    /** 当前是否处于战斗状态 */
    private _isInBattle: boolean = false;

    /** 本轮攻击起手时缓存的目标节点 */
    private _pendingShootTarget: Node = null;

    /** 本轮攻击起手时缓存的目标世界坐标 */
    private _pendingShootWorldPosition: Vec3 = new Vec3();

    /** 当前是否处于暂停状态 */
    private _isPaused: boolean = false;


    constructor(){
        super();
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }

    public addListener(){
        app.notification.on(HeroEventType.HERO_SHOOT_START, this.onShootStart, this);
        app.notification.on(AppEventType.GAME_PAUSE, this.onGamePause, this);
        app.notification.on(AppEventType.GAME_START, this.onGameStart, this);
        this._isPaused = !app.commonModel.gameStatus;
    }

    protected update(dt: number) {
        if (this._isPaused) {
            return;
        }
        this.autoTargetLock();
    }

    /** 游戏暂停 */
    private onGamePause() {
        this._isPaused = true;
    }

    /** 游戏恢复 */
    private onGameStart() {
        this._isPaused = false;
    }


    /**索敌逻辑*/
    public autoTargetLock(){
        //无目标开始索敌
        if(!this.target){
            // 先尝试找新目标
            this.autoFindTarget();
        }

        //有目标状态
        if(this.target){
            //检测目标是否离开攻击范围
            this.checkTargetUnlock();
        }
    }

    /**自动索敌*/
    public autoFindTarget(){
        //获取武器范围
        const attackRange = this.heroWeaponScript.getCurrentWeaponAttackRange();
        //根据武器范围查找最近敌人
        this.target = app.combatData.unitRegistrySystem.findNearestEnemyNode(this.node,attackRange);

        if(this.target){
            //锁定目标
            this._isInBattle = true;
            app.notification.emit(HeroEventType.HERO_ENTER_BATTLE);
            this.tryStartAttackAnimation();
        }
    }

    /**检测目标是否脱锁,未脱锁则武器系统进行攻击*/
    checkTargetUnlock() {
        // 检查目标是否无效或已死亡
        if (!this.target || !this.target.isValid || !this.target.active) {
            this.clearTarget(this._isWaitingShootEvent, 'target_invalid');
            return;
        }

        const targetUnit = app.combatData.unitRegistrySystem.getUnitByNode(this.target);
        if (targetUnit === null) {
            this.clearTarget(this._isWaitingShootEvent, 'target_unregistered');
            return;
        }

        const attackRange = this.heroWeaponScript.getCurrentWeaponAttackRange();
        const targetWorldPosition = new Vec3();
        targetUnit.damagePos.getWorldPosition(targetWorldPosition);
        const playerWorldPosition = new Vec3();
        app.combatData.unitRegistrySystem.getDamagePosByNode(this.node).getWorldPosition(playerWorldPosition);
        const distance = Vec3.distance(playerWorldPosition, targetWorldPosition);

        if (distance > attackRange) {
            this.clearTarget(this._isWaitingShootEvent, `out_of_range distance=${distance.toFixed(2)} attackRange=${attackRange.toFixed(2)}`);
        }
        else {
            this.tryStartAttackAnimation();
        }
    }

    /**清空目标*/
    clearTarget(keepPendingShoot: boolean = false, reason: string = 'manual_clear') {
        const hadTarget = this.target !== null;
        this.target = null;
        this._isInBattle = false;
        if (!keepPendingShoot) {
            this._isWaitingShootEvent = false;
            this.clearPendingShootData();
        }
        if (hadTarget) {
            app.notification.emit(HeroEventType.HERO_EXIT_BATTLE);
        }
    }

    /**遍历拾取金币*/
    pickGoldCoin() {
    }

    /** 冷却就绪后请求攻击动画，真正发弹交给动画事件回调 */
    private tryStartAttackAnimation() {
        if (this._isPaused) {
            return;
        }

        if (this._isWaitingShootEvent) {
            return;
        }

        if (this.heroControllerScript.isAttackAnimationLocked) {
            return;
        }

        if (!this.heroWeaponScript.canAttack()) {
            return;
        }

        if (!this.cachePendingShootData()) {
            return;
        }

        this._isWaitingShootEvent = true;
        this.heroControllerScript.enterAttackState(this.heroControllerScript.heroMoveScript.isMoving);
    }

    /** 攻击动画命中开火帧时，真正执行一次发弹 */
    private async onShootStart(): Promise<void> {
        if (this._isPaused) {
            return;
        }

        if (!this._isWaitingShootEvent) {
            return;
        }

        if (this._pendingShootTarget) {
            if (this._pendingShootTarget.isValid) {
                if (this._pendingShootTarget.active) {
                    if (app.combatData.unitRegistrySystem.getUnitByNode(this._pendingShootTarget) !== null) {
                        await this.heroWeaponScript.attackTarget(this._pendingShootTarget);
                    } else {
                        await this.heroWeaponScript.attackWorldPosition(this._pendingShootWorldPosition);
                    }
                } else {
                    await this.heroWeaponScript.attackWorldPosition(this._pendingShootWorldPosition);
                }
            } else {
                await this.heroWeaponScript.attackWorldPosition(this._pendingShootWorldPosition);
            }
        } else {
            await this.heroWeaponScript.attackWorldPosition(this._pendingShootWorldPosition);
        }

        this._isWaitingShootEvent = false;
        this.clearPendingShootData();
    }

    /** 缓存本轮攻击起手时的目标快照，保证挥出动作后至少发出这一发子弹 */
    private cachePendingShootData() {
        const targetUnit = app.combatData.unitRegistrySystem.getUnitByNode(this.target);
        if (targetUnit === null) {
            this.clearTarget(false, 'cache_pending_target_unregistered');
            return false;
        }

        this._pendingShootTarget = this.target;
        targetUnit.damagePos.getWorldPosition(this._pendingShootWorldPosition);
        return true;
    }

    /** 清空本轮待发射快照 */
    private clearPendingShootData() {
        this._pendingShootTarget = null;
        this._pendingShootWorldPosition.set(0, 0, 0);
    }

    /** 当前是否正在等待动画开火事件 */
    public get isWaitingShootEvent(): boolean {
        return this._isWaitingShootEvent;
    }

    /** 当前是否持有有效战斗目标 */
    public get hasTarget(): boolean {
        return this.target !== null;
    }

    /** 当前是否处于战斗状态 */
    public get isInBattle(): boolean {
        return this._isInBattle;
    }
}
