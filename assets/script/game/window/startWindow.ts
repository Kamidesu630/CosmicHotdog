import { _decorator, BlockInputEvents, Canvas, Color, director, instantiate, isValid, Label, Node, Prefab, RichText, screen, Sprite, SpriteFrame, tween, UITransform, Vec3 } from 'cc';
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

    /** 可选择的游戏模式及显示名称 */
    private readonly _modeList: { mode: BattleMode; label: string }[] = [
        { mode: BattleMode.NORMAL, label: '普通模式' },
        { mode: BattleMode.ENDLESS, label: '无尽模式' },
    ];

    /** 当前选中模式在列表中的索引 */
    private _modeIndex: number = 0;

    /** 开始按钮图片刷新序号 */
    private _startButtonRefreshVersion: number = 0;

    /** 当前居中的模式文字节点 */
    private _currentModeText: Node = null;

    /** 等待滑入的模式文字节点 */
    private _standbyModeText: Node = null;

    /** 模式文字是否正在切换 */
    private _isModeSwitching: boolean = false;

    /**缓存金币文本组件*/
    private _goldText: Label = null;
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

    /** 角色大立绘刷新序号 */
    private _heroBigSpineRefreshVersion: number = 0;

    /** 角色头像刷新序号 */
    private _heroHeadIconRefreshVersion: number = 0;

    constructor(){
        super();
        this.views["setting"] = null;
        this.views["startBtn"] = null;
        this.views['startBtn_2'] = null;
        this.views["endless"] = null;
        this.views['modeText_1'] = null;
        this.views['modeText_2'] = null;
        this.views['rightModeArrow'] = null;
        this.views['leftModeArrow'] = null;

        this.views['gold'] = null;
        this.views['btn'] = null;
        this.views['physical'] = null;

        this.views['task'] = null;
        this.views['hero'] = null;
        this.views['stats'] = null;
        this.views['setting'] = null;
        this.views['task'] = null;
        this.views['gift'] = null;
        this.views['rank'] = null;
        this.views['main'] = null;
        this.views['equip'] = null;
        this.views['backpack'] = null;
        this.views['shop'] = null;
        this.views['dailyCheckIn'] = null;
        this.views['gameCircle'] = null;

        this.views['headIcon'] = null;
        this.views['novice'] = null;

    }

    public initUI(data?: any) {
        super.initUI(data);
        this.addListener(data);
    }
    
    private addListener(data?:any){
        this._dailySignRed = this.views['dailyCheckIn'].getChildByName('btn').getChildByName('red');
        this.bindClickEvent(this.views['setting'], this.onClickSetting,true);
        this.bindClickEvent(this.views["startBtn"],this.onClickStart,true);
        this.bindClickEvent(this.views['startBtn_2'], this.openEndlessMode, true);
        this.refreshEndlessEntryCount();
        this.bindClickEvent(this.views['stats'], this.openShopAttributeWindow,true);
        this.bindClickEvent(this.views['task'], this.openTaskWindow,true);
        this.bindClickEvent(this.views['hero'], this.openHeroWindow,true);
        this.bindClickEvent(this.views['rank'], this.openRankWindow,true);
        this.bindClickEvent(this.views['equip'], this.openEquipWindow,true);
        this.bindClickEvent(this.views['backpack'], this.openBackpackWindow,true);
        this.bindClickEvent(this.views['shop'], this.openShopWindow,true);
        this.bindClickEvent(this.views['dailyCheckIn'], this.openDailyCheckInWindow, true);
        this.initGiftButtonState();
        this.initGameCircle();
        this.bindClickEvent(this.views['headIcon'], this.openHeadSelectWindow,true);
        this.bindClickEvent(this.views['btn'], this.showGoldRewardWindow,true);
        this.bindClickEvent(this.views['rightModeArrow'], this.switchToNextMode,true);
        this.bindClickEvent(this.views['leftModeArrow'], this.switchToPrevMode,true);
        this._currentModeText = this.views['modeText_2'];
        this._standbyModeText = this.views['modeText_1'];
        app.notification.on(AppEventType.GAME_BATTLE_WINDOW, this.closeStartWindow, this);
        app.notification.on(AppEventType.GAME_UPDATE_GOLD, this.updateGold, this);
        app.notification.on(AppEventType.UPDATE_HERO_DISPLAY_EVENT, this.refreshHeroBigSpine, this);
        app.notification.on(AppEventType.UPDATE_HERO_DISPLAY_EVENT, this.refreshHeroHeadIcon, this);
        app.notification.on(AppEventType.UPDATE_TASK_PROGRESS_EVENT, this.refreshTaskRedPoint, this);
        app.notification.on(AppEventType.UPDATE_DAILY_SIGN_EVENT, this.refreshDailySignRedPoint, this);
        app.notification.on(AppEventType.UPDATE_LEVEL_RECORD_EVENT, this.refreshFeatureLocks, this);
        app.timeMgr.registerSecondTick(this._dailySignTick);
        this.updateGold();
        this.refreshFeatureLocks();
        this.refreshTaskRedPoint();
        this.views['physical'].addComponent(PhyscialUpdate).initUI();
        app.uiMgr.registerStartMainNode(this.views['main']);
        this.refreshModeSelection();
        this.refreshHeroBigSpine();
        this.refreshHeroHeadIcon();
        this.playBgm();
        // 等本帧布局适配完成后，再使用功能按钮的实际世界坐标。
        this.scheduleOnce(() => {
            this.showFeatureTutorials().catch(error => {
                console.error('[StartWindow] 功能解锁引导展示失败', error);
            });
        });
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
            await this.openIndependentWindow(AppEventType.GAME_RANK_WINDOW);
        } finally {
            this._isRankProfileAuthorizing = false;
        }
    }

    /** 向右侧模式切换 */
    public switchToNextMode() {
        this.animateModeSwitch(1);
    }

    /** 向左侧模式切换 */
    public switchToPrevMode() {
        this.animateModeSwitch(-1);
    }

    /** 按箭头方向滑动切换模式文字 */
    private animateModeSwitch(direction: number) {
        /** 切换后的模式索引 */
        const nextModeIndex = this._modeIndex + direction;
        if (this._isModeSwitching || nextModeIndex < 0 || nextModeIndex >= this._modeList.length) {
            return;
        }
        this._isModeSwitching = true;
        this.views['leftModeArrow'].active = false;
        this.views['rightModeArrow'].active = false;
        this._standbyModeText.getComponent(Label).string = this._modeList[nextModeIndex].label;
        this._standbyModeText.setPosition(direction * 180, this._standbyModeText.position.y, this._standbyModeText.position.z);
        tween(this._currentModeText)
            .to(0.3, { position: new Vec3(-direction * 180, this._currentModeText.position.y, this._currentModeText.position.z) },{easing: 'sineOut'})
            .start();
        tween(this._standbyModeText)
            .to(0.3, { position: new Vec3(0, this._standbyModeText.position.y, this._standbyModeText.position.z) },{easing: 'sineOut'})
            .call(() => {
                /** 切换前居中的模式文字节点 */
                const previousModeText = this._currentModeText;
                this._currentModeText = this._standbyModeText;
                this._standbyModeText = previousModeText;
                this._modeIndex = nextModeIndex;
                this._isModeSwitching = false;
                this.refreshModeSelection();
            })
            .start();
    }

    /** 刷新当前模式的文字、箭头和开始按钮 */
    private refreshModeSelection() {
        this._currentModeText.getComponent(Label).string = this._modeList[this._modeIndex].label;
        this.views['leftModeArrow'].active = this._modeIndex > 0;
        this.views['rightModeArrow'].active = this._modeIndex < this._modeList.length - 1;
        this.refreshStartButton();
    }

    /** 按当前选中的模式开始游戏 */
    private onClickStart() {
        if (this._isModeSwitching) {
            return;
        }
        switch (this._modeList[this._modeIndex].mode) {
            case BattleMode.NORMAL:
                return this.openSceleMap();
            case BattleMode.ENDLESS:
                return this.openEndlessMode();
            default:
                throw new Error(`[StartWindow] 不支持的游戏模式: ${this._modeList[this._modeIndex].mode}`);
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
        if (app.userModel.equipment.getWeaponLoadout(app.userModel.useHeroId).entryId === 0) {
            /** 无尽新局使用相同的未装备确认，续局直接恢复原有构筑 */
            const confirmData: TipsPopUpWindowData = {
                title: '提示',
                content: '当前角色未装备武器，是否仍要进入游戏？',
                confirmType: TipsPopUpConfirmType.NORMAL,
                onConfirm: () => this.enterNewEndlessBattle(),
                onCancel: () => {},
            };
            await app.uiMgr.showUniqueWindow(AppEventType.GAME_TIPS_POP_UP_WINDOW, confirmData);
            return;
        }
        await this.enterNewEndlessBattle();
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

    /** 富文本统一加粗、白字和两像素黑描边，仅次数使用橙色。 */
    private refreshEndlessEntryCount() {
        this._endlessFreeRemainCount = app.userModel.endlessFreeRemainCount;
        this.views['startBtn_2'].getChildByName('txt').getComponent(RichText).string =
            `<b><outline color=#000000 width=2><color=#FFFFFF>（今日免费次数<color=#FFA300>${this._endlessFreeRemainCount}/1</color>）</color></outline></b>`;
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
        /** 本次刷新对应的模式索引 */
        const modeIndex = this._modeIndex;
        const hasUsableSave = await app.battleSaveSystem.hasUsableSave(this._modeList[modeIndex].mode);
        if (!this.isValid || refreshVersion !== this._startButtonRefreshVersion) {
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
        if (!this.isValid || refreshVersion !== this._startButtonRefreshVersion) {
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
        this.views['task'].getChildByName('btn').getChildByName('red').active = app.taskSystem.hasClaimableTaskReward();
    }

    /** 按通关进度刷新功能入口的锁图标与颜色 */
    private refreshFeatureLocks() {
        /** 当前历史最高通关编号 */
        const highestClearedMapId = app.userModel.highestClearedMapId;
        for (const feature of Object.keys(FEATURE_UNLOCK_MAP_IDS)) {
            /** 当前功能入口 */
            const entry = this.views[feature];
            /** 功能是否尚未解锁 */
            const locked = highestClearedMapId < FEATURE_UNLOCK_MAP_IDS[feature];
            /** 入口按钮图片节点 */
            const button = entry.getChildByName('btn');
            /** 当前入口展示颜色 */
            const color = locked ? FEATURE_LOCKED_COLOR : Color.WHITE;
            entry.getChildByName('lock').active = locked;
            button.getComponent(Sprite).color = color;
            button.getChildByName('icon').getComponent(Sprite).color = color;
            button.getChildByName('txt').getComponent(Sprite).color = color;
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

