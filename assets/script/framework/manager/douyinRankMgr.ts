/** 抖音原生排行榜标题 */
const DOUYIN_RANK_TITLE = '关卡排行榜';
/** 抖音原生排行榜数值后缀 */
const DOUYIN_RANK_SUFFIX = '关';
/** 抖音原生排行榜线上分区 */
const DOUYIN_RANK_ZONE_ID = 'default';

/** 抖音原生排行榜管理器 */
export class DouyinRankMgr {
    /** 抖音账号是否已经登录成功 */
    private _isLoggedIn: boolean = false;

    /** 当前抖音登录任务 */
    private _loginPromise: Promise<void> = null;

    /** 打开抖音原生关卡总榜 */
    public async openTotalRank() {
        await this.ensureLogin();
        return new Promise<void>((resolve, reject) => {
            tt.getImRankList({
                rankType: 'all',
                rankTitle: DOUYIN_RANK_TITLE,
                dataType: 0,
                relationType: 'default',
                suffix: DOUYIN_RANK_SUFFIX,
                zoneId: DOUYIN_RANK_ZONE_ID,
                success: () => resolve(),
                fail: (error) => reject(new Error(`[DouyinRankMgr] 打开抖音排行榜失败: ${error.errMsg}`)),
            });
        });
    }

    /** 上报玩家最高通关关卡到抖音原生总榜 */
    public async reportTotalRank(level: number) {
        if (!Number.isInteger(level) || level <= 0) {
            throw new Error(`[DouyinRankMgr] 排行榜关卡编号非法: level=${level}`);
        }
        await this.ensureLogin();
        return new Promise<void>((resolve, reject) => {
            tt.setImRankData({
                dataType: 0,
                value: String(level),
                priority: 0,
                extra: '',
                zoneId: DOUYIN_RANK_ZONE_ID,
                success: () => resolve(),
                fail: (error) => reject(new Error(`[DouyinRankMgr] 上报抖音排行榜失败: ${error.errMsg}`)),
            });
        });
    }

    /** 确保抖音账号登录完成 */
    private ensureLogin() {
        if (this._isLoggedIn) {
            return Promise.resolve();
        }
        if (this._loginPromise === null) {
            this._loginPromise = new Promise<void>((resolve, reject) => {
                tt.login({
                    success: () => {
                        this._isLoggedIn = true;
                        resolve();
                    },
                    fail: (error) => reject(new Error(`[DouyinRankMgr] 抖音登录失败: ${error.errMsg}`)),
                });
            }).finally(() => {
                this._loginPromise = null;
            });
        }
        return this._loginPromise;
    }
}
