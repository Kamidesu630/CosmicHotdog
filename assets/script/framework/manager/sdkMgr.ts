import app from '../../app';

/** 小游戏 SDK 管理器 */
export class SdkMgr {
    /** 当前平台的小游戏 SDK 实例 */
    private _sdk: MiniGameSdk = null;

    /** 广告id */
    private _auditID: string = 'ad_id';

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
            this._sdk.init((初始化结果) => {
                if (初始化结果.status === 0) {
                    this._sdk.login(() => {
                        console.log('小游戏 SDK 登录成功');
                    });
                }
            });
        }
    }
    
    /** 播放激励视频 */
    public playRewardedVideo(): Promise<boolean> {
        app.audioMgr.pauseBgAudio();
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
}
