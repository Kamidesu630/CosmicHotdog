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
            level_id: levelId,
        });
    }

    /** 上报关卡失败行为 */
    public trackLevelLose(levelId: number, duration: number) {
        this.trackLevelResult('LEVEL_LOSE', levelId, duration);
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

    /** 获取当前小游戏 SDK */
    public get sdk(): MiniGameSdk {
        return this._sdk;
    }

    /** 上报激励广告位展示 */
    public trackRewardedVideoAdPlacementShow(adPlacementName: RewardedVideoAdPlacement) {
        this.track('AD_PLACEMENT_SHOW', {
            ad_placement_name: adPlacementName,
        });
    }

    /** 上报关卡结算行为 */
    private trackLevelResult(eventName: 'LEVEL_LOSE' | 'LEVEL_PASS', levelId: number, duration: number) {
        this.track(eventName, {
            ad_cnt: this._currentLevelRewardedAdCount,
            duration: Math.max(0, duration | 0),
            level_id: levelId,
            coin_amount: app.userModel.gold + app.combatData.battleGoldGain,
        });
    }

    /** 调用腾讯广告 SDK 上报行为 */
    private track(eventName: string, params: Record<string, unknown>) {
        if (this._sdk === null) {
            return;
        }
        this._sdk.track(eventName, params);
    }
}
