import { _decorator, Label } from 'cc';
import app from '../../app';
import { RewardedVideoAdPlacement } from '../../framework/manager/sdkMgr';
import { BaseWindow } from '../../framework/base/baseWindow';
const { ccclass } = _decorator;

@ccclass('GoldAdPopUpWindow')
export class GoldAdPopUpWindow extends BaseWindow {
    /** 基础金币奖励数量 */
    private readonly _baseGold: number = 100;

    /** 广告奖励倍数 */
    private readonly _adRewardMultiple: number = 3;

    /** 每日分享奖励上限 */
    private readonly _dailyShareRewardLimit: number = 3;

    /** 每日分享奖励业务键 */
    private readonly _dailyShareRewardKey: string = 'goldAdShareReward';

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
    }

    public initUI(data?: any) {
        super.initUI(data);
        this.addListener(data);
    }
    
    /** 初始化弹窗并绑定交互 */
    private addListener(data?: any) {
        this.bindClickEvent(this.views['btn_2'], this.tripleReward,true);
        this.bindClickEvent(this.views['btn_1'], this.shareReward,true);
        this.bindClickEvent(this.views['btn'], this.closeWindow,true);
        this.refreshShareCountText();
    }

    /** 点击分享获得奖励 */
    private async shareReward() {
        if (this._isRewardProcessing) {
            return;
        }

        this._isRewardProcessing = true;
        try {
            /** 分享是否成功 */
            const isShared = await app.sdkMgr.shareGame('一起来玩诡异入侵吧！');
            if (!isShared) {
                return;
            }
            /** 当日已成功领取的分享奖励次数 */
            const shareRewardCount = this.getTodayShareRewardCount();
            if (shareRewardCount >= this._dailyShareRewardLimit) {
                return;
            }
            app.dailyResetMgr.addTodayCount(this._dailyShareRewardKey);
            this.grantGoldReward(this._baseGold);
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
            const isRewarded = await app.sdkMgr.playRewardedVideo(RewardedVideoAdPlacement.GOLD);
            if (!isRewarded) {
                return;
            }
            this.grantGoldReward(this._baseGold * this._adRewardMultiple);
        }
        finally {
            this._isRewardProcessing = false;
        }
    }

    /** 发放金币奖励并关闭弹窗 */
    private grantGoldReward(rewardGold: number) {
        app.userModel.gold = app.userModel.gold + rewardGold;
        this.closeSelf();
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
        return app.dailyResetMgr.getTodayCount(this._dailyShareRewardKey);
    }

    /** 关闭弹窗 */
    public closeWindow() {
        this.closeSelf();
    }


}
