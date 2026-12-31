import { _decorator } from 'cc';
import { HeroAnimation } from './heroAnimation';
import { Vec3 } from 'cc';
import { HeroWeaponVisual } from './heroWeaponVisual';
import { HeroEffect } from './heroEffect';
import { HeroStats } from './heroStats';
import { HeroMove } from './heroMove';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { BattleUnitType } from '../../battle/systems/unitRegistrySystem';
import { HeroRuntime } from '../../../cfg/heroRuntimeData';
import { HeroWeapon, WeaponMagazine } from './heroWeapon';
import { HeroSkillController as HeroSkillRuntimeController } from './heroSkillController';

const { ccclass } = _decorator;

/** 首关武器外观、弹匣容量及换弹秒数。 */
const CITY_GUNS = {
    rifle: { skin: 'rifle_1', rounds: 30, reload: 1.5 },
    shotgun: { skin: 'shotgun_1', rounds: 8, reload: 2 },
    smg: { skin: 'submachine_gun_1', rounds: 30, reload: 1.25 },
    hmg: { skin: 'machine_gun_1', rounds: 100, reload: 4 },
};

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

    /** 首关步枪与动画帧挂点。 */
    private rifleVisual: HeroWeaponVisual;

    /** 开战前装好枪和前景手，确保首发也有正确的枪口。 */
    public equipCityRifle() {
        this.rifleVisual = this.views['heroAnim'].getComponent(HeroWeaponVisual);
        return this.rifleVisual.equip(CITY_GUNS[app.combatData.cityWeapon].skin);
    }

    /** 先转身再取握把的世界坐标。 */
    public aimRifleAt(targetWorld: Vec3, outMuzzleWorld: Vec3) {
        this.heroMoveScript.faceShot(targetWorld.x - this.node.worldPosition.x);
        this.rifleVisual.aimAt(targetWorld, outMuzzleWorld);
    }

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
            : app.combatData.battleEquipment.getWeaponLoadout(this.heroData.heroId);
        /** 仅首关试验局启用弹匣。 */
        const gun = app.combatData.useCityRifle ? CITY_GUNS[app.combatData.cityWeapon] : null;
        /** 本局持有武器及定向增伤来源 */
        const heroWeapon = new HeroWeapon(app.combatData.useCityRifle && weaponLoadout.entryId !== 1006
            ? { entryId: 1006, skillDamageBonusPercent: 0 } : weaponLoadout,
            gun ? WeaponMagazine.forCity(gun.rounds, gun.reload) : undefined);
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
        this.registerHeroSkill(false);
        app.notification.emit(AppEventType.HERO_BATTLE_UI_READY_EVENT);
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
        app.combatData.battleEffectSystem.clearEffectsByUnitNode(this.node);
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

    protected update() {
        if (!app.commonModel.gameStatus) {
            return;
        }
        this.refreshBaseState();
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
