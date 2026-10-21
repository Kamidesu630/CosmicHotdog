import { _decorator, instantiate, Node, Prefab, Vec3 } from 'cc';
import { HeroAnimation } from './heroAnimation';
import { HeroEffect } from './heroEffect';
import { HeroStats } from './heroStats';
import { HeroMove } from './heroMove';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { BattleUnitType } from '../../battle/systems/unitRegistrySystem';
import { HeroRuntime } from '../../../cfg/heroRuntimeData';
import { HeroWeapon } from './heroWeapon';
import { HeroSkillController as HeroSkillRuntimeController } from './heroSkillController';

const { ccclass } = _decorator;

/** 攻击目标指向的保留时长（秒） */
const ATTACK_TARGET_INDICATOR_HOLD_SECONDS = 1;
/** 弧度转换角度系数 */
const RADIAN_TO_DEGREE = 180 / Math.PI;

/**
 * HeroController - 英雄总控（装配与状态机）
 *
 * 用途
 * - 作为玩家单位的组合与中枢：装配/初始化移动(HeroMove)、数值(HeroStats)、动画(HeroAnimation)等；
 * - 统一维护英雄状态机（站立/跑动/攻击/跑攻），避免移动脚本与动画脚本互相抢状态；
 * - 负责注册英雄初始技能与后续武器技能升级，不再承担普通攻击发弹链路；
 * - 保留攻击动画控制接口，供后续技能系统复用。
 *
 * 当前职责拆分
 * - `HeroMove`：只负责摇杆输入、实际位移、朝向翻转，并输出 `isMoving` 这一移动事实；
 * - `HeroAnimation`：负责播放骨骼或动画剪辑，并维护对应的暂停/完成回调；
 * - `HeroController`：统一决定当前应播放的英雄状态动画，并维护攻击动画锁。
 *
 * 状态控制规则
 * - `RUN` 与 `STAND` 不由移动脚本直接发事件驱动，而是由总控统一轮询移动事实得出；
 * - 攻击动画播放期间启用攻击动画锁，避免被 `RUN/STAND` 立刻覆盖；
 * - 普通攻击链路已经移除，英雄是否造成伤害完全由技能系统决定。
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
    /** 跑步攻击 */
    RUN_ATTACK = 3,
    /** 死亡 */
    DEAD = 4,
}

@ccclass('HeroController')
export class HeroController extends BaseWindow {
    /**英雄数据*/
    heroData:HeroRuntime;

    /**角色动画脚本*/
    heroAnimationScript: HeroAnimation = null;

    /**角色当前状态*/
    private _status: HeroStatus;

    /** 角色特效脚本 */
    heroEffectScript: HeroEffect = null;

    /**角色移动脚本*/
    heroMoveScript: HeroMove = null;

    /**角色数值脚本*/
    heroStatsScript: HeroStats = null;

    /** 单位唯一编号 */
    private _unitId: number = 0;

    /** 攻击动画状态锁，锁定期间禁止被移动/待机状态覆盖 */
    private _attackAnimationLocked: boolean = false;

    /** 英雄技能控制器 */
    private _heroSkillController: HeroSkillRuntimeController = null;

    /** 攻击指示器节点 */
    private _attackIndicatorNode: Node = null;

    /** 当前锁定攻击目标 */
    private _attackIndicatorTargetNode: Node = null;

    /** 攻击目标指示剩余时间 */
    private _attackIndicatorTargetHoldSeconds: number = 0;

    /** 攻击指示器方向缓存 */
    private _attackIndicatorDirection: Vec3 = new Vec3();

    /** 玩家世界坐标缓存 */
    private _heroWorldPosition: Vec3 = new Vec3();

    /** 攻击目标世界坐标缓存 */
    private _attackTargetWorldPosition: Vec3 = new Vec3();

    constructor(){
        super();
        this.views["heroAnim"] = null;
        this.views['body'] = null;
        this.views['bodyBack'] = null;
        this.views['bodyFlip'] = null;
        this.views['hitArea'] = null;
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }

    public addListener(){
        app.combatData.heroData.node = this.node;
        app.notification.on(AppEventType.HERO_WEAPON_ATTACK_TARGET_EVENT, this.onHeroWeaponAttackTarget, this);

        this.initScript();
        this.setStatus(HeroStatus.STAND);
    }

    /**脚本初始化*/
    public initScript(){

        // 初始化英雄状态控制
        this.heroStatsScript = this.node.addComponent(HeroStats);
        this.heroStatsScript.heroData = this.heroData;
        /** 续局继承原绑定，新局读取实际穿戴装备 */
        const weaponLoadout = app.battleSaveSystem.hasPendingResume
            ? app.battleSaveSystem.pendingWeaponLoadout
            : app.userModel.equipment.getWeaponLoadout(this.heroData.heroId);
        /** 本局持有武器及定向增伤来源 */
        const heroWeapon = new HeroWeapon(weaponLoadout);
        this._heroSkillController = new HeroSkillRuntimeController(this.node, this.heroData, heroWeapon);
        app.combatData.heroData.weapon = heroWeapon;
        app.combatData.heroData.skillController = this._heroSkillController;
        app.combatData.heroData.stats = this.heroStatsScript;

        // 初始化动画组件
        this.heroAnimationScript = this.views["heroAnim"].addComponent(HeroAnimation);
        this.heroAnimationScript.heroStatsScript = this.heroStatsScript;
        this.heroAnimationScript.initUI();

        // 初始化角色特效组件
        this.heroEffectScript = this.node.addComponent(HeroEffect);
        this.heroEffectScript.bodyFlipNode = this.views['bodyFlip'];
        this.heroEffectScript.initUI();
        
        // 初始化英雄移动脚本
        this.heroMoveScript = this.node.addComponent(HeroMove);
        this.heroMoveScript.heroStatsScript = this.heroStatsScript;
        this.heroMoveScript.initUI();

        this.registerUnit();

        if(this.heroStatsScript){
            this.heroStatsScript.initUI();
        }

        app.combatData.heroData.bodyBack = this.views['bodyBack'];
        app.combatData.heroData.bodyFlip = this.views['bodyFlip'];
        this.loadAttackIndicator();
        this.registerHeroSkill(false);
        app.notification.emit(AppEventType.HERO_BATTLE_UI_READY_EVENT);
    }

    /** 加载并挂接攻击指示器 */
    private async loadAttackIndicator() {
        const attackIndicatorPrefab = await app.loadResMgr.loadAsset<Prefab>(
            'prefab/common/attackIndicator',
            Prefab,
            'battleCommon',
        );
        this._attackIndicatorNode = instantiate(attackIndicatorPrefab);
        this.views['bodyBack'].addChild(this._attackIndicatorNode);
        this._attackIndicatorNode.setPosition(0, 0, 0);
        this.refreshAttackIndicator(0);
    }

    /** 接收英雄武器锁定的攻击目标 */
    private onHeroWeaponAttackTarget(skillId: number, casterNode: Node, targetNode: Node) {
        if (casterNode !== this.node) {
            return;
        }
        const heroWeapon = app.combatData.heroData.weapon;
        if (!heroWeapon.isInitialWeaponSkill(skillId)) {
            return;
        }
        this._attackIndicatorTargetNode = targetNode;
        this._attackIndicatorTargetHoldSeconds = ATTACK_TARGET_INDICATOR_HOLD_SECONDS;
        this.node.getWorldPosition(this._heroWorldPosition);
        targetNode.getWorldPosition(this._attackTargetWorldPosition);
        Vec3.subtract(this._attackIndicatorDirection, this._attackTargetWorldPosition, this._heroWorldPosition);
        this.applyAttackIndicatorDirection(this._attackIndicatorDirection);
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
            this.views['body'],
        );
        this._unitId = runtime.unitId;
        app.combatData.sorting2DSystem.markSiblingOrderDirty(this.node);
    }

    /** 注册英雄持有的手动技能来源 */
    private registerHeroSkill(needEmitEvent: boolean = true) {
        this._heroSkillController.registerHeroSkill(needEmitEvent);
    }

    /** 新增一个英雄技能 */
    public addHeroSkill(skillId: number) {
        this._heroSkillController.addHeroSkill(skillId);
    }

    /** 新增或升级一个英雄技能 */
    public addOrUpgradeHeroSkill(skillId: number, skillLevel: number) {
        this._heroSkillController.addOrUpgradeHeroSkill(skillId, skillLevel);
    }

    /** 用新武器技能替换旧武器技能 */
    public replaceHeroSkill(sourceSkillId: number, targetSkillId: number, targetSkillLevel: number) {
        this._heroSkillController.replaceHeroSkill(sourceSkillId, targetSkillId, targetSkillLevel);
    }

    /** 按当前技能来源刷新英雄技能状态 */
    public refreshHeroSkillBySources() {
        this._heroSkillController.refreshHeroSkillBySources();
    }

    /** 进入攻击状态，供技能系统或后续表现复用 */
    public enterAttackState(isMovingAttack: boolean) {
        this._attackAnimationLocked = true;
        if (isMovingAttack) {
            this.setStatus(HeroStatus.RUN_ATTACK);
            return;
        }
        this.setStatus(HeroStatus.ATTACK);
    }

    /** 进入死亡状态 */
    public enterDeadState() {
        this._attackAnimationLocked = true;
        this.setStatus(HeroStatus.DEAD);
    }

    /** 复活后重置基础状态 */
    public resetAfterRevive() {
        this._attackAnimationLocked = false;
        this.setStatus(HeroStatus.STAND);
    }

    /** 复活并进入短暂无敌 */
    public reviveWithInvincible() {
        this.heroStatsScript.resetStats();
        app.combatData.battleCameraSystem.resetDeathGrayTransition();
        this.startReviveInvincibility();
    }

    /** 开启复活与加时后的无敌状态 */
    public startReviveInvincibility() {
        /** 配置的无敌持续秒数 */
        const durationSeconds = app.gameRulesConfig.reviveInvincibility;
        this.heroStatsScript.startInvincible(durationSeconds);
        this.heroEffectScript.playReviveInvincibleBlink(durationSeconds);
    }

    /** 移除一个英雄技能 */
    public removeHeroSkill(skillId: number) {
        this._heroSkillController.removeHeroSkill(skillId);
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
                this.heroAnimationScript.playRunShootAnimation();
                break;
            case HeroStatus.DEAD:
                this.heroAnimationScript.playDeadAnimation();
                break;
        }
    }

    protected update(dt: number) {
        if (!app.commonModel.gameStatus) {
            return;
        }
        this.refreshBaseState();
        this.refreshAttackIndicator(dt);
    }

    /** 刷新攻击指示器优先级与朝向 */
    private refreshAttackIndicator(dt: number) {
        if (this._attackIndicatorNode === null) {
            return;
        }
        if (this._attackIndicatorTargetHoldSeconds > 0) {
            this._attackIndicatorTargetHoldSeconds -= dt;
            if (this._attackIndicatorTargetNode !== null && this._attackIndicatorTargetNode.isValid) {
                this.node.getWorldPosition(this._heroWorldPosition);
                this._attackIndicatorTargetNode.getWorldPosition(this._attackTargetWorldPosition);
                Vec3.subtract(this._attackIndicatorDirection, this._attackTargetWorldPosition, this._heroWorldPosition);
                this.applyAttackIndicatorDirection(this._attackIndicatorDirection);
            }
            if (this._attackIndicatorTargetHoldSeconds > 0) {
                return;
            }
            this._attackIndicatorTargetNode = null;
        }
        this.applyAttackIndicatorDirection(app.combatData.joystickData.joystickDir);
    }

    /** 按世界平面方向旋转攻击指示器，本地正上方为默认朝向 */
    private applyAttackIndicatorDirection(direction: Vec3) {
        // 异步资源尚未完成加载时，仅缓存方向，待加载完成后立即同步
        if (this._attackIndicatorNode === null) {
            return;
        }
        if (direction.lengthSqr() <= 0) {
            return;
        }
        this._attackIndicatorNode.angle = Math.atan2(direction.y, direction.x) * RADIAN_TO_DEGREE - 90;
    }

    /** 非攻击阶段统一刷新基础状态，避免多处脚本互相抢状态 */
    private refreshBaseState() {
        if (!this.heroMoveScript) {
            return;
        }

        if (this._attackAnimationLocked) {
            return;
        }

        const isMoving = this.heroMoveScript.isMoving;
        if (isMoving) {
            this.heroAnimationScript.syncMoveAnimationSpeed();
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

}
