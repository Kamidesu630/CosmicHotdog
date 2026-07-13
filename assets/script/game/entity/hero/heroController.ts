import { _decorator } from 'cc';
import { HeroAnimation } from './heroAnimation';
import { HeroStats } from './heroStats';
import { HeroMove } from './heroMove';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { BattleUnitType } from '../../battle/systems/unitRegistrySystem';
import { HeroRuntime } from '../../../cfg/heroRuntimeData';
import { readSkillCastMode } from '../../../cfg/prefabSkillRuntimeData';
import { BattleSkillCastMode } from '../../battle/systems/battleSkillSystem/skill/baseSkillConfig';
import { HeroWeapon } from './heroWeapon';

const { ccclass } = _decorator;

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
 * - `HeroController`：统一决定当前应播放的英雄状态动画，并维护技能注册状态与攻击动画锁。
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

    /**角色移动脚本*/
    heroMoveScript: HeroMove = null;

    /**角色数值脚本*/
    heroStatsScript: HeroStats = null;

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
        this.views['effectMount'] = null;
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
        app.combatData.heroData.weapon = new HeroWeapon(this.heroData);
        app.combatData.heroData.stats = this.heroStatsScript;

        // 初始化动画组件
        this.heroAnimationScript = this.views["heroAnim"].addComponent(HeroAnimation);
        this.heroAnimationScript.heroStatsScript = this.heroStatsScript;
        this.heroAnimationScript.initUI();
        
        // 初始化英雄移动脚本
        this.heroMoveScript = this.node.addComponent(HeroMove);
        this.heroMoveScript.heroStatsScript = this.heroStatsScript;
        this.heroMoveScript.initUI();

        this.registerUnit();

        if(this.heroStatsScript){
            this.heroStatsScript.initUI();
        }

        app.combatData.heroData.effectNode = this.views['effect'];
        app.combatData.heroData.effectMount = this.views['effectMount'];
        this.syncCurrentSkillListFromTemplate();
        this.registerHeroSkill(false);
        /** 英雄战斗 UI 相关数据已就绪后，统一通知 HUD 刷新技能栏、武器栏和属性栏 */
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
            this.views['damagePos'],
        );
        this._unitId = runtime.unitId;
        app.combatData.sorting2DSystem.markSiblingOrderDirty();
    }

    /** 注册英雄持有的手动技能来源 */
    private registerHeroSkill(needEmitEvent: boolean = true) {
        this._registeredSkillIdList.length = 0;
        this.syncCurrentSkillListFromTemplate();
        const useSkillList = this.readCurrentSkillList();
        for (let i = 0; i < useSkillList.length; i++) {
            const skillId = useSkillList[i];
            this.validateHeroSkillCastMode(skillId);
            app.combatData.battleSkillSystem.registerSkillById(this.node, 1, skillId);
            const currentSkillLevel = app.combatData.heroData.currentSkillLevelMap.get(skillId);
            if (currentSkillLevel !== undefined) {
                app.combatData.battleSkillSystem.setSkillLevel(this.node, skillId, currentSkillLevel);
            }
            this._registeredSkillIdList.push(skillId);
        }
        if (needEmitEvent) {
            app.notification.emit(AppEventType.UPDATE_HERO_SKILL_EVENT);
        }
    }

    /** 用英雄模板技能列表同步当前持有技能列表 */
    private syncCurrentSkillListFromTemplate() {
        const currentSkillList = this.buildBaseSkillList();
        const currentSkillLevelMap: Map<number, number> = new Map();
        for (let i = 0; i < currentSkillList.length; i++) {
            currentSkillLevelMap.set(currentSkillList[i], 1);
        }

        const heroWeapon = this.getHeroWeapon();
        const weaponSkillIdList = heroWeapon.getOwnedWeaponSkillIdList();
        for (let i = 0; i < weaponSkillIdList.length; i++) {
            const skillId = weaponSkillIdList[i];
            currentSkillList.push(skillId);
            currentSkillLevelMap.set(skillId, heroWeapon.getWeaponSkillLevel(skillId));
        }
        app.combatData.heroData.currentSkillList = currentSkillList;
        app.combatData.heroData.currentSkillLevelMap = currentSkillLevelMap;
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

        this.validateHeroSkillCastMode(skillId);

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

    /** 用新武器技能替换旧武器技能 */
    public replaceHeroSkill(sourceSkillId: number, targetSkillId: number, targetSkillLevel: number) {
        const safeSourceSkillId = sourceSkillId | 0;
        const safeTargetSkillId = targetSkillId | 0;
        const safeTargetSkillLevel = targetSkillLevel | 0;
        if (safeTargetSkillLevel <= 0) {
            throw new Error(`[HeroController] 替换后的技能等级非法: skillId=${safeTargetSkillId}, skillLevel=${targetSkillLevel}`);
        }

        const currentSkillList = this.readCurrentSkillList();
        let sourceSkillIndex = -1;
        for (let i = 0; i < currentSkillList.length; i++) {
            if (currentSkillList[i] !== safeSourceSkillId) {
                continue;
            }
            sourceSkillIndex = i;
            break;
        }
        if (sourceSkillIndex < 0) {
            throw new Error(`[HeroController] 待替换技能不存在: sourceSkillId=${safeSourceSkillId}`);
        }

        for (let i = 0; i < currentSkillList.length; i++) {
            if (currentSkillList[i] !== safeTargetSkillId) {
                continue;
            }
            throw new Error(`[HeroController] 替换目标技能已存在: targetSkillId=${safeTargetSkillId}`);
        }

        this.validateHeroSkillCastMode(safeTargetSkillId);

        currentSkillList[sourceSkillIndex] = safeTargetSkillId;
        app.combatData.heroData.currentSkillLevelMap.delete(safeSourceSkillId);
        app.combatData.heroData.currentSkillLevelMap.set(safeTargetSkillId, safeTargetSkillLevel);

        app.combatData.battleSkillSystem.unregisterSkillById(this.node, safeSourceSkillId);
        app.combatData.battleSkillSystem.registerSkillById(this.node, 1, safeTargetSkillId);
        app.combatData.battleSkillSystem.setSkillLevel(this.node, safeTargetSkillId, safeTargetSkillLevel);

        for (let i = 0; i < this._registeredSkillIdList.length; i++) {
            if (this._registeredSkillIdList[i] !== safeSourceSkillId) {
                continue;
            }
            this._registeredSkillIdList[i] = safeTargetSkillId;
            app.notification.emit(AppEventType.UPDATE_HERO_SKILL_EVENT);
            return;
        }
        throw new Error(`[HeroController] 已注册技能列表缺少来源技能: sourceSkillId=${safeSourceSkillId}`);
    }

    /** 按当前技能来源刷新英雄技能状态 */
    public refreshHeroSkillBySources() {
        this.syncCurrentSkillListFromTemplate();
        const nextSkillIdList = app.combatData.heroData.currentSkillList.slice();
        const nextSkillLevelMap = app.combatData.heroData.currentSkillLevelMap;

        for (let i = this._registeredSkillIdList.length - 1; i >= 0; i--) {
            const registeredSkillId = this._registeredSkillIdList[i];
            if (nextSkillIdList.indexOf(registeredSkillId) >= 0) {
                continue;
            }
            app.combatData.battleSkillSystem.unregisterSkillById(this.node, registeredSkillId);
            this._registeredSkillIdList.splice(i, 1);
        }

        for (let i = 0; i < nextSkillIdList.length; i++) {
            const skillId = nextSkillIdList[i];
            const currentSkillLevel = nextSkillLevelMap.get(skillId);
            if (this._registeredSkillIdList.indexOf(skillId) < 0) {
                this.validateHeroSkillCastMode(skillId);
                app.combatData.battleSkillSystem.registerSkillById(this.node, 1, skillId);
                this._registeredSkillIdList.push(skillId);
            }
            if (currentSkillLevel !== undefined) {
                app.combatData.battleSkillSystem.setSkillLevel(this.node, skillId, currentSkillLevel);
            }
        }

        this._registeredSkillIdList = nextSkillIdList;
        app.notification.emit(AppEventType.UPDATE_HERO_SKILL_EVENT);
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

    /** 构建基础技能列表 */
    private buildBaseSkillList() {
        const currentSkillList: number[] = [];
        for (let i = 0; i < this.heroData.useSkillList.length; i++) {
            const skillId = this.heroData.useSkillList[i];
            const weaponEntryRuntime = app.weaponEntryRuntimeData.findWeaponEntryRuntimeBySkillId(skillId);
            if (weaponEntryRuntime !== null) {
                continue;
            }
            currentSkillList.push(skillId);
        }
        return currentSkillList;
    }

    /** 校验英雄技能施法模式 */
    private validateHeroSkillCastMode(skillId: number) {
        const skillPreview = app.prefabSkillRuntimeData.getSkillPreview(skillId);
        const castMode = readSkillCastMode(skillPreview);
        if (castMode !== BattleSkillCastMode.MANUAL) {
            if (castMode !== BattleSkillCastMode.AUTO) {
                if (castMode !== BattleSkillCastMode.PASSIVE) {
                    throw new Error(`[HeroController] 未支持的英雄技能施法模式: skillId=${skillId}, castMode=${castMode}`);
                }
            }
        }
    }

    /** 获取英雄武器根源数据 */
    private getHeroWeapon() {
        const heroWeapon = app.combatData.heroData.weapon;
        if (!(heroWeapon instanceof HeroWeapon)) {
            throw new Error('[HeroController] 当前英雄武器根源数据不存在');
        }
        return heroWeapon;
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

    protected onDestroy(): void {
        for (let i = 0; i < this._registeredSkillIdList.length; i++) {
            /** 当前待反注册技能编号 */
            const skillId = this._registeredSkillIdList[i];
            if (!app.combatData.battleSkillSystem.hasRegisteredSkillById(this.node, skillId)) {
                continue;
            }
            app.combatData.battleSkillSystem.unregisterSkillById(this.node, skillId);
        }
        this._registeredSkillIdList.length = 0;
        app.combatData.unitRegistrySystem.unregisterUnitByNode(this.node);
    }

}
