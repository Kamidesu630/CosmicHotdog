import { _decorator, instantiate, isValid, Label, Prefab, Sprite, SpriteFrame } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { TipsPopUpConfirmType, TipsPopUpWindowData } from './tipsPopUpWindow';
import { PhyscialUpdate } from '../common/physcialUpdate';
import { RewardAdType } from './rewardAdPopUpWindow';
import { BattleMode } from '../../model/combatData';
const { ccclass } = _decorator;

@ccclass('startWindow')
export class StartWindow extends BaseWindow {
    /**缓存金币文本组件*/
    private _goldText: Label = null;

    /** 按钮防重复点击时间戳 */
    private _buttonClickTimeMap: { [buttonKey: string]: number } = Object.create(null);

    /** 按钮防重复点击间隔毫秒 */
    private readonly _repeatClickIntervalMs: number = 300;

    /** 独立窗口是否正在创建 */
    private _isIndependentWindowOpening: boolean = false;
    /** 微信排行榜资料授权是否正在处理 */
    private _isRankProfileAuthorizing: boolean = false;

    /** 开始按钮是否正在处理 */
    private _isStartButtonOpening: boolean = false;

    /** 角色大立绘刷新序号 */
    private _heroBigSpineRefreshVersion: number = 0;

    /** 角色头像刷新序号 */
    private _heroHeadIconRefreshVersion: number = 0;

    constructor(){
        super();
        this.views["setting"] = null;
        this.views["startBtn"] = null;
        this.views["endlessBtn"] = null;

        this.views['gold'] = null;
        this.views['btn'] = null;
        this.views['physical'] = null;

        this.views['task'] = null;
        this.views['red'] = null;
        this.views['hero'] = null;
        this.views['stats'] = null;
        this.views['setting'] = null;
        this.views['task'] = null;
        this.views['gift'] = null;
        this.views['rank'] = null;
        this.views['main'] = null;

        this.views['headIcon'] = null;

    }

    public initUI(data?: any) {
        super.initUI(data);
        this.addListener(data);
    }
    
    private addListener(data?:any){
        this.bindClickEvent(this.views['setting'], this.onClickSetting,true);
        this.bindClickEvent(this.views["startBtn"],this.openSceleMap,true);
        this.bindClickEvent(this.views['stats'], this.openShopAttributeWindow,true);
        this.bindClickEvent(this.views['task'], this.openTaskWindow,true);
        this.bindClickEvent(this.views['hero'], this.openHeroWindow,true);
        this.bindClickEvent(this.views['rank'], this.openRankWindow,true);
        this.initGiftButtonState();
        this.bindClickEvent(this.views['headIcon'], this.openHeadSelectWindow,true);
        this.bindClickEvent(this.views['btn'], this.showGoldRewardWindow,true);
        this.bindClickEvent(this.views['endlessBtn'], this.openEndlessMode,true);
        app.notification.on(AppEventType.GAME_BATTLE_WINDOW, this.closeStartWindow, this);
        app.notification.on(AppEventType.GAME_UPDATE_GOLD, this.updateGold, this);
        app.notification.on(AppEventType.UPDATE_HERO_DISPLAY_EVENT, this.refreshHeroBigSpine, this);
        app.notification.on(AppEventType.UPDATE_HERO_DISPLAY_EVENT, this.refreshHeroHeadIcon, this);
        app.notification.on(AppEventType.UPDATE_TASK_PROGRESS_EVENT, this.refreshTaskRedPoint, this);
        this.updateGold();
        this.refreshTaskRedPoint();
        this.views['physical'].addComponent(PhyscialUpdate).initUI();
        app.uiMgr.registerStartMainNode(this.views['main']);
        this.refreshStartButton();
        this.refreshHeroBigSpine();
        this.refreshHeroHeadIcon();
        this.playBgm();
    }

    /** 初始化抖音专属礼物入口 */
    private initGiftButtonState() {
        /** 是否运行在抖音小游戏环境 */
        const isDouyinMiniGame = typeof tt !== 'undefined';
        this.views['gift'].active = isDouyinMiniGame;
        if (isDouyinMiniGame) {
            this.bindClickEvent(this.views['gift'], this.openRewardWindow, true);
        }
    }

    /**播放背景音乐*/
    public playBgm() {
        app.audioMgr.playStartAudioThenBgm();
    }

    /**金币奖励弹窗*/
    public showGoldRewardWindow() {
        app.uiMgr.showUniqueWindow(AppEventType.GAME_GET_GOLD_WINDOW, {
            rewardType: RewardAdType.GOLD,
        });
    }
    /**开启排行榜窗口*/
    public async openRankWindow() {
        if (typeof tt !== 'undefined') {
            try {
                await app.douyinRankMgr.openTotalRank();
            } catch (error) {
                console.warn('[StartWindow] 打开抖音排行榜失败', error);
            }
            return;
        }
        if (this._isRankProfileAuthorizing) {
            return;
        }
        this._isRankProfileAuthorizing = true;
        try {
            try {
                const userProfile = await app.iaaMgr.authorizeWechatProfile();
                if (userProfile === null) {
                    await app.iaaMgr.reportCurrentHeroProfile(app.userModel.displayHeroId);
                }
            } catch (error) {
                console.warn('[StartWindow] 玩家资料授权或同步失败', error);
            }
            await this.openIndependentWindow(AppEventType.GAME_RANK_WINDOW);
        } finally {
            this._isRankProfileAuthorizing = false;
        }
    }

    /** 加载当前展示角色的大立绘 */
    private async refreshHeroBigSpine() {
        /** 本次大立绘刷新序号 */
        const refreshVersion = ++this._heroBigSpineRefreshVersion;
        await app.heroRuntimeData.ensureInitialized();
        /** 当前展示英雄运行时数据 */
        const heroRuntime = app.heroRuntimeData.getHeroRuntime(app.userModel.displayHeroId);
        /** 角色大立绘预制体 */
        const heroBigSpinePrefab = await app.loadResMgr.loadAsset<Prefab>(
            heroRuntime.bigSpinePath,
            Prefab,
            heroRuntime.bundle,
        );
        if (refreshVersion !== this._heroBigSpineRefreshVersion || !isValid(this.node, true)) {
            return;
        }
        this.views['main'].destroyAllChildren();
        this.views['main'].addChild(instantiate(heroBigSpinePrefab));
    }

    /** 刷新当前展示角色头像 */
    private async refreshHeroHeadIcon() {
        /** 本次头像刷新序号 */
        const refreshVersion = ++this._heroHeadIconRefreshVersion;
        await app.heroRuntimeData.ensureInitialized();
        /** 当前展示英雄运行时数据 */
        const heroRuntime = app.heroRuntimeData.getHeroRuntime(app.userModel.displayHeroId);
        /** 当前展示英雄头像资源 */
        const heroHeadSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            `${heroRuntime.headPath}/spriteFrame`,
            SpriteFrame,
            heroRuntime.bundle,
        );
        if (refreshVersion !== this._heroHeadIconRefreshVersion || !isValid(this.node, true)) {
            return;
        }
        /** 启动页头像组件 */
        const heroHeadIconSprite = this.views['headIcon'].getChildByName('bg').getChildByName('icon').getComponent(Sprite);
        heroHeadIconSprite.spriteFrame = heroHeadSpriteFrame;
    }

    /** 点击开始游戏 */
    public async openSceleMap() {
        if (!this.consumeOpenActionClick('startBtn')) {
            return;
        }
        if (this._isStartButtonOpening) {
            return;
        }
        if (app.combatData.isBattleFlowActive) {
            return;
        }
        this._isStartButtonOpening = true;
        try {
            app.combatData.battleMode = BattleMode.NORMAL;
            const hasUsableSave = await app.battleSaveSystem.hasUsableSave(BattleMode.NORMAL);
            if (hasUsableSave) {
                const confirmData: TipsPopUpWindowData = {
                    title: '提示',
                    content: '检测到上局存档存在，是否继续游戏？',
                    confirmType: TipsPopUpConfirmType.NORMAL,
                    onConfirm: this.resumeBattleFromSave.bind(this),
                    onCancel: this.abandonBattleSave.bind(this),
                };
                await app.uiMgr.showUniqueWindow(AppEventType.GAME_TIPS_POP_UP_WINDOW, confirmData);
                return;
            }
            this.openIndependentWindow(AppEventType.GAME_BATTLE_PREP_WINDOW);
        }
        finally {
            this._isStartButtonOpening = false;
        }
    }

    /**点击进入无尽模式*/
    public async openEndlessMode() {
        if (!this.consumeOpenActionClick('endlessBtn')) {
            return;
        }
        if (this._isStartButtonOpening || app.combatData.isBattleFlowActive) {
            return;
        }
        this._isStartButtonOpening = true;
        try {
            app.combatData.battleMode = BattleMode.ENDLESS;
            const hasUsableSave = await app.battleSaveSystem.hasUsableSave(BattleMode.ENDLESS);
            if (hasUsableSave) {
                const confirmData: TipsPopUpWindowData = {
                    title: '提示',
                    content: '检测到无尽模式存档，是否继续游戏？',
                    confirmType: TipsPopUpConfirmType.NORMAL,
                    onConfirm: this.resumeEndlessBattleFromSave.bind(this),
                    onCancel: this.abandonEndlessBattleSave.bind(this),
                };
                await app.uiMgr.showUniqueWindow(AppEventType.GAME_TIPS_POP_UP_WINDOW, confirmData);
                return;
            }
            this.startNewEndlessBattle();
        } finally {
            this._isStartButtonOpening = false;
        }
    }

    /** 恢复无尽模式存档并进入战斗 */
    private async resumeEndlessBattleFromSave() {
        await app.battleSaveSystem.prepareResume(BattleMode.ENDLESS);
        app.notification.emit(AppEventType.GAME_BATTLE_WINDOW);
    }

    /** 放弃无尽模式存档并开始新战斗 */
    private abandonEndlessBattleSave() {
        app.battleSaveSystem.abandonSave(BattleMode.ENDLESS);
        this.startNewEndlessBattle();
    }

    /** 使用当前出战角色开始新的无尽模式战斗 */
    private startNewEndlessBattle() {
        app.combatData.battleMode = BattleMode.ENDLESS;
        app.combatData.mapId = 1;
        app.battleSaveSystem.clearSave(BattleMode.ENDLESS);
        app.notification.emit(AppEventType.GAME_BATTLE_WINDOW);
    }

    /** 确认后恢复局内存档并进入战斗 */
    private async resumeBattleFromSave() {
        await app.battleSaveSystem.prepareResume();
        app.notification.emit(AppEventType.GAME_BATTLE_WINDOW);
    }

    /** 放弃局内存档并进入战斗准备界面 */
    private async abandonBattleSave() {
        app.battleSaveSystem.abandonSave();
        await this.refreshStartButton();
        await this.openIndependentWindow(AppEventType.GAME_BATTLE_PREP_WINDOW);
    }

    /** 刷新开始按钮的存档状态 */
    private async refreshStartButton() {
        const hasUsableSave = await app.battleSaveSystem.hasUsableSave();
        if (!this.isValid) {
            return;
        }
        /** 开始按钮背景图片路径 */
        const startButtonImagePath = hasUsableSave
            ? 'img/img_start_jxzd/spriteFrame'
            : 'img/img_start_startGame/spriteFrame';
        /** 开始按钮背景图片 */
        const startButtonSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            startButtonImagePath,
            SpriteFrame,
            'startWindow',
        );
        if (!this.isValid) {
            return;
        }
        /** 开始按钮背景组件 */
        const startButtonBackground = this.views['startBtn'].getChildByName('bg').getComponent(Sprite);
        startButtonBackground.spriteFrame = startButtonSpriteFrame;
    }

    // 点击设置
    public onClickSetting() {
        if (!this.consumeOpenActionClick('setting')) {
            return;
        }
        app.notification.emit(AppEventType.GAME_OPEN_SETTING_EVENT, {
            source: 'home',
            pauseGame: false,
            resumeGameOnClose: false,
        });
    }

    /**更新持有金币*/
    public updateGold() {
        if (!this._goldText) {
            this._goldText = this.views['gold'].getChildByName('txt').getComponent(Label);
        }
        this._goldText.string = app.userModel.gold.toString();
    }

    /** 刷新任务可领取奖励红点 */
    private refreshTaskRedPoint() {
        this.views['red'].active = app.taskSystem.hasClaimableTaskReward();
    }

    /**开启商店属性窗口*/
    public openShopAttributeWindow() {
        this.openIndependentWindow(AppEventType.GAME_SHOP_ATTRIBUTE_WINDOW);
    }

    /**游戏启动销毁窗口*/
    public closeStartWindow() {
        app.audioMgr.cancelStartAudioThenBgm();
        this.closeSelf();
    }

    protected onDestroy() {
        app.uiMgr.unregisterStartMainNode(this.views['main']);
        super.onDestroy();
    }

    /**开启任务系统窗口*/
    public openTaskWindow() {
        this.openIndependentWindow(AppEventType.GAME_TASK_WINDOW);
    }

    /**开启英雄系统窗口*/
    public openHeroWindow() {
        this.openIndependentWindow(AppEventType.GAME_HERO_WINDOW);
    }

    /**开启头像选择窗口*/
    public openHeadSelectWindow() {
        this.openIndependentWindow(AppEventType.GAME_HEAD_SELECT_WINDOW);
    }

    /**开启侧边栏奖励窗口*/
    public openRewardWindow() {
        if (!this.consumeOpenActionClick('gift')) {
            return;
        }
        app.uiMgr.showWindow(AppEventType.GAME_ENTRY_REWARD_WINDOW);
    }

    /** 消耗一次打开类按钮点击 */
    private consumeOpenActionClick(buttonKey: string) {
        /** 当前时间戳 */
        const nowTime = Date.now();
        /** 上一次点击时间戳 */
        const lastClickTime = this._buttonClickTimeMap[buttonKey];
        if (typeof lastClickTime === 'number') {
            if (nowTime - lastClickTime < this._repeatClickIntervalMs) {
                return false;
            }
        }
        this._buttonClickTimeMap[buttonKey] = nowTime;
        return true;
    }

    /** 打开启动页独立窗口 */
    private async openIndependentWindow(eventName: AppEventType) {
        if (!this.consumeOpenActionClick('independentWindow')) {
            return;
        }
        if (this._isIndependentWindowOpening) {
            return;
        }

        this._isIndependentWindowOpening = true;
        try {
            await app.uiMgr.showWindow(eventName);
        }
        finally {
            this._isIndependentWindowOpening = false;
        }
    }
} 
