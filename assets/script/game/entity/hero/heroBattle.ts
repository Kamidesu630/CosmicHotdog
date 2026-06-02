import { _decorator, Node, Vec3 } from 'cc';
import { HeroEventType } from './heroEvent';
import { HeroWeapon } from './heroWeapon';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';
import { HeroController } from './heroController';
const { ccclass, property } = _decorator;

@ccclass('HeroBattle')
export class HeroBattle extends BaseWindow {
    /**锁定目标*/
    public target:Node = null;

    /**关联武器脚本*/
    public heroWeaponScript:HeroWeapon = null;

    /** 当前是否正在等待攻击动画开火事件 */
    private _isWaitingShootEvent: boolean = false;

    /** 当前是否处于战斗状态 */
    private _isInBattle: boolean = false;

    /** 本轮攻击起手时缓存的目标节点 */
    private _pendingShootTarget: Node = null;

    /** 本轮攻击起手时缓存的目标世界坐标 */
    private _pendingShootWorldPosition: Vec3 = new Vec3();


    constructor(){
        super();
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }

    public addListener(){
        app.notification.on(HeroEventType.HERO_SHOOT_START, this.onShootStart, this);
    }

    protected update(dt: number) {
        this.autoTargetLock();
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
            this.clearTarget(this._isWaitingShootEvent);
            return;
        }

        const attackRange = this.heroWeaponScript.getCurrentWeaponAttackRange();

        const targetWorldPosition = this.target.getWorldPosition();
        const playerWorldPosition = app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(
            this.node
        );
        const distance = Vec3.distance(playerWorldPosition, targetWorldPosition);

        if (distance > attackRange) {
            this.clearTarget(this._isWaitingShootEvent);
        }
        else {
            this.tryStartAttackAnimation();
        }
    }

    /**清空目标*/
    clearTarget(keepPendingShoot: boolean = false) {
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
        if (this._isWaitingShootEvent) {
            return;
        }

        const heroController = this.node.getComponent(HeroController);
        if (!heroController) {
            throw new Error('[HeroBattle] 英雄节点缺少 HeroController，无法切换攻击动画');
        }

        if (heroController.isAttackAnimationLocked) {
            return;
        }

        if (!this.heroWeaponScript.canAttack()) {
            return;
        }

        this.cachePendingShootData();
        this._isWaitingShootEvent = true;
        heroController.enterAttackState(heroController.heroMoveScript.isMoving);
    }

    /** 攻击动画命中开火帧时，真正执行一次发弹 */
    private async onShootStart(): Promise<void> {
        if (!this._isWaitingShootEvent) {
            return;
        }

        this._isWaitingShootEvent = false;

        let shootResult = false;
        if (this._pendingShootTarget && this._pendingShootTarget.isValid && this._pendingShootTarget.active) {
            shootResult = await this.heroWeaponScript.attackTarget(this._pendingShootTarget);
        } else {
            shootResult = await this.heroWeaponScript.attackWorldPosition(this._pendingShootWorldPosition);
        }

        this.clearPendingShootData();
        if (!shootResult) {
            throw new Error('[HeroBattle] 攻击动画事件已触发，但武器未成功发射子弹');
        }
    }

    /** 缓存本轮攻击起手时的目标快照，保证挥出动作后至少发出这一发子弹 */
    private cachePendingShootData() {
        if (!this.target || !this.target.isValid || !this.target.active) {
            throw new Error('[HeroBattle] 缓存攻击目标失败：当前没有可用目标');
        }

        this._pendingShootTarget = this.target;
        const damagePos = app.combatData.unitRegistrySystem.getDamagePosByNode(this.target);
        damagePos.getWorldPosition(this._pendingShootWorldPosition);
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


