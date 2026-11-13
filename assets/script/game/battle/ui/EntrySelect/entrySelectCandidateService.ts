import app from '../../../../app';
import { ColorAffixRuntime } from '../../../../cfg/colorAffixRuntimeData';
import { WeaponEntryRuntime, WEAPON_ADVANCE_ENABLED } from '../../../../cfg/weaponEntryRuntimeData';
import { HeroStats } from '../../../entity/hero/heroStats';
import {
    entryWindowModel,
    MixedEntryCandidate,
    MixedEntryCandidateType,
    StatsEntryCandidate,
    WeaponEntryCandidate,
} from './entrySelectTypes';

/** 词条候选构建服务 */
export class EntrySelectCandidateService {
    /** 判断指定模式当前是否存在可抽候选 */
    public static hasAnySelectableCandidate(mode: entryWindowModel, heroStats: HeroStats) {
        if (mode === entryWindowModel.stats) {
            return this.hasAnyStatsCandidate(heroStats);
        }
        if (mode === entryWindowModel.weapon) {
            return this.hasAnyWeaponCandidate(heroStats);
        }
        if (mode === entryWindowModel.advanceWeapon) {
            return this.hasAnyUnconditionalAdvanceWeaponCandidate(heroStats);
        }
        if (mode === entryWindowModel.mixing) {
            if (this.hasAnyStatsCandidate(heroStats)) {
                return true;
            }
            if (this.hasAnyWeaponCandidate(heroStats)) {
                return true;
            }
            return this.canSelectColorAffixInMixedPool();
        }
        if (mode === entryWindowModel.colorAffix) {
            return app.combatData.colorAffixId === 0 && app.colorAffixRuntimeData.runtimeList.length > 0;
        }
        throw new Error(`[EntrySelectWindow] 未支持的窗口模式: mode=${mode}`);
    }

    /** 构建属性词条候选列表 */
    public static buildStatsEntryCandidateList(heroStats: HeroStats, selectCount: number) {
        /** 属性待抽池 */
        const remainCandidateList = this.buildStatsEntryRemainCandidateList(heroStats);
        return this.selectStatsEntryCandidateList(remainCandidateList, selectCount);
    }

    /** 构建武器词条候选列表 */
    public static buildWeaponEntryCandidateList(heroStats: HeroStats, selectCount: number) {
        /** 武器待抽池 */
        const remainCandidateList = this.buildWeaponEntryRemainCandidateList(heroStats);
        return this.selectWeaponEntryCandidateList(remainCandidateList, selectCount);
    }

    /** 构建无条件进化武器候选列表 */
    public static buildUnconditionalAdvanceWeaponCandidateList(heroStats: HeroStats, selectCount: number) {
        /** 无条件进化武器待抽池 */
        const remainCandidateList = this.buildUnconditionalAdvanceWeaponRemainCandidateList(heroStats);
        /** 实际抽取数量 */
        const finalSelectCount = Math.min(selectCount | 0, remainCandidateList.length);
        if (finalSelectCount <= 0) {
            throw new Error('[EntrySelectWindow] 当前没有可抽取的进化武器');
        }
        /** 最终候选列表 */
        const selectedCandidateList: WeaponEntryCandidate[] = [];
        this.selectWeaponCandidateListByWeight(remainCandidateList, finalSelectCount, selectedCandidateList);
        return selectedCandidateList;
    }

    /** 构建混合词条候选列表 */
    public static buildMixedEntryCandidateList(heroStats: HeroStats, selectCount: number) {
        /** 属性词条待抽池 */
        const statsRemainCandidateList = this.buildStatsEntryRemainCandidateList(heroStats);
        /** 武器词条待抽池 */
        const weaponRemainCandidateList = this.buildWeaponEntryRemainCandidateList(heroStats);
        /** 混合待抽池 */
        const remainCandidateList: MixedEntryCandidate[] = [];

        for (let i = 0; i < statsRemainCandidateList.length; i++) {
            /** 当前属性候选 */
            const statsEntryCandidate = statsRemainCandidateList[i];
            remainCandidateList.push({
                type: MixedEntryCandidateType.stats,
                weight: statsEntryCandidate.entryLevelRuntime.weight,
                statsEntryCandidate: statsEntryCandidate,
                weaponEntryCandidate: null,
                colorAffixRuntime: null,
            });
        }

        for (let i = 0; i < weaponRemainCandidateList.length; i++) {
            /** 当前武器候选 */
            const weaponEntryCandidate = weaponRemainCandidateList[i];
            remainCandidateList.push({
                type: MixedEntryCandidateType.weapon,
                weight: weaponEntryCandidate.weaponEntryLevelRuntime.weight,
                statsEntryCandidate: null,
                weaponEntryCandidate: weaponEntryCandidate,
                colorAffixRuntime: null,
            });
        }

        if (this.canSelectColorAffixInMixedPool()) {
            const colorAffixRuntimeList = this.buildUnlockedColorAffixRuntimeList();
            for (let i = 0; i < colorAffixRuntimeList.length; i++) {
                const colorAffixRuntime = colorAffixRuntimeList[i];
                remainCandidateList.push({
                    type: MixedEntryCandidateType.colorAffix,
                    weight: colorAffixRuntime.weight,
                    statsEntryCandidate: null,
                    weaponEntryCandidate: null,
                    colorAffixRuntime: colorAffixRuntime,
                });
            }
        }

        /** 实际抽取数量 */
        let finalSelectCount = selectCount | 0;
        if (finalSelectCount > remainCandidateList.length) {
            finalSelectCount = remainCandidateList.length;
        }
        if (finalSelectCount <= 0) {
            throw new Error('[EntrySelectWindow] 当前没有可抽取的混合词条');
        }

        /** 满足进化条件的武器候选池 */
        const advanceCandidateList: MixedEntryCandidate[] = [];
        /** 常规混合候选池 */
        const normalCandidateList: MixedEntryCandidate[] = [];
        this.splitMixedCandidateListByAdvance(remainCandidateList, advanceCandidateList, normalCandidateList);

        /** 最终混合候选列表 */
        const selectedCandidateList: MixedEntryCandidate[] = [];
        /** 本次优先展示的进化词条数量 */
        const advanceSelectCount = Math.min(finalSelectCount, advanceCandidateList.length);
        this.selectMixedCandidateListByWeight(advanceCandidateList, advanceSelectCount, selectedCandidateList);
        /** 常规词条补足剩余展示位 */
        const normalSelectCount = finalSelectCount - selectedCandidateList.length;
        this.selectMixedCandidateListByWeight(normalCandidateList, normalSelectCount, selectedCandidateList);
        return selectedCandidateList;
    }

    /** 构建彩词条专用候选列表 */
    public static buildColorAffixCandidateList(selectCount: number) {
        if (app.combatData.colorAffixId !== 0) {
            throw new Error('[EntrySelectWindow] 本局已经获得彩词条');
        }
        const remainCandidateList: MixedEntryCandidate[] = [];
        const colorAffixRuntimeList = app.colorAffixRuntimeData.runtimeList;
        for (let i = 0; i < colorAffixRuntimeList.length; i++) {
            const colorAffixRuntime = colorAffixRuntimeList[i];
            remainCandidateList.push({
                type: MixedEntryCandidateType.colorAffix,
                weight: colorAffixRuntime.weight,
                statsEntryCandidate: null,
                weaponEntryCandidate: null,
                colorAffixRuntime: colorAffixRuntime,
            });
        }
        const finalSelectCount = Math.min(selectCount | 0, remainCandidateList.length);
        if (finalSelectCount <= 0) {
            throw new Error('[EntrySelectWindow] 当前没有可抽取的彩词条');
        }
        const selectedCandidateList: MixedEntryCandidate[] = [];
        for (let i = 0; i < finalSelectCount; i++) {
            const totalWeight = this.calculateMixedTotalWeight(remainCandidateList);
            const selectedIndex = this.selectMixedCandidateIndexByWeight(remainCandidateList, totalWeight);
            selectedCandidateList.push(remainCandidateList[selectedIndex]);
            remainCandidateList.splice(selectedIndex, 1);
        }
        return selectedCandidateList;
    }

    /** 判断当前是否存在可抽属性词条 */
    private static hasAnyStatsCandidate(heroStats: HeroStats) {
        /** 当前已拥有词条组数量 */
        const ownedEntryTypeCount = heroStats.entryTypeCount;
        /** 是否已经达到词条组上限 */
        const isEntryTypeLimitReached = ownedEntryTypeCount >= heroStats.entryTypeLimit;
        /** 可参与候选的词条编号列表 */
        const candidateEntryIdList = this.buildStatsCandidateEntryIdList(heroStats);
        for (let i = 0; i < candidateEntryIdList.length; i++) {
            /** 当前词条运行时数据 */
            const entryRuntime = app.entryRuntimeData.getEntryRuntime(candidateEntryIdList[i]);
            if (entryRuntime.isInstant) {
                if (entryRuntime.healthBelowPercent === 0 || heroStats.currentHp < heroStats.maxHealth * entryRuntime.healthBelowPercent / 100) {
                    return true;
                }
                continue;
            }
            /** 当前拥有等级 */
            const currentLevel = heroStats.getEntryLevel(entryRuntime.entryId);
            if (isEntryTypeLimitReached) {
                if (currentLevel <= 0) {
                    continue;
                }
            }
            if (!app.combatData.isEndlessMode && currentLevel + 1 > entryRuntime.maxLevel) {
                continue;
            }
            return true;
        }
        return false;
    }

    /** 判断当前是否存在可抽武器词条 */
    private static hasAnyWeaponCandidate(heroStats: HeroStats) {
        /** 当前已拥有武器词条组数量 */
        const ownedWeaponEntryTypeCount = heroStats.weaponEntryTypeCount;
        /** 是否已经达到武器词条组上限 */
        const isWeaponEntryTypeLimitReached = ownedWeaponEntryTypeCount >= heroStats.weaponEntryTypeLimit;
        /** 可参与候选的武器词条编号列表 */
        const candidateWeaponEntryIdList = this.buildWeaponCandidateEntryIdList(heroStats);
        for (let i = 0; i < candidateWeaponEntryIdList.length; i++) {
            /** 当前武器词条运行时数据 */
            const weaponEntryRuntime = app.weaponEntryRuntimeData.getWeaponEntryRuntime(candidateWeaponEntryIdList[i]);
            if (!WEAPON_ADVANCE_ENABLED && weaponEntryRuntime.isAdvance) {
                continue;
            }
            if (this.shouldBlockBaseWeaponCandidate(heroStats, weaponEntryRuntime)) {
                continue;
            }
            /** 当前拥有等级 */
            const currentLevel = heroStats.getWeaponSkillLevel(weaponEntryRuntime.skillId);
            if (isWeaponEntryTypeLimitReached) {
                if (currentLevel <= 0 && !weaponEntryRuntime.isAdvance) {
                    continue;
                }
            }
            if ((!app.combatData.isEndlessMode || weaponEntryRuntime.isAdvance) && currentLevel + 1 > weaponEntryRuntime.maxLevel) {
                continue;
            }
            return true;
        }
        return false;
    }

    /** 判断当前是否存在未拥有的进化武器 */
    private static hasAnyUnconditionalAdvanceWeaponCandidate(heroStats: HeroStats) {
        if (!WEAPON_ADVANCE_ENABLED) {
            return false;
        }
        /** 全量武器词条配置 */
        const weaponEntryRuntimeList = app.weaponEntryRuntimeData.weaponEntryRuntimeList;
        for (let i = 0; i < weaponEntryRuntimeList.length; i++) {
            /** 当前武器词条运行时数据 */
            const weaponEntryRuntime = weaponEntryRuntimeList[i];
            if (!weaponEntryRuntime.isAdvance) {
                continue;
            }
            if (heroStats.getWeaponSkillLevel(weaponEntryRuntime.skillId) > 0) {
                continue;
            }
            return true;
        }
        return false;
    }

    /** 构建属性词条待抽池 */
    private static buildStatsEntryRemainCandidateList(heroStats: HeroStats) {
        /** 当前已拥有词条组数量 */
        const ownedEntryTypeCount = heroStats.entryTypeCount;
        /** 是否已经达到词条组上限 */
        const isEntryTypeLimitReached = ownedEntryTypeCount >= heroStats.entryTypeLimit;
        /** 待抽取候选池 */
        const remainCandidateList: StatsEntryCandidate[] = [];
        /** 可参与候选的词条编号列表 */
        const candidateEntryIdList = this.buildStatsCandidateEntryIdList(heroStats);
        for (let i = 0; i < candidateEntryIdList.length; i++) {
            /** 当前词条运行时数据 */
            const entryRuntime = app.entryRuntimeData.getEntryRuntime(candidateEntryIdList[i]);
            if (entryRuntime.isInstant) {
                if (entryRuntime.healthBelowPercent === 0 || heroStats.currentHp < heroStats.maxHealth * entryRuntime.healthBelowPercent / 100) {
                    remainCandidateList.push({
                        entryRuntime: entryRuntime,
                        entryLevelRuntime: entryRuntime.levelList[0],
                        currentLevel: 0,
                        nextLevel: 0,
                    });
                }
                continue;
            }
            /** 当前拥有等级 */
            const currentLevel = heroStats.getEntryLevel(entryRuntime.entryId);
            if (isEntryTypeLimitReached) {
                if (currentLevel <= 0) {
                    continue;
                }
            }
            /** 下一可抽等级 */
            const nextLevel = currentLevel + 1;
            if (!app.combatData.isEndlessMode && nextLevel > entryRuntime.maxLevel) {
                continue;
            }

            /** 下一等级运行时数据 */
            const entryLevelRuntime = app.combatData.isEndlessMode
                ? app.entryRuntimeData.getEntryLevelRuntime(entryRuntime.entryId, nextLevel, true) : entryRuntime.levelMap.get(nextLevel);
            if (!entryLevelRuntime) {
                throw new Error(`[EntrySelectWindow] 词条等级配置不存在: entryId=${entryRuntime.entryId}, nextLevel=${nextLevel}`);
            }

            remainCandidateList.push({
                entryRuntime: entryRuntime,
                entryLevelRuntime: entryLevelRuntime,
                currentLevel: currentLevel,
                nextLevel: nextLevel,
            });
        }
        return remainCandidateList;
    }

    /** 从属性词条待抽池选出候选 */
    private static selectStatsEntryCandidateList(remainCandidateList: StatsEntryCandidate[], selectCount: number) {
        /** 实际抽取数量 */
        let finalSelectCount = selectCount | 0;
        if (finalSelectCount > remainCandidateList.length) {
            finalSelectCount = remainCandidateList.length;
        }
        if (finalSelectCount <= 0) {
            throw new Error('[EntrySelectWindow] 当前没有可抽取的属性词条');
        }

        /** 最终候选列表 */
        const selectedCandidateList: StatsEntryCandidate[] = [];
        for (let i = 0; i < finalSelectCount; i++) {
            /** 当前总权重 */
            const totalWeight = this.calculateStatsTotalWeight(remainCandidateList);
            /** 命中下标 */
            const selectedIndex = this.selectStatsCandidateIndexByWeight(remainCandidateList, totalWeight);
            /** 命中候选词条 */
            const selectedCandidate = remainCandidateList[selectedIndex];
            selectedCandidateList.push(selectedCandidate);
            remainCandidateList.splice(selectedIndex, 1);
        }
        return selectedCandidateList;
    }

    /** 构建武器词条待抽池 */
    private static buildWeaponEntryRemainCandidateList(heroStats: HeroStats) {
        /** 当前已拥有武器词条组数量 */
        const ownedWeaponEntryTypeCount = heroStats.weaponEntryTypeCount;
        /** 是否已经达到武器词条组上限 */
        const isWeaponEntryTypeLimitReached = ownedWeaponEntryTypeCount >= heroStats.weaponEntryTypeLimit;
        /** 待抽取候选池 */
        const remainCandidateList: WeaponEntryCandidate[] = [];
        /** 可参与候选的武器词条编号列表 */
        const candidateWeaponEntryIdList = this.buildWeaponCandidateEntryIdList(heroStats);
        for (let i = 0; i < candidateWeaponEntryIdList.length; i++) {
            /** 当前武器词条运行时数据 */
            const weaponEntryRuntime = app.weaponEntryRuntimeData.getWeaponEntryRuntime(candidateWeaponEntryIdList[i]);
            if (!WEAPON_ADVANCE_ENABLED && weaponEntryRuntime.isAdvance) {
                continue;
            }
            if (this.shouldBlockBaseWeaponCandidate(heroStats, weaponEntryRuntime)) {
                continue;
            }
            /** 当前拥有等级 */
            const currentLevel = heroStats.getWeaponSkillLevel(weaponEntryRuntime.skillId);
            if (isWeaponEntryTypeLimitReached) {
                if (currentLevel <= 0 && !weaponEntryRuntime.isAdvance) {
                    continue;
                }
            }
            /** 下一可抽等级 */
            const nextLevel = currentLevel + 1;
            if ((!app.combatData.isEndlessMode || weaponEntryRuntime.isAdvance) && nextLevel > weaponEntryRuntime.maxLevel) {
                continue;
            }

            /** 下一等级运行时数据 */
            const weaponEntryLevelRuntime = app.combatData.isEndlessMode
                ? app.weaponEntryRuntimeData.getWeaponEntryLevelRuntime(weaponEntryRuntime.entryId, nextLevel, true)
                : weaponEntryRuntime.levelMap.get(nextLevel);
            if (!weaponEntryLevelRuntime) {
                throw new Error(`[EntrySelectWindow] 武器词条等级配置不存在: entryId=${weaponEntryRuntime.entryId}, nextLevel=${nextLevel}`);
            }

            remainCandidateList.push({
                weaponEntryRuntime: weaponEntryRuntime,
                weaponEntryLevelRuntime: weaponEntryLevelRuntime,
                currentLevel: currentLevel,
                nextLevel: nextLevel,
                sourceWeaponSkillId: weaponEntryRuntime.sourceWeaponSkillId,
            });
        }
        return remainCandidateList;
    }

    /** 构建无条件进化武器待抽池 */
    private static buildUnconditionalAdvanceWeaponRemainCandidateList(heroStats: HeroStats) {
        /** 待抽取候选池 */
        const remainCandidateList: WeaponEntryCandidate[] = [];
        if (!WEAPON_ADVANCE_ENABLED) {
            return remainCandidateList;
        }
        /** 全量武器词条配置 */
        const weaponEntryRuntimeList = app.weaponEntryRuntimeData.weaponEntryRuntimeList;
        for (let i = 0; i < weaponEntryRuntimeList.length; i++) {
            /** 当前武器词条运行时数据 */
            const weaponEntryRuntime = weaponEntryRuntimeList[i];
            if (!weaponEntryRuntime.isAdvance) {
                continue;
            }
            if (heroStats.getWeaponSkillLevel(weaponEntryRuntime.skillId) > 0) {
                continue;
            }
            /** 进化武器初始等级配置 */
            const weaponEntryLevelRuntime = weaponEntryRuntime.levelMap.get(1);
            if (!weaponEntryLevelRuntime) {
                throw new Error(`[EntrySelectWindow] 进化武器初始等级配置不存在: entryId=${weaponEntryRuntime.entryId}`);
            }
            remainCandidateList.push({
                weaponEntryRuntime: weaponEntryRuntime,
                weaponEntryLevelRuntime: weaponEntryLevelRuntime,
                currentLevel: 0,
                nextLevel: 1,
                sourceWeaponSkillId: weaponEntryRuntime.sourceWeaponSkillId,
            });
        }
        return remainCandidateList;
    }

    /** 从武器词条待抽池选出候选 */
    private static selectWeaponEntryCandidateList(remainCandidateList: WeaponEntryCandidate[], selectCount: number) {
        /** 实际抽取数量 */
        let finalSelectCount = selectCount | 0;
        if (finalSelectCount > remainCandidateList.length) {
            finalSelectCount = remainCandidateList.length;
        }
        if (finalSelectCount <= 0) {
            throw new Error('[EntrySelectWindow] 当前没有可抽取的武器词条');
        }

        /** 满足进化条件的武器候选池 */
        const advanceCandidateList: WeaponEntryCandidate[] = [];
        /** 常规武器候选池 */
        const normalCandidateList: WeaponEntryCandidate[] = [];
        this.splitWeaponCandidateListByAdvance(remainCandidateList, advanceCandidateList, normalCandidateList);

        /** 最终候选列表 */
        const selectedCandidateList: WeaponEntryCandidate[] = [];
        /** 本次优先展示的进化词条数量 */
        const advanceSelectCount = Math.min(finalSelectCount, advanceCandidateList.length);
        this.selectWeaponCandidateListByWeight(advanceCandidateList, advanceSelectCount, selectedCandidateList);
        /** 常规词条补足剩余展示位 */
        const normalSelectCount = finalSelectCount - selectedCandidateList.length;
        this.selectWeaponCandidateListByWeight(normalCandidateList, normalSelectCount, selectedCandidateList);
        return selectedCandidateList;
    }

    /** 按是否进化拆分武器候选池 */
    private static splitWeaponCandidateListByAdvance(
        candidateList: WeaponEntryCandidate[],
        advanceCandidateList: WeaponEntryCandidate[],
        normalCandidateList: WeaponEntryCandidate[],
    ) {
        for (let i = 0; i < candidateList.length; i++) {
            /** 当前武器候选 */
            const weaponEntryCandidate = candidateList[i];
            if (weaponEntryCandidate.weaponEntryRuntime.isAdvance) {
                advanceCandidateList.push(weaponEntryCandidate);
                continue;
            }
            normalCandidateList.push(weaponEntryCandidate);
        }
    }

    /** 按是否进化拆分混合候选池 */
    private static splitMixedCandidateListByAdvance(
        candidateList: MixedEntryCandidate[],
        advanceCandidateList: MixedEntryCandidate[],
        normalCandidateList: MixedEntryCandidate[],
    ) {
        for (let i = 0; i < candidateList.length; i++) {
            /** 当前混合候选 */
            const mixedEntryCandidate = candidateList[i];
            if (mixedEntryCandidate.type === MixedEntryCandidateType.weapon) {
                /** 当前武器候选 */
                const weaponEntryCandidate = mixedEntryCandidate.weaponEntryCandidate;
                if (weaponEntryCandidate === null) {
                    throw new Error(`[EntrySelectWindow] 混合武器词条候选不存在: candidateIndex=${i}`);
                }
                if (weaponEntryCandidate.weaponEntryRuntime.isAdvance) {
                    advanceCandidateList.push(mixedEntryCandidate);
                    continue;
                }
            }
            normalCandidateList.push(mixedEntryCandidate);
        }
    }

    /** 从混合候选池按权重抽取指定数量 */
    private static selectMixedCandidateListByWeight(
        remainCandidateList: MixedEntryCandidate[],
        selectCount: number,
        selectedCandidateList: MixedEntryCandidate[],
    ) {
        for (let i = 0; i < selectCount; i++) {
            /** 当前总权重 */
            const totalWeight = this.calculateMixedTotalWeight(remainCandidateList);
            /** 命中下标 */
            const selectedIndex = this.selectMixedCandidateIndexByWeight(remainCandidateList, totalWeight);
            /** 命中候选 */
            const selectedCandidate = remainCandidateList[selectedIndex];
            selectedCandidateList.push(selectedCandidate);
            remainCandidateList.splice(selectedIndex, 1);
        }
    }

    /** 从武器候选池按权重抽取指定数量 */
    private static selectWeaponCandidateListByWeight(
        remainCandidateList: WeaponEntryCandidate[],
        selectCount: number,
        selectedCandidateList: WeaponEntryCandidate[],
    ) {
        for (let i = 0; i < selectCount; i++) {
            /** 当前总权重 */
            const totalWeight = this.calculateWeaponTotalWeight(remainCandidateList);
            /** 命中下标 */
            const selectedIndex = this.selectWeaponCandidateIndexByWeight(remainCandidateList, totalWeight);
            /** 命中候选词条 */
            const selectedCandidate = remainCandidateList[selectedIndex];
            selectedCandidateList.push(selectedCandidate);
            remainCandidateList.splice(selectedIndex, 1);
        }
    }

    /** 任意已持有属性或武器词条达到配置满级后开放临时增益 */
    private static hasMaxLevelEntry(heroStats: HeroStats) {
        /** 已持有的属性词条编号和等级 */
        for (const [entryId, level] of heroStats.entryLevelMap) {
            if (level >= app.entryRuntimeData.getEntryRuntime(entryId).maxLevel) {
                return true;
            }
        }
        /** 已持有的武器技能编号和等级 */
        for (const [skillId, level] of heroStats.weaponSkillLevelMap) {
            if (level >= app.weaponEntryRuntimeData.getWeaponEntryRuntimeBySkillId(skillId).maxLevel) {
                return true;
            }
        }
        return false;
    }

    /** 构建属性候选词条编号列表 */
    private static buildStatsCandidateEntryIdList(heroStats: HeroStats) {
        /** 当前可用属性词条池编号列表 */
        const availableEntryIdList = app.heroDataSystem.getAvailableEntryIdList();
        /** 当前已拥有词条编号列表 */
        const ownedEntryIdList = Array.from(heroStats.entryLevelMap.keys());
        /** 候选词条编号集合 */
        const addedEntryIdSet: Set<number> = new Set();
        /** 候选词条编号列表 */
        const candidateEntryIdList: number[] = [];
        /** 当前是否已解锁满级后的补充候选 */
        const hasMaxLevelEntry = this.hasMaxLevelEntry(heroStats);

        /** 默认开放的一次性词条独立加入，不受持有列表限制 */
        for (const entryRuntime of app.entryRuntimeData.instantEntryRuntimeList) {
            if (entryRuntime.defaultUnlocked && (!entryRuntime.requiresMaxLevel || hasMaxLevelEntry)) {
                addedEntryIdSet.add(entryRuntime.entryId);
                candidateEntryIdList.push(entryRuntime.entryId);
            }
        }

        for (let i = 0; i < availableEntryIdList.length; i++) {
            /** 当前词条编号 */
            const entryId = availableEntryIdList[i] | 0;
            if (addedEntryIdSet.has(entryId)) {
                continue;
            }
            addedEntryIdSet.add(entryId);
            candidateEntryIdList.push(entryId);
        }
        for (let i = 0; i < ownedEntryIdList.length; i++) {
            /** 当前词条编号 */
            const entryId = ownedEntryIdList[i] | 0;
            if (addedEntryIdSet.has(entryId)) {
                continue;
            }
            addedEntryIdSet.add(entryId);
            candidateEntryIdList.push(entryId);
        }
        return candidateEntryIdList;
    }

    /** 构建武器候选词条编号列表 */
    private static buildWeaponCandidateEntryIdList(heroStats: HeroStats) {
        /** 当前可用武器词条池编号列表 */
        const availableWeaponEntryIdList = app.heroDataSystem.getAvailableWeaponEntryIdList();
        /** 当前已拥有武器技能编号列表 */
        const ownedWeaponSkillIdList = Array.from(heroStats.weaponSkillLevelMap.keys());
        /** 候选武器词条编号集合 */
        const addedEntryIdSet: Set<number> = new Set();
        /** 候选武器词条编号列表 */
        const candidateWeaponEntryIdList: number[] = [];

        for (let i = 0; i < availableWeaponEntryIdList.length; i++) {
            /** 当前词条编号 */
            const entryId = availableWeaponEntryIdList[i] | 0;
            if (addedEntryIdSet.has(entryId)) {
                continue;
            }
            addedEntryIdSet.add(entryId);
            candidateWeaponEntryIdList.push(entryId);
        }
        for (let i = 0; i < ownedWeaponSkillIdList.length; i++) {
            /** 当前技能编号 */
            const skillId = ownedWeaponSkillIdList[i] | 0;
            /** 当前武器词条运行时数据 */
            const weaponEntryRuntime = app.weaponEntryRuntimeData.getWeaponEntryRuntimeBySkillId(skillId);
            /** 当前词条编号 */
            const entryId = weaponEntryRuntime.entryId | 0;
            if (addedEntryIdSet.has(entryId)) {
                continue;
            }
            addedEntryIdSet.add(entryId);
            candidateWeaponEntryIdList.push(entryId);
        }

        /** 全量武器词条配置 */
        const weaponEntryRuntimeList = app.weaponEntryRuntimeData.weaponEntryRuntimeList;
        for (let i = 0; i < weaponEntryRuntimeList.length; i++) {
            /** 当前武器词条运行时数据 */
            const weaponEntryRuntime = weaponEntryRuntimeList[i];
            if (!weaponEntryRuntime.isAdvance) {
                continue;
            }
            if (!this.canAdvanceWeaponEntryAppear(heroStats, weaponEntryRuntime)) {
                continue;
            }
            /** 当前词条编号 */
            const entryId = weaponEntryRuntime.entryId | 0;
            if (addedEntryIdSet.has(entryId)) {
                continue;
            }
            addedEntryIdSet.add(entryId);
            candidateWeaponEntryIdList.push(entryId);
        }
        return candidateWeaponEntryIdList;
    }

    /** 判断进化武器词条是否满足出现条件 */
    private static canAdvanceWeaponEntryAppear(heroStats: HeroStats, weaponEntryRuntime: WeaponEntryRuntime) {
        if (!WEAPON_ADVANCE_ENABLED) {
            return false;
        }
        if (!weaponEntryRuntime.isAdvance) {
            return false;
        }
        if (heroStats.getWeaponSkillLevel(weaponEntryRuntime.skillId) > 0) {
            return false;
        }

        /** 进化来源武器配置 */
        const sourceWeaponRuntime = app.weaponEntryRuntimeData.getWeaponEntryRuntime(weaponEntryRuntime.sourceWeaponEntryId);
        /** 进化来源武器等级 */
        const sourceWeaponLevel = heroStats.getWeaponSkillLevel(sourceWeaponRuntime.skillId);
        if (sourceWeaponLevel < sourceWeaponRuntime.maxLevel) {
            return false;
        }

        for (let i = 0; i < weaponEntryRuntime.requiredOptionIds.length; i++) {
            /** 当前需求属性编号 */
            const requiredOptionId = weaponEntryRuntime.requiredOptionIds[i];
            if (heroStats.getEntryLevel(requiredOptionId) <= 0) {
                return false;
            }
        }
        return true;
    }

    /** 判断基础武器词条是否应被进化态阻止再次出现 */
    private static shouldBlockBaseWeaponCandidate(heroStats: HeroStats, weaponEntryRuntime: WeaponEntryRuntime) {
        if (weaponEntryRuntime.isAdvance) {
            return false;
        }
        /** 全量武器词条配置 */
        const weaponEntryRuntimeList = app.weaponEntryRuntimeData.weaponEntryRuntimeList;
        for (let i = 0; i < weaponEntryRuntimeList.length; i++) {
            /** 当前武器词条运行时数据 */
            const currentWeaponEntryRuntime = weaponEntryRuntimeList[i];
            if (!currentWeaponEntryRuntime.isAdvance) {
                continue;
            }
            if (currentWeaponEntryRuntime.sourceWeaponEntryId !== weaponEntryRuntime.entryId) {
                continue;
            }
            if (heroStats.getWeaponSkillLevel(currentWeaponEntryRuntime.skillId) <= 0) {
                continue;
            }
            return true;
        }
        return false;
    }

    /** 判断彩词条能否加入常规混合词条池 */
    private static canSelectColorAffixInMixedPool() {
        return app.combatData.colorAffixId === 0
            && app.combatData.enemySpawnSystems.isColorAffixAvailable
            && this.buildUnlockedColorAffixRuntimeList().length > 0;
    }

    /** 构建当前玩家可用的彩词条运行时列表 */
    private static buildUnlockedColorAffixRuntimeList() {
        /** 全部彩词条运行时列表 */
        const allColorAffixRuntimeList = app.colorAffixRuntimeData.runtimeList;
        /** 已解锁彩词条编号列表 */
        const unlockedColorAffixIdList = app.userModel.unlockedColorAffixIdList;
        /** 已加入彩词条编号集合 */
        const addedColorAffixIdSet: Set<number> = new Set();
        /** 可用彩词条运行时列表 */
        const colorAffixRuntimeList: ColorAffixRuntime[] = [];

        for (let i = 0; i < allColorAffixRuntimeList.length; i++) {
            /** 当前彩词条运行时 */
            const colorAffixRuntime = allColorAffixRuntimeList[i];
            if (!colorAffixRuntime.defaultUnlocked) {
                continue;
            }
            addedColorAffixIdSet.add(colorAffixRuntime.affixId);
            colorAffixRuntimeList.push(colorAffixRuntime);
        }

        for (let i = 0; i < unlockedColorAffixIdList.length; i++) {
            /** 当前彩词条编号 */
            const affixId = unlockedColorAffixIdList[i] | 0;
            if (addedColorAffixIdSet.has(affixId)) {
                continue;
            }
            addedColorAffixIdSet.add(affixId);
            colorAffixRuntimeList.push(app.colorAffixRuntimeData.getRuntime(affixId));
        }
        return colorAffixRuntimeList;
    }

    /** 计算属性候选池总权重 */
    private static calculateStatsTotalWeight(candidateList: StatsEntryCandidate[]) {
        /** 总权重 */
        let totalWeight = 0;
        for (let i = 0; i < candidateList.length; i++) {
            totalWeight += candidateList[i].entryLevelRuntime.weight;
        }
        return totalWeight;
    }

    /** 计算混合候选池总权重 */
    private static calculateMixedTotalWeight(candidateList: MixedEntryCandidate[]) {
        /** 总权重 */
        let totalWeight = 0;
        for (let i = 0; i < candidateList.length; i++) {
            totalWeight += candidateList[i].weight;
        }
        return totalWeight;
    }

    /** 计算武器候选池总权重 */
    private static calculateWeaponTotalWeight(candidateList: WeaponEntryCandidate[]) {
        /** 总权重 */
        let totalWeight = 0;
        for (let i = 0; i < candidateList.length; i++) {
            totalWeight += candidateList[i].weaponEntryLevelRuntime.weight;
        }
        return totalWeight;
    }

    /** 按权重随机选出属性候选下标 */
    private static selectStatsCandidateIndexByWeight(candidateList: StatsEntryCandidate[], totalWeight: number) {
        /** 随机权重 */
        const randomWeight = Math.random() * totalWeight;
        /** 权重游标 */
        let weightCursor = 0;
        for (let i = 0; i < candidateList.length; i++) {
            weightCursor += candidateList[i].entryLevelRuntime.weight;
            if (randomWeight <= weightCursor) {
                return i;
            }
        }
        return candidateList.length - 1;
    }

    /** 按权重随机选出混合候选下标 */
    private static selectMixedCandidateIndexByWeight(candidateList: MixedEntryCandidate[], totalWeight: number) {
        /** 随机权重 */
        const randomWeight = Math.random() * totalWeight;
        /** 权重游标 */
        let weightCursor = 0;
        for (let i = 0; i < candidateList.length; i++) {
            weightCursor += candidateList[i].weight;
            if (randomWeight <= weightCursor) {
                return i;
            }
        }
        return candidateList.length - 1;
    }

    /** 按权重随机选出武器候选下标 */
    private static selectWeaponCandidateIndexByWeight(candidateList: WeaponEntryCandidate[], totalWeight: number) {
        /** 随机权重 */
        const randomWeight = Math.random() * totalWeight;
        /** 权重游标 */
        let weightCursor = 0;
        for (let i = 0; i < candidateList.length; i++) {
            weightCursor += candidateList[i].weaponEntryLevelRuntime.weight;
            if (randomWeight <= weightCursor) {
                return i;
            }
        }
        return candidateList.length - 1;
    }
}
