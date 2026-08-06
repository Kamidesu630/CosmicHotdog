import { _decorator, Button, instantiate, Label, Node, Prefab, RichText, Sprite, SpriteFrame, tween, Vec3 } from 'cc';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import app from '../../../../app';
import { HeroController } from '../../../entity/hero/heroController';
import { HeroStats } from '../../../entity/hero/heroStats';
import { ColorAffixRuntime, resolveColorAffixDescription } from '../../../../cfg/colorAffixRuntimeData';
import { EntrySelectCandidateService } from './entrySelectCandidateService';
import { EntrySelectDescBuilder } from './entrySelectDescBuilder';
import {
    EntrySelectWindowInitData,
    entryWindowModel,
    MixedEntryCandidate,
    MixedEntryCandidateType,
    StatsEntryCandidate,
    WeaponEntryCandidate,
} from './entrySelectTypes';
const { ccclass } = _decorator;

@ccclass('EntrySelectWindow')
export class EntrySelectWindow extends BaseWindow {
    /** 单次开窗可刷新次数上限 */
    private _refreshMaxCount: number = 99;

    /** 当前剩余刷新次数 */
    private _refreshRemainCount: number = 0;

    /** 当前是否正在处理窗口异步流程 */
    private _isProcessing: boolean = false;

    /** 池子模式 */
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

    constructor() {
        super();
        this.views['root'] = null;
        this.views['title'] = null;

        this.views['btn_1'] = null;
        this.views['btn_2'] = null;
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener(data);
        this.resetWindowState();
        this.refreshTitle();
        this.bindActionButtons();
        this.reloadCurrentCandidates();
    }

    public addListener(data: EntrySelectWindowInitData | number) {
        if (typeof data === 'number') {
            this.model = Number(data) as entryWindowModel;
            this._titleText = '等级升级奖励';
            this._onClosed = null;
            return;
        }

        /** 窗口初始化参数 */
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

    /** 判断指定模式当前是否存在可抽候选 */
    public static hasAnySelectableCandidate(mode: entryWindowModel) {
        /** 当前英雄属性脚本 */
        const heroStats = this.getStaticHeroStats();
        return EntrySelectCandidateService.hasAnySelectableCandidate(mode, heroStats);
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
            case entryWindowModel.colorAffix:
                await this.initializeColorAffixWindow();
                return;
        }
    }

    /** 重置窗口状态 */
    private resetWindowState() {
        this._refreshRemainCount = this._refreshMaxCount;
        this._isProcessing = false;
        this.clearAllCandidateData();
    }

    /** 绑定功能按钮 */
    private bindActionButtons() {
        this.bindClickEvent(this.views['btn_1'], this.onClickRefreshButton, true);
        this.bindClickEvent(this.views['btn_2'], this.onClickTakeAllButton, true);
        this.refreshActionButtonState();
    }

    /** 刷新标题文本 */
    private refreshTitle() {
        /** 标题文本组件 */
        const titleLabel = this.views['title'].getComponent(Label);
        titleLabel.string = this._titleText;
    }

    /** 刷新功能按钮状态 */
    private refreshActionButtonState() {
        /** 刷新按钮节点 */
        const refreshButtonNode = this.views['btn_1'];
        /** 全领按钮节点 */
        const takeAllButtonNode = this.views['btn_2'];
        /** 刷新按钮组件 */
        const refreshButton = refreshButtonNode.getComponent(Button);
        /** 全领按钮组件 */
        const takeAllButton = takeAllButtonNode.getComponent(Button);
        /** 刷新按钮文本 */
        const refreshLabel = refreshButtonNode.getChildByName('Label').getComponent(Label);

        refreshLabel.string = `刷新(${this._refreshRemainCount})`;
        refreshButton.interactable = !this._isProcessing && this._refreshRemainCount > 0;
        takeAllButton.interactable = !this._isProcessing && this.hasDisplayedCandidate();
    }

    /** 判断当前是否存在展示中的候选 */
    private hasDisplayedCandidate() {
        if (this.model === entryWindowModel.stats) {
            return this._statsEntryCandidateList.length > 0;
        }
        if (this.model === entryWindowModel.weapon) {
            return this._weaponEntryCandidateList.length > 0;
        }
        if (this.model === entryWindowModel.mixing) {
            return this._mixedEntryCandidateList.length > 0;
        }
        if (this.model === entryWindowModel.colorAffix) {
            return this._mixedEntryCandidateList.length > 0;
        }
        throw new Error(`[EntrySelectWindow] 未支持的窗口模式: mode=${this.model}`);
    }

    /** 刷新当前展示词条 */
    private async reloadCurrentCandidates() {
        if (this._isProcessing) {
            return;
        }

        this._isProcessing = true;
        this.refreshActionButtonState();
        this.clearAllCandidateData();
        this.clearDisplayedCandidateNode();

        try {
            await this.initializeWindow();
        }
        finally {
            this._isProcessing = false;
            this.refreshActionButtonState();
        }
    }

    /** 初始化属性词条三选一 */
    private async initializeStatsEntryWindow(): Promise<void> {
        /** 当前英雄属性脚本 */
        const heroStats = this.getHeroStats();
        this._statsEntryCandidateList = EntrySelectCandidateService.buildStatsEntryCandidateList(heroStats, 3);
        for (let i = 0; i < this._statsEntryCandidateList.length; i++) {
            /** 当前候选词条 */
            const statsEntryCandidate = this._statsEntryCandidateList[i];
            await this.loadStatsEntryWindow(statsEntryCandidate, i);
        }
    }

    /** 初始化武器词条三选一 */
    private async initializeWeaponEntryWindow(): Promise<void> {
        /** 当前英雄属性脚本 */
        const heroStats = this.getHeroStats();
        this._weaponEntryCandidateList = EntrySelectCandidateService.buildWeaponEntryCandidateList(heroStats, 3);
        for (let i = 0; i < this._weaponEntryCandidateList.length; i++) {
            /** 当前候选词条 */
            const weaponEntryCandidate = this._weaponEntryCandidateList[i];
            await this.loadWeaponEntryWindow(weaponEntryCandidate, i);
        }
    }

    /** 初始化混合词条三选一 */
    private async initializeMixedEntryWindow(): Promise<void> {
        /** 当前英雄属性脚本 */
        const heroStats = this.getHeroStats();
        this._mixedEntryCandidateList = EntrySelectCandidateService.buildMixedEntryCandidateList(heroStats, 3);
        for (let i = 0; i < this._mixedEntryCandidateList.length; i++) {
            /** 当前混合候选词条 */
            const mixedEntryCandidate = this._mixedEntryCandidateList[i];
            await this.loadMixedEntryWindow(mixedEntryCandidate, i);
        }
    }

    /** 初始化彩词条专用三选一 */
    private async initializeColorAffixWindow(): Promise<void> {
        this._mixedEntryCandidateList = EntrySelectCandidateService.buildColorAffixCandidateList(3);
        for (let i = 0; i < this._mixedEntryCandidateList.length; i++) {
            await this.loadMixedEntryWindow(this._mixedEntryCandidateList[i], i);
        }
    }

    /** 选择使用属性词条候选 */
    public selectStatsEntryCandidate(candidateIndex: number) {
        if (this._isProcessing) {
            return;
        }
        this._isProcessing = true;
        this.refreshActionButtonState();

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

    /** 选择使用武器词条候选 */
    public selectWeaponEntryCandidate(candidateIndex: number) {
        if (this._isProcessing) {
            return;
        }
        this._isProcessing = true;
        this.refreshActionButtonState();

        /** 安全下标 */
        const safeCandidateIndex = candidateIndex | 0;
        /** 目标候选词条 */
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

    /** 选择使用混合词条候选 */
    public selectMixedEntryCandidate(candidateIndex: number) {
        if (this._isProcessing) {
            return;
        }
        this._isProcessing = true;
        this.refreshActionButtonState();

        /** 安全下标 */
        const safeCandidateIndex = candidateIndex | 0;
        /** 目标混合候选词条 */
        const mixedEntryCandidate = this._mixedEntryCandidateList[safeCandidateIndex];
        if (!mixedEntryCandidate) {
            throw new Error(`[EntrySelectWindow] 混合词条候选不存在: candidateIndex=${safeCandidateIndex}`);
        }

        if (mixedEntryCandidate.type === MixedEntryCandidateType.stats) {
            /** 属性候选 */
            const statsEntryCandidate = mixedEntryCandidate.statsEntryCandidate;
            if (statsEntryCandidate === null) {
                throw new Error(`[EntrySelectWindow] 混合属性词条候选不存在: candidateIndex=${safeCandidateIndex}`);
            }
            this.getHeroStats().applyEntryLevelReward(statsEntryCandidate.entryLevelRuntime);
            this.hidePopUpWindowAnimation();
            return;
        }

        if (mixedEntryCandidate.type === MixedEntryCandidateType.weapon) {
            /** 武器候选 */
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

        if (mixedEntryCandidate.type === MixedEntryCandidateType.colorAffix) {
            const colorAffixRuntime = mixedEntryCandidate.colorAffixRuntime;
            if (colorAffixRuntime === null) {
                throw new Error(`[EntrySelectWindow] 彩词条候选不存在: candidateIndex=${safeCandidateIndex}`);
            }
            this.tryApplyColorAffixReward(colorAffixRuntime);
            this.hidePopUpWindowAnimation();
            return;
        }

        throw new Error(`[EntrySelectWindow] 未支持的混合词条类型: type=${mixedEntryCandidate.type}`);
    }

    /** 点击刷新按钮 */
    private onClickRefreshButton() {
        if (this._isProcessing) {
            return;
        }
        if (this._refreshRemainCount <= 0) {
            return;
        }

        this._refreshRemainCount -= 1;
        this.reloadCurrentCandidates();
    }

    /** 点击全领按钮 */
    private onClickTakeAllButton() {
        if (this._isProcessing) {
            return;
        }
        if (!this.hasDisplayedCandidate()) {
            return;
        }

        this._isProcessing = true;
        this.refreshActionButtonState();

        this.applyAllDisplayedCandidateReward();
        this.hidePopUpWindowAnimation();
    }

    /** 动态加载属性词条 */
    public async loadStatsEntryWindow(statsEntryCandidate: StatsEntryCandidate, candidateIndex: number): Promise<void> {
        /** 属性词条预制体 */
        const node = await app.loadResMgr.loadAsset<Prefab>('prefab/common/entrySelectStats', Prefab, 'battleCommon');
        /** 词条节点 */
        const entryNode = instantiate(node);
        this.views['root'].addChild(entryNode);
        this.bindClickEvent(entryNode, () => {
            this.selectStatsEntryCandidate(candidateIndex);
        });
        await this.fillStatsEntryNode(entryNode, statsEntryCandidate);
    }

    /** 动态加载武器词条 */
    public async loadWeaponEntryWindow(weaponEntryCandidate: WeaponEntryCandidate, candidateIndex: number): Promise<void> {
        /** 武器词条预制体 */
        const node = await app.loadResMgr.loadAsset<Prefab>(
            this.resolveWeaponEntryPrefabPath(weaponEntryCandidate),
            Prefab,
            'battleCommon'
        );
        /** 词条节点 */
        const entryNode = instantiate(node);
        this.views['root'].addChild(entryNode);
        this.bindClickEvent(entryNode, () => {
            this.selectWeaponEntryCandidate(candidateIndex);
        });
        await this.fillWeaponEntryNode(entryNode, weaponEntryCandidate);
    }

    /** 动态加载混合词条 */
    public async loadMixedEntryWindow(mixedEntryCandidate: MixedEntryCandidate, candidateIndex: number): Promise<void> {
        if (mixedEntryCandidate.type === MixedEntryCandidateType.stats) {
            /** 属性候选 */
            const statsEntryCandidate = mixedEntryCandidate.statsEntryCandidate;
            if (statsEntryCandidate === null) {
                throw new Error(`[EntrySelectWindow] 混合属性词条候选不存在: candidateIndex=${candidateIndex}`);
            }

            /** 属性词条预制体 */
            const node = await app.loadResMgr.loadAsset<Prefab>('prefab/common/entrySelectStats', Prefab, 'battleCommon');
            /** 词条节点 */
            const entryNode = instantiate(node);
            this.views['root'].addChild(entryNode);
            this.bindClickEvent(entryNode, () => {
                this.selectMixedEntryCandidate(candidateIndex);
            });
            await this.fillStatsEntryNode(entryNode, statsEntryCandidate);
            return;
        }

        if (mixedEntryCandidate.type === MixedEntryCandidateType.weapon) {
            /** 武器候选 */
            const weaponEntryCandidate = mixedEntryCandidate.weaponEntryCandidate;
            if (weaponEntryCandidate === null) {
                throw new Error(`[EntrySelectWindow] 混合武器词条候选不存在: candidateIndex=${candidateIndex}`);
            }

            /** 武器词条预制体 */
            const node = await app.loadResMgr.loadAsset<Prefab>(
                this.resolveWeaponEntryPrefabPath(weaponEntryCandidate),
                Prefab,
                'battleCommon'
            );
            /** 词条节点 */
            const entryNode = instantiate(node);
            this.views['root'].addChild(entryNode);
            this.bindClickEvent(entryNode, () => {
                this.selectMixedEntryCandidate(candidateIndex);
            });
            await this.fillWeaponEntryNode(entryNode, weaponEntryCandidate);
            return;
        }

        if (mixedEntryCandidate.type === MixedEntryCandidateType.colorAffix) {
            const colorAffixRuntime = mixedEntryCandidate.colorAffixRuntime;
            if (colorAffixRuntime === null) {
                throw new Error(`[EntrySelectWindow] 彩词条候选不存在: candidateIndex=${candidateIndex}`);
            }
            await this.loadColorAffixWindow(colorAffixRuntime, candidateIndex);
            return;
        }

        throw new Error(`[EntrySelectWindow] 未支持的混合词条类型: type=${mixedEntryCandidate.type}`);
    }

    /** 动态加载彩词条，复用进化武器卡牌背景 */
    private async loadColorAffixWindow(colorAffixRuntime: ColorAffixRuntime, candidateIndex: number) {
        const prefab = await app.loadResMgr.loadAsset<Prefab>('prefab/common/entrySelectWeaponAdv', Prefab, 'battleCommon');
        const entryNode = instantiate(prefab);
        this.views['root'].addChild(entryNode);
        this.bindClickEvent(entryNode, () => {
            this.selectMixedEntryCandidate(candidateIndex);
        });
        const iconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            colorAffixRuntime.icon + '/spriteFrame',
            SpriteFrame,
            colorAffixRuntime.bundle,
        );
        /** 彩词条卡牌内容节点 */
        const contentNode = entryNode.getChildByName('content');
        contentNode.getChildByName('level').getComponent(Label).string = '彩';
        contentNode.getChildByName('icon').getChildByName('mask').getChildByName('img').getComponent(Sprite).spriteFrame = iconSpriteFrame;
        contentNode.getChildByName('txt').getComponent(Label).string = colorAffixRuntime.name;
        contentNode.getChildByName('txt_2').getComponent(RichText).string = EntrySelectDescBuilder.wrapWeaponDescRichText(
            resolveColorAffixDescription(colorAffixRuntime)
        );
    }

    /** 获取静态英雄属性脚本 */
    private static getStaticHeroStats() {
        /** 当前英雄属性脚本 */
        const heroStats = app.combatData.heroData.stats;
        if (!(heroStats instanceof HeroStats)) {
            throw new Error('[EntrySelectWindow] 当前英雄属性脚本不存在');
        }
        return heroStats;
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
        /** 当前英雄控制器脚本 */
        const heroController = app.combatData.heroData.node.getComponent(HeroController);
        if (!(heroController instanceof HeroController)) {
            throw new Error('[EntrySelectWindow] 当前英雄控制器脚本不存在');
        }
        return heroController;
    }

    /** 清空当前候选缓存 */
    private clearAllCandidateData() {
        this._statsEntryCandidateList.length = 0;
        this._weaponEntryCandidateList.length = 0;
        this._mixedEntryCandidateList.length = 0;
    }

    /** 清空当前展示节点 */
    private clearDisplayedCandidateNode() {
        this.views['root'].destroyAllChildren();
    }

    /** 应用当前展示的全部奖励 */
    private applyAllDisplayedCandidateReward() {
        if (this.model === entryWindowModel.stats) {
            this.applyAllStatsEntryReward();
            return;
        }
        if (this.model === entryWindowModel.weapon) {
            this.applyAllWeaponEntryReward();
            return;
        }
        if (this.model === entryWindowModel.mixing) {
            this.applyAllMixedEntryReward();
            return;
        }
        if (this.model === entryWindowModel.colorAffix) {
            this.applyAllMixedEntryReward();
            return;
        }
        throw new Error(`[EntrySelectWindow] 未支持的窗口模式: mode=${this.model}`);
    }

    /** 应用当前全部属性词条奖励 */
    private applyAllStatsEntryReward() {
        /** 当前英雄属性脚本 */
        const heroStats = this.getHeroStats();
        /** 当前剩余属性槽位数 */
        let remainEntrySlotCount = heroStats.entryTypeLimit - heroStats.entryTypeCount;
        for (let i = 0; i < this._statsEntryCandidateList.length; i++) {
            /** 当前属性候选 */
            const statsEntryCandidate = this._statsEntryCandidateList[i];
            /** 是否为新增属性词条 */
            const isNewEntry = statsEntryCandidate.currentLevel <= 0;
            if (isNewEntry && remainEntrySlotCount <= 0) {
                continue;
            }
            heroStats.applyEntryLevelReward(statsEntryCandidate.entryLevelRuntime);
            if (isNewEntry) {
                remainEntrySlotCount -= 1;
            }
        }
    }

    /** 应用当前全部武器词条奖励 */
    private applyAllWeaponEntryReward() {
        /** 当前英雄属性脚本 */
        const heroStats = this.getHeroStats();
        /** 当前剩余武器槽位数 */
        let remainWeaponSlotCount = heroStats.weaponEntryTypeLimit - heroStats.weaponEntryTypeCount;
        for (let i = 0; i < this._weaponEntryCandidateList.length; i++) {
            /** 当前武器候选 */
            const weaponEntryCandidate = this._weaponEntryCandidateList[i];
            if (weaponEntryCandidate.weaponEntryRuntime.isAdvance) {
                heroStats.applyWeaponAdvanceReward(
                    weaponEntryCandidate.sourceWeaponSkillId,
                    weaponEntryCandidate.weaponEntryLevelRuntime,
                );
                continue;
            }

            /** 是否为新增基础武器词条 */
            const isNewWeaponEntry = weaponEntryCandidate.currentLevel <= 0;
            if (isNewWeaponEntry && remainWeaponSlotCount <= 0) {
                continue;
            }
            heroStats.applyWeaponEntryReward(weaponEntryCandidate.weaponEntryLevelRuntime);
            if (isNewWeaponEntry) {
                remainWeaponSlotCount -= 1;
            }
        }
        this.getHeroController().refreshHeroSkillBySources();
    }

    /** 应用当前全部混合词条奖励 */
    private applyAllMixedEntryReward() {
        /** 当前英雄属性脚本 */
        const heroStats = this.getHeroStats();
        /** 是否包含武器奖励 */
        let hasWeaponReward = false;
        /** 当前剩余属性槽位数 */
        let remainEntrySlotCount = heroStats.entryTypeLimit - heroStats.entryTypeCount;
        /** 当前剩余武器槽位数 */
        let remainWeaponSlotCount = heroStats.weaponEntryTypeLimit - heroStats.weaponEntryTypeCount;

        for (let i = 0; i < this._mixedEntryCandidateList.length; i++) {
            /** 当前混合候选 */
            const mixedEntryCandidate = this._mixedEntryCandidateList[i];
            if (mixedEntryCandidate.type === MixedEntryCandidateType.stats) {
                /** 当前属性候选 */
                const statsEntryCandidate = mixedEntryCandidate.statsEntryCandidate;
                if (statsEntryCandidate === null) {
                    throw new Error(`[EntrySelectWindow] 混合属性词条候选不存在: candidateIndex=${i}`);
                }
                /** 是否为新增属性词条 */
                const isNewEntry = statsEntryCandidate.currentLevel <= 0;
                if (isNewEntry && remainEntrySlotCount <= 0) {
                    continue;
                }
                heroStats.applyEntryLevelReward(statsEntryCandidate.entryLevelRuntime);
                if (isNewEntry) {
                    remainEntrySlotCount -= 1;
                }
                continue;
            }

            if (mixedEntryCandidate.type === MixedEntryCandidateType.weapon) {
                /** 当前武器候选 */
                const weaponEntryCandidate = mixedEntryCandidate.weaponEntryCandidate;
                if (weaponEntryCandidate === null) {
                    throw new Error(`[EntrySelectWindow] 混合武器词条候选不存在: candidateIndex=${i}`);
                }
                if (weaponEntryCandidate.weaponEntryRuntime.isAdvance) {
                    hasWeaponReward = true;
                    heroStats.applyWeaponAdvanceReward(
                        weaponEntryCandidate.sourceWeaponSkillId,
                        weaponEntryCandidate.weaponEntryLevelRuntime,
                    );
                    continue;
                }

                /** 是否为新增基础武器词条 */
                const isNewWeaponEntry = weaponEntryCandidate.currentLevel <= 0;
                if (isNewWeaponEntry && remainWeaponSlotCount <= 0) {
                    continue;
                }
                hasWeaponReward = true;
                heroStats.applyWeaponEntryReward(weaponEntryCandidate.weaponEntryLevelRuntime);
                if (isNewWeaponEntry) {
                    remainWeaponSlotCount -= 1;
                }
                continue;
            }

            if (mixedEntryCandidate.type === MixedEntryCandidateType.colorAffix) {
                const colorAffixRuntime = mixedEntryCandidate.colorAffixRuntime;
                if (colorAffixRuntime === null) {
                    throw new Error(`[EntrySelectWindow] 混合彩词条候选不存在: candidateIndex=${i}`);
                }
                this.tryApplyColorAffixReward(colorAffixRuntime);
                continue;
            }

            throw new Error(`[EntrySelectWindow] 未支持的混合词条类型: type=${mixedEntryCandidate.type}`);
        }

        if (hasWeaponReward) {
            this.getHeroController().refreshHeroSkillBySources();
        }
    }

    /** 尝试应用本局唯一的彩词条奖励 */
    private tryApplyColorAffixReward(colorAffixRuntime: ColorAffixRuntime) {
        if (app.combatData.colorAffixId !== 0) {
            return false;
        }
        app.combatData.colorAffixId = colorAffixRuntime.affixId;
        this.getHeroStats().applyColorAffix(colorAffixRuntime);
        return true;
    }

    /** 解析武器词条展示预制体路径 */
    private resolveWeaponEntryPrefabPath(weaponEntryCandidate: WeaponEntryCandidate) {
        if (weaponEntryCandidate.weaponEntryRuntime.isAdvance) {
            return 'prefab/common/entrySelectWeaponAdv';
        }
        return 'prefab/common/entrySelectWeapon';
    }

    /** 填充属性词条节点内容 */
    private async fillStatsEntryNode(entryNode: Node, statsEntryCandidate: StatsEntryCandidate): Promise<void> {
        /** 属性词条卡牌内容节点 */
        const contentNode = entryNode.getChildByName('content');
        /** 词条运行时数据 */
        const entryRuntime = statsEntryCandidate.entryRuntime;
        /** 词条等级运行时数据 */
        const entryLevelRuntime = statsEntryCandidate.entryLevelRuntime;
        /** 效果名称文本 */
        const effectNameText = EntrySelectDescBuilder.buildEffectNameText(entryLevelRuntime.effectList);
        /** 效果数值文本 */
        const effectValueText = EntrySelectDescBuilder.buildEffectValueText(statsEntryCandidate);
        /** 词条图标资源 */
        const iconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            entryLevelRuntime.icon + '/spriteFrame',
            SpriteFrame,
            entryLevelRuntime.bundle,
        );

        /** 词条等级文本 */
        const level = contentNode.getChildByName('level').getComponent(Label);
        if (statsEntryCandidate.currentLevel <= 0) {
            level.string = 'New';
        }
        else {
            level.string = `Lv.${statsEntryCandidate.nextLevel}`;
        }

        /** 词条图标 */
        const icon = contentNode.getChildByName('icon').getChildByName('img').getComponent(Sprite);
        icon.spriteFrame = iconSpriteFrame;

        /** 词条名称 */
        const name = contentNode.getChildByName('txt').getComponent(Label);
        name.string = entryRuntime.name;

        /** 变化属性名 */
        const statsName = contentNode.getChildByName('txt_1').getComponent(Label);
        statsName.string = effectNameText;

        /** 变化属性 */
        const stats = contentNode.getChildByName('txt_2').getComponent(RichText);
        stats.string = effectValueText;
    }

    /** 填充武器词条节点内容 */
    private async fillWeaponEntryNode(entryNode: Node, weaponEntryCandidate: WeaponEntryCandidate): Promise<void> {
        /** 武器词条卡牌内容节点 */
        const contentNode = entryNode.getChildByName('content');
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
        const level = contentNode.getChildByName('level').getComponent(Label);
        if (weaponEntryCandidate.currentLevel <= 0) {
            if (weaponEntryRuntime.isAdvance) {
                level.string = '进化';
            }
            else {
                level.string = 'New';
            }
        }
        else {
            level.string = `Lv.${weaponEntryCandidate.nextLevel}`;
        }

        /** 词条图标 */
        const icon = contentNode.getChildByName('icon').getChildByName('mask').getChildByName('img').getComponent(Sprite);
        icon.spriteFrame = iconSpriteFrame;

        /** 词条名称 */
        const name = contentNode.getChildByName('txt').getComponent(Label);
        name.string = weaponEntryRuntime.name;

        /** 武器描述文本 */
        const stats = contentNode.getChildByName('txt_2').getComponent(RichText);
        stats.string = EntrySelectDescBuilder.wrapWeaponDescRichText(
            EntrySelectDescBuilder.buildWeaponLevelText(weaponEntryCandidate)
        );
    }

    /** 播放关闭弹窗动画并销毁 */
    public hidePopUpWindowAnimation() {
        tween(this.node)
            .to(0.3, { scale: new Vec3(0, 0, 0) }, { easing: 'backInOut' })
            .call(() => {
                if (this._onClosed !== null) {
                    this._onClosed();
                }
                this.node.destroy();
            })
            .start();
    }
}
