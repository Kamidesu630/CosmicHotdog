import { _decorator, instantiate, Label, Node, Prefab, RichText, Sprite, SpriteFrame, tween, Vec3 } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';
import { EntryLevelRuntime, EntryRuntime } from '../../../cfg/entryRuntimeData';
import { EffectRuntime } from '../../../cfg/effectRuntimeData';
import { resolveLevelNumberValue } from '../../../cfg/levelValueResolver';
import { readSkillPreviewLevelNumberValue, readSkillPreviewString } from '../../../cfg/prefabSkillRuntimeData';
import { BattleSkillPrefabConfigPreview } from '../systems/battleSkillSystem/skill/baseSkillConfig';
import { WeaponEntryLevelRuntime, WeaponEntryRuntime } from '../../../cfg/weaponEntryRuntimeData';
import { HeroController } from '../../entity/hero/heroController';
import { HeroStats } from '../../entity/hero/heroStats';
const { ccclass } = _decorator;

/** 属性词条候选数据 */
interface StatsEntryCandidate {
    /** 词条运行时数据 */
    entryRuntime: EntryRuntime;
    /** 词条等级运行时数据 */
    entryLevelRuntime: EntryLevelRuntime;
    /** 当前已拥有等级 */
    currentLevel: number;
    /** 即将展示等级 */
    nextLevel: number;
}

/** 武器词条候选数据 */
interface WeaponEntryCandidate {
    /** 武器词条运行时数据 */
    weaponEntryRuntime: WeaponEntryRuntime;
    /** 武器词条等级运行时数据 */
    weaponEntryLevelRuntime: WeaponEntryLevelRuntime;
    /** 当前已拥有等级 */
    currentLevel: number;
    /** 即将展示等级 */
    nextLevel: number;
    /** 进化来源武器技能编号 */
    sourceWeaponSkillId: number;
}

/** 混合词条候选类型 */
enum MixedEntryCandidateType {
    /** 属性词条 */
    stats = 1,
    /** 武器词条 */
    weapon = 2,
}

/** 混合词条候选数据 */
interface MixedEntryCandidate {
    /** 候选类型 */
    type: MixedEntryCandidateType;
    /** 抽取权重 */
    weight: number;
    /** 属性词条候选 */
    statsEntryCandidate: StatsEntryCandidate | null;
    /** 武器词条候选 */
    weaponEntryCandidate: WeaponEntryCandidate | null;
}

/** 奖励窗口初始化参数 */
export interface EntrySelectWindowInitData {
    /** 奖励窗口模式 */
    mode: entryWindowModel;
    /** 奖励窗口标题 */
    titleText?: string;
    /** 窗口关闭完成回调 */
    onClosed?: () => void;
}

/** 窗口模式 */
export enum entryWindowModel {
    weapon = 1,
    stats = 2,
    mixing = 3
}

@ccclass('EntrySelectWindow')
export class EntrySelectWindow extends BaseWindow {
    /**池子模式*/
    public model: entryWindowModel = entryWindowModel.stats;

    /** 窗口关闭完成回调 */
    private _onClosed: (() => void) | null = null;

    /** 奖励窗口标题 */
    private _titleText: string = '等级升级奖励';

    /** 当前展示的属性词条候选列表 */
    private _statsEntryCandidateList: StatsEntryCandidate[] = [];

    /** 当前展示的武器词条候选列表 */
    private _weaponEntryCandidateList: WeaponEntryCandidate[] = [];

    /** 当前展示的混合词条候选列表 */
    private _mixedEntryCandidateList: MixedEntryCandidate[] = [];

    constructor(){
        super();
        this.views['root'] = null;
        this.views['title'] = null;
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener(data);
        this.refreshTitle();
        this.initializeWindow();
    }
    
    public addListener(data){
        if (typeof data === 'number') {
            this.model = Number(data) as entryWindowModel;
            this._titleText = '等级升级奖励';
            this._onClosed = null;
            return;
        }

        const initData = data as EntrySelectWindowInitData;
        this.model = Number(initData.mode) as entryWindowModel;
        if (typeof initData.titleText === 'string') {
            this._titleText = initData.titleText;
        }
        else {
            this._titleText = '等级升级奖励';
        }
        if (typeof initData.onClosed === 'function') {
            this._onClosed = initData.onClosed;
            return;
        }
        this._onClosed = null;
    }

    /** 刷新标题文本 */
    private refreshTitle() {
        /** 标题文本组件 */
        const titleLabel = this.views['title'].getComponent(Label);
        titleLabel.string = this._titleText;
    }

    /** 判断指定模式当前是否存在可抽候选 */
    public static hasAnySelectableCandidate(mode: entryWindowModel) {
        /** 当前英雄属性脚本 */
        const heroStats = app.combatData.heroData.stats;
        if (!(heroStats instanceof HeroStats)) {
            throw new Error('[EntrySelectWindow] 当前英雄属性脚本不存在');
        }

        if (mode === entryWindowModel.stats) {
            return this.hasAnyStatsCandidate(heroStats);
        }
        if (mode === entryWindowModel.weapon) {
            return this.hasAnyWeaponCandidate(heroStats);
        }
        if (mode === entryWindowModel.mixing) {
            if (this.hasAnyStatsCandidate(heroStats)) {
                return true;
            }
            return this.hasAnyWeaponCandidate(heroStats);
        }
        throw new Error(`[EntrySelectWindow] 未支持的窗口模式: mode=${mode}`);
    }

    /** 初始化窗口内容 */
    private async initializeWindow() {
        switch (this.model) {
            case entryWindowModel.stats:
                await this.initializeStatsEntryWindow();
                return;
            case entryWindowModel.weapon:
                await this.initializeWeaponEntryWindow();
                return;
            case entryWindowModel.mixing:
                await this.initializeMixedEntryWindow();
                return;
        }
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
            /** 当前拥有等级 */
            const currentLevel = heroStats.getEntryLevel(entryRuntime.entryId);
            if (isEntryTypeLimitReached) {
                if (currentLevel <= 0) {
                    continue;
                }
            }
            if (currentLevel + 1 > entryRuntime.maxLevel) {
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
            if (currentLevel + 1 > weaponEntryRuntime.maxLevel) {
                continue;
            }
            return true;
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

        for (let i = 0; i < availableEntryIdList.length; i++) {
            const entryId = availableEntryIdList[i] | 0;
            if (addedEntryIdSet.has(entryId)) {
                continue;
            }
            addedEntryIdSet.add(entryId);
            candidateEntryIdList.push(entryId);
        }
        for (let i = 0; i < ownedEntryIdList.length; i++) {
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
            const entryId = availableWeaponEntryIdList[i] | 0;
            if (addedEntryIdSet.has(entryId)) {
                continue;
            }
            addedEntryIdSet.add(entryId);
            candidateWeaponEntryIdList.push(entryId);
        }
        for (let i = 0; i < ownedWeaponSkillIdList.length; i++) {
            const skillId = ownedWeaponSkillIdList[i] | 0;
            const weaponEntryRuntime = app.weaponEntryRuntimeData.getWeaponEntryRuntimeBySkillId(skillId);
            const entryId = weaponEntryRuntime.entryId | 0;
            if (addedEntryIdSet.has(entryId)) {
                continue;
            }
            addedEntryIdSet.add(entryId);
            candidateWeaponEntryIdList.push(entryId);
        }
        const weaponEntryRuntimeList = app.weaponEntryRuntimeData.weaponEntryRuntimeList;
        for (let i = 0; i < weaponEntryRuntimeList.length; i++) {
            const weaponEntryRuntime = weaponEntryRuntimeList[i];
            if (!weaponEntryRuntime.isAdvance) {
                continue;
            }
            if (!this.canAdvanceWeaponEntryAppear(heroStats, weaponEntryRuntime)) {
                continue;
            }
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
        if (!weaponEntryRuntime.isAdvance) {
            return false;
        }
        if (heroStats.getWeaponSkillLevel(weaponEntryRuntime.skillId) > 0) {
            return false;
        }

        const sourceWeaponRuntime = app.weaponEntryRuntimeData.getWeaponEntryRuntime(weaponEntryRuntime.sourceWeaponEntryId);
        const sourceWeaponLevel = heroStats.getWeaponSkillLevel(sourceWeaponRuntime.skillId);
        if (sourceWeaponLevel < sourceWeaponRuntime.maxLevel) {
            return false;
        }

        for (let i = 0; i < weaponEntryRuntime.requiredOptionIds.length; i++) {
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
        const weaponEntryRuntimeList = app.weaponEntryRuntimeData.weaponEntryRuntimeList;
        for (let i = 0; i < weaponEntryRuntimeList.length; i++) {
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

    /** 初始化属性词条三选一 */
    private async initializeStatsEntryWindow(): Promise<void> {
        this._statsEntryCandidateList = this.buildStatsEntryCandidateList(3);
        for (let i = 0; i < this._statsEntryCandidateList.length; i++) {
            /** 当前候选词条 */
            const statsEntryCandidate = this._statsEntryCandidateList[i];
            await this.loadStatsEntryWindow(statsEntryCandidate, i);
        }
    }

    /** 选择使用属性词条候选 */
    public selectStatsEntryCandidate(candidateIndex: number) {
        /** 安全下标 */
        const safeCandidateIndex = candidateIndex | 0;
        /** 目标候选词条 */
        const statsEntryCandidate = this._statsEntryCandidateList[safeCandidateIndex];
        if (!statsEntryCandidate) {
            throw new Error(`[EntrySelectWindow] 属性词条候选不存在: candidateIndex=${safeCandidateIndex}`);
        }

        this.getHeroStats().applyEntryLevelReward(statsEntryCandidate.entryLevelRuntime);
        this.hidePopUpWindowAnimation();
    }

    /** 初始化武器词条三选一 */
    private async initializeWeaponEntryWindow(): Promise<void> {
        this._weaponEntryCandidateList = this.buildWeaponEntryCandidateList(3);
        for (let i = 0; i < this._weaponEntryCandidateList.length; i++) {
            const weaponEntryCandidate = this._weaponEntryCandidateList[i];
            await this.loadWeaponEntryWindow(weaponEntryCandidate, i);
        }
    }

    /** 选择使用武器词条候选 */
    public selectWeaponEntryCandidate(candidateIndex: number) {
        const safeCandidateIndex = candidateIndex | 0;
        const weaponEntryCandidate = this._weaponEntryCandidateList[safeCandidateIndex];
        if (!weaponEntryCandidate) {
            throw new Error(`[EntrySelectWindow] 武器词条候选不存在: candidateIndex=${safeCandidateIndex}`);
        }

        if (weaponEntryCandidate.weaponEntryRuntime.isAdvance) {
            this.getHeroStats().applyWeaponAdvanceReward(
                weaponEntryCandidate.sourceWeaponSkillId,
                weaponEntryCandidate.weaponEntryLevelRuntime,
            );
            this.getHeroController().refreshHeroSkillBySources();
            this.hidePopUpWindowAnimation();
            return;
        }

        this.getHeroStats().applyWeaponEntryReward(weaponEntryCandidate.weaponEntryLevelRuntime);
        this.getHeroController().refreshHeroSkillBySources();
        this.hidePopUpWindowAnimation();
    }

    /** 初始化混合词条三选一 */
    private async initializeMixedEntryWindow(): Promise<void> {
        this._mixedEntryCandidateList = this.buildMixedEntryCandidateList(3);
        for (let i = 0; i < this._mixedEntryCandidateList.length; i++) {
            /** 当前混合候选词条 */
            const mixedEntryCandidate = this._mixedEntryCandidateList[i];
            await this.loadMixedEntryWindow(mixedEntryCandidate, i);
        }
    }

    /** 选择使用混合词条候选 */
    public selectMixedEntryCandidate(candidateIndex: number) {
        /** 安全下标 */
        const safeCandidateIndex = candidateIndex | 0;
        /** 目标混合候选词条 */
        const mixedEntryCandidate = this._mixedEntryCandidateList[safeCandidateIndex];
        if (!mixedEntryCandidate) {
            throw new Error(`[EntrySelectWindow] 混合词条候选不存在: candidateIndex=${safeCandidateIndex}`);
        }

        if (mixedEntryCandidate.type === MixedEntryCandidateType.stats) {
            const statsEntryCandidate = mixedEntryCandidate.statsEntryCandidate;
            if (statsEntryCandidate === null) {
                throw new Error(`[EntrySelectWindow] 混合属性词条候选不存在: candidateIndex=${safeCandidateIndex}`);
            }
            this.getHeroStats().applyEntryLevelReward(statsEntryCandidate.entryLevelRuntime);
            this.hidePopUpWindowAnimation();
            return;
        }

        if (mixedEntryCandidate.type === MixedEntryCandidateType.weapon) {
            const weaponEntryCandidate = mixedEntryCandidate.weaponEntryCandidate;
            if (weaponEntryCandidate === null) {
                throw new Error(`[EntrySelectWindow] 混合武器词条候选不存在: candidateIndex=${safeCandidateIndex}`);
            }
            if (weaponEntryCandidate.weaponEntryRuntime.isAdvance) {
                this.getHeroStats().applyWeaponAdvanceReward(
                    weaponEntryCandidate.sourceWeaponSkillId,
                    weaponEntryCandidate.weaponEntryLevelRuntime,
                );
                this.getHeroController().refreshHeroSkillBySources();
                this.hidePopUpWindowAnimation();
                return;
            }
            this.getHeroStats().applyWeaponEntryReward(weaponEntryCandidate.weaponEntryLevelRuntime);
            this.getHeroController().refreshHeroSkillBySources();
            this.hidePopUpWindowAnimation();
            return;
        }

        throw new Error(`[EntrySelectWindow] 未支持的混合词条类型: type=${mixedEntryCandidate.type}`);
    }

    /** 构建属性词条候选列表 */
    private buildStatsEntryCandidateList(selectCount: number) {
        const remainCandidateList = this.buildStatsEntryRemainCandidateList();
        return this.selectStatsEntryCandidateList(remainCandidateList, selectCount);
    }

    /** 构建属性词条待抽池 */
    private buildStatsEntryRemainCandidateList() {
        /** 英雄属性脚本 */
        const heroStats = this.getHeroStats();
        /** 当前已拥有词条组数量 */
        const ownedEntryTypeCount = heroStats.entryTypeCount;
        /** 是否已经达到词条组上限 */
        const isEntryTypeLimitReached = ownedEntryTypeCount >= heroStats.entryTypeLimit;
        /** 待抽取候选池 */
        const remainCandidateList: StatsEntryCandidate[] = [];
        /** 可参与候选的词条编号列表 */
        const candidateEntryIdList = EntrySelectWindow.buildStatsCandidateEntryIdList(heroStats);
        for (let i = 0; i < candidateEntryIdList.length; i++) {
            /** 当前词条运行时数据 */
            const entryRuntime = app.entryRuntimeData.getEntryRuntime(candidateEntryIdList[i]);
            /** 当前拥有等级 */
            const currentLevel = heroStats.getEntryLevel(entryRuntime.entryId);
            if (isEntryTypeLimitReached) {
                if (currentLevel <= 0) {
                    continue;
                }
            }
            /** 下一可抽等级 */
            const nextLevel = currentLevel + 1;
            if (nextLevel > entryRuntime.maxLevel) {
                continue;
            }

            /** 下一等级运行时数据 */
            const entryLevelRuntime = entryRuntime.levelMap.get(nextLevel);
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
    private selectStatsEntryCandidateList(remainCandidateList: StatsEntryCandidate[], selectCount: number) {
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
            const totalWeight = this.calculateTotalWeight(remainCandidateList);
            /** 命中下标 */
            const selectedIndex = this.selectCandidateIndexByWeight(remainCandidateList, totalWeight);
            /** 命中候选词条 */
            const selectedCandidate = remainCandidateList[selectedIndex];
            selectedCandidateList.push(selectedCandidate);
            remainCandidateList.splice(selectedIndex, 1);
        }
        return selectedCandidateList;
    }

    /** 构建武器词条候选列表 */
    private buildWeaponEntryCandidateList(selectCount: number) {
        const remainCandidateList = this.buildWeaponEntryRemainCandidateList();
        return this.selectWeaponEntryCandidateList(remainCandidateList, selectCount);
    }

    /** 构建武器词条待抽池 */
    private buildWeaponEntryRemainCandidateList() {
        const heroStats = this.getHeroStats();
        /** 当前已拥有武器词条组数量 */
        const ownedWeaponEntryTypeCount = heroStats.weaponEntryTypeCount;
        /** 是否已经达到武器词条组上限 */
        const isWeaponEntryTypeLimitReached = ownedWeaponEntryTypeCount >= heroStats.weaponEntryTypeLimit;
        const remainCandidateList: WeaponEntryCandidate[] = [];
        /** 可参与候选的武器词条编号列表 */
        const candidateWeaponEntryIdList = EntrySelectWindow.buildWeaponCandidateEntryIdList(heroStats);
        for (let i = 0; i < candidateWeaponEntryIdList.length; i++) {
            const weaponEntryRuntime = app.weaponEntryRuntimeData.getWeaponEntryRuntime(candidateWeaponEntryIdList[i]);
            if (EntrySelectWindow.shouldBlockBaseWeaponCandidate(heroStats, weaponEntryRuntime)) {
                continue;
            }
            const currentLevel = heroStats.getWeaponSkillLevel(weaponEntryRuntime.skillId);
            if (isWeaponEntryTypeLimitReached) {
                if (currentLevel <= 0 && !weaponEntryRuntime.isAdvance) {
                    continue;
                }
            }
            const nextLevel = currentLevel + 1;
            if (nextLevel > weaponEntryRuntime.maxLevel) {
                continue;
            }

            const weaponEntryLevelRuntime = weaponEntryRuntime.levelMap.get(nextLevel);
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

    /** 从武器词条待抽池选出候选 */
    private selectWeaponEntryCandidateList(remainCandidateList: WeaponEntryCandidate[], selectCount: number) {
        let finalSelectCount = selectCount | 0;
        if (finalSelectCount > remainCandidateList.length) {
            finalSelectCount = remainCandidateList.length;
        }
        if (finalSelectCount <= 0) {
            throw new Error('[EntrySelectWindow] 当前没有可抽取的武器词条');
        }

        const selectedCandidateList: WeaponEntryCandidate[] = [];
        for (let i = 0; i < finalSelectCount; i++) {
            const totalWeight = this.calculateWeaponTotalWeight(remainCandidateList);
            const selectedIndex = this.selectWeaponCandidateIndexByWeight(remainCandidateList, totalWeight);
            const selectedCandidate = remainCandidateList[selectedIndex];
            selectedCandidateList.push(selectedCandidate);
            remainCandidateList.splice(selectedIndex, 1);
        }
        return selectedCandidateList;
    }

    /** 构建混合词条候选列表 */
    private buildMixedEntryCandidateList(selectCount: number) {
        /** 属性词条待抽池 */
        const statsRemainCandidateList = this.buildStatsEntryRemainCandidateList();
        /** 武器词条待抽池 */
        const weaponRemainCandidateList = this.buildWeaponEntryRemainCandidateList();
        /** 混合待抽池 */
        const remainCandidateList: MixedEntryCandidate[] = [];

        for (let i = 0; i < statsRemainCandidateList.length; i++) {
            const statsEntryCandidate = statsRemainCandidateList[i];
            remainCandidateList.push({
                type: MixedEntryCandidateType.stats,
                weight: statsEntryCandidate.entryLevelRuntime.weight,
                statsEntryCandidate: statsEntryCandidate,
                weaponEntryCandidate: null,
            });
        }

        for (let i = 0; i < weaponRemainCandidateList.length; i++) {
            const weaponEntryCandidate = weaponRemainCandidateList[i];
            remainCandidateList.push({
                type: MixedEntryCandidateType.weapon,
                weight: weaponEntryCandidate.weaponEntryLevelRuntime.weight,
                statsEntryCandidate: null,
                weaponEntryCandidate: weaponEntryCandidate,
            });
        }

        /** 实际抽取数量 */
        let finalSelectCount = selectCount | 0;
        if (finalSelectCount > remainCandidateList.length) {
            finalSelectCount = remainCandidateList.length;
        }
        if (finalSelectCount <= 0) {
            throw new Error('[EntrySelectWindow] 当前没有可抽取的混合词条');
        }

        /** 最终混合候选列表 */
        const selectedCandidateList: MixedEntryCandidate[] = [];
        for (let i = 0; i < finalSelectCount; i++) {
            /** 当前总权重 */
            const totalWeight = this.calculateMixedTotalWeight(remainCandidateList);
            /** 命中下标 */
            const selectedIndex = this.selectMixedCandidateIndexByWeight(remainCandidateList, totalWeight);
            /** 命中候选词条 */
            const selectedCandidate = remainCandidateList[selectedIndex];
            selectedCandidateList.push(selectedCandidate);
            remainCandidateList.splice(selectedIndex, 1);
        }
        return selectedCandidateList;
    }

    /**动态加载属性词条*/
    public async loadStatsEntryWindow(
        statsEntryCandidate: StatsEntryCandidate,
        candidateIndex: number,
    ): Promise<void> {
        const node = await app.loadResMgr.loadAsset<Prefab>(
            'prefab/common/entrySelectStats',
            Prefab,
            'battleCommon'
        );
        const entryNode = instantiate(node);
        this.views['root'].addChild(entryNode);
        this.bindClickEvent(entryNode, () => {
            this.selectStatsEntryCandidate(candidateIndex);
        });
        await this.fillStatsEntryNode(entryNode, statsEntryCandidate);
    }

    /** 动态加载武器词条 */
    public async loadWeaponEntryWindow(
        weaponEntryCandidate: WeaponEntryCandidate,
        candidateIndex: number,
    ): Promise<void> {
        const node = await app.loadResMgr.loadAsset<Prefab>(
            this.resolveWeaponEntryPrefabPath(weaponEntryCandidate),
            Prefab,
            'battleCommon'
        );
        const entryNode = instantiate(node);
        this.views['root'].addChild(entryNode);
        this.bindClickEvent(entryNode, () => {
            this.selectWeaponEntryCandidate(candidateIndex);
        });
        await this.fillWeaponEntryNode(entryNode, weaponEntryCandidate);
    }

    /** 动态加载混合词条 */
    public async loadMixedEntryWindow(
        mixedEntryCandidate: MixedEntryCandidate,
        candidateIndex: number,
    ): Promise<void> {
        if (mixedEntryCandidate.type === MixedEntryCandidateType.stats) {
            const statsEntryCandidate = mixedEntryCandidate.statsEntryCandidate;
            if (statsEntryCandidate === null) {
                throw new Error(`[EntrySelectWindow] 混合属性词条候选不存在: candidateIndex=${candidateIndex}`);
            }
            const node = await app.loadResMgr.loadAsset<Prefab>(
                'prefab/common/entrySelectStats',
                Prefab,
                'battleCommon'
            );
            const entryNode = instantiate(node);
            this.views['root'].addChild(entryNode);
            this.bindClickEvent(entryNode, () => {
                this.selectMixedEntryCandidate(candidateIndex);
            });
            await this.fillStatsEntryNode(entryNode, statsEntryCandidate);
            return;
        }

        if (mixedEntryCandidate.type === MixedEntryCandidateType.weapon) {
            const weaponEntryCandidate = mixedEntryCandidate.weaponEntryCandidate;
            if (weaponEntryCandidate === null) {
                throw new Error(`[EntrySelectWindow] 混合武器词条候选不存在: candidateIndex=${candidateIndex}`);
            }
            const node = await app.loadResMgr.loadAsset<Prefab>(
                this.resolveWeaponEntryPrefabPath(weaponEntryCandidate),
                Prefab,
                'battleCommon'
            );
            const entryNode = instantiate(node);
            this.views['root'].addChild(entryNode);
            this.bindClickEvent(entryNode, () => {
                this.selectMixedEntryCandidate(candidateIndex);
            });
            await this.fillWeaponEntryNode(entryNode, weaponEntryCandidate);
            return;
        }

        throw new Error(`[EntrySelectWindow] 未支持的混合词条类型: type=${mixedEntryCandidate.type}`);
    }

    /** 解析武器词条展示预制体路径 */
    private resolveWeaponEntryPrefabPath(weaponEntryCandidate: WeaponEntryCandidate) {
        if (weaponEntryCandidate.weaponEntryRuntime.isAdvance) {
            return 'prefab/common/entrySelectWeaponAdv';
        }
        return 'prefab/common/entrySelectWeapon';
    }

    /** 获取英雄属性脚本 */
    private getHeroStats() {
        /** 当前英雄属性脚本 */
        const heroStats = app.combatData.heroData.stats;
        if (!(heroStats instanceof HeroStats)) {
            throw new Error('[EntrySelectWindow] 当前英雄属性脚本不存在');
        }
        return heroStats;
    }

    /** 获取英雄控制器脚本 */
    private getHeroController() {
        const heroController = app.combatData.heroData.node.getComponent(HeroController);
        if (!(heroController instanceof HeroController)) {
            throw new Error('[EntrySelectWindow] 当前英雄控制器脚本不存在');
        }
        return heroController;
    }

    /** 填充属性词条节点内容 */
    private async fillStatsEntryNode(entryNode: Node, statsEntryCandidate: StatsEntryCandidate): Promise<void> {
        /** 词条运行时数据 */
        const entryRuntime = statsEntryCandidate.entryRuntime;
        /** 词条等级运行时数据 */
        const entryLevelRuntime = statsEntryCandidate.entryLevelRuntime;
        /** 效果名称文本 */
        const effectNameText = this.buildEffectNameText(entryLevelRuntime.effectList);
        /** 效果数值文本 */
        const effectValueText = this.buildEffectValueText(statsEntryCandidate);
        /** 词条图标资源 */
        const iconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            entryLevelRuntime.icon + '/spriteFrame',
            SpriteFrame,
            entryLevelRuntime.bundle,
        );

        /** 词条等级文本 */
        const level = entryNode.getChildByName('level').getComponent(Label);
        if (statsEntryCandidate.currentLevel <= 0) {
            level.string = 'New';
        } else {
            level.string = `Lv.${statsEntryCandidate.nextLevel}`;
        }

        /** 词条图标 */
        const icon = entryNode.getChildByName('icon').getChildByName('img').getComponent(Sprite);
        icon.spriteFrame = iconSpriteFrame;

        /** 词条名称 */
        const name = entryNode.getChildByName('txt').getComponent(Label);
        name.string = entryRuntime.name;

        /** 变化属性名 */
        const statsName = entryNode.getChildByName('txt_1').getComponent(Label);
        statsName.string = effectNameText;

        /** 变化属性 */
        const stats = entryNode.getChildByName('txt_2').getComponent(RichText);
        stats.string = effectValueText;
    }

    /** 填充武器词条节点内容 */
    private async fillWeaponEntryNode(entryNode: Node, weaponEntryCandidate: WeaponEntryCandidate): Promise<void> {
        /** 武器词条运行时数据 */
        const weaponEntryRuntime = weaponEntryCandidate.weaponEntryRuntime;
        /** 武器词条等级运行时数据 */
        const weaponEntryLevelRuntime = weaponEntryCandidate.weaponEntryLevelRuntime;
        /** 词条图标资源 */
        const iconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            weaponEntryLevelRuntime.icon + '/spriteFrame',
            SpriteFrame,
            weaponEntryLevelRuntime.bundle,
        );

        /** 词条等级文本 */
        const level = entryNode.getChildByName('level').getComponent(Label);
        if (weaponEntryCandidate.currentLevel <= 0) {
            if (weaponEntryRuntime.isAdvance) {
                level.string = '进化';
            }
            else {
                level.string = 'New';
            }
        } else {
            level.string = `Lv.${weaponEntryCandidate.nextLevel}`;
        }

        // 进化词条专用板仍保留 light 节点，但当前版本先停用高亮表现。
        // const lightNode = entryNode.getChildByName('light');
        // if (weaponEntryRuntime.isAdvance && weaponEntryCandidate.currentLevel <= 0) {
        //     lightNode.active = true;
        //     const lightAnimation = lightNode.getComponent(Animation);
        //     lightAnimation.play();
        // }
        // else {
        //     lightNode.active = false;
        // }

        /** 词条图标 */
        const icon = entryNode.getChildByName('icon').getChildByName('mask').getChildByName('img').getComponent(Sprite);
        icon.spriteFrame = iconSpriteFrame;

        /** 词条名称 */
        const name = entryNode.getChildByName('txt').getComponent(Label);
        name.string = weaponEntryRuntime.name;

        /** 武器描述文本 */
        const stats = entryNode.getChildByName('txt_2').getComponent(RichText);
        stats.string = this.wrapWeaponDescRichText(this.buildWeaponLevelText(weaponEntryCandidate));
    }

    /** 计算候选池总权重 */
    private calculateTotalWeight(candidateList: StatsEntryCandidate[]) {
        /** 总权重 */
        let totalWeight = 0;
        for (let i = 0; i < candidateList.length; i++) {
            totalWeight += candidateList[i].entryLevelRuntime.weight;
        }
        return totalWeight;
    }

    /** 计算混合候选池总权重 */
    private calculateMixedTotalWeight(candidateList: MixedEntryCandidate[]) {
        /** 总权重 */
        let totalWeight = 0;
        for (let i = 0; i < candidateList.length; i++) {
            totalWeight += candidateList[i].weight;
        }
        return totalWeight;
    }

    /** 计算武器候选池总权重 */
    private calculateWeaponTotalWeight(candidateList: WeaponEntryCandidate[]) {
        let totalWeight = 0;
        for (let i = 0; i < candidateList.length; i++) {
            totalWeight += candidateList[i].weaponEntryLevelRuntime.weight;
        }
        return totalWeight;
    }

    /** 按权重随机选出候选下标 */
    private selectCandidateIndexByWeight(candidateList: StatsEntryCandidate[], totalWeight: number) {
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
    private selectMixedCandidateIndexByWeight(candidateList: MixedEntryCandidate[], totalWeight: number) {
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
    private selectWeaponCandidateIndexByWeight(candidateList: WeaponEntryCandidate[], totalWeight: number) {
        const randomWeight = Math.random() * totalWeight;
        let weightCursor = 0;
        for (let i = 0; i < candidateList.length; i++) {
            weightCursor += candidateList[i].weaponEntryLevelRuntime.weight;
            if (randomWeight <= weightCursor) {
                return i;
            }
        }
        return candidateList.length - 1;
    }

    /** 构建效果名称文本 */
    private buildEffectNameText(effectList: EffectRuntime[]) {
        /** 效果名称列表 */
        const effectNameList: string[] = [];
        for (let i = 0; i < effectList.length; i++) {
            effectNameList.push(effectList[i].name);
        }
        return effectNameList.join('\n');
    }

    /** 构建效果数值文本 */
    private buildEffectValueText(statsEntryCandidate: StatsEntryCandidate) {
        /** 当前等级效果列表 */
        let currentEffectList: EffectRuntime[] = [];
        if (statsEntryCandidate.currentLevel > 0) {
            /** 当前等级运行时数据 */
            const currentEntryLevelRuntime = statsEntryCandidate.entryRuntime.levelMap.get(statsEntryCandidate.currentLevel);
            currentEffectList = currentEntryLevelRuntime.effectList;
        }
        /** 效果数值列表 */
        const effectValueList: string[] = [];
        for (let i = 0; i < statsEntryCandidate.entryLevelRuntime.effectList.length; i++) {
            /** 当前等级效果 */
            const currentEffectRuntime = currentEffectList[i];
            /** 目标等级效果 */
            const nextEffectRuntime = statsEntryCandidate.entryLevelRuntime.effectList[i];
            /** 旧数值文本 */
            const currentValueText = this.buildSingleEffectValueText(currentEffectRuntime, nextEffectRuntime.effectKey);
            /** 新数值文本 */
            const nextValueText = this.buildSingleEffectValueText(nextEffectRuntime, nextEffectRuntime.effectKey);
            effectValueList.push(this.buildCompareRichText(currentValueText, nextValueText));
        }
        return effectValueList.join('\n');
    }

    /** 构建武器等级文本 */
    private buildWeaponLevelText(weaponEntryCandidate: WeaponEntryCandidate) {
        /** 技能预览配置 */
        const skillPreview = app.prefabSkillRuntimeData.getSkillPreview(weaponEntryCandidate.weaponEntryLevelRuntime.skillId);
        if (weaponEntryCandidate.currentLevel <= 0) {
            return this.buildWeaponUnlockDescText(skillPreview, weaponEntryCandidate.nextLevel);
        }
        /** 技能对比条目列表 */
        const compareItemTextList = this.buildWeaponCompareItemTextList(skillPreview, weaponEntryCandidate.currentLevel, weaponEntryCandidate.nextLevel);
        if (compareItemTextList.length <= 0) {
            return this.buildCompareRichText(`Lv.${weaponEntryCandidate.currentLevel}`, `Lv.${weaponEntryCandidate.nextLevel}`);
        }

        /** 武器对比行文本列表 */
        const compareLineTextList: string[] = [];
        for (let i = 0; i < compareItemTextList.length; i++) {
            compareLineTextList.push(`<b>${compareItemTextList[i]}</b>`);
        }
        return compareLineTextList.join('\n');
    }

    /** 包装武器说明富文本样式 */
    private wrapWeaponDescRichText(content: string) {
        return `<outline color=#000000 width=2><color=#FFFFFF>${content}</color></outline>`;
    }

    /** 构建新旧值对比富文本 */
    private buildCompareRichText(currentValueText: string, nextValueText: string) {
        return `<b><outline color=#000000 width=2><color=#FFFFFF>${currentValueText} &gt; </color><color=#FFE000>${nextValueText}</color></outline></b>`;
    }

    /** 构建武器新解锁说明文本 */
    private buildWeaponUnlockDescText(skillPreview: BattleSkillPrefabConfigPreview, skillLevel: number) {
        /** 技能说明模板 */
        const descTemplate = readSkillPreviewString(skillPreview, 'desc');
        if (descTemplate.length <= 0) {
            return `<b>解锁 <color=#F35E18>Lv.${skillLevel}</color></b>`;
        }

        /** 说明变量映射 */
        const placeholderValueMap: Map<string, string> = new Map();

        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'triggerValue', skillPreview, this.resolveTriggerFieldName(skillPreview), skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'waveCount', skillPreview, 'waveCountByLevel', skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'duration', skillPreview, this.resolveDurationFieldName(skillPreview), skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'projectileCount', skillPreview, 'projectileCount', skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'range', skillPreview, 'searchRange', skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'radius', skillPreview, this.resolveRadiusFieldName(skillPreview), skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'length', skillPreview, this.resolveLengthFieldName(skillPreview), skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'width', skillPreview, this.resolveWidthFieldName(skillPreview), skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'angle', skillPreview, 'angle', skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'damage', skillPreview, this.resolveDamageFieldName(skillPreview), skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'heal', skillPreview, 'heal', skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'jumpCount', skillPreview, 'jumpCountByLevel', skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'jumpRadius', skillPreview, 'jumpRadius', skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'spawnRadius', skillPreview, 'spawnRadius', skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'minRadius', skillPreview, 'minRadius', skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'swordCount', skillPreview, 'swordCountByLevel', skillLevel);

        /** 占位符键列表 */
        const placeholderKeyList = Array.from(placeholderValueMap.keys());
        /** 最终说明文本 */
        let finalDescText = descTemplate;
        for (let i = 0; i < placeholderKeyList.length; i++) {
            const placeholderKey = placeholderKeyList[i];
            const placeholderValue = placeholderValueMap.get(placeholderKey) as string;
            finalDescText = finalDescText.replace(new RegExp(`\\{${placeholderKey}\\}`, 'g'), placeholderValue);
        }
        return `<b>${finalDescText}</b>`;
    }

    /** 构建武器技能对比条目文本列表 */
    private buildWeaponCompareItemTextList(skillPreview: BattleSkillPrefabConfigPreview, currentLevel: number, nextLevel: number) {
        /** 对比条目文本列表 */
        const compareItemTextList: string[] = [];

        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '冷却', skillPreview, this.resolveTriggerFieldName(skillPreview), currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '伤害', skillPreview, this.resolveDamageFieldName(skillPreview), currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '飞弹', skillPreview, 'projectileCount', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '波次', skillPreview, 'waveCountByLevel', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '单波间隔', skillPreview, 'projectileInterval', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '间隔', skillPreview, 'waveInterval', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '持续', skillPreview, this.resolveDurationFieldName(skillPreview), currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '范围', skillPreview, 'searchRange', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '长度', skillPreview, this.resolveLengthFieldName(skillPreview), currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '宽度', skillPreview, this.resolveWidthFieldName(skillPreview), currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '半径', skillPreview, this.resolveRadiusFieldName(skillPreview), currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '角度', skillPreview, 'angle', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '弹射次数', skillPreview, 'jumpCountByLevel', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '弹射半径', skillPreview, 'jumpRadius', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '出生半径', skillPreview, 'spawnRadius', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '最小半径', skillPreview, 'minRadius', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '飞剑数量', skillPreview, 'swordCountByLevel', currentLevel, nextLevel);

        return compareItemTextList;
    }

    /** 追加单条武器技能等级对比文案 */
    private appendWeaponCompareItemByPreviewField(
        compareItemTextList: string[],
        label: string,
        skillPreview: BattleSkillPrefabConfigPreview,
        fieldName: string,
        currentLevel: number,
        nextLevel: number,
        effectKey: string = '',
    ) {
        if (fieldName.length <= 0) {
            return;
        }

        const rawValue = skillPreview[fieldName];
        if (rawValue === undefined || rawValue === null || rawValue === '') {
            return;
        }

        /** 当前等级旧值 */
        let currentValue = 0;
        if (currentLevel > 0) {
            currentValue = readSkillPreviewLevelNumberValue(skillPreview, fieldName, currentLevel);
        }
        /** 目标等级新值 */
        const nextValue = readSkillPreviewLevelNumberValue(skillPreview, fieldName, nextLevel);
        if (Math.abs(currentValue - nextValue) <= 0.001) {
            return;
        }
        /** 旧值文本 */
        const currentValueText = this.buildSkillCompareValueText(currentValue, effectKey);
        /** 新值文本 */
        const nextValueText = this.buildSkillCompareValueText(nextValue, effectKey);
        compareItemTextList.push(`${label}:${currentValueText}&gt;<color=#FFE000>${nextValueText}</color>`);
    }

    /** 追加 prefab 指定字段说明用等级数值 */
    private tryAppendPreviewLevelFieldValue(
        placeholderValueMap: Map<string, string>,
        placeholderKey: string,
        skillPreview: BattleSkillPrefabConfigPreview,
        fieldName: string,
        skillLevel: number,
    ) {
        if (fieldName.length <= 0) {
            return;
        }
        const rawValue = skillPreview[fieldName];
        this.tryAppendPreviewDescLevelValue(placeholderValueMap, placeholderKey, rawValue, skillLevel);
    }

    /** 追加 prefab 预览说明用等级数值 */
    private tryAppendPreviewDescLevelValue(
        placeholderValueMap: Map<string, string>,
        placeholderKey: string,
        rawValue: unknown,
        skillLevel: number,
    ) {
        if (Array.isArray(rawValue)) {
            /** 预览等级数值列表 */
            const levelValue: number[] = [];
            for (let i = 0; i < rawValue.length; i++) {
                const value = Number(rawValue[i]);
                if (!Number.isFinite(value)) {
                    throw new Error(`[EntrySelectWindow] prefab 说明字段不是数字数组: placeholder=${placeholderKey}, index=${i}, value=${rawValue[i]}`);
                }
                levelValue.push(value);
            }
            const resolvedValue = resolveLevelNumberValue(levelValue, skillLevel, 'prefabSkillPreview', `desc.${placeholderKey}`);
            placeholderValueMap.set(placeholderKey, this.formatCompareNumber(resolvedValue));
            return;
        }
        if (rawValue === undefined || rawValue === null || rawValue === '') {
            return;
        }

        /** 预览固定数值 */
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[EntrySelectWindow] prefab 说明字段不是数字: placeholder=${placeholderKey}, value=${rawValue}`);
        }
        if (numberValue > 0) {
            placeholderValueMap.set(placeholderKey, this.formatCompareNumber(numberValue));
        }
    }

    /** 解析技能触发字段名 */
    private resolveTriggerFieldName(skillPreview: BattleSkillPrefabConfigPreview) {
        if (skillPreview['cooldownByLevel'] !== undefined) {
            return 'cooldownByLevel';
        }
        if (skillPreview['cooldown'] !== undefined) {
            return 'cooldown';
        }
        if (skillPreview['killCountTrigger'] !== undefined) {
            return 'killCountTrigger';
        }
        return '';
    }

    /** 解析技能伤害字段名 */
    private resolveDamageFieldName(skillPreview: BattleSkillPrefabConfigPreview) {
        if (skillPreview['damageByLevel'] !== undefined) {
            return 'damageByLevel';
        }
        if (skillPreview['damage'] !== undefined) {
            return 'damage';
        }
        return '';
    }

    /** 解析技能持续字段名 */
    private resolveDurationFieldName(skillPreview: BattleSkillPrefabConfigPreview) {
        if (skillPreview['durationByLevel'] !== undefined) {
            return 'durationByLevel';
        }
        if (skillPreview['buffDuration'] !== undefined) {
            return 'buffDuration';
        }
        return '';
    }

    /** 解析技能半径字段名 */
    private resolveRadiusFieldName(skillPreview: BattleSkillPrefabConfigPreview) {
        if (skillPreview['radiusByLevel'] !== undefined) {
            return 'radiusByLevel';
        }
        if (skillPreview['hitRadius'] !== undefined) {
            return 'hitRadius';
        }
        if (skillPreview['explosionRadius'] !== undefined) {
            return 'explosionRadius';
        }
        return '';
    }

    /** 解析技能长度字段名 */
    private resolveLengthFieldName(skillPreview: BattleSkillPrefabConfigPreview) {
        if (skillPreview['hitLength'] !== undefined) {
            return 'hitLength';
        }
        return '';
    }

    /** 解析技能宽度字段名 */
    private resolveWidthFieldName(skillPreview: BattleSkillPrefabConfigPreview) {
        if (skillPreview['hitWidth'] !== undefined) {
            return 'hitWidth';
        }
        return '';
    }

    /** 构建技能对比数值文本 */
    private buildSkillCompareValueText(value: number, effectKey: string) {
        /** 格式化后数值文本 */
        let valueText = `${this.formatCompareNumber(value)}`;
        if (this.isPercentEffect(effectKey)) {
            valueText += '%';
        }
        return valueText;
    }

    /** 格式化对比数字文本 */
    private formatCompareNumber(value: number) {
        if (Math.abs(value - Math.round(value)) <= 0.001) {
            return `${Math.round(value)}`;
        }
        const fixedValue = Math.round(value * 100) / 100;
        return `${fixedValue}`;
    }

    /** 构建单条效果数值文本 */
    private buildSingleEffectValueText(effectRuntime: EffectRuntime | undefined, effectKey: string) {
        /** 效果数值 */
        let effectValue = 0;
        if (effectRuntime !== undefined) {
            effectValue = effectRuntime.value;
        }
        /** 数值前缀 */
        let valueText = `${effectValue}`;
        if (this.isPercentEffect(effectKey)) {
            valueText += '%';
        }
        return valueText;
    }

    /** 判断是否为百分比效果 */
    private isPercentEffect(effectKey: string) {
        if (effectKey.indexOf('Pct') >= 0) {
            return true;
        }
        return false;
    }

    /**播放关闭弹窗动画并销毁 */
    public hidePopUpWindowAnimation() {
        tween(this.node)
            .to(0.3, { scale: new Vec3(0, 0, 0) }, { easing: "backInOut" })
            .call(() => {
                if (this._onClosed !== null) {
                    this._onClosed();
                }
                this.node.destroy();
            })
            .start();
    }
} 
