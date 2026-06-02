import { _decorator } from 'cc';
import { HeroAnimation } from './heroAnimation';
import { HeroStats } from './heroStats';
import { HeroWeapon } from './heroWeapon';
import { HeroBattle } from './heroBattle';
import { HeroMove } from './heroMove';
import app from '../../../app';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { BattleUnitType } from '../../battle/systems/unitRegistrySystem';

const { ccclass, property } = _decorator;

/**
 * HeroController - 英雄总控（装配与状态机）
 *
 * 用途
 * - 作为玩家单位的组合与中枢：装配/初始化移动(HeroMove)、战斗(HeroBattle)、数值(HeroStats)、武器(HeroWeapon)、动画(HeroAnimation)等；
 * - 统一维护英雄状态机（站立/跑动/攻击/跑攻），并基于事件与输入进行切换；
 * - 负责创建显示类 UI（如悬浮数值 FollowUi）。
 *
 * 使用方法
 * - 将本组件挂在英雄根节点上；在 Inspector 绑定 `heroAnimation`（子节点）；
 * - 由 `AppBoot.initScript()` 调用 `initUI()` 完成装配；
 * - 外部通过 `HeroEventType` 事件驱动状态切换（如 HERO_RUN/HERO_ATTACK 等）。
 *
 * 示例化流程（ASCII）：
 *
 * 事件来源：
 *   Joystick → HeroMove → emit(HERO_RUN / HERO_STAND / HERO_RUN_ATTACK)
 *   AutoTarget → HeroBattle → emit(HERO_ENTER_BATTLE / HERO_EXIT_BATTLE / HERO_SHOOT_START)
 *
 * 状态机：
 *
 *     (HERO_STAND)          (HERO_RUN)
 *   RUN <--------- STAND  ------------>
 *    |               |                 
 *    | (HERO_RUN_ATTACK)              
 *    v               |                 
 *  RUN_ATTACK  ----->| (松开且在战斗中 -> HERO_ATTACK)
 *    |                                   
 *    | (松开) -> HERO_STAND              
 *    v                                   
 *  ATTACK  --(动画结束回调)--> STAND
 *
 * 说明：
 * - HeroMove 在“进入/退出移动”瞬间只发一次事件；
 * - 处于战斗中（HERO_ENTER_BATTLE）且松开摇杆时，会进入 ATTACK；
 * - 攻击动画结束回调内回到 STAND，交由 HeroBattle/输入再次驱动。
 */
/**
 * 英雄状态枚举
 */
export enum HeroStatus {
    /** 站立 */
    STAND = 0,
    /** 跑动 */
    RUN = 1,
    /** 攻击 */
    ATTACK = 2,
    /** 跑步攻击*/
    RUN_ATTACK = 3
}

@ccclass('HeroController')
export class HeroController extends BaseWindow {
    heroData:any;

    /**角色动画脚本*/
    heroAnimationScript: HeroAnimation = null;

    /**角色当前状态*/
    private _status: HeroStatus;

    /**角色移动脚本*/
    heroMoveScript: HeroMove = null;

    /**角色数值脚本*/
    heroStatsScript: HeroStats = null;

    /**角色装备脚本*/
    heroWeaponScript: HeroWeapon = null;

    /**角色战斗逻辑脚本*/
    heroBattleScript: HeroBattle = null;

    /** 单位唯一编号 */
    private _unitId: number = 0;

    /** 攻击动画状态锁，锁定期间禁止被移动/待机状态覆盖 */
    private _attackAnimationLocked: boolean = false;

    constructor(){
        super();
        this.views["heroAnim"] = null;
        this.views['damagePos'] = null;
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }

    public addListener(){
        app.combatData.heroData.node = this.node;

        this.initScript();
        this.setStatus(HeroStatus.STAND);
    }

    /**脚本初始化*/
    public initScript(){

        // 初始化英雄状态控制
        this.heroStatsScript = this.node.addComponent(HeroStats);
        this.heroStatsScript.heroData = this.heroData;

        // 初始化动画组件
        this.heroAnimationScript = this.views["heroAnim"].addComponent(HeroAnimation);
        this.heroAnimationScript.initUI();
        
        // 初始化英雄移动脚本
        this.heroMoveScript = this.node.addComponent(HeroMove);
        this.heroMoveScript.heroStatsScript = this.heroStatsScript;
        this.heroMoveScript.initUI();

        // 初始化英雄武器脚本
        this.heroWeaponScript = this.node.addComponent(HeroWeapon);
        this.heroWeaponScript.heroStatsScript = this.heroStatsScript;

        // 初始化英雄索敌逻辑
        this.heroBattleScript = this.node.addComponent(HeroBattle);
        this.heroBattleScript.heroWeaponScript = this.heroWeaponScript;
        this.heroBattleScript.initUI();

        if(this.heroStatsScript){
            this.heroStatsScript.initUI();
        }

        app.combatData.heroData.stats = this.heroStatsScript;
        this.registerUnit();
        this.heroWeaponScript.initUI();

    }

    /** 注册英雄单位 */
    private registerUnit() {
        const runtime = app.combatData.unitRegistrySystem.registerUnit(
            this.node,
            BattleUnitType.HERO,
            1,
            this,
            this.heroStatsScript,
            this.heroMoveScript,
            this.views['damagePos'],
        );
        this._unitId = runtime.unitId;
        app.combatData.sorting2DSystem.markSiblingOrderDirty();
    }

    /** 进入攻击状态，由战斗逻辑统一请求 */
    public enterAttackState(isMovingAttack: boolean) {
        this._attackAnimationLocked = true;
        if (isMovingAttack) {
            this.setStatus(HeroStatus.RUN_ATTACK);
            return;
        }
        this.setStatus(HeroStatus.ATTACK);
    }

    /**
     * 设置英雄状态
     * @param val 目标状态
     */
    public setStatus(val: HeroStatus) {
        if (this._status === val) return;
        this._status = val;

        if(!this.heroAnimationScript) return;

        switch (val) {
            case HeroStatus.STAND:
                this.heroAnimationScript.playIdleAnimation();
                break;
            case HeroStatus.RUN:
                this.heroAnimationScript.playRunAnimation();
                break;
            case HeroStatus.ATTACK:
                this.heroAnimationScript.playAttackAnimation();
                break;
            case HeroStatus.RUN_ATTACK:
                // 移动射击：两种模式都播放循环 RunShoot 动画
                this.heroAnimationScript.playRunShootAnimation();
                break;
        }
    }

    protected update(dt: number) {
        this.refreshBaseState();
    }

    /** 非攻击阶段统一刷新基础状态，避免多处脚本互相抢状态 */
    private refreshBaseState() {
        if (!this.heroMoveScript || !this.heroBattleScript) {
            return;
        }

        if (this._attackAnimationLocked || this.heroBattleScript.isWaitingShootEvent) {
            return;
        }

        const isMoving = this.heroMoveScript.isMoving;
        if (isMoving) {
            this.setStatus(HeroStatus.RUN);
            return;
        }

        this.setStatus(HeroStatus.STAND);
    }
    /** 当前状态只读访问 */
    public get status(): HeroStatus {
        return this._status;
    }

    /** 当前是否处于攻击动画锁定中 */
    public get isAttackAnimationLocked(): boolean {
        return this._attackAnimationLocked;
    }

    /** 攻击动画播放完成后解除状态锁 */
    public unlockAttackAnimation() {
        this._attackAnimationLocked = false;
    }

    protected onDestroy(): void {
        app.combatData.unitRegistrySystem.unregisterUnitByNode(this.node);
    }

}
