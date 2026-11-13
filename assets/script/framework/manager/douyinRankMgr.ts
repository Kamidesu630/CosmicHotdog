/** 抖音原生排行榜标题 */
const DOUYIN_RANK_TITLE = '关卡排行榜';
/** 抖音原生排行榜数值后缀 */
const DOUYIN_RANK_SUFFIX = '关';
/** 抖音原生排行榜线上分区 */
const DOUYIN_RANK_ZONE_ID = 'default';
/** 抖音原生战力排行榜分区，与关卡榜隔离 */
const DOUYIN_POWER_RANK_ZONE_ID = 'power';
/** 抖音原生无尽波次排行榜独立分区 */
const DOUYIN_ENDLESS_RANK_ZONE_ID = 'endless';

/** 抖音原生排行榜管理器 */
export class DouyinRankMgr {
    /** 抖音账号是否已经登录成功 */
    private _isLoggedIn: boolean = false;

    /** 当前抖音登录任务 */
    private _loginPromise: Promise<void> = null;

    /** 无尽成绩串行上报任务，防止异步请求乱序覆盖高分 */
    private _endlessReportTask: Promise<void> = Promise.resolve();

    /** 选择并打开抖音原生关卡榜、无尽榜或战力榜 */
    public async openRank() {
        /** 用户选择的榜单序号，取消时为负一 */
        const index = await new Promise<number>((resolve, reject) => {
            tt.showActionSheet({
                itemList: ['关卡榜', '无尽榜', '战力榜'],
                success: (result) => resolve(result.tapIndex),
                fail: (error) => {
                    if (/cancel/i.test(error.errMsg)) {
                        resolve(-1);
                    } else {
                        reject(new Error(`[DouyinRankMgr] 选择抖音排行榜失败: ${error.errMsg}`));
                    }
                },
            });
        });
        if (index === -1) return;
        await this.openTotalRank(index === 1 ? 'endless' : index === 2 ? 'power' : 'all');
    }

    /** 打开指定类型的抖音原生总榜，默认沿用关卡榜 */
    public async openTotalRank(type: 'all' | 'endless' | 'power' = 'all') {
        await this.ensureLogin();
        return new Promise<void>((resolve, reject) => {
            tt.getImRankList({
                rankType: 'all',
                rankTitle: type === 'endless' ? '无尽排行榜' : type === 'power' ? '战力排行榜' : DOUYIN_RANK_TITLE,
                dataType: 0,
                relationType: 'default',
                suffix: type === 'endless' ? '波' : type === 'power' ? '战力' : DOUYIN_RANK_SUFFIX,
                zoneId: type === 'endless' ? DOUYIN_ENDLESS_RANK_ZONE_ID
                    : type === 'power' ? DOUYIN_POWER_RANK_ZONE_ID : DOUYIN_RANK_ZONE_ID,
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
        await this.reportRankData(level, DOUYIN_RANK_ZONE_ID);
    }

    /** 上报已持有角色中的最高局外整数战力 */
    public async reportPowerRank(power: number) {
        if (!Number.isInteger(power) || power < 0 || power >= 2147483647) {
            throw new Error(`[DouyinRankMgr] 排行榜战力数值非法: power=${power}`);
        }
        await this.reportRankData(power, DOUYIN_POWER_RANK_ZONE_ID);
    }

    /** 上报存档中的无尽最高完成波次，失败由调用方统一记录 */
    public reportEndlessRank(wave: number) {
        if (!Number.isInteger(wave) || wave <= 0 || wave >= 2147483647) {
            throw new Error(`[DouyinRankMgr] 无尽排行榜波次非法: wave=${wave}`);
        }
        /** 前次成功或失败后均可发送下一条，本次错误继续交给调用方 */
        const report = () => this.reportRankData(wave, DOUYIN_ENDLESS_RANK_ZONE_ID);
        this._endlessReportTask = this._endlessReportTask.then(report, report);
        return this._endlessReportTask;
    }

    /** 登录后向指定排行榜分区写入成绩 */
    private async reportRankData(value: number, zoneId: string) {
        await this.ensureLogin();
        return new Promise<void>((resolve, reject) => {
            tt.setImRankData({
                dataType: 0,
                value: String(value),
                priority: 0,
                extra: '',
                zoneId,
                success: () => resolve(),
                fail: (error) => reject(new Error(`[DouyinRankMgr] 上报抖音排行榜失败: zoneId=${zoneId}, value=${value}, ${error.errMsg}`)),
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
