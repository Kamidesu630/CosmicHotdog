import { _decorator, Color, game, Game, isValid, Label, Node, UITransform } from 'cc';
import app from '../../app';
import { CommonPopupWindow } from './commonPopupWindow';
import { LobbyEquipmentSkin } from './equipPopWindow';
const { ccclass } = _decorator;

@ccclass('entryRewardWindow')
export class EntryRewardWindow extends CommonPopupWindow {
    /**侧边栏每日奖励业务键*/
    private readonly _dailyRewardKey: string = 'sidebarReward';
    /** 按最近启动来源显示操作含义。 */
    private actionLabel: Label;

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
        this.bindClickEvent(this.views["normal"],this.clickReward,true);
        this.refreshRewardGoldText();
        this.refreshRewardButtonState();
    }

    /** 背景与图素并行准备，避免短暂显示旧通用框。 */
    public async showPopUpAnimation() {
        this.node.setScale(0, 0, 0);
        /** 与大厅免费奖励共用的独立切图。 */
        const skin = new LobbyEquipmentSkin();
        /** 含原遮罩、空白关闭和关闭键的通用背景。 */
        let background: Node;
        try {
            [background] = await Promise.all([
                this.spawnWindowBg('侧边栏奖励'),
                skin.load(['panel', 'title', 'btn_dark', 'btn_gold', 'btn_gray', 'coin', 'tag_bg']),
            ]);
        } catch (error) {
            console.error('[EntryRewardWindow] 侧边栏奖励素材加载失败', error);
            if (isValid(this.node, true) && !this.isClosing) this.closeImmediately();
            return;
        }
        if (!isValid(this.node, true) || this.isClosing) return;
        this.decorate(background, skin);
        this.refreshAction();
        game.on(Game.EVENT_SHOW, this.onReturn, this);
        super.showPopUpAnimation();
    }

    /** 原平台菜单截图与指示手保留，游戏名和奖励使用独立文字。 */
    private decorate(root: Node, skin: LobbyEquipmentSkin) {
        /** 高亮奖励和步骤标题。 */
        const yellow = new Color(255, 219, 101);
        skin.background(root, 1120);
        root.getChildByName('bg_2').active = false;
        root.getChildByName('bg_3').active = false;
        /** 关闭键沿用原热区。 */
        const close = root.getChildByPath('close/btn');
        close.getComponent(UITransform).setContentSize(108, 111);
        close.getChildByName('img').active = true;
        skin.image(close.getChildByName('img'), 'btn_dark', 80, 80);
        /** 标题牌。 */
        const title = root.getChildByName('title');
        title.setPosition(0, 526);
        skin.image(title, 'title', 420, 100);
        /** 标题和指引。 */
        const heading = title.getChildByName('titleTxt').getComponent(Label);
        heading.enableOutline = false;
        heading.fontSize = 34;
        heading.lineHeight = 42;
        heading.color = yellow;
        for (const index of [1, 2, 3]) {
            /** 分步操作说明。 */
            const step = this.node.getChildByName('txt_' + index);
            step.setPosition(0, [0, 389, 68, -196][index]);
            step.getComponent(Label).color = Color.WHITE;
        }
        /** 第二步只指示应选择的游戏，不仿制平台原生列表。 */
        const gameName = this.node.getChildByName('img_3');
        gameName.setPosition(0, -40);
        skin.image(gameName, 'tag_bg', 428, 94);
        skin.text(gameName, 'brand', '生化特工队', 38);
        /** 对应原金币资产的大厅显示副本。 */
        const icon = this.node.getChildByName('icon');
        icon.setScale(1, 1, 1);
        icon.setPosition(-84, -309);
        skin.image(icon, 'coin', 92, 92);
        this.views.goldNum.setPosition(51, -309);
        this.views.goldNum.getComponent(Label).color = yellow;
        /** 可用与当日已领的触摸逻辑继续使用原节点。 */
        const face = this.views.normal.getChildByName('img');
        skin.image(face, 'btn_gold', 272, 100);
        this.actionLabel = skin.text(face, 'action', '', 32).getComponent(Label);
        this.actionLabel.color = new Color(40, 26, 10);
        skin.image(this.views.disabled, 'btn_gray', 272, 100);
        skin.text(this.views.disabled, 'received', '今日已领取', 32).getComponent(Label).color = Color.WHITE;
    }

    /** 等平台更新最近一次启动参数后再刷新显示，不主动领取。 */
    private onReturn() {
        this.scheduleOnce(this.refreshAction, 0);
    }

    /** 从侧边栏进入时才显示领取。 */
    private refreshAction() {
        this.actionLabel.string = this.isLaunchedFromSidebar() ? '领取奖励' : '前往侧边栏';
        this.refreshRewardButtonState();
    }

    protected onDestroy() {
        game.off(Game.EVENT_SHOW, this.onReturn, this);
        super.onDestroy();
    }

    /**领取奖励*/
    public clickReward(){
        if (this.isLaunchedFromSidebar()) {
            this.receiveSidebarReward();
            return;
        }
        if (typeof tt === 'undefined' || typeof tt.checkScene !== 'function') return;
        tt.checkScene({
            scene: 'sidebar',
            success: (result) => {
                // 判断是否可跳
                // 能力检查可能晚于窗口关闭，此时不再触发跳转。
                if (!isValid(this.node, true) || this.isClosing || !result.isExist || typeof tt.navigateToScene !== 'function') {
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
        app.userModel.addGold(app.gameRulesConfig.sidebarGoldReward, '签到');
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
