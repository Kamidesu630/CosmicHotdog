import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { HeroRuntime } from '../../../cfg/heroRuntimeData';
import { readSkillCastMode } from '../../../cfg/prefabSkillRuntimeData';
import { BattleSkillCastMode } from '../../battle/systems/battleSkillSystem/skill/baseSkillConfig';
import { HeroWeapon } from './heroWeapon';
import { Node } from 'cc';

/** 英雄技能控制器 */
export class HeroSkillController {
    /** 英雄节点 */
    private _heroNode: Node;

    /** 英雄运行时数据 */
    private _heroData: HeroRuntime;

    /** 英雄武器根源数据 */
    private _heroWeapon: HeroWeapon;

    /** 已注册技能编号列表 */
    private _registeredSkillIdList: number[] = [];

    constructor(heroNode: Node, heroData: HeroRuntime, heroWeapon: HeroWeapon) {
        this._heroNode = heroNode;
        this._heroData = heroData;
        this._heroWeapon = heroWeapon;
    }

    /** 注册英雄技能 */
    public registerHeroSkill(needEmitEvent: boolean = true) {
        this._registeredSkillIdList.length = 0;
        this.syncCurrentSkillListFromSources();
        const useSkillList = this.readCurrentSkillList();
        for (let i = 0; i < useSkillList.length; i++) {
            const skillId = useSkillList[i];
            this.validateHeroSkillCastMode(skillId);
            app.combatData.battleSkillSystem.registerSkillById(this._heroNode, 1, skillId);
            const currentSkillLevel = app.combatData.heroData.currentSkillLevelMap.get(skillId);
            if (currentSkillLevel !== undefined) {
                app.combatData.battleSkillSystem.setSkillLevel(this._heroNode, skillId, currentSkillLevel);
            }
            this._registeredSkillIdList.push(skillId);
        }
        if (needEmitEvent) {
            app.notification.emit(AppEventType.UPDATE_HERO_SKILL_EVENT);
        }
    }

    /** 按当前技能来源刷新英雄技能状态 */
    public refreshHeroSkillBySources() {
        this.syncCurrentSkillListFromSources();
        const nextSkillIdList = app.combatData.heroData.currentSkillList.slice();
        const nextSkillLevelMap = app.combatData.heroData.currentSkillLevelMap;

        for (let i = this._registeredSkillIdList.length - 1; i >= 0; i--) {
            const registeredSkillId = this._registeredSkillIdList[i];
            if (nextSkillIdList.indexOf(registeredSkillId) >= 0) {
                continue;
            }
            app.combatData.battleSkillSystem.unregisterSkillById(this._heroNode, registeredSkillId);
            this._registeredSkillIdList.splice(i, 1);
        }

        for (let i = 0; i < nextSkillIdList.length; i++) {
            const skillId = nextSkillIdList[i];
            const currentSkillLevel = nextSkillLevelMap.get(skillId);
            if (this._registeredSkillIdList.indexOf(skillId) < 0) {
                this.validateHeroSkillCastMode(skillId);
                app.combatData.battleSkillSystem.registerSkillById(this._heroNode, 1, skillId);
                this._registeredSkillIdList.push(skillId);
            }
            if (currentSkillLevel !== undefined) {
                app.combatData.battleSkillSystem.setSkillLevel(this._heroNode, skillId, currentSkillLevel);
            }
        }

        this._registeredSkillIdList = nextSkillIdList;
        app.notification.emit(AppEventType.UPDATE_HERO_SKILL_EVENT);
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
        app.combatData.battleSkillSystem.registerSkillById(this._heroNode, 1, skillId);
        this._registeredSkillIdList.push(skillId);
        app.combatData.heroData.currentSkillLevelMap.set(skillId, 1);
        app.notification.emit(AppEventType.UPDATE_HERO_SKILL_EVENT);
    }

    /** 新增或升级一个英雄技能 */
    public addOrUpgradeHeroSkill(skillId: number, skillLevel: number) {
        const safeSkillId = skillId | 0;
        const safeSkillLevel = skillLevel | 0;
        if (safeSkillLevel <= 0) {
            throw new Error(`[HeroSkillController] 技能等级非法: skillId=${safeSkillId}, skillLevel=${skillLevel}`);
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
        app.combatData.battleSkillSystem.setSkillLevel(this._heroNode, safeSkillId, safeSkillLevel);
        app.notification.emit(AppEventType.UPDATE_HERO_SKILL_EVENT);
    }

    /** 用新武器技能替换旧武器技能 */
    public replaceHeroSkill(sourceSkillId: number, targetSkillId: number, targetSkillLevel: number) {
        const safeSourceSkillId = sourceSkillId | 0;
        const safeTargetSkillId = targetSkillId | 0;
        const safeTargetSkillLevel = targetSkillLevel | 0;
        if (safeTargetSkillLevel <= 0) {
            throw new Error(`[HeroSkillController] 替换后的技能等级非法: skillId=${safeTargetSkillId}, skillLevel=${targetSkillLevel}`);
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
            throw new Error(`[HeroSkillController] 待替换技能不存在: sourceSkillId=${safeSourceSkillId}`);
        }

        for (let i = 0; i < currentSkillList.length; i++) {
            if (currentSkillList[i] !== safeTargetSkillId) {
                continue;
            }
            throw new Error(`[HeroSkillController] 替换目标技能已存在: targetSkillId=${safeTargetSkillId}`);
        }

        this.validateHeroSkillCastMode(safeTargetSkillId);

        currentSkillList[sourceSkillIndex] = safeTargetSkillId;
        app.combatData.heroData.currentSkillLevelMap.delete(safeSourceSkillId);
        app.combatData.heroData.currentSkillLevelMap.set(safeTargetSkillId, safeTargetSkillLevel);

        app.combatData.battleSkillSystem.unregisterSkillById(this._heroNode, safeSourceSkillId);
        app.combatData.battleSkillSystem.registerSkillById(this._heroNode, 1, safeTargetSkillId);
        app.combatData.battleSkillSystem.setSkillLevel(this._heroNode, safeTargetSkillId, safeTargetSkillLevel);

        for (let i = 0; i < this._registeredSkillIdList.length; i++) {
            if (this._registeredSkillIdList[i] !== safeSourceSkillId) {
                continue;
            }
            this._registeredSkillIdList[i] = safeTargetSkillId;
            app.notification.emit(AppEventType.UPDATE_HERO_SKILL_EVENT);
            return;
        }
        throw new Error(`[HeroSkillController] 已注册技能列表缺少来源技能: sourceSkillId=${safeSourceSkillId}`);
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
        app.combatData.battleSkillSystem.unregisterSkillById(this._heroNode, skillId);

        for (let i = 0; i < this._registeredSkillIdList.length; i++) {
            if (this._registeredSkillIdList[i] !== skillId) {
                continue;
            }
            this._registeredSkillIdList.splice(i, 1);
            break;
        }
        app.notification.emit(AppEventType.UPDATE_HERO_SKILL_EVENT);
    }

    /** 销毁时反注册全部技能 */
    public destroy() {
        for (let i = 0; i < this._registeredSkillIdList.length; i++) {
            const skillId = this._registeredSkillIdList[i];
            if (!app.combatData.battleSkillSystem.hasRegisteredSkillById(this._heroNode, skillId)) {
                continue;
            }
            app.combatData.battleSkillSystem.unregisterSkillById(this._heroNode, skillId);
        }
        this._registeredSkillIdList.length = 0;
    }

    /** 用当前技能来源同步技能列表 */
    private syncCurrentSkillListFromSources() {
        const currentSkillList = this.buildBaseSkillList();
        const currentSkillLevelMap: Map<number, number> = new Map();
        for (let i = 0; i < currentSkillList.length; i++) {
            currentSkillLevelMap.set(currentSkillList[i], 1);
        }

        const weaponSkillIdList = this._heroWeapon.getOwnedWeaponSkillIdList();
        for (let i = 0; i < weaponSkillIdList.length; i++) {
            const skillId = weaponSkillIdList[i];
            currentSkillList.push(skillId);
            currentSkillLevelMap.set(skillId, this._heroWeapon.getWeaponSkillLevel(skillId));
        }

        app.combatData.heroData.currentSkillList = currentSkillList;
        app.combatData.heroData.currentSkillLevelMap = currentSkillLevelMap;
    }

    /** 读取当前英雄持有技能列表 */
    private readCurrentSkillList() {
        const currentSkillList = app.combatData.heroData.currentSkillList;
        if (currentSkillList.length > 0) {
            return currentSkillList;
        }
        this.syncCurrentSkillListFromSources();
        return app.combatData.heroData.currentSkillList;
    }

    /** 构建基础技能列表 */
    private buildBaseSkillList() {
        const currentSkillList: number[] = [];
        for (let i = 0; i < this._heroData.useSkillList.length; i++) {
            const skillId = this._heroData.useSkillList[i];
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
                    throw new Error(`[HeroSkillController] 未支持的英雄技能施法模式: skillId=${skillId}, castMode=${castMode}`);
                }
            }
        }
    }
}
