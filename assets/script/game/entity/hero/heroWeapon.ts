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

    /** 判断技能是否来源于英雄初始武器 */
    public isInitialWeaponSkill(skillId: number) {
        const safeSkillId = skillId | 0;
        for (let i = 0; i < this._ownedWeaponList.length; i++) {
            const ownedWeaponData = this._ownedWeaponList[i];
            if (ownedWeaponData.skillId !== safeSkillId) {
                continue;
            }
            const sourceEntryId = ownedWeaponData.sourceWeaponEntryId > 0
                ? ownedWeaponData.sourceWeaponEntryId
                : ownedWeaponData.entryId;
            return this._heroData.initWeaponEntryIdList.indexOf(sourceEntryId) >= 0;
        }
        return false;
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
            app.taskSystem.recordTaskProgressByMax('weaponLevel', `${safeSkillId}`, targetLevel);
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
        app.taskSystem.recordTaskProgressByMax('weaponLevel', `${safeSkillId}`, targetLevel);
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
            app.taskSystem.recordTaskProgressByAdd('weaponAdvance', 'all', 1);
            app.taskSystem.recordTaskProgressByMax('weaponLevel', `${safeTargetSkillId}`, targetLevel);
            return;
        }
        throw new Error(`[HeroWeapon] 进化来源武器不存在: sourceSkillId=${safeSourceWeaponSkillId}`);
    }

    /** 无条件应用武器进化奖励，有原版时替换，否则直接新增 */
    public applyUnconditionalWeaponAdvanceReward(sourceWeaponSkillId: number, weaponEntryLevelRuntime: WeaponEntryLevelRuntime) {
        const safeSourceWeaponSkillId = sourceWeaponSkillId | 0;
        for (let i = 0; i < this._ownedWeaponList.length; i++) {
            if (this._ownedWeaponList[i].skillId !== safeSourceWeaponSkillId) {
                continue;
            }
            this.applyWeaponAdvanceReward(safeSourceWeaponSkillId, weaponEntryLevelRuntime);
            return;
        }
        this.applyWeaponEntryReward(weaponEntryLevelRuntime);
    }

    /** GM 直接设置武器词条 */
    public applyWeaponEntryLevelByGm(
        weaponEntryLevelRuntime: WeaponEntryLevelRuntime,
        maxSlotCount: number,
        slotIndex?: number,
    ) {
        /** 目标词条编号 */
        const targetEntryId = weaponEntryLevelRuntime.entryId | 0;
        /** 目标等级 */
        const targetLevel = weaponEntryLevelRuntime.level | 0;
        /** 最大槽位数量 */
        const safeMaxSlotCount = maxSlotCount | 0;
        if (targetLevel <= 0 || safeMaxSlotCount <= 0) {
            return false;
        }

        /** 目标武器运行时数据 */
        const weaponEntryRuntime = app.weaponEntryRuntimeData.getWeaponEntryRuntime(targetEntryId);
        /** 已有同词条武器索引 */
        const existingWeaponIndex = this.findWeaponIndexByEntryId(targetEntryId);
        /** 进化来源武器索引 */
        const sourceWeaponIndex = weaponEntryRuntime.isAdvance
            ? this.findWeaponIndexByEntryId(weaponEntryRuntime.sourceWeaponEntryId)
            : -1;
        if (slotIndex === undefined) {
            if (existingWeaponIndex >= 0) {
                const existingWeaponData = this._ownedWeaponList[existingWeaponIndex];
                existingWeaponData.level = targetLevel;
                existingWeaponData.skillId = weaponEntryRuntime.skillId;
                existingWeaponData.isAdvance = weaponEntryRuntime.isAdvance;
                existingWeaponData.sourceWeaponEntryId = weaponEntryRuntime.sourceWeaponEntryId;
                this.sortOwnedWeaponListBySlot();
                return true;
            }
            if (sourceWeaponIndex >= 0) {
                const sourceWeaponData = this._ownedWeaponList[sourceWeaponIndex];
                sourceWeaponData.entryId = weaponEntryRuntime.entryId;
                sourceWeaponData.skillId = weaponEntryRuntime.skillId;
                sourceWeaponData.level = targetLevel;
                sourceWeaponData.isAdvance = weaponEntryRuntime.isAdvance;
                sourceWeaponData.sourceWeaponEntryId = weaponEntryRuntime.sourceWeaponEntryId;
                this.sortOwnedWeaponListBySlot();
                return true;
            }

            /** 第一个空武器槽 */
            const emptySlotIndex = this.findFirstEmptySlotIndex(safeMaxSlotCount);
            if (emptySlotIndex <= 0) {
                return false;
            }

            this._ownedWeaponList.push({
                slotIndex: emptySlotIndex,
                entryId: weaponEntryRuntime.entryId,
                skillId: weaponEntryRuntime.skillId,
                level: targetLevel,
                isAdvance: weaponEntryRuntime.isAdvance,
                sourceWeaponEntryId: weaponEntryRuntime.sourceWeaponEntryId,
            });
            this.sortOwnedWeaponListBySlot();
            return true;
        }

        /** 目标槽位 */
        const safeSlotIndex = slotIndex | 0;
        if (safeSlotIndex <= 0 || safeSlotIndex > safeMaxSlotCount) {
            return false;
        }

        /** 目标槽位已有武器索引 */
        const targetWeaponIndex = this.findWeaponIndexBySlot(safeSlotIndex);
        if (existingWeaponIndex >= 0) {
            const existingWeaponData = this._ownedWeaponList[existingWeaponIndex];
            existingWeaponData.slotIndex = safeSlotIndex;
            existingWeaponData.entryId = weaponEntryRuntime.entryId;
            existingWeaponData.skillId = weaponEntryRuntime.skillId;
            existingWeaponData.level = targetLevel;
            existingWeaponData.isAdvance = weaponEntryRuntime.isAdvance;
            existingWeaponData.sourceWeaponEntryId = weaponEntryRuntime.sourceWeaponEntryId;
            if (targetWeaponIndex >= 0 && targetWeaponIndex !== existingWeaponIndex) {
                this._ownedWeaponList.splice(targetWeaponIndex, 1);
            }
            this.sortOwnedWeaponListBySlot();
            return true;
        }
        if (sourceWeaponIndex >= 0) {
            const sourceWeaponData = this._ownedWeaponList[sourceWeaponIndex];
            sourceWeaponData.entryId = weaponEntryRuntime.entryId;
            sourceWeaponData.skillId = weaponEntryRuntime.skillId;
            sourceWeaponData.level = targetLevel;
            sourceWeaponData.isAdvance = weaponEntryRuntime.isAdvance;
            sourceWeaponData.sourceWeaponEntryId = weaponEntryRuntime.sourceWeaponEntryId;
            this.sortOwnedWeaponListBySlot();
            return true;
        }

        if (targetWeaponIndex >= 0) {
            const targetWeaponData = this._ownedWeaponList[targetWeaponIndex];
            targetWeaponData.slotIndex = safeSlotIndex;
            targetWeaponData.entryId = weaponEntryRuntime.entryId;
            targetWeaponData.skillId = weaponEntryRuntime.skillId;
            targetWeaponData.level = targetLevel;
            targetWeaponData.isAdvance = weaponEntryRuntime.isAdvance;
            targetWeaponData.sourceWeaponEntryId = weaponEntryRuntime.sourceWeaponEntryId;
            this.sortOwnedWeaponListBySlot();
            return true;
        }

        this._ownedWeaponList.push({
            slotIndex: safeSlotIndex,
            entryId: weaponEntryRuntime.entryId,
            skillId: weaponEntryRuntime.skillId,
            level: targetLevel,
            isAdvance: weaponEntryRuntime.isAdvance,
            sourceWeaponEntryId: weaponEntryRuntime.sourceWeaponEntryId,
        });
        this.sortOwnedWeaponListBySlot();
        return true;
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

    /** 按词条编号查找武器索引 */
    private findWeaponIndexByEntryId(entryId: number) {
        const safeEntryId = entryId | 0;
        for (let i = 0; i < this._ownedWeaponList.length; i++) {
            if (this._ownedWeaponList[i].entryId !== safeEntryId) {
                continue;
            }
            return i;
        }
        return -1;
    }

    /** 按槽位查找武器索引 */
    private findWeaponIndexBySlot(slotIndex: number) {
        const safeSlotIndex = slotIndex | 0;
        for (let i = 0; i < this._ownedWeaponList.length; i++) {
            if (this._ownedWeaponList[i].slotIndex !== safeSlotIndex) {
                continue;
            }
            return i;
        }
        return -1;
    }

    /** 查找第一个空武器槽 */
    private findFirstEmptySlotIndex(maxSlotCount: number) {
        const safeMaxSlotCount = maxSlotCount | 0;
        for (let i = 1; i <= safeMaxSlotCount; i++) {
            if (this.findWeaponIndexBySlot(i) >= 0) {
                continue;
            }
            return i;
        }
        return 0;
    }

    /** 按槽位整理武器顺序 */
    private sortOwnedWeaponListBySlot() {
        this._ownedWeaponList.sort((left, right) => left.slotIndex - right.slotIndex);
    }
}
