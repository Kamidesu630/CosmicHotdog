import app from '../../app';

/** 激励视频广告位枚举 */
export enum RewardedVideoAdPlacement {
    /** 复活 */
    REVIVE = 1,
    /** 等级 */
    LEVEL = 3,
    /** 金币 */
    GOLD = 4,
    /** 加时 */
    ADD_TIME = 5,
    /** 多倍领取 */
    MULTIPLIER_RECEIVE = 10,
    /** 刷新 */
    REFRESH = 25,
    /** 彩词条单选 */
    OTHER = 68,
}

/** 小游戏 SDK 管理器 */
export class SdkMgr {
    /** 当前平台的小游戏 SDK 实例 */
    private _sdk: MiniGameSdk = null;

    /** 广告id */
    private _auditID: string = 'ad_id';

    /** 当前最小循环关卡内完整观看的激励广告次数 */
    private _currentLevelRewardedAdCount: number = 0;

    /** GM 无广告模式是否开启 */
    private _isGmNoAdMode: boolean = false;

    /** 初始化当前小游戏平台 SDK 并完成登录 */
    public init() {
        if (typeof tt !== 'undefined') {
            this._sdk = new tt.hgSdk();
            this._auditID = '14d8hjembc2l111rl4';
        } else if (typeof wx !== 'undefined') {
            this._sdk = new wx.hgSdk();
            this._auditID = 'adunit-ac7fcba315934c37';
        }

        if (this._sdk) {
            this._sdk.init((res) => {
                if (res.status === 0) {
                    this._sdk.login(() => {
                        console.log('小游戏 SDK 登录成功');
                    });
                }
            });
        }
    }
    
    /** 上报进入关卡行为 */
    public trackLevelEnter(levelId: number) {
        this._currentLevelRewardedAdCount = 0;
        this.track('LEVEL_ENTER', {
            enter_level_id: this.getLevelProgress(levelId),
            level_id: levelId,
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

    /** 上报关卡通关行为 */
    public trackLevelPass(levelId: number, duration: number) {
        this.trackLevelResult('LEVEL_PASS', levelId, duration);
    }

    /** 上报新手教程开始行为 */
    public trackTutorialStart() {
        this.track('TUTORIAL_START', {});
    }

    /** 上报新手教程完成行为 */
    public trackTutorialFinish() {
        this.track('TUTORIAL_FINISH', {});
    }

    /** 播放指定广告位的激励视频 */
    public playRewardedVideo(adPlacementName: RewardedVideoAdPlacement): Promise<boolean> {
        if (this._isGmNoAdMode) {
            return Promise.resolve(true);
        }
        app.audioMgr.pauseBgAudio();
        this.track('AD_CLICK', {
            ad_placement_name: adPlacementName,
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
                    if (res.state === 'close' && res.isEnded) {
                        if (app.combatData.isBattleFlowActive) {
                            this._currentLevelRewardedAdCount = this._currentLevelRewardedAdCount + 1;
                        }
                        this.track('AD_VIDEO_FINISH', {
                            ad_placement_name: adPlacementName,
                        });
                        console.log('视频播放完成');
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
        return new Promise((resolve) => {
            /** 小游戏分享参数 */
            const shareOptions: ShareAppMessageOptions = {
                title,
                success: () => {
                    resolve(true);
                },
                fail: (error) => {
                    console.warn('[SdkMgr] 分享失败', error);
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
            console.warn('[SdkMgr] 当前平台不支持分享能力');
            resolve(false);
        });
    }

    /** 获取当前小游戏 SDK */
    public get sdk(): MiniGameSdk {
        return this._sdk;
    }

    /** 开启 GM 无广告模式 */
    public enableGmNoAdMode() {
        this._isGmNoAdMode = true;
    }

    /** 上报激励广告位展示 */
    public trackRewardedVideoAdPlacementShow(adPlacementName: RewardedVideoAdPlacement) {
        this.track('AD_PLACEMENT_SHOW', {
            ad_placement_name: adPlacementName,
        });
    }

    /** 上报关卡结算行为 */
    private trackLevelResult(eventName: 'LEVEL_EXIT' | 'LEVEL_LOSE' | 'LEVEL_PASS', levelId: number, duration: number) {
        this.track(eventName, {
            ad_cnt: this._currentLevelRewardedAdCount,
            duration: Math.max(0, duration | 0),
            enter_level_id: eventName === 'LEVEL_PASS' ? 1 : this.getLevelProgress(levelId),
            level_id: levelId,
            coin_amount: app.userModel.gold + app.combatData.battleGoldGain,
        });
    }

    /** 按当前波次计算关卡进度，Boss 波次同样计入总波次数 */
    private getLevelProgress(levelId: number) {
        /** 当前关卡配置表 */
        const mapTable = app.dataConfig.getTable<Record<string, { spawnWave: string }>>('mapData');
        /** 当前关卡配置 */
        const mapData = mapTable[String(levelId)];
        /** 当前关卡波次配置表 */
        const spawnWaveTable = app.dataConfig.getTable<Record<string, unknown>>(mapData.spawnWave);
        /** 按实际波次顺序排列的波次编号列表 */
        const waveIdList = Object.keys(spawnWaveTable).sort((left, right) => Number(left) - Number(right));
        /** 当前正在进行的波次编号 */
        const currentWave = app.combatData.currentBattleWave;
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
