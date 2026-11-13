import app from '../../app';

/** 激励视频广告位枚举 */
export enum RewardedVideoAdPlacement {
    /** 复活 */
    REVIVE = 1,
    /** 体力 */
    PHYSICAL = 2,
    /** 等级 未实际 */
    LEVEL = 3,
    /** 金币 */
    GOLD = 4,
    /** 加时 */
    ADD_TIME = 5,
    /** 多倍领取 */
    MULTIPLIER_RECEIVE = 10,
    /** 获得礼包 */
    GET_GIFT = 13,
    /** 无尽免费次数用尽后的广告入场 */
    ENDLESS_ENTRY = 24,
    /** 词条刷新 */
    REFRESH = 25,
    /** 重置刷新，用于商店整批商品刷新 */
    RESET = 32,
    /** 扫荡 */
    SWEEP = 35,
    /** 每日限购 */
    DAILY_LIMIT = 36,
    /** 其他 */
    OTHER = 68,
}

/** 小游戏 SDK 管理器 */
export class SdkMgr {
    /** 当前平台的小游戏 SDK 实例 */
    private _sdk: MiniGameSdk = null;

    /** SDK 初始化与登录是否均已完成 */
    private _isSdkReady = false;

    /** 等待 SDK 就绪的新手引导开始事件 */
    private _pendingTutorialStart = false;

    /** 等待 SDK 就绪的新手引导结束事件 */
    private _pendingTutorialFinish = false;

    /** 广告id */
    private _auditID: string = 'ad_id';

    /** 当前最小循环关卡内完整观看的激励广告次数 */
    private _currentLevelRewardedAdCount: number = 0;
    /** 无尽对外统一使用的关卡编号，不改变实际地图编号。 */
    private readonly _endlessReportLevelId = 999;
    /** 无尽第四百二十波对应百分之百进度。 */
    private readonly _endlessReportMaxWave = 420;

    /** GM 无广告模式是否开启 */
    private _isGmNoAdMode: boolean = false;

    /** 微信待验证分享结果回调 */
    private _wechatShareResolve: ((isShared: boolean) => void) = null;

    /** 微信待验证分享是否已进入后台 */
    private _hasWechatShareHidden: boolean = false;

    /** 微信分享进入后台的时间戳 */
    private _wechatShareHideTimeMs: number = 0;

    /** 微信分享最短后台停留时间（毫秒） */
    private readonly _wechatShareMinBackgroundMs: number = 2000;

    /** 微信分享结果等待超时（毫秒） */
    private readonly _wechatShareResultTimeoutMs: number = 60000;

    /** 微信分享结果等待计时器 */
    private _wechatShareResultTimer: ReturnType<typeof setTimeout> = null;

    /** 初始化当前小游戏平台 SDK 并完成登录 */
    public init() {
        if (typeof tt !== 'undefined') {
            this._sdk = new tt.hgSdk();
            this._auditID = '14d8hjembc2l111rl4';
        } else if (typeof wx !== 'undefined') {
            this._sdk = new wx.hgSdk();
            this._auditID = 'adunit-ac7fcba315934c37';
            this.bindWechatShareLifecycle();
        }

        if (this._sdk) {
            this._sdk.init((res) => {
                if (res.status === 0) {
                    this._sdk.login(() => {
                        console.log('小游戏 SDK 登录成功');
                        this._isSdkReady = true;
                        this.flushTutorialReports();
                    });
                } else {
                    console.warn('[SdkMgr] 小游戏 SDK 初始化失败', res);
                }
            });
        }
    }
    
    /** 上报进入关卡行为，可传入存档恢复的广告完整观看次数 */
    public trackLevelEnter(levelId: number, rewardedAdCount: number = 0) {
        levelId = this.getReportLevelId(levelId);
        this._currentLevelRewardedAdCount = Math.max(0, rewardedAdCount | 0);
        this.track('LEVEL_ENTER', {
            enter_level_id: this.getLevelProgress(levelId),
            level_id: levelId,
            coin_amount: app.userModel.gold,
            stamina_value: app.userModel.physical.physical,
        });
        app.iaaMgr.reportEnterLevelLog(levelId).catch((error) => {
            console.warn(`[SdkMgr] 进入关卡日志上报失败: levelId=${levelId}`, error);
        });
    }

    /** 上报关卡失败行为 */
    public trackLevelLose(levelId: number, duration: number) {
        this.trackLevelResult('LEVEL_LOSE', levelId, duration);
    }

    /** 上报中途退出关卡行为 */
    public trackLevelExit(levelId: number, duration: number) {
        this.trackLevelResult('LEVEL_EXIT', levelId, duration);
    }

    /** 上报放弃局内存档的关卡退出行为 */
    public trackSavedLevelExit(
        levelId: number,
        duration: number,
        currentWave: number,
        battleGoldGain: number,
        rewardedAdCount: number,
    ) {
        this.trackLevelResult(
            'LEVEL_EXIT',
            levelId,
            duration,
            currentWave,
            battleGoldGain,
            rewardedAdCount,
            false,
        );
    }

    /** 上报关卡通关行为 */
    public trackLevelPass(levelId: number, duration: number) {
        this.trackLevelResult('LEVEL_PASS', levelId, duration);
    }

    /** 上报第一关战斗就绪的新手引导开始行为 */
    public trackTutorialStart() {
        if (app.userModel.hasReportedTutorialStart) return;
        this._pendingTutorialStart = true;
        this.flushTutorialReports();
    }

    /** 上报第一关结算的新手引导结束行为 */
    public trackTutorialFinish() {
        if ((!app.userModel.hasReportedTutorialStart && !this._pendingTutorialStart)
            || app.userModel.hasReportedTutorialFinish) return;
        this._pendingTutorialFinish = true;
        this.flushTutorialReports();
    }

    /** SDK 就绪后按开始、结束顺序上报，并固化已上报状态 */
    private flushTutorialReports() {
        if (this._isSdkReady) {
            if (this._pendingTutorialStart) {
                this._sdk.track('TUTORIAL_START', {});
                app.userModel.markTutorialStartReported();
                this._pendingTutorialStart = false;
            }
            if (this._pendingTutorialFinish) {
                this._sdk.track('TUTORIAL_FINISH', {});
                app.userModel.markTutorialFinishReported();
                this._pendingTutorialFinish = false;
            }
        }
    }

    /** 播放指定广告位的激励视频 */
    public playRewardedVideo(adPlacementName: RewardedVideoAdPlacement): Promise<boolean> {
        if (this._isGmNoAdMode) {
            app.taskSystem.recordTaskProgressByAdd('rewardAdComplete', 'all', 1);
            return Promise.resolve(true);
        }
        app.audioMgr.pauseBgAudio();
        this.track('AD_CLICK', {
            ad_placement_name: adPlacementName,
        });
        /** 广告触发时所在关卡，局外广告传 0 */
        const levelId = adPlacementName === RewardedVideoAdPlacement.ENDLESS_ENTRY ? this._endlessReportLevelId
            : app.combatData.isBattleFlowActive ? this.getReportLevelId(app.combatData.mapId) : 0;
        /** 广告触发时的关卡进度百分比 */
        const rate = adPlacementName === RewardedVideoAdPlacement.ENDLESS_ENTRY ? 0 : levelId > 0 ? this.getLevelProgress(levelId) * 100 : 0;
        /** 广告位名称 */
        const placementName = adPlacementName === RewardedVideoAdPlacement.ENDLESS_ENTRY
            ? String(adPlacementName) : RewardedVideoAdPlacement[adPlacementName];
        app.iaaMgr.reportAdClickLog(levelId, placementName, rate).catch((error) => {
            console.warn(`[SdkMgr] 广告点击日志上报失败: placement=${placementName}`, error);
        });
        return new Promise((resolve) => {
            if (!this._sdk) {
                app.audioMgr.resumeBgAudio();
                resolve(false);
                return;
            }

            try {
                this._sdk.createVideoAd(this._auditID, (res) => {
                    app.audioMgr.resumeBgAudio();
                    if (levelId > 0 && res.state === 'close') {
                        app.iaaMgr.reportVideoLog(levelId, res.isEnded === true).catch((error) => {
                            console.warn(`[SdkMgr] 激励视频日志上报失败: placement=${placementName}`, error);
                        });
                    }
                    if (res.state === 'close' && res.isEnded) {
                        app.taskSystem.recordTaskProgressByAdd('rewardAdComplete', 'all', 1);
                        if (app.combatData.isBattleFlowActive) {
                            this._currentLevelRewardedAdCount = this._currentLevelRewardedAdCount + 1;
                        }
                        this.track('AD_VIDEO_FINISH', {
                            ad_placement_name: adPlacementName,
                        });
                        app.iaaMgr.recordRewardedAd().catch((error) => {
                            console.warn('[SdkMgr] 广告次数云存档同步失败', error);
                        });
                        resolve(true);
                        return;
                    }
                    resolve(false);
                });
            } catch (error) {
                app.audioMgr.resumeBgAudio();
                throw error;
            }
        });
    }

    /** 调用当前小游戏平台的分享能力 */
    public shareGame(title: string): Promise<boolean> {
        if (typeof tt !== 'undefined') {
            return this.shareDouyinGame(title);
        }
        if (typeof wx !== 'undefined') {
            return this.shareWechatGame();
        }
        console.warn('[SdkMgr] 当前平台不支持分享能力');
        return Promise.resolve(false);
    }

    /** 调用抖音小游戏分享并使用平台回调判定结果 */
    private shareDouyinGame(title: string): Promise<boolean> {
        return new Promise((resolve) => {
            tt.shareAppMessage({
                title,
                templateId: app.gameRulesConfig.templateId,
                query: '',
                success: () => {
                    resolve(true);
                },
                fail: (error) => {
                    console.warn('[SdkMgr] 抖音分享失败', error);
                    resolve(false);
                },
            });
        });
    }

    /** 使用 SDK 后台配置发起微信分享，并按前后台停留时长判定业务结果 */
    private shareWechatGame(): Promise<boolean> {
        if (this._wechatShareResolve !== null) {
            return Promise.resolve(false);
        }
        return new Promise((resolve) => {
            this._wechatShareResolve = resolve;
            this._hasWechatShareHidden = false;
            this._wechatShareHideTimeMs = 0;
            this._wechatShareResultTimer = setTimeout(() => {
                console.warn('[SdkMgr] 微信分享未收到有效前后台切换结果');
                this.completeWechatShare(false);
            }, this._wechatShareResultTimeoutMs);
            try {
                this._sdk.share();
            }
            catch (error) {
                console.warn('[SdkMgr] 微信拉起分享失败', error);
                this.completeWechatShare(false);
            }
        });
    }

    /** 绑定微信分享所需的前后台生命周期监听 */
    private bindWechatShareLifecycle() {
        wx.onHide(() => {
            if (this._wechatShareResolve === null) {
                return;
            }
            this._hasWechatShareHidden = true;
            this._wechatShareHideTimeMs = Date.now();
        });
        wx.onShow(() => {
            if (this._wechatShareResolve === null || !this._hasWechatShareHidden) {
                return;
            }
            /** 微信分享后台停留时长 */
            const backgroundDurationMs = Date.now() - this._wechatShareHideTimeMs;
            this.completeWechatShare(backgroundDurationMs >= this._wechatShareMinBackgroundMs);
        });
    }

    /** 完成当前微信分享会话并清理状态 */
    private completeWechatShare(isShared: boolean) {
        const resolve = this._wechatShareResolve;
        if (resolve === null) {
            return;
        }
        if (this._wechatShareResultTimer !== null) {
            clearTimeout(this._wechatShareResultTimer);
            this._wechatShareResultTimer = null;
        }
        this._wechatShareResolve = null;
        this._hasWechatShareHidden = false;
        this._wechatShareHideTimeMs = 0;
        resolve(isShared);
    }

    /** 获取当前小游戏 SDK */
    public get sdk(): MiniGameSdk {
        return this._sdk;
    }

    /** 获取当前最小循环关卡内完整观看的激励广告次数 */
    public get currentLevelRewardedAdCount() {
        return this._currentLevelRewardedAdCount;
    }

    /** GM 无广告模式是否开启 */
    public get isGmNoAdMode() {
        return this._isGmNoAdMode;
    }

    /** 报表关卡与实际资源地图分开，无尽统一上报第九百九十九关。 */
    public getReportLevelId(levelId: number, isEndless = app.combatData.isEndlessMode) {
        return isEndless ? this._endlessReportLevelId : levelId;
    }

    /** 获取当前关卡进度百分比 */
    public getCurrentLevelProgressPercent(levelId: number) {
        return this.getLevelProgress(levelId) * 100;
    }

    /** 恢复同一局战斗已完整观看的激励广告次数 */
    public restoreCurrentLevelRewardedAdCount(rewardedAdCount: number) {
        this._currentLevelRewardedAdCount = Math.max(0, rewardedAdCount | 0);
    }

    /** 开启 GM 无广告模式 */
    public enableGmNoAdMode() {
        this._isGmNoAdMode = true;
    }

    /** 关闭 GM 无广告模式 */
    public disableGmNoAdMode() {
        this._isGmNoAdMode = false;
    }

    /** 上报激励广告位展示 */
    public trackRewardedVideoAdPlacementShow(adPlacementName: RewardedVideoAdPlacement) {
        this.track('AD_PLACEMENT_SHOW', {
            ad_placement_name: adPlacementName,
        });
    }

    /** 上报关卡结算行为 */
    private trackLevelResult(
        eventName: 'LEVEL_EXIT' | 'LEVEL_LOSE' | 'LEVEL_PASS',
        levelId: number,
        duration: number,
        currentWave: number = app.combatData.currentBattleWave,
        battleGoldGain: number = app.combatData.battleGoldGain,
        rewardedAdCount: number = this._currentLevelRewardedAdCount,
        /** 放弃普通存档时显式指定模式，不读取主页当前选中的模式。 */
        isEndless = app.combatData.isEndlessMode,
    ) {
        levelId = this.getReportLevelId(levelId, isEndless);
        this.track(eventName, {
            ad_cnt: Math.max(0, rewardedAdCount | 0),
            duration: Math.max(0, duration | 0),
            enter_level_id: eventName === 'LEVEL_PASS' && !isEndless ? 1 : this.getLevelProgress(levelId, currentWave, isEndless),
            level_id: levelId,
            coin_amount: app.userModel.gold + Math.max(0, battleGoldGain | 0),
        });
    }

    /** 无尽按四百二十波计算进度并封顶百分之百，普通关卡仍校验真实波次。 */
    private getLevelProgress(levelId: number, currentWave: number = app.combatData.currentBattleWave, isEndless = app.combatData.isEndlessMode) {
        if (isEndless || levelId === this._endlessReportLevelId) return Math.min(1, Math.max(0, currentWave) / this._endlessReportMaxWave);
        /** 当前关卡配置表 */
        const mapTable = app.dataConfig.getTable<Record<string, { spawnWave: string }>>('mapData');
        /** 当前关卡配置 */
        const mapData = mapTable[String(levelId)];
        /** 当前关卡波次配置表 */
        const spawnWaveTable = app.dataConfig.getTable<Record<string, unknown>>(mapData.spawnWave);
        /** 按实际波次顺序排列的波次编号列表 */
        const waveIdList = Object.keys(spawnWaveTable).sort((left, right) => Number(left) - Number(right));
        if (currentWave <= 0) {
            return 0;
        }
        /** 当前波次在完整关卡中的下标，即已经完成的波次数 */
        const currentWaveIndex = waveIdList.indexOf(String(currentWave));
        if (currentWaveIndex < 0) {
            throw new Error(`[SdkMgr] 当前波次不存在于关卡配置: levelId=${levelId}, wave=${currentWave}`);
        }
        return Math.round(currentWaveIndex / waveIdList.length * 100) / 100;
    }

    /** 调用腾讯广告 SDK 上报行为 */
    private track(eventName: string, params: Record<string, unknown>) {
        if (this._sdk === null) {
            return;
        }
        this._sdk.track(eventName, params);
    }
}
