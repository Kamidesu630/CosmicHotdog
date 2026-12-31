import { _decorator, Animation, Button, Color, Graphics, Label, Mask, Node, RichText, Sprite, tween, UITransform, Vec3 } from 'cc';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import app from '../../../../app';
import { HeroController } from '../../../entity/hero/heroController';
import { HeroStats } from '../../../entity/hero/heroStats';
import { ColorAffixRuntime } from '../../../../cfg/colorAffixRuntimeData';
import { EntrySelectCandidateService } from './entrySelectCandidateService';
import { RewardedVideoAdPlacement } from '../../../../framework/manager/sdkMgr';
import {
    EntrySelectCard,
} from './entrySelectCard';
import {
    EntrySelectWindowInitData,
    entryWindowModel,
    MixedEntryCandidate,
    MixedEntryCandidateType,
    StatsEntryCandidate,
    WeaponEntryCandidate,
} from './entrySelectTypes';
const { ccclass } = _decorator;

/** 已装饰的卡牌随池复用，不延长节点寿命。 */
const styledCards = new WeakSet<Node>();

/** 沿用首关的钢蓝切角板，保留原触控节点和动画层。 */
function plate(parent: Node, width: number, height: number, fill: string, edge: string, x = 0, y = 0) {
    /** 独立绘制层位于文字下方。 */
    const node = new Node('steel');
    node.layer = parent.layer;
    parent.addChild(node);
    node.setSiblingIndex(0);
    node.setPosition(x, y);
    node.addComponent(UITransform).setContentSize(width, height);
    /** 切角与边框。 */
    const g = node.addComponent(Graphics);
    const w = width / 2, h = height / 2, cut = Math.min(15, height / 5);
    g.lineWidth = 3;
    g.strokeColor = new Color(edge);
    g.fillColor = new Color(fill);
    g.moveTo(-w, h - cut);
    g.lineTo(-w + cut, h);
    g.lineTo(w, h);
    g.lineTo(w, -h + cut);
    g.lineTo(w - cut, -h);
    g.lineTo(-w, -h);
    g.close();
    g.fill();
    g.stroke();
    return g;
}

/** 同等级武器推荐顺序，进化武器沿用来源武器的顺序 */
const WEAPON_RECOMMENDATION_ORDER = [1001, 1009, 1010, 1003, 1007, 1002, 1006, 1011, 1005, 1008];
/** 属性推荐顺序，其余功能性属性并列排在末尾 */
const STATS_RECOMMENDATION_ORDER = [
    'attack', 'critRate', 'moveSpeed', 'cooldownReduce', 'skillRange', 'duration', 'damageReduction', 'healthRegen',
];

/** 当前展示卡牌运行时数据 */
interface DisplayedEntryCardRuntime {
    /** 所属对象池键 */
    poolKey: string;
    /** 卡牌节点 */
    node: Node;
    /** 卡牌脚本 */
    card: EntrySelectCard;
}

@ccclass('EntrySelectWindow')
export class EntrySelectWindow extends BaseWindow {
    /** 当前是否正在处理窗口异步流程 */
    private _isProcessing: boolean = false;

    /** 卡牌入场间隔秒数 */
    private _cardEnterIntervalSeconds: number = 0.15;

    /** 卡牌选择动画时长秒数 */
    private _cardClickAnimationDurationSeconds: number = 0.4;

    /** 全领按钮无操作提示等待秒数 */
    private _takeAllHintDelaySeconds: number = 3;
    /** 全领按钮提示动画组件 */
    private _takeAllHintAnimation: Animation = null;
    /** 全领按钮手势提示节点 */
    private _takeAllHintTouch: Node = null;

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


    /** 点击任意卡牌时是否发放当前展示的全部奖励 */
    private _grantAllOnCardSelect: boolean = false;

    /** 当前展示的卡牌节点列表 */
    private _displayedCardRuntimeList: DisplayedEntryCardRuntime[] = [];

    constructor() {
        super();
        this.views['card_1'] = null;
        this.views['card_2'] = null;
        this.views['card_3'] = null;
        this.views['title'] = null;

        this.views['btn_1'] = null;
        this.views['btn_2'] = null;
        this.views['freeTxt'] = null;
        this.views['adTxt'] = null;
        this.views['takeAllTxt'] = null;
        this.views['takeAllFree'] = null;
    }

    public initUI(data?: any) {
        super.initUI(data);
        this.addListener(data);
    }

    private addListener(data: EntrySelectWindowInitData | number) {
        if (typeof data === 'number') {
            this.model = Number(data) as entryWindowModel;
            this._titleText = '等级升级奖励';
            this._onClosed = null;
            this._grantAllOnCardSelect = false;
        }
        else {
            /** 窗口初始化参数 */
            const initData = data as EntrySelectWindowInitData;
            this.model = Number(initData.mode) as entryWindowModel;
            this._grantAllOnCardSelect = initData.grantAllOnCardSelect === true;
            if (typeof initData.titleText === 'string') {
                this._titleText = initData.titleText;
            }
            else {
                this._titleText = '等级升级奖励';
            }
            if (typeof initData.onClosed === 'function') {
                this._onClosed = initData.onClosed;
            }
            else {
                this._onClosed = null;
            }
        }
        this.resetWindowState();
        this.styleWindow();
        this.refreshTitle();
        this.bindActionButtons();
        this.reloadCurrentCandidates();
    }

    /** 标题、按钮保留原广告标志、手势及动态文案。 */
    private styleWindow() {
        /** 替换标题两侧紫焰。 */
        const title = this.views.title.getComponent(Label);
        title.node.parent.getComponent(Sprite).enabled = false;
        title.node.setPosition(0, 0);
        title.color = new Color('#FFDC72');
        title.fontSize = 39;
        /** 两侧警示短线。 */
        const head = plate(title.node.parent, 466, 90, '#13243B', '#91ABC5');
        head.fillColor = new Color('#FFCE49');
        for (const side of [-1, 1]) {
            for (let i = 0; i < 3; i++) head.rect(side * (173 + 14 * i) - 4, -9, 8, 18);
        }
        head.fill();
        /** 复用原刷新和全领控件。 */
        const refresh = this.views.btn_1.getChildByName('img');
        const all = this.views.btn_2.getChildByName('img');
        refresh.getComponent(Sprite).enabled = all.getComponent(Sprite).enabled = false;
        plate(refresh, 210, 70, '#233C59', '#A6BDD3');
        plate(all, 210, 70, '#FFCA42', '#FFE9A8');
        for (const key of ['takeAllTxt', 'takeAllFree']) {
            /** 金底使用深色文字。 */
            const label = this.views[key].getComponent(Label);
            label.enableOutline = false;
            label.color = new Color('#162236');
        }
        this.views.takeAllTxt.getChildByName('icon').getComponent(Sprite).color = new Color('#162236');
    }

    /** 每张卡只装饰一次，保留原始词条图、星级、彩色图标框和入场光效。 */
    private styleCard(node: Node, poolKey: string) {
        if (styledCards.has(node)) return;
        styledCards.add(node);
        /** 三种模板仍按池子区分属性、普通武器、进化或彩词条。 */
        const entry = node.getChildByName('content').getChildByName('entry');
        const edge = poolKey === 'entryStats' ? '#76C0EC' : poolKey === 'entryWeapon' ? '#F8C656' : '#CE9BFF';
        entry.getComponent(Sprite).enabled = false;
        /** 词条正文与底部等级条分区。 */
        const card = plate(entry, 212, 454, '#13243A', edge);
        card.fillColor = new Color('#0B1728');
        card.rect(-97, -155, 194, 174);
        card.fill();
        card.fillColor = new Color('#263E59');
        card.rect(-97, 19, 194, 48);
        card.fill();
        card.fillColor = new Color(edge);
        card.rect(-97, 17, 194, 3);
        card.rect(-54, -222, 108, 5);
        card.fill();
        /** 保留数值高亮，扩展换行宽度并与底部星位留出间距。 */
        const description = entry.getChildByName('txt_2').getComponent(RichText);
        description.maxWidth = 150;
        description.fontSize = 22;
        description.lineHeight = 29;
        description.node.setPosition(0, 6);
        /** 单行词条名称。 */
        const name = entry.getChildByName('txt').getComponent(Label);
        name.fontSize = 26;
        name.overflow = Label.Overflow.SHRINK;
        name.enableWrapText = false;
        name.node.getComponent(UITransform).setContentSize(184, 46);
        /** 新词条、进化和彩标记。 */
        const level = entry.getChildByName('level').getComponent(Label);
        level.node.setPosition(90, 189);
        level.fontSize = 23;
        level.color = new Color('#FFDD69');
        entry.getChildByName('icon').setPosition(0, 119);
        /** 推荐沿用原显隐与扫光轨道。 */
        const tag = entry.getChildByName('tag');
        tag.getChildByName('img').active = false;
        tag.getChildByName('tagLight_1').active = false;
        const badge = plate(tag, 92, 40, '#FFCA42', '#FFE6A0', -47, 189);
        /** 动态推荐文字。 */
        const caption = new Node('recommend');
        caption.layer = node.layer;
        badge.node.addChild(caption);
        const label = caption.addComponent(Label);
        label.fontSize = 24;
        label.lineHeight = 30;
        label.isBold = true;
        label.color = new Color('#122338');
        label.string = '推荐';
        /** 原火焰遮罩改为铭牌矩形。 */
        const mask = tag.getChildByName('mask');
        mask.getComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
        mask.setPosition(-47, 189);
        mask.setScale(0.35, 0.27);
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
            case entryWindowModel.advanceWeapon:
                await this.initializeUnconditionalAdvanceWeaponWindow();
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
        this._isProcessing = false;
        this.clearAllCandidateData();
    }

    /** 绑定功能按钮 */
    private bindActionButtons() {
        this._takeAllHintAnimation = this.views['btn_2'].getComponent(Animation);
        this._takeAllHintTouch = this.views['btn_2'].getChildByName('touch');
        this.node.on(Node.EventType.TOUCH_START, this.resetTakeAllIdleHint, this, true);
        this.node.on(Node.EventType.TOUCH_MOVE, this.resetTakeAllIdleHint, this, true);
        this.node.on(Node.EventType.TOUCH_END, this.resetTakeAllIdleHint, this, true);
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
        /** 免费刷新文本节点 */
        const refreshFreeTextNode = this.views['freeTxt'];
        /** 广告刷新文本节点 */
        const refreshAdTextNode = this.views['adTxt'];
        /** 广告全领文本节点 */
        const takeAllTextNode = this.views['takeAllTxt'];
        /** 免费全领文本节点 */
        const takeAllFreeTextNode = this.views['takeAllFree'];
        /** 刷新剩余次数提示节点 */
        const refreshTipsNode = refreshButtonNode.getChildByName('img').getChildByName('tips');
        /** 全都要剩余次数提示节点 */
        const takeAllTipsNode = takeAllButtonNode.getChildByName('img').getChildByName('tips');
        /** 当前是否还有免费刷新次数 */
        const hasFreeReroll = app.combatData.affixRerollRemainCount > 0;
        // 暂时取消广告刷新次数限制，保留原判断便于恢复。
        // const hasAdReroll = app.combatData.affixAdRerollRemainCount > 0;
        /** GM 无广告模式是否开启 */
        const isGmNoAdMode = app.sdkMgr.isGmNoAdMode;
        // 暂时取消广告次数对按钮显示的限制，并隐藏剩余次数提示。
        // refreshButtonNode.active = hasFreeReroll || hasAdReroll;
        // takeAllButtonNode.active = app.combatData.takeAllAdRemainCount > 0;
        // takeAllTipsNode.active = app.combatData.takeAllAdRemainCount > 0;
        refreshButtonNode.active = true;
        takeAllButtonNode.active = true;
        takeAllTipsNode.active = false;
        if (hasFreeReroll) {
            refreshFreeTextNode.active = true;
            refreshAdTextNode.active = false;
            refreshTipsNode.active = false;
        }
        else {
            // 暂时取消广告刷新次数对文本和提示的限制。
            // refreshFreeTextNode.active = isGmNoAdMode && hasAdReroll;
            // refreshAdTextNode.active = !isGmNoAdMode && hasAdReroll;
            // refreshTipsNode.active = hasAdReroll;
            refreshFreeTextNode.active = isGmNoAdMode;
            refreshAdTextNode.active = !isGmNoAdMode;
            refreshTipsNode.active = false;
        }
        takeAllTextNode.active = !isGmNoAdMode;
        takeAllFreeTextNode.active = isGmNoAdMode;
        // 暂时隐藏广告剩余次数，保留原文本更新逻辑便于恢复。
        // refreshTipsNode.getComponent(RichText).string = this.buildRemainCountRichText(app.combatData.affixAdRerollRemainCount);
        // takeAllTipsNode.getComponent(RichText).string = this.buildRemainCountRichText(app.combatData.takeAllAdRemainCount);
        refreshButton.interactable = !this._isProcessing;
        takeAllButton.interactable = !this._isProcessing && this.hasDisplayedCandidate();
        this.resetTakeAllIdleHint();
    }

    /** 取消提示定时并还原动画缩放，防止刷新或关闭后残留 */
    private stopTakeAllIdleHint() {
        this.unschedule(this.showTakeAllIdleHint);
        this._takeAllHintAnimation.stop();
        this.views['btn_2'].setScale(1, 1, 1);
        this._takeAllHintTouch.active = false;
    }

    /** 操作后重新等待三秒，仅在卡牌可选时启动一次定时 */
    private resetTakeAllIdleHint() {
        this.stopTakeAllIdleHint();
        if (!this._isProcessing && this.hasDisplayedCandidate()) {
            this.scheduleOnce(this.showTakeAllIdleHint, this._takeAllHintDelaySeconds);
        }
    }

    /** 无操作达到三秒后显示手势并播放按钮默认动画 */
    private showTakeAllIdleHint() {
        this._takeAllHintTouch.active = true;
        this._takeAllHintAnimation.play();
    }

    /** 构建广告剩余次数富文本 */
    private buildRemainCountRichText(remainCount: number) {
        return `<b><outline color=#000000 width=2><color=#FFFFFF>（剩余次数:</color><color=#FF3131>${remainCount}</color><color=#FFFFFF>）</color></outline></b>`;
    }

    /** 判断当前是否存在展示中的候选 */
    private hasDisplayedCandidate() {
        if (this.model === entryWindowModel.stats) {
            return this._statsEntryCandidateList.length > 0;
        }
        if (this.model === entryWindowModel.weapon) {
            return this._weaponEntryCandidateList.length > 0;
        }
        if (this.model === entryWindowModel.advanceWeapon) {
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
            this.refreshRecommendation();
            await this.playDisplayedCardEnterSequence();
        }
        finally {
            this._isProcessing = false;
            this.refreshActionButtonState();
        }
    }

    /** 只在候选加载完成后比较一次，同优先级保留靠前的卡牌 */
    private refreshRecommendation() {
        /** 本轮唯一推荐卡牌下标，彩词条没有推荐规则 */
        let recommendedIndex = -1;
        /** 当前最高推荐值，普通功能性属性为零 */
        let bestValue = -1;
        for (let i = 0; i < this._displayedCardRuntimeList.length; i++) {
            /** 当前卡牌推荐值 */
            const value = this.getCandidateRecommendationValue(i);
            if (value > bestValue) {
                bestValue = value;
                recommendedIndex = i;
            }
        }
        for (let i = 0; i < this._displayedCardRuntimeList.length; i++) {
            this._displayedCardRuntimeList[i].card.setRecommended(i === recommendedIndex);
        }
    }

    /** 取得当前模式指定卡牌的推荐值 */
    private getCandidateRecommendationValue(candidateIndex: number) {
        switch (this.model) {
            case entryWindowModel.stats:
                return this.getStatsRecommendationValue(this._statsEntryCandidateList[candidateIndex]);
            case entryWindowModel.weapon:
            case entryWindowModel.advanceWeapon:
                return this.getWeaponRecommendationValue(this._weaponEntryCandidateList[candidateIndex]);
            case entryWindowModel.mixing:
            case entryWindowModel.colorAffix: {
                /** 当前混合候选 */
                const candidate = this._mixedEntryCandidateList[candidateIndex];
                switch (candidate.type) {
                    case MixedEntryCandidateType.stats:
                        return this.getStatsRecommendationValue(candidate.statsEntryCandidate);
                    case MixedEntryCandidateType.weapon:
                        return this.getWeaponRecommendationValue(candidate.weaponEntryCandidate);
                    case MixedEntryCandidateType.colorAffix:
                        return -1;
                }
                throw new Error(`[EntrySelectWindow] 未支持的推荐词条类型: type=${candidate.type}`);
            }
        }
        throw new Error(`[EntrySelectWindow] 未支持的推荐窗口模式: mode=${this.model}`);
    }

    /** 属性忽略等级，其他功能性属性统一为零 */
    private getStatsRecommendationValue(candidate: StatsEntryCandidate) {
        /** 当前属性在固定推荐顺序中的位置 */
        const orderIndex = STATS_RECOMMENDATION_ORDER.indexOf(candidate.entryRuntime.key);
        return orderIndex === -1 ? 0 : STATS_RECOMMENDATION_ORDER.length - orderIndex;
    }

    /** 武器按展示等级优先、同级按种类排序，最低一级也高于所有属性 */
    private getWeaponRecommendationValue(candidate: WeaponEntryCandidate) {
        /** 进化武器使用来源武器编号匹配推荐顺序 */
        const weaponId = candidate.weaponEntryRuntime.isAdvance
            ? candidate.weaponEntryRuntime.sourceWeaponEntryId
            : candidate.weaponEntryRuntime.entryId;
        /** 当前武器在固定推荐顺序中的位置 */
        const orderIndex = WEAPON_RECOMMENDATION_ORDER.indexOf(weaponId);
        if (orderIndex === -1) {
            throw new Error(`[EntrySelectWindow] 武器未配置推荐顺序: entryId=${weaponId}`);
        }
        return (candidate.nextLevel + 1) * WEAPON_RECOMMENDATION_ORDER.length - orderIndex;
    }

    /** 初始化属性词条三选一 */
    private async initializeStatsEntryWindow(): Promise<void> {
        /** 当前英雄属性脚本 */
        const heroStats = this.getHeroStats();
        this._statsEntryCandidateList = EntrySelectCandidateService.buildStatsEntryCandidateList(heroStats, 3);
        /** 属性词条卡牌初始化任务列表 */
        const cardInitializeTaskList: Promise<void>[] = [];
        for (let i = 0; i < this._statsEntryCandidateList.length; i++) {
            /** 当前候选词条 */
            const statsEntryCandidate = this._statsEntryCandidateList[i];
            cardInitializeTaskList.push(this.loadStatsEntryWindow(statsEntryCandidate, i));
        }
        await Promise.all(cardInitializeTaskList);
    }

    /** 初始化武器词条三选一 */
    private async initializeWeaponEntryWindow(): Promise<void> {
        /** 当前英雄属性脚本 */
        const heroStats = this.getHeroStats();
        this._weaponEntryCandidateList = EntrySelectCandidateService.buildWeaponEntryCandidateList(heroStats, 3);
        /** 武器词条卡牌初始化任务列表 */
        const cardInitializeTaskList: Promise<void>[] = [];
        for (let i = 0; i < this._weaponEntryCandidateList.length; i++) {
            /** 当前候选词条 */
            const weaponEntryCandidate = this._weaponEntryCandidateList[i];
            cardInitializeTaskList.push(this.loadWeaponEntryWindow(weaponEntryCandidate, i));
        }
        await Promise.all(cardInitializeTaskList);
    }

    /** 初始化无条件进化武器三选一 */
    private async initializeUnconditionalAdvanceWeaponWindow(): Promise<void> {
        /** 当前英雄属性脚本 */
        const heroStats = this.getHeroStats();
        this._weaponEntryCandidateList = EntrySelectCandidateService.buildUnconditionalAdvanceWeaponCandidateList(heroStats, 3);
        /** 进化武器卡牌初始化任务列表 */
        const cardInitializeTaskList: Promise<void>[] = [];
        for (let i = 0; i < this._weaponEntryCandidateList.length; i++) {
            /** 当前进化武器候选 */
            const weaponEntryCandidate = this._weaponEntryCandidateList[i];
            cardInitializeTaskList.push(this.loadWeaponEntryWindow(weaponEntryCandidate, i));
        }
        await Promise.all(cardInitializeTaskList);
    }

    /** 初始化混合词条三选一 */
    private async initializeMixedEntryWindow(): Promise<void> {
        /** 当前英雄属性脚本 */
        const heroStats = this.getHeroStats();
        this._mixedEntryCandidateList = EntrySelectCandidateService.buildMixedEntryCandidateList(heroStats, 3);
        /** 混合词条卡牌初始化任务列表 */
        const cardInitializeTaskList: Promise<void>[] = [];
        for (let i = 0; i < this._mixedEntryCandidateList.length; i++) {
            /** 当前混合候选词条 */
            const mixedEntryCandidate = this._mixedEntryCandidateList[i];
            cardInitializeTaskList.push(this.loadMixedEntryWindow(mixedEntryCandidate, i));
        }
        await Promise.all(cardInitializeTaskList);
    }

    /** 初始化彩词条专用三选一 */
    private async initializeColorAffixWindow(): Promise<void> {
        this._mixedEntryCandidateList = EntrySelectCandidateService.buildColorAffixCandidateList(3);
        /** 彩词条卡牌初始化任务列表 */
        const cardInitializeTaskList: Promise<void>[] = [];
        for (let i = 0; i < this._mixedEntryCandidateList.length; i++) {
            cardInitializeTaskList.push(this.loadMixedEntryWindow(this._mixedEntryCandidateList[i], i));
        }
        await Promise.all(cardInitializeTaskList);
    }

    /** 按从左到右顺序依次播放卡牌入场动画 */
    private async playDisplayedCardEnterSequence(): Promise<void> {
        for (let i = 0; i < this._displayedCardRuntimeList.length; i++) {
            /** 当前展示卡牌 */
            const displayedCardRuntime = this._displayedCardRuntimeList[i];
            displayedCardRuntime.card.playEnterAnimation();
            this.alignPercentage(displayedCardRuntime.node);
            if (i < this._displayedCardRuntimeList.length - 1) {
                await this.waitCardEnterInterval();
            }
        }
        for (let i = 0; i < this._displayedCardRuntimeList.length; i++) {
            this._displayedCardRuntimeList[i].card.enableSelect();
        }
        // 暂时取消全都要广告次数对曝光统计的限制，保留原判断便于恢复。
        // if (app.combatData.takeAllAdRemainCount > 0) {
        app.sdkMgr.trackRewardedVideoAdPlacementShow(RewardedVideoAdPlacement.MULTIPLIER_RECEIVE);
        // }
    }

    /** 激活后才有实际富文本行。仅数字和百分号被分行时微调宽度，不改词条内容。 */
    private alignPercentage(node: Node) {
        /** 先还原池化卡牌的标准宽度。 */
        const text = node.getChildByPath('content/entry/txt_2').getComponent(RichText);
        text.maxWidth = 150;
        if (!text.string.includes('%')) return;
        /** 数字高亮使百分号独立成段，按实际布局找出跨行的相邻段。 */
        for (const width of [166, 182, 144]) {
            const parts = text.node.getComponentsInChildren(Label);
            const split = parts.some((part, i) => i > 0 && part.string.startsWith('%')
                && part.node.position.y !== parts[i - 1].node.position.y);
            if (!split) break;
            text.maxWidth = width;
        }
    }

    /** 等待下一张卡牌入场 */
    private waitCardEnterInterval(): Promise<void> {
        return new Promise<void>((resolve) => {
            this.scheduleOnce(() => {
                resolve();
            }, this._cardEnterIntervalSeconds);
        });
    }

    /** 选择使用属性词条候选 */
    public selectStatsEntryCandidate(candidateIndex: number) {
        if (this._isProcessing) {
            return false;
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

        if (this._grantAllOnCardSelect) {
            this.applyAllDisplayedCandidateReward();
            this.playAllDisplayedCardSelectAnimation();
        }
        else {
            this.getHeroStats().applyEntryLevelReward(statsEntryCandidate.entryLevelRuntime);
        }
        this.hidePopUpWindowAfterCardClickAnimation();
        return true;
    }

    /** 选择使用武器词条候选 */
    public selectWeaponEntryCandidate(candidateIndex: number) {
        if (this._isProcessing) {
            return false;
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

        if (this._grantAllOnCardSelect) {
            this.applyAllDisplayedCandidateReward();
            this.playAllDisplayedCardSelectAnimation();
            this.hidePopUpWindowAfterCardClickAnimation();
            return true;
        }

        if (this.model === entryWindowModel.advanceWeapon) {
            this.getHeroStats().applyUnconditionalWeaponAdvanceReward(
                weaponEntryCandidate.sourceWeaponSkillId,
                weaponEntryCandidate.weaponEntryLevelRuntime,
            );
            this.getHeroController().refreshHeroSkillBySources();
            this.hidePopUpWindowAfterCardClickAnimation();
            return true;
        }

        if (weaponEntryCandidate.weaponEntryRuntime.isAdvance) {
            this.getHeroStats().applyWeaponAdvanceReward(
                weaponEntryCandidate.sourceWeaponSkillId,
                weaponEntryCandidate.weaponEntryLevelRuntime,
            );
            this.getHeroController().refreshHeroSkillBySources();
            this.hidePopUpWindowAfterCardClickAnimation();
            return true;
        }

        this.getHeroStats().applyWeaponEntryReward(weaponEntryCandidate.weaponEntryLevelRuntime);
        this.getHeroController().refreshHeroSkillBySources();
        this.hidePopUpWindowAfterCardClickAnimation();
        return true;
    }

    /** 选择使用混合词条候选 */
    public async selectMixedEntryCandidate(candidateIndex: number) {
        if (this._isProcessing) {
            return false;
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
            this.hidePopUpWindowAfterCardClickAnimation();
            return true;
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
                this.hidePopUpWindowAfterCardClickAnimation();
                return true;
            }
            this.getHeroStats().applyWeaponEntryReward(weaponEntryCandidate.weaponEntryLevelRuntime);
            this.getHeroController().refreshHeroSkillBySources();
            this.hidePopUpWindowAfterCardClickAnimation();
            return true;
        }

        if (mixedEntryCandidate.type === MixedEntryCandidateType.colorAffix) {
            const colorAffixRuntime = mixedEntryCandidate.colorAffixRuntime;
            if (colorAffixRuntime === null) {
                throw new Error(`[EntrySelectWindow] 彩词条候选不存在: candidateIndex=${safeCandidateIndex}`);
            }
            // 暂时取消彩词条单选广告，直接发放选中的彩词条。
            this.tryApplyColorAffixReward(colorAffixRuntime);
            this.hidePopUpWindowAfterCardClickAnimation();
            return true;
        }

        throw new Error(`[EntrySelectWindow] 未支持的混合词条类型: type=${mixedEntryCandidate.type}`);
    }

    /** 点击刷新按钮 */
    private async onClickRefreshButton() {
        if (this._isProcessing) {
            return;
        }
        
        if (!app.combatData.tryConsumeAffixReroll()) {
            this._isProcessing = true;
            this.refreshActionButtonState();
            /** 刷新候选是否已完成 */
            let hasCompletedRefresh = false;
            try {
                /** 是否完整观看激励视频 */
                const isRewarded = await app.sdkMgr.playRewardedVideo(RewardedVideoAdPlacement.REFRESH);
                if (!isRewarded) {
                    return;
                }
                this._isProcessing = false;
                await this.reloadCurrentCandidates();
                // 暂时取消广告刷新次数消耗，保留原逻辑便于恢复。
                // app.combatData.consumeAffixAdReroll();
                this.refreshActionButtonState();
                hasCompletedRefresh = true;
            }
            finally {
                this._isProcessing = false;
                if (!hasCompletedRefresh) {
                    this.refreshActionButtonState();
                }
            }
            return;
        }

        if (app.combatData.affixRerollRemainCount === 0) {
            app.sdkMgr.trackRewardedVideoAdPlacementShow(RewardedVideoAdPlacement.REFRESH);
        }
        await this.reloadCurrentCandidates();
    }

    /** 点击全领按钮 */
    private async onClickTakeAllButton() {
        if (this._isProcessing) {
            return;
        }
        if (!this.hasDisplayedCandidate()) {
            return;
        }

        this._isProcessing = true;
        this.refreshActionButtonState();
        /** 全领流程是否已完成 */
        let hasCompletedTakeAll = false;
        try {
            /** 是否完整观看激励视频 */
            const isRewarded = await app.sdkMgr.playRewardedVideo(RewardedVideoAdPlacement.MULTIPLIER_RECEIVE);
            if (!isRewarded) {
                return;
            }
            this.refreshActionButtonState();
            this.applyAllDisplayedCandidateReward();
            // 暂时取消全都要广告次数消耗，保留原逻辑便于恢复。
            // app.combatData.consumeTakeAllAd();
            this.refreshActionButtonState();
            for (let i = 0; i < this._displayedCardRuntimeList.length; i++) {
                this._displayedCardRuntimeList[i].card.playSelectAnimation();
            }
            this.hidePopUpWindowAfterCardClickAnimation();
            hasCompletedTakeAll = true;
        }
        finally {
            if (!hasCompletedTakeAll) {
                this._isProcessing = false;
                this.refreshActionButtonState();
            }
        }
    }

    /** 动态加载属性词条 */
    public async loadStatsEntryWindow(statsEntryCandidate: StatsEntryCandidate, candidateIndex: number): Promise<void> {
        /** 属性词条卡牌 */
        const card = await this.takeCardFromPool('entryStats', candidateIndex);
        await card.initializeStatsEntry(statsEntryCandidate, () => {
            return this.selectStatsEntryCandidate(candidateIndex);
        });
    }

    /** 动态加载武器词条 */
    public async loadWeaponEntryWindow(weaponEntryCandidate: WeaponEntryCandidate, candidateIndex: number): Promise<void> {
        /** 武器词条卡牌对象池键 */
        const poolKey = this.resolveWeaponCardPoolKey(weaponEntryCandidate);
        /** 武器词条卡牌 */
        const card = await this.takeCardFromPool(poolKey, candidateIndex);
        await card.initializeWeaponEntry(weaponEntryCandidate, () => {
            return this.selectWeaponEntryCandidate(candidateIndex);
        });
    }

    /** 动态加载混合词条 */
    public async loadMixedEntryWindow(mixedEntryCandidate: MixedEntryCandidate, candidateIndex: number): Promise<void> {
        if (mixedEntryCandidate.type === MixedEntryCandidateType.stats) {
            /** 属性候选 */
            const statsEntryCandidate = mixedEntryCandidate.statsEntryCandidate;
            if (statsEntryCandidate === null) {
                throw new Error(`[EntrySelectWindow] 混合属性词条候选不存在: candidateIndex=${candidateIndex}`);
            }

            /** 属性词条卡牌 */
            const card = await this.takeCardFromPool('entryStats', candidateIndex);
            await card.initializeStatsEntry(statsEntryCandidate, () => {
                return this.selectMixedEntryCandidate(candidateIndex);
            });
            return;
        }

        if (mixedEntryCandidate.type === MixedEntryCandidateType.weapon) {
            /** 武器候选 */
            const weaponEntryCandidate = mixedEntryCandidate.weaponEntryCandidate;
            if (weaponEntryCandidate === null) {
                throw new Error(`[EntrySelectWindow] 混合武器词条候选不存在: candidateIndex=${candidateIndex}`);
            }

            /** 武器词条卡牌对象池键 */
            const poolKey = this.resolveWeaponCardPoolKey(weaponEntryCandidate);
            /** 武器词条卡牌 */
            const card = await this.takeCardFromPool(poolKey, candidateIndex);
            await card.initializeWeaponEntry(weaponEntryCandidate, () => {
                return this.selectMixedEntryCandidate(candidateIndex);
            });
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
        /** 彩词条卡牌 */
        const card = await this.takeCardFromPool('entryWeaponAdv', candidateIndex);
        await card.initializeColorAffix(colorAffixRuntime, () => {
            return this.selectMixedEntryCandidate(candidateIndex);
        });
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

    /** 回收当前展示卡牌 */
    private clearDisplayedCandidateNode() {
        for (let i = 0; i < this._displayedCardRuntimeList.length; i++) {
            /** 当前展示卡牌 */
            const displayedCardRuntime = this._displayedCardRuntimeList[i];
            displayedCardRuntime.card.resetForRecycle();
            app.objectPoolManager.recycle(displayedCardRuntime.poolKey, displayedCardRuntime.node);
        }
        this._displayedCardRuntimeList.length = 0;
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
        if (this.model === entryWindowModel.advanceWeapon) {
            this.applyAllUnconditionalAdvanceWeaponReward();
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

    /** 播放当前全部候选卡牌的选中动画 */
    private playAllDisplayedCardSelectAnimation() {
        for (let i = 0; i < this._displayedCardRuntimeList.length; i++) {
            this._displayedCardRuntimeList[i].card.playSelectAnimation();
        }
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
            const isNewEntry = !statsEntryCandidate.entryRuntime.isInstant && statsEntryCandidate.currentLevel <= 0;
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

    /** 应用当前全部无条件进化武器奖励 */
    private applyAllUnconditionalAdvanceWeaponReward() {
        /** 当前英雄属性脚本 */
        const heroStats = this.getHeroStats();
        for (let i = 0; i < this._weaponEntryCandidateList.length; i++) {
            /** 当前进化武器候选 */
            const weaponEntryCandidate = this._weaponEntryCandidateList[i];
            heroStats.applyUnconditionalWeaponAdvanceReward(
                weaponEntryCandidate.sourceWeaponSkillId,
                weaponEntryCandidate.weaponEntryLevelRuntime,
            );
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
                const isNewEntry = !statsEntryCandidate.entryRuntime.isInstant && statsEntryCandidate.currentLevel <= 0;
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

    /** 解析武器词条卡牌对象池键 */
    private resolveWeaponCardPoolKey(weaponEntryCandidate: WeaponEntryCandidate) {
        if (weaponEntryCandidate.weaponEntryRuntime.isAdvance) {
            return 'entryWeaponAdv';
        }
        return 'entryWeapon';
    }

    /** 从对象池取出词条卡牌 */
    private async takeCardFromPool(poolKey: string, candidateIndex: number) {
        /** 当前卡牌父节点 */
        const cardParentNode = this.views[`card_${candidateIndex + 1}`];
        /** 当前词条卡牌节点 */
        const entryNode = await app.objectPoolManager.spawnAndInit(poolKey, undefined, cardParentNode);
        /** 当前词条卡牌脚本 */
        const card = app.objectPoolManager.getCachedScript<EntrySelectCard>(entryNode);
        entryNode.active = false;
        this.styleCard(entryNode, poolKey);
        this._displayedCardRuntimeList[candidateIndex] = {
            poolKey: poolKey,
            node: entryNode,
            card: card,
        };
        return card;
    }

    /** 播放关闭弹窗动画并销毁 */
    public hidePopUpWindowAnimation() {
        this.stopTakeAllIdleHint();
        tween(this.node)
            .to(0.3, { scale: new Vec3(0, 0, 0) }, { easing: 'backInOut' })
            .call(() => {
                this.clearDisplayedCandidateNode();
                if (this._onClosed !== null) {
                    this._onClosed();
                }
                this.node.destroy();
            })
            .start();
    }

    /** 等待卡牌选择动画结束后关闭窗口 */
    private hidePopUpWindowAfterCardClickAnimation() {
        this.scheduleOnce(() => {
            this.hidePopUpWindowAnimation();
        }, this._cardClickAnimationDurationSeconds);
    }
}
