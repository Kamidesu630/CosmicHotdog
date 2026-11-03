import { _decorator, Label } from 'cc';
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
}

@ccclass('RewardAdPopUpWindow')
export class RewardAdPopUpWindow extends BaseWindow {
    /** 每日重置周期秒数 */
    private readonly _dailyResetIntervalSecond: number = 24 * 60 * 60;

    /** 广告奖励倍数 */
    private readonly _adRewardMultiple: number = 3;

    /** 每日分享奖励上限 */
    private readonly _dailyShareRewardLimit: number = 3;

    /** 勾玉每日广告奖励上限 */
    private readonly _dailyAdRewardLimit: number = 5;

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
    
    /** 初始化弹窗并绑定交互 */
    private addListener(data: RewardAdPopUpWindowData) {
        this._rewardType = data.rewardType;
        this._isWindowClosed = false;
        this.bindClickEvent(this.views['btn_2'], this.tripleReward,true);
        this.bindClickEvent(this.views['btn_1'], this.shareReward,true);
        this.bindClickEvent(this.views['btn'], this.closeWindow,true);
        this.bindClickEvent(this.views['touch'], this.closeWindow,true);
        this.refreshRewardNumber();
        this.refreshRewardCountText();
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
        /** 当日已成功领取的分享奖励次数 */
        const shareRewardCount = this.getTodayShareRewardCount(rewardType);
        if (shareRewardCount >= this.getRewardDailyLimit(rewardType, true)) {
            this.showDailyRewardLimitTip();
            return;
        }

        this._isRewardProcessing = true;
        try {
            /** 分享是否成功 */
            const isShared = await app.sdkMgr.shareGame('一起来玩诡异入侵吧！');
            if (!isShared) {
                return;
            }
            app.timeMgr.addTodayCount(this.getDailyShareRewardKey(rewardType));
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
        this._isRewardProcessing = true;
        try {
            /** 广告是否完整观看 */
            const isRewarded = await app.sdkMgr.playRewardedVideo(rewardedVideoPlacement);
            if (!isRewarded) {
                return;
            }
            app.timeMgr.addTodayCount(this.getDailyAdRewardKey(rewardType));
            this.grantReward(rewardType, this.getBaseReward(rewardType) * (rewardType === RewardAdType.PHYSICAL ? 1 : this._adRewardMultiple));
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
        const remainingShareRewardCount = this.getRewardDailyLimit(this._rewardType, true) - shareRewardCount;
        /** 今日剩余广告奖励次数 */
        const remainingAdRewardCount = this.getRewardDailyLimit(this._rewardType, false) - adRewardCount;
        this._shareCountText.string = `今日剩余分享奖励次数:${remainingShareRewardCount}`;
        this._adCountText.string = `今日剩余广告奖励次数:${remainingAdRewardCount}`;
    }

    /** 获取当日已成功领取的分享奖励次数 */
    private getTodayShareRewardCount(rewardType: RewardAdType) {
        if (rewardType === RewardAdType.PHYSICAL) return this.getPhysicalSupplyCount();
        return app.timeMgr.getTodayCount(this.getDailyShareRewardKey(rewardType));
    }

    /** 获取当日已成功领取的广告奖励次数 */
    private getTodayAdRewardCount(rewardType: RewardAdType) {
        if (rewardType === RewardAdType.PHYSICAL) return this.getPhysicalSupplyCount();
        return app.timeMgr.getTodayCount(this.getDailyAdRewardKey(rewardType));
    }

    /** 体力补给共用源表额度，金币仍沿用各自分享和广告额度。 */
    private getRewardDailyLimit(rewardType: RewardAdType, share: boolean) {
        return rewardType === RewardAdType.PHYSICAL
            ? app.dataConfig.getTable('gameRules')['1'].physicalAdDailyLimit
            : share ? this._dailyShareRewardLimit : this._dailyAdRewardLimit;
    }

    /** 体力分享和广告共用每日补给额度。 */
    private getPhysicalSupplyCount() {
        return app.timeMgr.getTodayCount(this._physicalDailyShareRewardKey)
            + app.timeMgr.getTodayCount(this._physicalDailyAdRewardKey);
    }

    /** 显示每日奖励额度已用完提示 */
    private showDailyRewardLimitTip() {
        app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '今日奖励已用完');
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

        if (remainingSecond === this._dailyResetIntervalSecond) {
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
