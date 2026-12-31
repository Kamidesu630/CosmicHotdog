import { _decorator, Color, isValid, Label, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { LobbyEquipmentSkin } from './equipPopWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { RewardedVideoAdPlacement } from '../../framework/manager/sdkMgr';
import { BaseWindow } from '../../framework/base/baseWindow';
const { ccclass } = _decorator;

/** 广告奖励类型 */
export enum RewardAdType {
    /** 金币奖励 */
    GOLD = 'gold',
    /** 体力奖励 */
    PHYSICAL = 'physical',
}

/** 广告奖励弹窗初始化数据 */
export interface RewardAdPopUpWindowData {
    /** 奖励类型 */
    rewardType: RewardAdType;
    /** 局外顶栏传入已加载的金币切图，其他调用保留原图。 */
    goldFrame?: SpriteFrame;
}

@ccclass('RewardAdPopUpWindow')
export class RewardAdPopUpWindow extends BaseWindow {
    /** 面板与按钮已完成首次排版 */
    private decorated = false;

    /** 广告奖励倍数 */
    private readonly _adRewardMultiple: number = 3;

    /** 金币每日分享奖励业务键 */
    private readonly _goldDailyShareRewardKey: string = 'goldAdShareReward';

    /** 体力每日分享奖励业务键 */
    private readonly _physicalDailyShareRewardKey: string = 'physicalAdShareReward';

    /** 金币每日广告奖励业务键 */
    private readonly _goldDailyAdRewardKey: string = 'goldAdReward';

    /** 体力每日广告奖励业务键 */
    private readonly _physicalDailyAdRewardKey: string = 'physicalAdReward';

    /** 当前奖励类型 */
    private _rewardType: RewardAdType = RewardAdType.GOLD;

    /** 分享剩余次数文本组件 */
    private _shareCountText: Label = null;

    /** 广告剩余次数文本组件 */
    private _adCountText: Label = null;

    /** 分享奖励重置倒计时文本组件 */
    private _shareResetTimeText: Label = null;

    /** 广告奖励重置倒计时文本组件 */
    private _adResetTimeText: Label = null;

    /** 每日奖励倒计时秒级调度回调 */
    private readonly _dailyRewardTickCallback = this.refreshDailyResetCountdown.bind(this);

    /** 奖励操作是否正在处理 */
    private _isRewardProcessing: boolean = false;

    /** 当前弹窗是否已关闭 */
    private _isWindowClosed: boolean = false;

    constructor(){
        super();
        this.views['btn_1'] = null;
        this.views['btn_2'] = null;
        this.views['close'] = null;
        this.views['touch'] = null;
        this.views['tips_1'] = null;
        this.views['tips_2'] = null;
        this.views['time_1'] = null;
        this.views['time_2'] = null;
        this.views['btn'] = null;
        this.views['num'] = null;
    }

    public initUI(data: RewardAdPopUpWindowData) {
        super.initUI(data);
        this.addListener(data);
    }
    
    /** 同一奖励窗口关闭再开时，原平台请求可能尚未结束。 */
    private static readonly pending = new Set<RewardAdType>();
    /** 当前展示是否为等待状态 */
    private waiting = false;
    /** 上次展示对应的本地次日零点 */
    private resetAt = 0;
    /** 仅本弹窗使用的大厅切图 */
    private readonly skin = new LobbyEquipmentSkin();

    /** 加载完成后一次性展示，避免短暂出现旧底板和空白按钮。 */
    public async showPopUpAnimation() {
        this.node.setScale(0, 0, 0);
        /** 本次奖励素材 */
        const icon = this._rewardType === RewardAdType.GOLD ? 'coin' : 'energy';
        try {
            await this.skin.load(['panel', 'title', 'btn_dark', 'btn_gold', 'btn_gray', icon]);
        } catch (error) {
            console.error('[RewardAdPopUpWindow] 奖励面板加载失败', error);
            if (isValid(this.node, true) && !this.isClosing) this.closeImmediately();
            return;
        }
        if (!isValid(this.node, true) || this.isClosing) return;
        this.decorate(icon);
        super.showPopUpAnimation();
    }

    /** 固定列宽内等比缩字，金额与倒计时保持动态。 */
    private styleText(node: Node, size: number, width: number, color: Color) {
        /** 复用预制体文字 */
        const label = node.getComponent(Label);
        label.fontSize = size;
        label.lineHeight = size + 6;
        label.overflow = Label.Overflow.SHRINK;
        label.enableWrapText = false;
        label.enableOutline = false;
        label.isBold = true;
        label.color = color;
        node.getComponent(UITransform).setContentSize(width, size + 12);
        return label;
    }

    /** 两个预制体共用同一套视觉布局，保留原遮罩和按钮。 */
    private decorate(icon: string) {
        /** 面板及独立标题牌 */
        const panel = this.node.getChildByName('bg');
        panel.setPosition(0, 0);
        this.skin.image(panel, 'panel', 660, 640);
        /** 亮黄强调当前奖励 */
        const yellow = new Color(255, 217, 96);
        /** 标题牌单独放在文字下层 */
        const title = new Node('titlePlate');
        title.layer = this.node.layer;
        this.node.addChild(title);
        title.addComponent(Sprite);
        title.setSiblingIndex(panel.getSiblingIndex() + 1);
        title.setPosition(0, 301);
        this.skin.image(title, 'title', 420, 100);
        /** 原标题按奖励类型显示 */
        const heading = this.node.getChildByName('txt_1');
        heading.setPosition(0, 301);
        this.styleText(heading, 34, 290, yellow);
        this.views.close.setPosition(273, 270);
        this.skin.image(this.views.btn.getChildByName('img'), 'btn_dark', 82, 82);
        this.skin.text(this.views.btn, 'cross', '×', 48).getComponent(Label).color = Color.WHITE;
        /** 体力与金币均使用原比例的方形图素 */
        const badge = this.node.getChildByName('icon');
        badge.setScale(1, 1, 1);
        badge.setPosition(0, 176);
        this.skin.image(badge, icon, 116, 116);
        this.views.num.setPosition(0, 82);
        this.styleText(this.views.num, 42, 480, yellow);
        /** 两列共享相同的本地零点规则 */
        const subtitle = this.node.getChildByName('txt_2');
        subtitle.setPosition(0, -253);
        this.styleText(subtitle, 23, 530, new Color(188, 210, 233)).string = '每日 0 点重置领取次数';
        /** 金币视频为三倍，体力两种操作均为基础值 */
        const gold = this._rewardType === RewardAdType.GOLD;
        for (const index of [1, 2]) {
            /** 各列中心线 */
            const x = index === 1 ? -146 : 146;
            /** 保留原点击节点及原渠道图标 */
            const button = this.views['btn_' + index];
            button.setPosition(x, -81);
            button.getComponent(UITransform).setContentSize(244, 80);
            /** 领取方式及金额 */
            const text = button.getChildByPath('img/txt');
            text.setPosition(23, 0);
            this.styleText(text, 27, 145, Color.WHITE).string = index === 1 ? '分享领取' : gold ? '视频三倍' : '视频领取';
            /** 数量直接按原配置计算 */
            const amount = this.getBaseReward(this._rewardType) * (index === 2 && gold ? this._adRewardMultiple : 1);
            this.skin.text(this.node, 'amount_' + index, '+' + amount + (gold ? ' 金币' : ' 体力'), 30).setPosition(x, -5);
            /** 分别显示两种独立额度与倒计时 */
            const count = this.views['tips_' + index];
            count.setPosition(x, -148);
            this.styleText(count, 23, 278, Color.WHITE);
            /** 原倒计时按名称绑定 */
            const time = this.views['time_' + index];
            time.setPosition(x, -192);
            this.styleText(time, 28, 240, new Color(159, 220, 255));
        }
        this.decorated = true;
        this.refreshRewardCountText();
    }

    /** 灰态保留原耗尽提示，等待中不再发起第二次请求。 */
    private styleButton(button: Node, primary: boolean, exhausted: boolean) {
        /** 资源未到时只刷新原数字，入场时补齐样式。 */
        if (!this.decorated) return;
        /** 可领取的视频按钮使用黄色 */
        const enabled = !this.waiting && !exhausted;
        /** 只换按钮图片，不替换触摸回调。 */
        const image = button.getChildByName('img');
        this.skin.image(image, !enabled ? 'btn_gray' : primary ? 'btn_gold' : 'btn_dark', 244, 80);
        /** 灰底文字额外加深描边。 */
        const label = image.getChildByName('txt').getComponent(Label);
        label.color = enabled && primary ? new Color(35, 26, 12) : Color.WHITE;
        label.enableOutline = !enabled;
        label.outlineWidth = 3;
        label.outlineColor = new Color(23, 34, 51);
    }

    /** 平台结果仍由原方法处理。关闭不会取消已经发出的请求。 */
    private async requestReward(share: boolean) {
        /** 闭窗销毁后不能从组件字段重新取锁。 */
        const type = this._rewardType;
        if (this._isWindowClosed || RewardAdPopUpWindow.pending.has(type)) return;
        RewardAdPopUpWindow.pending.add(type);
        try {
            this.refreshRewardCountText();
            if (share) await this.shareReward();
            else await this.tripleReward();
        } finally {
            RewardAdPopUpWindow.pending.delete(type);
            if (isValid(this.node, true) && !this._isWindowClosed) this.refreshRewardCountText();
        }
    }

    /** 初始化弹窗并绑定交互 */
    private addListener(data: RewardAdPopUpWindowData) {
        this._rewardType = data.rewardType;
        if (data.goldFrame && data.rewardType === RewardAdType.GOLD) {
            this.node.getChildByName('icon').getComponent(Sprite).spriteFrame = data.goldFrame;
        }
        this._isWindowClosed = false;
        this.bindClickEvent(this.views['btn_2'], () => this.requestReward(false), true);
        this.bindClickEvent(this.views['btn_1'], () => this.requestReward(true), true);
        this.bindClickEvent(this.views['btn'], this.closeWindow,true);
        this.bindClickEvent(this.views['touch'], this.closeWindow,true);
        this.refreshRewardNumber();
        // 注册时立即执行一次，统一刷新首帧额度和倒计时。
        app.timeMgr.registerSecondTick(this._dailyRewardTickCallback);
        app.sdkMgr.trackRewardedVideoAdPlacementShow(this.getRewardedVideoPlacement(this._rewardType));
    }

    /** 点击分享获得奖励 */
    private async shareReward() {
        if (this._isRewardProcessing) {
            return;
        }

        /** 本次分享锁定的奖励类型 */
        const rewardType = this._rewardType;
        /** 在窗口销毁前锁定计数键，实际记账仍按成功回包日。 */
        const shareKey = this.getDailyShareRewardKey(rewardType);
        /** 当日已成功领取的分享奖励次数 */
        const shareRewardCount = this.getTodayShareRewardCount(rewardType);
        if (shareRewardCount >= this.getRewardDailyLimit(rewardType, true)) {
            this.showDailyRewardLimitTip(true);
            return;
        }

        this._isRewardProcessing = true;
        try {
            /** 分享是否成功 */
            const isShared = await app.sdkMgr.shareGame('一起来玩生化特工队吧！');
            if (!isShared) {
                return;
            }
            app.timeMgr.addTodayCount(shareKey);
            this.grantReward(rewardType, this.getBaseReward(rewardType));
        }
        finally {
            this._isRewardProcessing = false;
        }
    }

    /** 点击观看广告领取对应奖励 */
    private async tripleReward() {
        if (this._isRewardProcessing) {
            return;
        }

        /** 本次广告锁定的奖励类型 */
        const rewardType = this._rewardType;
        /** 当日已成功领取的广告奖励次数 */
        const adRewardCount = this.getTodayAdRewardCount(rewardType);
        if (adRewardCount >= this.getRewardDailyLimit(rewardType, false)) {
            this.showDailyRewardLimitTip();
            return;
        }

        /** 本次广告锁定的广告位 */
        const rewardedVideoPlacement = this.getRewardedVideoPlacement(rewardType);
        /** 完整观看后仍使用本次请求对应的键与倍率。 */
        const adKey = this.getDailyAdRewardKey(rewardType);
        /** 体力广告不翻倍 */
        const multiplier = rewardType === RewardAdType.PHYSICAL ? 1 : this._adRewardMultiple;
        this._isRewardProcessing = true;
        try {
            /** 广告是否完整观看 */
            const isRewarded = await app.sdkMgr.playRewardedVideo(rewardedVideoPlacement);
            if (!isRewarded) {
                return;
            }
            app.timeMgr.addTodayCount(adKey);
            this.grantReward(rewardType, this.getBaseReward(rewardType) * multiplier);
        }
        finally {
            this._isRewardProcessing = false;
        }
    }

    /** 发放奖励并关闭弹窗 */
    private grantReward(rewardType: RewardAdType, rewardCount: number) {
        if (rewardType === RewardAdType.GOLD) {
            app.userModel.addGold(rewardCount, '金币广告奖励');
            this.closeWindow();
            return;
        }

        app.userModel.addPhysical(rewardCount, '体力广告奖励');
        this.closeWindow();
    }

    /** 获取当前奖励基数 */
    private getBaseReward(rewardType: RewardAdType) {
        if (rewardType === RewardAdType.GOLD) {
            return app.gameRulesConfig.goldAdReward;
        }
        return app.gameRulesConfig.physicalAdReward;
    }

    /** 刷新奖励基数文本 */
    private refreshRewardNumber() {
        /** 奖励数量文本组件 */
        const rewardNumberLabel = this.views['num'].getComponent(Label);
        rewardNumberLabel.string = `x${this.getBaseReward(this._rewardType)}`;
    }

    /** 获取当前奖励的每日分享业务键 */
    private getDailyShareRewardKey(rewardType: RewardAdType) {
        if (rewardType === RewardAdType.GOLD) {
            return this._goldDailyShareRewardKey;
        }
        return this._physicalDailyShareRewardKey;
    }

    /** 获取当前奖励的每日广告业务键 */
    private getDailyAdRewardKey(rewardType: RewardAdType) {
        if (rewardType === RewardAdType.GOLD) {
            return this._goldDailyAdRewardKey;
        }
        return this._physicalDailyAdRewardKey;
    }

    /** 获取当前奖励的激励广告位 */
    private getRewardedVideoPlacement(rewardType: RewardAdType) {
        if (rewardType === RewardAdType.GOLD) {
            return RewardedVideoAdPlacement.GET_GIFT;
        }
        return RewardedVideoAdPlacement.PHYSICAL;
    }

    /** 刷新今日剩余奖励次数文本 */
    private refreshRewardCountText() {
        if (this._shareCountText === null) {
            this._shareCountText = this.views['tips_1'].getComponent(Label);
        }
        if (this._adCountText === null) {
            this._adCountText = this.views['tips_2'].getComponent(Label);
        }

        /** 当日已成功领取的分享奖励次数 */
        const shareRewardCount = this.getTodayShareRewardCount(this._rewardType);
        /** 当日已成功领取的广告奖励次数 */
        const adRewardCount = this.getTodayAdRewardCount(this._rewardType);
        /** 今日剩余分享奖励次数 */
        const remainingShareRewardCount = Math.max(0, this.getRewardDailyLimit(this._rewardType, true) - shareRewardCount);
        /** 今日剩余广告奖励次数 */
        const remainingAdRewardCount = Math.max(0, this.getRewardDailyLimit(this._rewardType, false) - adRewardCount);
        this._shareCountText.string = `今日剩余分享次数：${remainingShareRewardCount}`;
        this._adCountText.string = `今日剩余广告次数：${remainingAdRewardCount}`;
        this.waiting = RewardAdPopUpWindow.pending.has(this._rewardType);
        this.styleButton(this.views.btn_1, false, remainingShareRewardCount === 0);
        this.styleButton(this.views.btn_2, true, remainingAdRewardCount === 0);
    }

    /** 获取当日已成功领取的分享奖励次数 */
    private getTodayShareRewardCount(rewardType: RewardAdType) {
        return app.timeMgr.getTodayCount(this.getDailyShareRewardKey(rewardType));
    }

    /** 获取当日已成功领取的广告奖励次数 */
    private getTodayAdRewardCount(rewardType: RewardAdType) {
        return app.timeMgr.getTodayCount(this.getDailyAdRewardKey(rewardType));
    }

    /** 从配置表读取对应奖励的每日分享或广告额度。 */
    private getRewardDailyLimit(rewardType: RewardAdType, share: boolean) {
        /** 游戏基础规则配置 */
        const gameRules = app.dataConfig.getTable('gameRules')['1'];
        /** 当前奖励对应的次数配置字段 */
        const field = share
            ? rewardType === RewardAdType.PHYSICAL ? 'physicalShareDailyLimit' : 'goldShareDailyLimit'
            : rewardType === RewardAdType.PHYSICAL ? 'physicalAdDailyLimit' : 'goldAdDailyLimit';
        /** 配置的每日奖励次数上限 */
        const dailyLimit = gameRules[field];
        if (!Number.isInteger(dailyLimit) || dailyLimit < 0) {
            throw new Error(`[RewardAdPopUpWindow] 每日奖励次数配置非法: field=${field}, value=${dailyLimit}`);
        }
        return dailyLimit;
    }

    /** 显示每日奖励额度已用完提示 */
    private showDailyRewardLimitTip(share = false) {
        app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, share ? '今日分享奖励已用完' : '今日奖励已用完');
    }

    /** 刷新距离次日零点的重置倒计时 */
    private refreshDailyResetCountdown() {
        if (this._shareResetTimeText === null) {
            this._shareResetTimeText = this.views['time_1'].getComponent(Label);
        }
        if (this._adResetTimeText === null) {
            this._adResetTimeText = this.views['time_2'].getComponent(Label);
        }

        /** 当前本地时间 */
        const now = new Date();
        /** 次日零点时间 */
        const nextDayStartTime = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
        /** 距离次日零点的剩余秒数 */
        const remainingSecond = Math.ceil((nextDayStartTime.getTime() - now.getTime()) / 1000);
        /** 倒计时文本 */
        const countdownText = this.formatDailyResetCountdown(remainingSecond);
        this._shareResetTimeText.string = countdownText;
        this._adResetTimeText.string = countdownText;

        // 跳过零点或上一实例的请求刚返回时，按当前真实额度重绘。
        if (this.resetAt !== nextDayStartTime.getTime() || this.waiting !== RewardAdPopUpWindow.pending.has(this._rewardType)) {
            this.resetAt = nextDayStartTime.getTime();
            this.refreshRewardCountText();
        }
    }

    /** 格式化每日重置倒计时 */
    private formatDailyResetCountdown(remainingSecond: number) {
        /** 安全的剩余秒数 */
        const safeRemainingSecond = Math.max(0, remainingSecond | 0);
        /** 小时数 */
        const hour = Math.floor(safeRemainingSecond / 3600);
        /** 分钟数 */
        const minute = Math.floor(safeRemainingSecond % 3600 / 60);
        /** 秒数 */
        const second = safeRemainingSecond % 60;
        /** 小时文本 */
        const hourText = hour < 10 ? `0${hour}` : `${hour}`;
        /** 分钟文本 */
        const minuteText = minute < 10 ? `0${minute}` : `${minute}`;
        /** 秒数文本 */
        const secondText = second < 10 ? `0${second}` : `${second}`;
        return `${hourText}:${minuteText}:${secondText}`;
    }

    /** 关闭弹窗 */
    public closeWindow() {
        if (this._isWindowClosed) {
            return;
        }
        this._isWindowClosed = true;
        this.closeSelf();
    }

    protected onDestroy() {
        this._isWindowClosed = true;
        app.timeMgr.unregisterSecondTick(this._dailyRewardTickCallback);
        super.onDestroy();
    }
}
