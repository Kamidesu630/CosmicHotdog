import { _decorator, Label } from 'cc';
import app from '../../app';
import { LocalCacheModule } from '../../framework/manager/localCacheMgr';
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

    /** 每日分享奖励日期缓存键 */
    private readonly _shareRewardDateCacheKey: string = 'goldAdShareRewardDate';

    /** 每日分享奖励次数缓存键 */
    private readonly _shareRewardCountCacheKey: string = 'goldAdShareRewardCount';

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
        this.bindClickEvent(this.views['btn_1'], this.tripleReward,true);
        this.bindClickEvent(this.views['btn_2'], this.shareReward,true);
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
            const isShared = await this.shareGame();
            if (!isShared) {
                return;
            }
            /** 当日已成功领取的分享奖励次数 */
            const shareRewardCount = this.getTodayShareRewardCount();
            if (shareRewardCount >= this._dailyShareRewardLimit) {
                return;
            }
            this.saveTodayShareRewardCount(shareRewardCount + 1);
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

    /** 调用当前小游戏平台的分享能力 */
    private shareGame(): Promise<boolean> {
        return new Promise((resolve) => {
            /** 小游戏分享参数 */
            const shareOptions: ShareAppMessageOptions = {
                title: '一起来玩宇宙热狗吧！',
                success: () => {
                    resolve(true);
                },
                fail: (error) => {
                    console.warn('[GoldAdPopUpWindow] 分享失败', error);
                    resolve(false);
                },
            };
            if (typeof tt !== 'undefined') {
                tt.shareAppMessage(shareOptions);
                return;
            }
            if (typeof wx !== 'undefined') {
                wx.shareAppMessage(shareOptions);
                return;
            }
            console.warn('[GoldAdPopUpWindow] 当前平台不支持分享能力');
            resolve(false);
        });
    }

    /** 刷新今日分享次数文本 */
    private refreshShareCountText() {
        if (this._shareCountText === null) {
            this._shareCountText = this.views['tips'].getComponent(Label);
        }
        /** 当日已成功领取的分享奖励次数 */
        const shareRewardCount = this.getTodayShareRewardCount();
        this._shareCountText.string = `今日分享次数（${shareRewardCount}/${this._dailyShareRewardLimit}）`;
    }

    /** 获取当日已成功领取的分享奖励次数 */
    private getTodayShareRewardCount() {
        /** 当前本地日期 */
        const today = this.getLocalDate();
        /** 最近分享奖励日期 */
        const lastShareRewardDate = app.localCacheMgr.getString(LocalCacheModule.USER, this._shareRewardDateCacheKey);
        if (lastShareRewardDate !== today) {
            this.saveTodayShareRewardCount(0);
            return 0;
        }
        /** 缓存的分享奖励次数 */
        const shareRewardCount = app.localCacheMgr.getNumber(LocalCacheModule.USER, this._shareRewardCountCacheKey);
        if (!Number.isInteger(shareRewardCount) || shareRewardCount < 0) {
            console.warn(`[GoldAdPopUpWindow] 分享奖励次数缓存非法: count=${shareRewardCount}`);
            this.saveTodayShareRewardCount(0);
            return 0;
        }
        if (shareRewardCount > this._dailyShareRewardLimit) {
            console.warn(`[GoldAdPopUpWindow] 分享奖励次数超过上限: count=${shareRewardCount}`);
            this.saveTodayShareRewardCount(this._dailyShareRewardLimit);
            return this._dailyShareRewardLimit;
        }
        return shareRewardCount;
    }

    /** 保存当日分享奖励次数 */
    private saveTodayShareRewardCount(shareRewardCount: number) {
        /** 当前本地日期 */
        const today = this.getLocalDate();
        app.localCacheMgr.setString(LocalCacheModule.USER, this._shareRewardDateCacheKey, today);
        app.localCacheMgr.setNumber(LocalCacheModule.USER, this._shareRewardCountCacheKey, shareRewardCount);
    }

    /** 获取本地日期标识 */
    private getLocalDate() {
        /** 当前时间 */
        const now = new Date();
        /** 年份 */
        const year = now.getFullYear();
        /** 月份 */
        const month = `${now.getMonth() + 1}`.padStart(2, '0');
        /** 日期 */
        const day = `${now.getDate()}`.padStart(2, '0');
        return `${year}-${month}-${day}`;
    }

    /** 关闭弹窗 */
    public closeWindow() {
        this.closeSelf();
    }


}
