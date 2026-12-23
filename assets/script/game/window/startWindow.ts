import { LobbyPage } from './lobbyPage';
import { LobbyPortrait } from './lobbyPortrait';
import { _decorator, BlockInputEvents, Canvas, Color, director, instantiate, isValid, Node, Prefab, screen, Sprite, UITransform, Vec3 } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { endlessModeRules } from '../battle/systems/spawn/endlessModeRules';
import { AppEventType } from '../../appEventType';
import { TipsPopUpConfirmType, TipsPopUpWindowData } from './tipsPopUpWindow';
import { PhyscialUpdate } from '../common/physcialUpdate';
import { RewardAdType } from './rewardAdPopUpWindow';
import { BattleMode } from '../../model/combatData';
import { HomeNoviceTutorial, HomeTutorialStep } from './homeNoviceTutorial';
import { RewardedVideoAdPlacement } from '../../framework/manager/sdkMgr';
const { ccclass } = _decorator;

/** 启动页功能入口的通关解锁编号 */
const FEATURE_UNLOCK_MAP_IDS = { hero: 3, equip: 0, stats: 2 };
/** 功能锁定时按钮、图标和文字的颜色 */
const FEATURE_LOCKED_COLOR = new Color(87, 87, 87, 255);

@ccclass('startWindow')
export class StartWindow extends BaseWindow {
    /** 微信原生游戏圈透明点击层，随启动页释放 */
    private _gameClubButton: WXGameClubButton = null;
    /** 原生按钮当前是否显示，避免重复跨端调用 */
    private _gameClubButtonVisible = false;
    /** 首次布局或窗口尺寸变化后才重新计算原生按钮坐标 */
    private _gameCirclePositionDirty = true;
    /** 需要监听遮挡变化的窗口容器 */
    private _gameCircleLayers: Node[] = [];

    /** 大厅图层 */
    private page: LobbyPage;
    /** 当前展示角色的立绘 */
    private portrait: LobbyPortrait;
    /** 续局查询序号 */
    private _startButtonRefreshVersion = 0;
    /** 签到入口的红点节点，初始化时按层级缓存 */
    private _dailySignRed: Node = null;
    /** 签到红点最近刷新日期 */
    private _dailySignDate = 0;
    /** 最近展示的无尽免费次数，共用秒级调度时只在变化后改文本。 */
    private _endlessFreeRemainCount = -1;
    /** 共用秒级调度，仅跨日时更新签到红点 */
    private readonly _dailySignTick = () => {
        if (this._dailySignDate !== app.userModel.dailySign.today) this.refreshDailySignRedPoint();
        if (this._endlessFreeRemainCount !== app.userModel.endlessFreeRemainCount) this.refreshEndlessEntryCount();
    };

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

    constructor() {
        super();
        this.views['novice'] = null;
    }

    public initUI(data?: any) {
        super.initUI(data);
        this.addListener(data);
    }
    
    private addListener(data?: unknown) {
        this.uiReady = this.createHome();
    }

    private async createHome() {
        /** 单独保留原预制体中的解锁教程层 */
        const page = this.page = await LobbyPage.mount(this, '01_Home');
        if (!isValid(this.node, true)) return false;
        /** 大厅固定图层 */
        const layers = page.layers;
        /** 其他弹窗仅遮挡立绘，保留大厅背景和入口。 */
        const main = this.views['main'] = new Node('portrait');
        main.layer = page.root.layer;
        page.root.addChild(main);
        main.setSiblingIndex(layers[19].getSiblingIndex());
        layers[19].setParent(main);
        this.views['novice'].active = true;
        this.views['novice'].setSiblingIndex(this.node.children.length - 1);
        this.views['hero'] = layers[50];
        this.views['hero'].name = 'hero';
        this.views['stats'] = layers[53];
        this.views['stats'].name = 'stats';
        this._dailySignRed = layers[31];
        this.portrait = new LobbyPortrait(page, 19, true);
        page.click(3, () => this.openHeadSelectWindow());
        page.click(12, () => this.showGoldRewardWindow());
        page.click(20, () => this.onClickSetting());
        page.click(22, () => this.openRankWindow());
        page.click(24, () => this.openTaskWindow());
        page.click(27, () => this.openBackpackWindow());
        page.click(29, () => this.openDailyCheckInWindow());
        page.click(34, () => this.openSceleMap());
        page.click(36, () => this.openEndlessMode());
        page.click(41, () => this.openShopWindow());
        page.click(44, () => this.openEquipWindow());
        page.click(50, () => this.openHeroWindow());
        page.click(53, () => this.openShopAttributeWindow());
        this.views['gameCircle'] = layers[32];
        this.initGameCircle();
        if (typeof tt !== 'undefined') {
            layers[32].active = true;
            page.click(32, () => this.openRewardWindow());
        }
        layers[33].active = layers[32].active;
        // 项目没有账号经验条与商店红点状态。
        for (const index of [7, 8, 56]) layers[index].active = false;
        page.text(6, 'Lv.' + app.userModel.level);
        this.refreshNickname();
        this.refreshEndlessEntryCount();
        app.notification.on(AppEventType.GAME_BATTLE_WINDOW, this.closeStartWindow, this);
        app.notification.on(AppEventType.GAME_UPDATE_GOLD, this.updateGold, this);
        app.notification.on(AppEventType.UPDATE_HERO_DISPLAY_EVENT, this.refreshPortrait, this);
        app.notification.on(AppEventType.UPDATE_HERO_PROFILE_EVENT, this.refreshPortrait, this);
        app.notification.on(AppEventType.UPDATE_TASK_PROGRESS_EVENT, this.refreshTaskRedPoint, this);
        app.notification.on(AppEventType.UPDATE_DAILY_SIGN_EVENT, this.refreshDailySignRedPoint, this);
        app.notification.on(AppEventType.UPDATE_LEVEL_RECORD_EVENT, this.refreshFeatureLocks, this);
        app.timeMgr.registerSecondTick(this._dailySignTick);
        this.updateGold();
        this.refreshFeatureLocks();
        this.refreshTaskRedPoint();
        this.refreshDailySignRedPoint();
        page.root.addComponent(PhyscialUpdate).initUI({ page });
        app.uiMgr.registerStartMainNode(main);
        this.refreshStartButton();
        this.refreshPortrait();
        this.playBgm();
        // 等本帧布局适配完成后，再使用功能按钮的实际世界坐标。
        this.scheduleOnce(() => {
            this.showFeatureTutorials().catch(error => {
                console.error('[StartWindow] 功能解锁引导展示失败', error);
            });
        });
        return true;
    }

    /** 仅在微信环境创建游戏圈入口，布局完成后对齐原生点击层 */
    private initGameCircle() {
        this.views['gameCircle'].active = typeof tt === 'undefined' && typeof wx !== 'undefined';
        if (!this.views['gameCircle'].active) return;
        if (typeof wx.createGameClubButton !== 'function') {
            this.views['gameCircle'].active = false;
            console.error('[StartWindow] 当前微信基础库不支持 createGameClubButton');
            return;
        }
        // 微信接口属于外部能力，创建异常或未返回实例时隐藏入口并明确报错。
        try {
            this._gameClubButton = wx.createGameClubButton({
                type: 'text',
                text: '',
                style: {
                    left: 0, top: 0, width: 0, height: 0,
                    backgroundColor: '', borderColor: '', borderWidth: 0, color: '',
                },
            });
            if (!this._gameClubButton) {
                throw new Error('微信未返回游戏圈按钮实例');
            }
        } catch (error) {
            this._gameClubButton = null;
            this.views['gameCircle'].active = false;
            console.error('[StartWindow] 创建游戏圈按钮失败', error);
            return;
        }
        this._gameClubButton.hide();
        this._gameCircleLayers = [app.uiMgr.windowNode, app.uiMgr.topWindowNode, this.views['novice']];
        for (const layer of this._gameCircleLayers) {
            layer.on(Node.EventType.CHILD_ADDED, this.onGameCircleCoverAdded, this);
            layer.on(Node.EventType.CHILD_REMOVED, this.onGameCircleCoverRemoved, this);
            for (const child of layer.children) {
                child.on(Node.EventType.ACTIVE_IN_HIERARCHY_CHANGED, this.queueGameCircleRefresh, this);
            }
        }
        this.views['gameCircle'].on(Node.EventType.ACTIVE_IN_HIERARCHY_CHANGED, this.queueGameCircleRefresh, this);
        screen.on('window-resize', this.onGameCircleWindowResize, this);
        this.queueGameCircleRefresh();
    }

    /** 新窗口创建时立即隐藏原生层，防止入场期间穿透点击 */
    private onGameCircleCoverAdded(child: Node) {
        child.on(Node.EventType.ACTIVE_IN_HIERARCHY_CHANGED, this.queueGameCircleRefresh, this);
        this.queueGameCircleRefresh();
    }

    /** 窗口移除后等待层级更新，再恢复入口 */
    private onGameCircleCoverRemoved(child: Node) {
        // 销毁触发的移除由引擎清理事件，仅对仍存活的移出节点主动解绑。
        if (isValid(child, true)) {
            child.off(Node.EventType.ACTIVE_IN_HIERARCHY_CHANGED, this.queueGameCircleRefresh, this);
        }
        this.queueGameCircleRefresh();
    }

    /** 合并同帧的窗口、显隐和尺寸变化，避免逐帧检查 */
    private queueGameCircleRefresh() {
        if (this._gameClubButton !== null) {
            this.hideGameCircle();
            this.unschedule(this.refreshGameCircle);
            this.scheduleOnce(this.refreshGameCircle);
        }
    }

    /** 原生层仅在显示状态实际变化时隐藏 */
    private hideGameCircle() {
        if (this._gameClubButtonVisible) {
            this._gameClubButton.hide();
            this._gameClubButtonVisible = false;
        }
    }

    /** 屏幕尺寸改变后，等待布局完成再更新点击区域 */
    private onGameCircleWindowResize() {
        this._gameCirclePositionDirty = true;
        this.queueGameCircleRefresh();
    }

    /** 按实际相机投影和微信窗口尺寸更新游戏圈点击区域 */
    private refreshGameCircle() {
        // 原生层独立于 Cocos 显隐，停用期间及教程加载期间必须保持隐藏。
        if (!this.enabledInHierarchy || !this.views['gameCircle'].activeInHierarchy
            || this.views['novice'].children.length > 0
            || this.views['novice'].getComponent(BlockInputEvents) !== null) return;
        /** 启动页通过常驻窗口流程创建，以整个常驻层判断上方遮挡 */
        const homeWindow = app.uiMgr.residentWindowNode;
        /** 启动页在窗口层中的顺序 */
        const homeIndex = homeWindow.getSiblingIndex();
        /** 启动页上方是否存在可见窗口 */
        const covered = this._gameCircleLayers[0].children.some(child => child.activeInHierarchy && child.getSiblingIndex() > homeIndex)
            || this._gameCircleLayers[1].children.some(child => child.activeInHierarchy);
        if (covered) return;
        if (this._gameCirclePositionDirty) {
            this.updateGameCirclePosition();
            this._gameCirclePositionDirty = false;
        }
        if (!this._gameClubButtonVisible) {
            this._gameClubButton.show();
            this._gameClubButtonVisible = true;
        }
    }

    /** 仅布局变化时换算坐标，普通弹窗开关不读取同步系统信息或重写样式 */
    private updateGameCirclePosition() {
        /** 游戏圈节点的布局尺寸 */
        const transform = this.views['gameCircle'].getComponent(UITransform);
        /** 渲染当前界面的相机 */
        const camera = director.getScene().getChildByName('Canvas').getComponent(Canvas).cameraComponent;
        /** 按节点锚点计算的屏幕左下角 */
        const bottomLeft = camera.worldToScreen(transform.convertToWorldSpaceAR(new Vec3(
            -transform.anchorX * transform.width, -transform.anchorY * transform.height, 0,
        )));
        /** 按节点锚点计算的屏幕右上角 */
        const topRight = camera.worldToScreen(transform.convertToWorldSpaceAR(new Vec3(
            (1 - transform.anchorX) * transform.width, (1 - transform.anchorY) * transform.height, 0,
        )));
        /** 微信逻辑窗口尺寸 */
        const systemInfo = wx.getSystemInfoSync();
        /** 相机投影使用的实际窗口像素尺寸 */
        const windowSize = screen.windowSize;
        this._gameClubButton.style.left = Math.round(bottomLeft.x / windowSize.width * systemInfo.windowWidth);
        this._gameClubButton.style.top = Math.round((1 - topRight.y / windowSize.height) * systemInfo.windowHeight);
        this._gameClubButton.style.width = Math.round((topRight.x - bottomLeft.x) / windowSize.width * systemInfo.windowWidth);
        this._gameClubButton.style.height = Math.round((topRight.y - bottomLeft.y) / windowSize.height * systemInfo.windowHeight);
    }

    /** 启动页恢复显示后重新对齐原生按钮 */
    protected onEnable() {
        this.queueGameCircleRefresh();
    }

    /** 启动页停用时立即隐藏微信原生层 */
    protected onDisable() {
        this.hideGameCircle();
    }

    /** 每次进入启动界面检查存档，包含重启后首次进入及战斗结束后的进入 */
    private async showFeatureTutorials() {
        /** 按天赋、角色依次检查，装备初始开放不再展示解锁引导 */
        const candidates: HomeTutorialStep[] = [
            { flag: 1, target: this.views['stats'], text: '解锁新的天赋系统了，可以使用勾玉升级并强化角色属性',
                open: () => app.uiMgr.showWindow(AppEventType.GAME_TALENT_WINDOW) },
            { flag: 2, target: this.views['hero'], text: '解锁新角色了，快去切换角色体验下新角色的技能效果吧',
                open: () => app.uiMgr.showWindow(AppEventType.GAME_HERO_WINDOW) },
        ];
        /** 仅保留达到解锁关卡且从未展示的教程 */
        const steps = candidates.filter(step => app.userModel.highestClearedMapId >= FEATURE_UNLOCK_MAP_IDS[step.target.name]
            && !app.userModel.hasShownHomeTutorial(step.flag));
        if (steps.length === 0) return;
        /** 加载期间阻止先打开其他界面，避免教程在遮挡状态下被记为已展示 */
        const inputBlocker = this.views['novice'].addComponent(BlockInputEvents);
        this.queueGameCircleRefresh();
        try {
            /** 按需加载公共分包的启动界面引导预制体 */
            const prefab = await app.loadResMgr.loadAsset<Prefab>('prefab/noviceTipsWindow_2', Prefab, 'commonWindow');
            // 异步加载期间可能因外部流程切换而销毁启动界面。
            if (!isValid(this.node, true)) return;
            /** 本次进入启动界面共用的引导实例 */
            const tutorial = instantiate(prefab);
            this.views['novice'].addChild(tutorial);
            tutorial.addComponent(HomeNoviceTutorial).initUI({ steps, homeMain: this.views['main'] });
        } finally {
            if (isValid(inputBlocker, true)) inputBlocker.destroy();
            if (isValid(this.node, true)) this.queueGameCircleRefresh();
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
                await app.douyinRankMgr.openRank();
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
            this.refreshNickname();
            await this.openIndependentWindow(AppEventType.GAME_RANK_WINDOW);
        } finally {
            this._isRankProfileAuthorizing = false;
        }
    }

    /** 未授权资料时不显示虚构账号编号 */
    private refreshNickname() {
        /** 当前平台授权资料 */
        const profile = app.iaaMgr.getAuthorizedUserProfile();
        this.page.text(5, profile === null ? '幸存者' : Array.from(profile.nickname).slice(0, 9).join(''));
    }

    /** 头像选择与主动出战都通过展示事件更新 */
    private refreshPortrait() {
        /** 保留原项目的独立头像选择能力 */
        const heroId = app.userModel.displayHeroId;
        this.page.sprite(2, heroId === 1 ? 'airborne_face' : 'marine_face');
        this.portrait.refresh(heroId);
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
        if (!this.consumeOpenActionClick('startBtn')) {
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
            await this.startNewEndlessBattle();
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
    private async abandonEndlessBattleSave() {
        app.battleSaveSystem.abandonSave(BattleMode.ENDLESS);
        await this.startNewEndlessBattle();
    }

    /** 使用当前出战角色开始新的无尽模式战斗 */
    private async startNewEndlessBattle() {
        /** 先确认当前角色与装备，确认后才检查免费次数或询问广告。 */
        const confirmData: TipsPopUpWindowData = {
            title: '出战确认',
            content: app.userModel.equipment.getWeaponLoadout(app.userModel.useHeroId).entryId === 0
                ? '当前角色未装备武器，是否使用当前装备、角色出战？无尽模式中无法更换装备。'
                : '是否使用当前装备、角色出战？无尽模式中无法更换装备。',
            confirmType: TipsPopUpConfirmType.NORMAL,
            onConfirm: () => this.enterNewEndlessBattle(),
            onCancel: () => {},
        };
        await app.uiMgr.showUniqueWindow(AppEventType.GAME_TIPS_POP_UP_WINDOW, confirmData);
    }

    /** 新局统一检查次数，续局不会经过此入口。 */
    private async enterNewEndlessBattle() {
        if (app.combatData.isBattleFlowActive) return;
        if (app.userModel.endlessFreeRemainCount > 0) {
            this.beginNewEndlessBattle(app.userModel.dailySign.today);
            return;
        }
        /** 免费次数用尽时明确询问广告，不自动播放。 */
        const data: TipsPopUpWindowData = {
            title: '提示', content: '是否观看广告进入？', confirmType: TipsPopUpConfirmType.REWARDED_AD,
            onConfirm: () => this.enterEndlessBattleByAd(), onCancel: () => {},
        };
        app.sdkMgr.trackRewardedVideoAdPlacementShow(RewardedVideoAdPlacement.ENDLESS_ENTRY);
        await app.uiMgr.showUniqueWindow(AppEventType.GAME_TIPS_POP_UP_WINDOW, data);
    }

    /** 完整观看后只授权本次新局，取消或失败均保留在启动页。 */
    private async enterEndlessBattleByAd() {
        if (this._isStartButtonOpening || app.combatData.isBattleFlowActive) return;
        this._isStartButtonOpening = true;
        try {
            /** 广告属于外部异步输入，返回时确认仍是当前有效页面。 */
            const rewarded = await app.sdkMgr.playRewardedVideo(RewardedVideoAdPlacement.ENDLESS_ENTRY);
            if (!rewarded || !this.isValid || app.combatData.isBattleFlowActive) return;
            this.beginNewEndlessBattle();
        } finally {
            this._isStartButtonOpening = false;
        }
    }

    /** 已获免费或广告授权后才清理旧局，并把扣次日期交给战斗加载流程。 */
    private beginNewEndlessBattle(freeEntryDate?: number) {
        if (app.combatData.isBattleFlowActive) return;
        app.combatData.battleMode = BattleMode.ENDLESS;
        app.combatData.mapId = endlessModeRules.getDailyMapId(app.userModel.dailySign.today);
        app.battleSaveSystem.clearSave(BattleMode.ENDLESS);
        app.notification.emit(AppEventType.GAME_BATTLE_WINDOW, freeEntryDate === undefined ? undefined : { endlessFreeEntryDate: freeEntryDate });
    }

    /** 免费次数与无尽入口分开显示 */
    private refreshEndlessEntryCount() {
        this._endlessFreeRemainCount = app.userModel.endlessFreeRemainCount;
        this.page.text(39, this._endlessFreeRemainCount + '/1');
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
        /** 本次开始按钮图片刷新序号 */
        const refreshVersion = ++this._startButtonRefreshVersion;
        /** 普通模式与无尽模式使用独立入口 */
        const saved = await app.battleSaveSystem.hasUsableSave(BattleMode.NORMAL);
        if (isValid(this.node, true) && refreshVersion === this._startButtonRefreshVersion) {
            this.page.text(35, saved ? '继续战斗' : '开始战斗');
        }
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
        this.page.text(11, app.userModel.gold);
    }

    /** 刷新任务可领取奖励红点 */
    private refreshTaskRedPoint() {
        this.page.layers[26].active = app.taskSystem.hasClaimableTaskReward();
    }

    /** 未开放入口使用灰色图标，点击展示具体解锁关卡 */
    private refreshFeatureLocks() {
        for (const [index, mapId] of [[51, FEATURE_UNLOCK_MAP_IDS.hero], [54, FEATURE_UNLOCK_MAP_IDS.stats]]) {
            this.page.layers[index].getComponent(Sprite).color =
                app.userModel.highestClearedMapId < mapId ? FEATURE_LOCKED_COLOR : Color.WHITE;
        }
    }

    /** 未解锁功能点击后显示配置中的具体关卡编号 */
    private showFeatureUnlockTip(mapId: number) {
        /** 解锁要求对应的地图配置 */
        const mapData = app.dataConfig.getTable<Record<string, { bigLevel: number; smallLevel: number }>>('mapData')[String(mapId)];
        app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, `需要通关${mapData.bigLevel}-${mapData.smallLevel}解锁`);
    }

    /** 有待领取奖励才显示，关闭签到弹窗不会清除红点 */
    private refreshDailySignRedPoint() {
        this._dailySignDate = app.userModel.dailySign.today;
        this._dailySignRed.active = app.userModel.dailySign.rewards.some(reward =>
            app.userModel.dailySign.getStatus(reward.day) === 'claimable');
    }

    /** 开启账号天赋加点窗口 */
    public openShopAttributeWindow() {
        if (app.userModel.highestClearedMapId < FEATURE_UNLOCK_MAP_IDS.stats) {
            this.showFeatureUnlockTip(FEATURE_UNLOCK_MAP_IDS.stats);
            return;
        }
        this.openIndependentWindow(AppEventType.GAME_TALENT_WINDOW);
    }

    /** 打开每日签到窗口 */
    private openDailyCheckInWindow() {
        app.uiMgr.showUniqueWindow(AppEventType.GAME_DAILY_CHECK_IN_WINDOW).catch(error => {
            console.error('[StartWindow] 每日签到窗口打开失败', error);
        });
    }

    /** 打开每日道具商城 */
    public openShopWindow() {
        this.openIndependentWindow(AppEventType.GAME_SHOP_WINDOW);
    }

    /**游戏启动销毁窗口*/
    public closeStartWindow() {
        this.hideGameCircle();
        app.audioMgr.cancelStartAudioThenBgm();
        this.closeSelf();
    }

    protected onDestroy() {
        if (this._gameClubButton !== null) {
            this.unschedule(this.refreshGameCircle);
            screen.off('window-resize', this.onGameCircleWindowResize, this);
            // Cocos 先销毁子节点再销毁组件，已释放节点的事件由引擎清理。
            if (isValid(this.views['gameCircle'], true)) {
                this.views['gameCircle'].off(Node.EventType.ACTIVE_IN_HIERARCHY_CHANGED, this.queueGameCircleRefresh, this);
            }
            for (const layer of this._gameCircleLayers) {
                if (isValid(layer, true)) {
                    layer.off(Node.EventType.CHILD_ADDED, this.onGameCircleCoverAdded, this);
                    layer.off(Node.EventType.CHILD_REMOVED, this.onGameCircleCoverRemoved, this);
                    for (const child of layer.children) {
                        if (isValid(child, true)) {
                            child.off(Node.EventType.ACTIVE_IN_HIERARCHY_CHANGED, this.queueGameCircleRefresh, this);
                        }
                    }
                }
            }
            this._gameClubButton.destroy();
            this._gameClubButton = null;
            this._gameClubButtonVisible = false;
        }
        app.timeMgr.unregisterSecondTick(this._dailySignTick);
        app.uiMgr.unregisterStartMainNode(this.views['main']);
        super.onDestroy();
    }

    /**开启任务系统窗口*/
    public openTaskWindow() {
        this.openIndependentWindow(AppEventType.GAME_TASK_WINDOW);
    }

    /**开启英雄系统窗口*/
    public openHeroWindow() {
        if (app.userModel.highestClearedMapId < FEATURE_UNLOCK_MAP_IDS.hero) {
            this.showFeatureUnlockTip(FEATURE_UNLOCK_MAP_IDS.hero);
            return;
        }
        this.openIndependentWindow(AppEventType.GAME_HERO_WINDOW);
    }

    /**开启装备系统窗口*/
    public openEquipWindow() {
        this.openIndependentWindow(AppEventType.GAME_EQUIP_WINDOW);
    }

    /** 打开玩家实际拥有物品的局外背包 */
    public openBackpackWindow() {
        this.openIndependentWindow(AppEventType.GAME_TEMP_BACKPACK_POP_WINDOW, { mode: 'home' });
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
    private async openIndependentWindow(eventName: AppEventType, data?: unknown) {
        if (!this.consumeOpenActionClick('independentWindow')) {
            return;
        }
        if (this._isIndependentWindowOpening) {
            return;
        }

        this._isIndependentWindowOpening = true;
        try {
            await app.uiMgr.showWindow(eventName, data);
        }
        catch (error) {
            console.error(`[StartWindow] 独立窗口打开失败: eventName=${eventName}`, error);
        }
        finally {
            this._isIndependentWindowOpening = false;
        }
    }
} 

