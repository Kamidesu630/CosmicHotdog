import { _decorator, Label } from 'cc';
import app from '../../app';
import { CommonPopupWindow } from './commonPopupWindow';
const { ccclass } = _decorator;

@ccclass('entryRewardWindow')
export class EntryRewardWindow extends CommonPopupWindow {
    /**侧边栏每日奖励业务键*/
    private readonly _dailyRewardKey: string = 'sidebarReward';

    constructor(){
        super();
        this.views["windowBg"] = null;
        this.views["normal"] = null;
        this.views["disabled"] = null;
        this.views["goldNum"] = null;
    }

    public initUI(data?: any) {
        super.initUI(data);
        this.addListener(data);
    }
    
    private addListener(data?: any){
        this.spawnWindowBg('领取奖励', 'prefab/windowBg');
        this.bindClickEvent(this.views["normal"],this.clickReward,true);
        this.refreshRewardGoldText();
        this.refreshRewardButtonState();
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
        if (app.timeMgr.isTodayCompleted(this._dailyRewardKey)) {
            return;
        }
        app.timeMgr.completeToday(this._dailyRewardKey);
        app.userModel.gold = app.userModel.gold + app.gameRulesConfig.sidebarGoldReward;
        this.refreshRewardButtonState();
    }

    /** 刷新侧边栏金币奖励文本 */
    private refreshRewardGoldText() {
        /** 金币奖励文本组件 */
        const goldNumberLabel = this.views['goldNum'].getComponent(Label);
        goldNumberLabel.string = `x${app.gameRulesConfig.sidebarGoldReward}`;
    }

    /**刷新每日奖励按钮状态*/
    private refreshRewardButtonState() {
        /**当天是否已领取侧边栏奖励*/
        const hasReceivedToday = app.timeMgr.isTodayCompleted(this._dailyRewardKey);
        this.views['normal'].active = !hasReceivedToday;
        this.views['disabled'].active = hasReceivedToday;
    }

}
