import { _decorator, Label } from 'cc';
import app from '../../app';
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
    /** 广告奖励倍数 */
    private readonly _adRewardMultiple: number = 3;

    /** 每日分享奖励上限 */
    private readonly _dailyShareRewardLimit: number = 3;

    /** 金币每日分享奖励业务键 */
    private readonly _goldDailyShareRewardKey: string = 'goldAdShareReward';

    /** 体力每日分享奖励业务键 */
    private readonly _physicalDailyShareRewardKey: string = 'physicalAdShareReward';

    /** 当前奖励类型 */
    private _rewardType: RewardAdType = RewardAdType.GOLD;

    /** 分享次数文本组件 */
    private _shareCountText: Label = null;

    /** 奖励操作是否正在处理 */
    private _isRewardProcessing: boolean = false;

    constructor(){
        super();
        this.views['btn_1'] = null;
        this.views['btn_2'] = null;
        this.views['close'] = null;
        this.views['tips'] = null;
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
        this.bindClickEvent(this.views['btn_2'], this.tripleReward,true);
        this.bindClickEvent(this.views['btn_1'], this.shareReward,true);
        this.bindClickEvent(this.views['btn'], this.closeWindow,true);
        this.refreshRewardNumber();
        this.refreshShareCountText();
    }

    /** 点击分享获得奖励 */
    private async shareReward() {
        if (this._isRewardProcessing) {
            return;
        }

        /** 当日已成功领取的分享奖励次数 */
        const shareRewardCount = this.getTodayShareRewardCount();
        /** 本次分享是否可领取奖励 */
        const canReceiveShareReward = shareRewardCount < this._dailyShareRewardLimit;

        this._isRewardProcessing = true;
        try {
            /** 分享是否成功 */
            const isShared = await app.sdkMgr.shareGame('一起来玩诡异入侵吧！');
            if (!isShared) {
                return;
            }
            if (!canReceiveShareReward) {
                return;
            }
            app.timeMgr.addTodayCount(this.getDailyShareRewardKey());
            this.grantReward(this.getBaseReward());
        }
        finally {
            this._isRewardProcessing = false;
        }
    }

    /** 点击看广告三倍奖励 */
    private async tripleReward() {
        if (this._isRewardProcessing) {
            return;
        }

        this._isRewardProcessing = true;
        try {
            /** 广告是否完整观看 */
            const isRewarded = await app.sdkMgr.playRewardedVideo(this.getRewardedVideoPlacement());
            if (!isRewarded) {
                return;
            }
            this.grantReward(this.getBaseReward() * this._adRewardMultiple);
        }
        finally {
            this._isRewardProcessing = false;
        }
    }

    /** 发放奖励并关闭弹窗 */
    private grantReward(rewardCount: number) {
        if (this._rewardType === RewardAdType.GOLD) {
            app.userModel.gold = app.userModel.gold + rewardCount;
            this.closeSelf();
            return;
        }

        app.userModel.addPhysical(rewardCount);
        this.closeSelf();
    }

    /** 获取当前奖励基数 */
    private getBaseReward() {
        if (this._rewardType === RewardAdType.GOLD) {
            return app.gameRulesConfig.goldAdReward;
        }
        return app.gameRulesConfig.physicalAdReward;
    }

    /** 刷新奖励基数文本 */
    private refreshRewardNumber() {
        /** 奖励数量文本组件 */
        const rewardNumberLabel = this.views['num'].getComponent(Label);
        rewardNumberLabel.string = `x${this.getBaseReward()}`;
    }

    /** 获取当前奖励的每日分享业务键 */
    private getDailyShareRewardKey() {
        if (this._rewardType === RewardAdType.GOLD) {
            return this._goldDailyShareRewardKey;
        }
        return this._physicalDailyShareRewardKey;
    }

    /** 获取当前奖励的激励广告位 */
    private getRewardedVideoPlacement() {
        if (this._rewardType === RewardAdType.GOLD) {
            return RewardedVideoAdPlacement.GOLD;
        }
        return RewardedVideoAdPlacement.PHYSICAL;
    }

    /** 刷新今日分享次数文本 */
    private refreshShareCountText() {
        if (this._shareCountText === null) {
            this._shareCountText = this.views['tips'].getComponent(Label);
        }
        /** 当日已成功领取的分享奖励次数 */
        const shareRewardCount = this.getTodayShareRewardCount();
        this._shareCountText.string = `今日分享奖励次数：${shareRewardCount}/${this._dailyShareRewardLimit}`;
    }

    /** 获取当日已成功领取的分享奖励次数 */
    private getTodayShareRewardCount() {
        return app.timeMgr.getTodayCount(this.getDailyShareRewardKey());
    }

    /** 关闭弹窗 */
    public closeWindow() {
        this.closeSelf();
    }
}
