import { _decorator, Camera, Color, Component, instantiate, Label, Node, Prefab, ProgressBar, tween, UIOpacity, UITransform, Vec3 } from 'cc';
import app from '../../app';
import { LocalCacheModule } from '../../framework/manager/localCacheMgr';
import { BaseWindow } from '../../framework/base/baseWindow';
const { ccclass, property } = _decorator;

@ccclass('entryRewardWindow')
export class EntryRewardWindow extends BaseWindow {
    /**侧边栏每日奖励金币数量*/
    private readonly _rewardGold: number = 1000;
    /**侧边栏最近领奖日期缓存键*/
    private readonly _rewardDateCacheKey: string = 'sidebarRewardDate';

    constructor(){
        super();
        this.views["close"] = null;
        this.views["normal"] = null;
        this.views["disabled"] = null;
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
        this.refreshRewardButtonState();
    }
    
    public addListener(){
        this.bindClickEvent(this.views["close"].getChildByName('btn'),this.closeWindow,true);
        this.bindClickEvent(this.views["normal"],this.clickReward,true);
    }

    public closeWindow(){
        this.closeSelf();
    }

    /**领取奖励*/
    public clickReward(){
        if (this.isLaunchedFromSidebar()) {
            this.receiveSidebarReward();
            return;
        }
        tt.checkScene({
            scene: 'sidebar',
            success: (result) => {
                // 判断是否可跳
                if (!result.isExist) {
                    return;
                }
                // 跳转侧边栏
                tt.navigateToScene({
                    scene: 'sidebar',
                    fail: (error) => {
                        console.warn('[EntryRewardWindow] 跳转抖音侧边栏失败', error);
                    },
                });
            },
            fail: (error) => {
                console.warn('[EntryRewardWindow] 检查抖音侧边栏能力失败', error);
            },
        });
    }

    /**判断最近一次启动是否来自侧边栏*/
    private isLaunchedFromSidebar() {
        /**最新小游戏启动参数*/
        const launchOptions = globalThis.cosmicHotdogLaunchOptions;
        if (!launchOptions) {
            return false;
        }
        return launchOptions.launch_from === 'homepage' && launchOptions.location === 'sidebar_card';
    }

    /**发放侧边栏每日奖励*/
    private receiveSidebarReward() {
        /**当前本地日期*/
        const today = this.getLocalDate();
        /**最近领奖日期*/
        const lastRewardDate = app.localCacheMgr.getString(LocalCacheModule.USER, this._rewardDateCacheKey);
        if (lastRewardDate === today) {
            return;
        }
        app.localCacheMgr.setString(LocalCacheModule.USER, this._rewardDateCacheKey, today);
        app.userModel.gold = app.userModel.gold + this._rewardGold;
        this.refreshRewardButtonState();
    }

    /**刷新每日奖励按钮状态*/
    private refreshRewardButtonState() {
        /**当前本地日期*/
        const today = this.getLocalDate();
        /**最近领奖日期*/
        const lastRewardDate = app.localCacheMgr.getString(LocalCacheModule.USER, this._rewardDateCacheKey);
        /**当天是否已领取侧边栏奖励*/
        const hasReceivedToday = lastRewardDate === today;
        this.views['normal'].active = !hasReceivedToday;
        this.views['disabled'].active = hasReceivedToday;
    }

    /**获取本地日期标识*/
    private getLocalDate() {
        /**当前时间*/
        const now = new Date();
        /**年份*/
        const year = now.getFullYear();
        /**月份*/
        const month = `${now.getMonth() + 1}`.padStart(2, '0');
        /**日期*/
        const day = `${now.getDate()}`.padStart(2, '0');
        return `${year}-${month}-${day}`;
    }

}
