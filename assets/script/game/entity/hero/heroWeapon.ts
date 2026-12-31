import app from '../../../app';
import type { WeaponLoadout } from '../../../model/equipmentData';
import { WeaponFeatureKey, validateWeaponFeatures } from '../../../model/weaponEquipmentFeatures';
import { WeaponEntryLevelRuntime } from '../../../cfg/weaponEntryRuntimeData';

/** 弹匣只保存余弹与剩余战斗秒数，离线不推进。 */
export interface MagazineSave {
    /** 当前余弹 */
    rounds: number;
    /** 剩余换弹时间 */
    reloadRemaining: number;
}

/** 按战斗时钟结算换弹，不依赖帧更新或施法组件的生命周期。 */
export class WeaponMagazine {
    /** 陆战队按原始弹匣容量加成一次，暂按最近整数取整。 */
    public static forCity(rounds: number, reload: number) {
        /** 先确定初始弹量，恢复存档前按已取得的等级设置容量。 */
        const magazine = new WeaponMagazine(app.combatData.cityHeroId === 2 ? Math.round(rounds * 1.1) : rounds, reload);
        magazine.refreshCityCapacity();
        return magazine;
    }

    /** 尚未发射的弹数 */
    private ammo: number;
    /** 换弹完成时的战斗时间 */
    private readyAt = 0;
    /** 换弹完成音由自动施放循环消费，弹匣快照仍只保存余弹和剩余时间。 */
    private reloadCuePending = false;
    /** 词条提供的额外容量，不参与角色初始加成。 */
    private extraRounds = 0;

    constructor(private readonly initialCapacity: number, public readonly reloadSeconds: number) {
        this.ammo = initialCapacity;
    }

    public get capacity() {
        return this.initialCapacity + this.extraRounds;
    }

    /** 保留原霰弹枪容量刷新入口。 */
    public refreshShotgunCapacity() {
        if (app.combatData.cityWeapon === 'shotgun') this.refreshCityCapacity();
    }

    /** SG-02、SMG-01、MG-01 暂定每级增加一、三、十发，不赠余弹，不重置在途换弹。 */
    public refreshCityCapacity() {
        /** 只按选定武器的本局等级重算。 */
        const data = app.combatData;
        if (!data.useCityRifle || !data.cityEntries
            || (data.cityWeapon !== 'shotgun' && data.cityWeapon !== 'smg' && data.cityWeapon !== 'hmg')) return;
        // 已完成的换弹按旧上限锁定余弹，即使尚未开火，也与此刻先保存再恢复的结果一致。
        this.ammo = this.rounds;
        this.extraRounds = data.cityWeapon === 'hmg' ? 10 * data.cityEntries.level('MG-01')
            : data.cityWeapon === 'smg' ? 3 * data.cityEntries.level('SMG-01') : data.cityEntries.level('SG-02');
    }

    public get reloadRemaining() {
        // 浮点减法可能在最后一发的同帧略超时长，保存与显示共用边界。
        return this.ammo > 0 ? 0 : Math.min(this.reloadSeconds,
            Math.max(0, this.readyAt - app.combatData.battleTimeSystem.elapsedSeconds));
    }

    public get rounds() {
        return this.ammo === 0 && this.reloadRemaining === 0 ? this.capacity : this.ammo;
    }

    /** 出池并确认本发有效后扣弹，最后一发立即开始换弹。 */
    public tryFire() {
        /** 当前可用弹数，含刚完成换弹的整匣。 */
        const available = this.rounds;
        if (available === 0) return false;
        this.ammo = available - 1;
        if (this.ammo === 0) {
            /** 仅在空仓时按当前等级确定本轮时长，暂定每级缩短基础时间的百分之八。 */
            const data = app.combatData;
            /** 仅读取当前枪型的换弹等级。 */
            const id = data.cityWeapon === 'hmg' ? 'MG-02' : data.cityWeapon === 'rifle' ? 'AR-02'
                : data.cityWeapon === 'smg' ? 'SMG-04' : null;
            /** 在途换弹只读原定结束时刻，续局不再次缩短。 */
            const scale = data.useCityRifle && id && data.cityEntries ? 1 - 0.08 * data.cityEntries.level(id) : 1;
            this.readyAt = data.battleTimeSystem.elapsedSeconds + this.reloadSeconds * scale;
            this.reloadCuePending = true;
        }
        return true;
    }

    /** 在战斗时钟确认换弹结束后领取一次完成提示，无目标也能响。 */
    public takeReloadReadyCue() {
        if (!this.reloadCuePending || this.reloadRemaining > 0) return false;
        this.reloadCuePending = false;
        return true;
    }

    public snapshot(): MagazineSave {
        return { rounds: this.rounds, reloadRemaining: this.reloadRemaining };
    }

    public restore(data: MagazineSave) {
        if (!data || !Number.isInteger(data.rounds) || data.rounds < 0 || data.rounds > this.capacity ||
            !Number.isFinite(data.reloadRemaining) || data.reloadRemaining < 0 || data.reloadRemaining > this.reloadSeconds ||
            (data.rounds === 0) !== (data.reloadRemaining > 0)) {
            throw new Error('[WeaponMagazine] 弹匣存档非法');
        }
        this.ammo = data.rounds;
        this.readyAt = app.combatData.battleTimeSystem.elapsedSeconds + data.reloadRemaining;
        this.reloadCuePending = data.reloadRemaining > 0;
    }
}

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
    /** 仅启用枪械的对局持有弹匣，装备刷新时保持原进度。 */
    public readonly magazine: WeaponMagazine;
    /** 本局开局武器绑定，局外换装不改变已开始的战斗 */
    private readonly _initialWeaponLoadout: Readonly<WeaponLoadout>;

    /** 关联基础及进化技能的定向增伤，施法时直接查询 */
    private readonly _skillDamageBonuses = new Map<number, number>();
    /** 换装时预聚合的技能专属效果，不在攻击时扫描特性列表 */
    private readonly _equipmentEffects = new Map<number, Readonly<Partial<Record<WeaponFeatureKey, number>>>>();

    /** 当前持有武器列表 */
    private _ownedWeaponList: HeroOwnedWeaponData[] = [];

    constructor(loadout: WeaponLoadout, magazine?: WeaponMagazine) {
        this.magazine = magazine;
        if (!Number.isSafeInteger(loadout.entryId) || loadout.entryId < 0 ||
            !Number.isFinite(loadout.skillDamageBonusPercent) || loadout.skillDamageBonusPercent < 0 ||
            (loadout.entryId === 0 && loadout.skillDamageBonusPercent !== 0)) {
            throw new Error('[HeroWeapon] 开局武器绑定非法');
        }
        this._initialWeaponLoadout = Object.freeze({ ...loadout,
            ...(loadout.features === undefined ? {} : { features: Object.freeze(loadout.features.map(feature => Object.freeze({ ...feature }))) }) });
        this.setEquipmentLoadout(loadout);
    }

    /** 换装只替换当前武器的定向增伤，已获得的技能与等级保持不变 */
    public setEquipmentLoadout(loadout: WeaponLoadout) {
        this._skillDamageBonuses.clear();
        this._equipmentEffects.clear();
        if (loadout.features !== undefined) validateWeaponFeatures(loadout.features, loadout.entryId);
        if (loadout.entryId > 0) {
            /** 武器绑定必须指向基础词条 */
            const initialEntry = app.weaponEntryRuntimeData.getWeaponEntryRuntime(loadout.entryId);
            if (initialEntry.isAdvance) throw new Error('[HeroWeapon] 装备不能绑定进化词条');
            /** 重复数值特性加算，机制特性由技能侧按大于零启用 */
            const effects: Partial<Record<WeaponFeatureKey, number>> = {};
            if (loadout.features !== undefined) for (const feature of loadout.features) {
                /** 已累计效果值，未出现的业务特性从零开始 */
                const previous = effects[feature.key];
                effects[feature.key] = (previous === undefined ? 0 : previous) + feature.value;
            }
            for (const entry of app.weaponEntryRuntimeData.weaponEntryRuntimeList) {
                if (entry.entryId === loadout.entryId || entry.sourceWeaponEntryId === loadout.entryId) {
                    this._skillDamageBonuses.set(entry.skillId, loadout.skillDamageBonusPercent + (effects.damage === undefined ? 0 : effects.damage));
                    this._equipmentEffects.set(entry.skillId, Object.freeze(effects));
                }
            }
        }
    }

    /** 提供给属性脚本的只读索引，换装时原地更新 */
    public get equipmentEffects(): ReadonlyMap<number, Readonly<Partial<Record<WeaponFeatureKey, number>>>> {
        return this._equipmentEffects;
    }

    /** 提供给局内存档的开局绑定快照 */
    public get initialWeaponLoadout() {
        return this._initialWeaponLoadout;
    }

    /** 只读技能增伤索引，不在每次攻击时解析装备配置 */
    public get skillDamageBonuses(): ReadonlyMap<number, number> {
        return this._skillDamageBonuses;
    }

    /** 初始化初始武器列表 */
    public initializeOwnedWeaponList() {
        this._ownedWeaponList.length = 0;
        if (this._initialWeaponLoadout.entryId === 0) return;
        /** 实际穿戴武器提供的唯一初始词条 */
        const entry = app.weaponEntryRuntimeData.getWeaponEntryRuntime(this._initialWeaponLoadout.entryId);
        this._ownedWeaponList.push({ slotIndex: 1, entryId: entry.entryId, skillId: entry.skillId, level: 1,
            isAdvance: entry.isAdvance, sourceWeaponEntryId: entry.sourceWeaponEntryId });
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
            return sourceEntryId === this._initialWeaponLoadout.entryId;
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
