import { _decorator } from 'cc';
import { HeroAnimation } from './heroAnimation';
import { HeroStats } from './heroStats';
import { HeroWeapon } from './heroWeapon';
import { HeroBattle } from './heroBattle';
import { HeroMove } from './heroMove';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { BattleUnitType } from '../../battle/systems/unitRegistrySystem';
import { HeroRuntime } from '../../../cfg/heroRuntimeData';
import { BattleSkillCastMode } from '../../battle/systems/battleSkillSystem/battleSkillTypes';

const { ccclass, property } = _decorator;

/**
 * HeroController - 英雄总控（装配与状态机）
 *
 * 用途
 * - 作为玩家单位的组合与中枢：装配/初始化移动(HeroMove)、战斗(HeroBattle)、数值(HeroStats)、武器(HeroWeapon)、动画(HeroAnimation)等；
 * - 统一维护英雄状态机（站立/跑动/攻击/跑攻），避免移动、战斗、动画脚本互相抢状态；
 * - 作为当前唯一的状态决策入口：平时根据移动事实刷新 `RUN/STAND`，攻击时根据战斗请求进入 `ATTACK/RUN_ATTACK`。
 *
 * 当前职责拆分
 * - `HeroMove`：只负责摇杆输入、实际位移、朝向翻转，并输出 `isMoving` 这一移动事实；
 * - `HeroBattle`：只负责索敌、攻击范围判断、武器冷却判断，以及攻击起手后的开火事件等待；
 * - `HeroAnimation`：只负责播放 Spine 动画，并在攻击帧发出 `HERO_SHOOT_START`；
 * - `HeroController`：统一决定当前应播放的英雄状态动画，并维护攻击动画锁。
 *
 * 当前攻击流程
 * 1. `HeroBattle` 索敌成功，确认目标在攻击范围内，且武器冷却完成；
 * 2. `HeroBattle` 调用 `enterAttackState(...)` 请求进入 `ATTACK` 或 `RUN_ATTACK`；
 * 3. `HeroController` 加上攻击动画锁，切换到对应攻击动画；
 * 4. `HeroAnimation` 在 Spine 攻击事件帧发出 `HERO_SHOOT_START`；
 * 5. `HeroBattle` 收到事件后，按本轮缓存的目标或目标坐标真正发射子弹；
 * 6. 攻击动画完整播放结束后，`HeroAnimation` 只负责解锁；
 * 7. `HeroController.update()` 在非锁定状态下，根据 `HeroMove.isMoving` 自动恢复到 `RUN` 或 `STAND`。
 *
 * 状态控制规则
 * - 攻击动画播放期间启用攻击动画锁，禁止被 `RUN/STAND` 覆盖；
 * - `RUN` 与 `STAND` 不再由移动脚本直接发事件驱动，而是由总控统一轮询移动事实得出；
 * - 一旦攻击已经起手，即使目标在开火帧前脱锁，本轮也会按缓存坐标发出子弹，避免空挥。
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
    /**英雄数据*/
    heroData:HeroRuntime;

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

    /** 已注册的英雄技能编号列表 */
    private _registeredSkillIdList: number[] = [];

    constructor(){
        super();
        this.views["heroAnim"] = null;
        this.views['damagePos'] = null;
        this.views['effect'] = null;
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
        this.heroAnimationScript.heroStatsScript = this.heroStatsScript;
        this.heroWeaponScript = this.node.addComponent(HeroWeapon);
        this.heroWeaponScript.heroControllerScript = this;
        this.heroAnimationScript.heroWeaponScript = this.heroWeaponScript;
        this.heroAnimationScript.initUI();
        
        // 初始化英雄移动脚本
        this.heroMoveScript = this.node.addComponent(HeroMove);
        this.heroMoveScript.heroStatsScript = this.heroStatsScript;
        this.heroMoveScript.initUI();

        // 初始化英雄索敌逻辑
        this.heroBattleScript = this.node.addComponent(HeroBattle);
        this.heroBattleScript.heroWeaponScript = this.heroWeaponScript;
        this.heroBattleScript.heroControllerScript = this;
        this.heroBattleScript.initUI();

        this.registerUnit();

        if(this.heroStatsScript){
            this.heroStatsScript.initUI();
        }

        app.combatData.heroData.stats = this.heroStatsScript;
        app.combatData.heroData.effectNode = this.views['effect'];
        this.syncCurrentSkillListFromTemplate();
        this.registerHeroSkill();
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

    /** 注册英雄持有的手动技能来源 */
    private registerHeroSkill() {
        this._registeredSkillIdList.length = 0;
        const useSkillList = this.readCurrentSkillList();
        for (let i = 0; i < useSkillList.length; i++) {
            const skillId = useSkillList[i];
            const skillRuntime = app.skillRuntimeData.getSkillRuntime(skillId);
            if (
                skillRuntime.castMode !== BattleSkillCastMode.MANUAL
                && skillRuntime.castMode !== BattleSkillCastMode.AUTO
                && skillRuntime.castMode !== BattleSkillCastMode.PASSIVE
            ) {
                throw new Error(`[HeroController] 未支持的英雄技能施法模式: skillId=${skillId}, castMode=${skillRuntime.castMode}`);
            }
            app.combatData.battleSkillSystem.registerSkillById(this.node, 1, skillId);
            const currentSkillLevel = app.combatData.heroData.currentSkillLevelMap.get(skillId);
            if (currentSkillLevel !== undefined) {
                app.combatData.battleSkillSystem.setSkillLevel(this.node, skillId, currentSkillLevel);
            }
            this._registeredSkillIdList.push(skillId);
        }
        app.notification.emit(AppEventType.UPDATE_HERO_SKILL_EVENT);
    }

    /** 用英雄模板技能列表同步当前持有技能列表 */
    private syncCurrentSkillListFromTemplate() {
        app.combatData.heroData.currentSkillList = this.heroData.useSkillList.slice();
        app.combatData.heroData.currentSkillLevelMap = new Map();
        const weaponSkillIdSet: Set<number> = new Set();
        const weaponEntryRuntimeList = app.weaponEntryRuntimeData.weaponEntryRuntimeList;
        for (let i = 0; i < weaponEntryRuntimeList.length; i++) {
            weaponSkillIdSet.add(weaponEntryRuntimeList[i].skillId);
        }
        for (let i = 0; i < this.heroData.useSkillList.length; i++) {
            const skillId = this.heroData.useSkillList[i];
            if (!weaponSkillIdSet.has(skillId)) {
                continue;
            }
            app.combatData.heroData.currentSkillLevelMap.set(skillId, 1);
        }
    }

    /** 读取当前英雄持有技能列表，为空时回退到英雄模板 */
    private readCurrentSkillList() {
        const currentSkillList = app.combatData.heroData.currentSkillList;
        if (currentSkillList.length > 0) {
            return currentSkillList;
        }
        this.syncCurrentSkillListFromTemplate();
        return app.combatData.heroData.currentSkillList;
    }

    /** 新增一个英雄技能 */
    public addHeroSkill(skillId: number) {
        const currentSkillList = this.readCurrentSkillList();
        for (let i = 0; i < currentSkillList.length; i++) {
            if (currentSkillList[i] !== skillId) {
                continue;
            }
            return;
        }

        const skillRuntime = app.skillRuntimeData.getSkillRuntime(skillId);
        if (
            skillRuntime.castMode !== BattleSkillCastMode.MANUAL
            && skillRuntime.castMode !== BattleSkillCastMode.AUTO
            && skillRuntime.castMode !== BattleSkillCastMode.PASSIVE
        ) {
            throw new Error(`[HeroController] 未支持的英雄技能施法模式: skillId=${skillId}, castMode=${skillRuntime.castMode}`);
        }

        currentSkillList.push(skillId);
        app.combatData.battleSkillSystem.registerSkillById(this.node, 1, skillId);
        this._registeredSkillIdList.push(skillId);
        app.combatData.heroData.currentSkillLevelMap.set(skillId, 1);
        app.notification.emit(AppEventType.UPDATE_HERO_SKILL_EVENT);
    }

    /** 新增或升级一个英雄技能 */
    public addOrUpgradeHeroSkill(skillId: number, skillLevel: number) {
        const safeSkillId = skillId | 0;
        const safeSkillLevel = skillLevel | 0;
        if (safeSkillLevel <= 0) {
            throw new Error(`[HeroController] 技能等级非法: skillId=${safeSkillId}, skillLevel=${skillLevel}`);
        }

        const currentSkillList = this.readCurrentSkillList();
        let hasSkill = false;
        for (let i = 0; i < currentSkillList.length; i++) {
            if (currentSkillList[i] !== safeSkillId) {
                continue;
            }
            hasSkill = true;
            break;
        }

        if (!hasSkill) {
            this.addHeroSkill(safeSkillId);
        }

        app.combatData.heroData.currentSkillLevelMap.set(safeSkillId, safeSkillLevel);
        app.combatData.battleSkillSystem.setSkillLevel(this.node, safeSkillId, safeSkillLevel);
        app.notification.emit(AppEventType.UPDATE_HERO_SKILL_EVENT);
    }

    /** 移除一个英雄技能 */
    public removeHeroSkill(skillId: number) {
        const currentSkillList = this.readCurrentSkillList();
        let removeSkillIndex = -1;
        for (let i = 0; i < currentSkillList.length; i++) {
            if (currentSkillList[i] !== skillId) {
                continue;
            }
            removeSkillIndex = i;
            break;
        }
        if (removeSkillIndex < 0) {
            return;
        }

        currentSkillList.splice(removeSkillIndex, 1);
        app.combatData.battleSkillSystem.unregisterSkillById(this.node, skillId);

        for (let i = 0; i < this._registeredSkillIdList.length; i++) {
            if (this._registeredSkillIdList[i] !== skillId) {
                continue;
            }
            this._registeredSkillIdList.splice(i, 1);
            break;
        }
        app.notification.emit(AppEventType.UPDATE_HERO_SKILL_EVENT);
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
        if (!app.commonModel.gameStatus) {
            return;
        }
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

    protected onDestroy(): void {
        for (let i = 0; i < this._registeredSkillIdList.length; i++) {
            const skillId = this._registeredSkillIdList[i];
            app.combatData.battleSkillSystem.unregisterSkillById(this.node, skillId);
        }
        app.combatData.unitRegistrySystem.unregisterUnitByNode(this.node);
    }

}
