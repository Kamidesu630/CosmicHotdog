import { _decorator, Component, instantiate, Node, Prefab, Quat, Vec3 } from 'cc';
import { HeroAnimation } from './heroAnimation';
import { HeroEventType } from './heroEvent';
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
    heroData:{} = {};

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

    private _isMoving = false;
    /** 如果当前已经在跑动/跑步攻击状态，则延迟切换，否则立即切换 */
    private _pendingRunStatus: HeroStatus | null = null;

    constructor(){
        super();
        this.views["heroAnim"] = null;
        this.views['damagePos'] = null;
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }

    public addListener(){
        app.combatData.heroData.node = this.node;

        app.notification.on(HeroEventType.HERO_RUN, this.onHeroRun, this);
        app.notification.on(HeroEventType.HERO_STAND, this.onHeroStand, this);
        app.notification.on(HeroEventType.HERO_ATTACK, this.onHeroAttack, this);
        app.notification.on(HeroEventType.HERO_RUN_ATTACK, this.onHeroRunAttack, this);

        this.initScript();
        this.setStatus(HeroStatus.STAND);
    }

    /**脚本初始化*/
    public initScript(){
        const heroDataConfig:{hero:[]} = app.dataConfig.getTable('heroData');
        this.heroData = heroDataConfig.hero[app.userModel.useHeroId];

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
        this.heroWeaponScript.initUI();

        // 初始化英雄索敌逻辑
        this.heroBattleScript = this.node.addComponent(HeroBattle);
        this.heroBattleScript.initUI();

        if(this.heroStatsScript){
            this.heroStatsScript.initUI();
        }

        app.combatData.heroData.stats = this.heroStatsScript;
        this.registerUnit();

    }

    /** 注册英雄单位 */
    private registerUnit(): void {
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

    private _scheduleRunStatus(status: HeroStatus) {
        if (this._status === HeroStatus.RUN || this._status === HeroStatus.RUN_ATTACK) {
            // 先清除已有的延迟
            this.unschedule(this._applyPendingStatus);
            // 记录待切换状态
            this._pendingRunStatus = status;
            // 延迟 0.1 秒后执行（摇杆模式防抖）
            this.scheduleOnce(this._applyPendingStatus, 0.1);
        } else {
            // 直接切换
            this.setStatus(status);
        }
    }

    private _applyPendingStatus() {
        if (this._pendingRunStatus !== null) {
            this.setStatus(this._pendingRunStatus);
            this._pendingRunStatus = null;
        }
    }

    /** 监听到英雄跑动事件 */
    private onHeroRun() {
        this._isMoving = true;
        this._scheduleRunStatus(HeroStatus.RUN);
    }

    /** 监听到英雄站立事件 */
    private onHeroStand() {
        this._isMoving = false;
        // 清掉延迟的跑动切换
        this.unschedule(this._applyPendingStatus);
        this._pendingRunStatus = null;

        this.setStatus(HeroStatus.STAND);
    }

    /** 监听到英雄攻击事件 */
    private onHeroAttack() {
        this._isMoving = false;
        // 同样清理延迟
        this.unschedule(this._applyPendingStatus);
        this._pendingRunStatus = null;

        this.setStatus(HeroStatus.ATTACK);
    }
    /** 监听到英雄跑步攻击事件 */
    private onHeroRunAttack() {
        this._isMoving = true;
        this._scheduleRunStatus(HeroStatus.RUN_ATTACK);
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

    protected onDestroy(): void {
        app.combatData.unitRegistrySystem.unregisterUnitByNode(this.node);
    }

}
