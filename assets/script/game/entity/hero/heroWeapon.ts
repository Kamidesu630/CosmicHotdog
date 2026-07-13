import app from '../../../app';
import { HeroRuntime } from '../../../cfg/heroRuntimeData';
import { WeaponEntryLevelRuntime } from '../../../cfg/weaponEntryRuntimeData';

/** 英雄持有武器数据 */
export interface HeroOwnedWeaponData {
    /** 武器槽位序号 */
    slotIndex: number;
    /** 武器词条编号 */
    entryId: number;
    /** 武器技能编号 */
    skillId: number;
    /** 武器当前等级 */
    level: number;
    /** 是否为进化武器 */
    isAdvance: boolean;
    /** 来源基础武器词条编号 */
    sourceWeaponEntryId: number;
}

/** 英雄武器根源数据 */
export class HeroWeapon {
    /** 英雄运行时数据 */
    private _heroData: HeroRuntime;

    /** 当前持有武器列表 */
    private _ownedWeaponList: HeroOwnedWeaponData[] = [];

    constructor(heroData: HeroRuntime) {
        this._heroData = heroData;
    }

    /** 初始化初始武器列表 */
    public initializeOwnedWeaponList() {
        this._ownedWeaponList.length = 0;
        const initWeaponEntryIdList = this.readInitialWeaponEntryIdList();
        for (let i = 0; i < initWeaponEntryIdList.length; i++) {
            const weaponEntryRuntime = app.weaponEntryRuntimeData.getWeaponEntryRuntime(initWeaponEntryIdList[i]);
            this._ownedWeaponList.push({
                slotIndex: i + 1,
                entryId: weaponEntryRuntime.entryId,
                skillId: weaponEntryRuntime.skillId,
                level: 1,
                isAdvance: weaponEntryRuntime.isAdvance,
                sourceWeaponEntryId: weaponEntryRuntime.sourceWeaponEntryId,
            });
        }
    }

    /** 获取持有武器列表 */
    public get ownedWeaponList() {
        return this._ownedWeaponList;
    }

    /** 获取武器技能等级索引 */
    public get weaponSkillLevelMap() {
        const weaponSkillLevelMap: Map<number, number> = new Map();
        for (let i = 0; i < this._ownedWeaponList.length; i++) {
            const ownedWeaponData = this._ownedWeaponList[i];
            weaponSkillLevelMap.set(ownedWeaponData.skillId, ownedWeaponData.level);
        }
        return weaponSkillLevelMap;
    }

    /** 获取已拥有武器词条组数量 */
    public get weaponEntryTypeCount() {
        return this._ownedWeaponList.length;
    }

    /** 获取已拥有武器技能编号列表 */
    public getOwnedWeaponSkillIdList() {
        const weaponSkillIdList: number[] = [];
        for (let i = 0; i < this._ownedWeaponList.length; i++) {
            weaponSkillIdList.push(this._ownedWeaponList[i].skillId);
        }
        return weaponSkillIdList;
    }

    /** 获取指定武器技能当前等级 */
    public getWeaponSkillLevel(skillId: number) {
        const safeSkillId = skillId | 0;
        for (let i = 0; i < this._ownedWeaponList.length; i++) {
            const ownedWeaponData = this._ownedWeaponList[i];
            if (ownedWeaponData.skillId !== safeSkillId) {
                continue;
            }
            return ownedWeaponData.level;
        }
        return 0;
    }

    /** 应用武器词条奖励 */
    public applyWeaponEntryReward(weaponEntryLevelRuntime: WeaponEntryLevelRuntime) {
        const safeSkillId = weaponEntryLevelRuntime.skillId | 0;
        const currentLevel = this.getWeaponSkillLevel(safeSkillId);
        const targetLevel = weaponEntryLevelRuntime.level | 0;
        const expectedLevel = currentLevel + 1;
        if (targetLevel !== expectedLevel) {
            throw new Error(`[HeroWeapon] 武器技能升级等级非法: skillId=${safeSkillId}, currentLevel=${currentLevel}, targetLevel=${targetLevel}, expectedLevel=${expectedLevel}`);
        }

        for (let i = 0; i < this._ownedWeaponList.length; i++) {
            const ownedWeaponData = this._ownedWeaponList[i];
            if (ownedWeaponData.skillId !== safeSkillId) {
                continue;
            }
            ownedWeaponData.level = targetLevel;
            return;
        }

        const weaponEntryRuntime = app.weaponEntryRuntimeData.getWeaponEntryRuntime(weaponEntryLevelRuntime.entryId);
        this._ownedWeaponList.push({
            slotIndex: this._ownedWeaponList.length + 1,
            entryId: weaponEntryRuntime.entryId,
            skillId: weaponEntryRuntime.skillId,
            level: targetLevel,
            isAdvance: weaponEntryRuntime.isAdvance,
            sourceWeaponEntryId: weaponEntryRuntime.sourceWeaponEntryId,
        });
    }

    /** 应用武器进化奖励 */
    public applyWeaponAdvanceReward(sourceWeaponSkillId: number, weaponEntryLevelRuntime: WeaponEntryLevelRuntime) {
        const safeSourceWeaponSkillId = sourceWeaponSkillId | 0;
        const safeTargetSkillId = weaponEntryLevelRuntime.skillId | 0;
        const targetLevel = weaponEntryLevelRuntime.level | 0;
        if (targetLevel !== 1) {
            throw new Error(`[HeroWeapon] 进化武器初始等级非法: skillId=${safeTargetSkillId}, targetLevel=${targetLevel}`);
        }

        for (let i = 0; i < this._ownedWeaponList.length; i++) {
            const ownedWeaponData = this._ownedWeaponList[i];
            if (ownedWeaponData.skillId !== safeSourceWeaponSkillId) {
                continue;
            }
            const weaponEntryRuntime = app.weaponEntryRuntimeData.getWeaponEntryRuntime(weaponEntryLevelRuntime.entryId);
            ownedWeaponData.entryId = weaponEntryRuntime.entryId;
            ownedWeaponData.skillId = weaponEntryRuntime.skillId;
            ownedWeaponData.level = targetLevel;
            ownedWeaponData.isAdvance = weaponEntryRuntime.isAdvance;
            ownedWeaponData.sourceWeaponEntryId = weaponEntryRuntime.sourceWeaponEntryId;
            return;
        }
        throw new Error(`[HeroWeapon] 进化来源武器不存在: sourceSkillId=${safeSourceWeaponSkillId}`);
    }

    /** 读取初始武器词条编号列表 */
    private readInitialWeaponEntryIdList() {
        if (this._heroData.initWeaponEntryIdList.length > 0) {
            return this._heroData.initWeaponEntryIdList.slice();
        }

        const initWeaponEntryIdList: number[] = [];
        for (let i = 0; i < this._heroData.useSkillList.length; i++) {
            const skillId = this._heroData.useSkillList[i];
            const weaponEntryRuntime = app.weaponEntryRuntimeData.findWeaponEntryRuntimeBySkillId(skillId);
            if (weaponEntryRuntime === null) {
                continue;
            }
            initWeaponEntryIdList.push(weaponEntryRuntime.entryId);
        }
        return initWeaponEntryIdList;
    }
}
