import { LocalCacheMgr, LocalCacheModule } from './localCacheMgr';

/** 每日重置回调类型 */
type DailyResetCallback = () => void;

/** 秒级调度回调类型 */
type SecondTickCallback = () => void;

/** 局外时间调度管理器 */
export class TimeMgr {
    /** 每日数据日期缓存键前缀 */
    private readonly _dateCacheKeyPrefix: string = 'dailyResetDate:';

    /** 每日数据次数缓存键前缀 */
    private readonly _countCacheKeyPrefix: string = 'dailyResetCount:';

    /** 每日数据完成状态缓存键前缀 */
    private readonly _completedCacheKeyPrefix: string = 'dailyResetCompleted:';

    /** 本次运行已确认的本地日期 */
    private _currentDate: string = '';

    /** 本地日历对应的每日周期编号 */
    private _dailyPeriod = 0;

    /** 以本地周一零点划分的每周周期编号 */
    private _weeklyPeriod = 0;

    /** 跨天重置回调列表 */
    private _dailyResetCallbackList: DailyResetCallback[] = [];

    /** 秒级调度回调列表 */
    private _secondTickCallbackList: SecondTickCallback[] = [];

    /** 上次已调度的秒级时间戳 */
    private _lastTickSecond: number = 0;

    /** 本地缓存管理器 */
    private _localCacheMgr: LocalCacheMgr;

    constructor(localCacheMgr: LocalCacheMgr) {
        this._localCacheMgr = localCacheMgr;
        this.refresh();
    }

    /** 刷新日期并通知跨天业务 */
    public refresh() {
        /** 当前本地日期 */
        const today = this.getLocalDate();
        if (this._currentDate === today) {
            return;
        }
        /** 首次建立日期时不触发跨天业务 */
        const isFirstDate = this._currentDate === '';
        this._currentDate = today;
        // 仅用本地年月日生成连续日历编号，不按固定毫秒长度推算本地零点。
        this._dailyPeriod = Date.parse(today) / 86400000;
        this._weeklyPeriod = Math.floor((this._dailyPeriod - 4) / 7);
        if (isFirstDate) return;
        for (let i = 0; i < this._dailyResetCallbackList.length; i++) {
            this._dailyResetCallbackList[i]();
        }
    }

    /** 推进局外时间调度 */
    public tick() {
        this.refresh();
        /** 当前秒级时间戳 */
        const nowSecond = Math.floor(Date.now() / 1000);
        if (this._lastTickSecond === nowSecond) {
            return;
        }
        this._lastTickSecond = nowSecond;
        for (let i = 0; i < this._secondTickCallbackList.length; i++) {
            this._secondTickCallbackList[i]();
        }
    }

    /** 注册跨天重置回调 */
    public registerDailyReset(callback: DailyResetCallback) {
        this._dailyResetCallbackList.push(callback);
    }

    /** 获取最近刷新后的本地每日周期，使用前调用 refresh */
    public get dailyPeriod() {
        return this._dailyPeriod;
    }

    /** 获取最近刷新后的本地每周周期，周一零点进入新周期 */
    public get weeklyPeriod() {
        return this._weeklyPeriod;
    }

    /** 注册秒级调度回调 */
    public registerSecondTick(callback: SecondTickCallback) {
        this._secondTickCallbackList.push(callback);
        callback();
    }

    /** 注销秒级调度回调 */
    public unregisterSecondTick(callback: SecondTickCallback) {
        const callbackIndex = this._secondTickCallbackList.indexOf(callback);
        if (callbackIndex < 0) {
            return;
        }
        this._secondTickCallbackList.splice(callbackIndex, 1);
    }

    /** 获取今日次数 */
    public getTodayCount(dailyKey: string) {
        this.ensureTodayData(dailyKey);
        /** 今日缓存次数 */
        const dailyCount = this._localCacheMgr.getNumber(LocalCacheModule.USER, this.getCountCacheKey(dailyKey));
        if (!Number.isInteger(dailyCount) || dailyCount < 0) {
            console.warn(`[TimeMgr] 每日次数缓存非法: key=${dailyKey}, count=${dailyCount}`);
            this._localCacheMgr.setNumber(LocalCacheModule.USER, this.getCountCacheKey(dailyKey), 0);
            return 0;
        }
        return dailyCount;
    }

    /** 增加今日次数并返回最新次数 */
    public addTodayCount(dailyKey: string) {
        /** 当前每日次数 */
        const dailyCount = this.getTodayCount(dailyKey);
        /** 最新每日次数 */
        const nextDailyCount = dailyCount + 1;
        this._localCacheMgr.setNumber(LocalCacheModule.USER, this.getCountCacheKey(dailyKey), nextDailyCount);
        return nextDailyCount;
    }

    /** 判断今日是否已完成 */
    public isTodayCompleted(dailyKey: string) {
        this.ensureTodayData(dailyKey);
        return this._localCacheMgr.getBoolean(LocalCacheModule.USER, this.getCompletedCacheKey(dailyKey));
    }

    /** 标记今日已完成 */
    public completeToday(dailyKey: string) {
        this.ensureTodayData(dailyKey);
        this._localCacheMgr.setBoolean(LocalCacheModule.USER, this.getCompletedCacheKey(dailyKey), true);
    }

    /** 确保指定每日数据属于今天 */
    private ensureTodayData(dailyKey: string) {
        this.refresh();
        /** 当前本地日期 */
        const today = this.getLocalDate();
        /** 缓存的业务日期 */
        const cachedDate = this._localCacheMgr.getString(LocalCacheModule.USER, this.getDateCacheKey(dailyKey));
        if (cachedDate === today) {
            return;
        }
        this._localCacheMgr.setString(LocalCacheModule.USER, this.getDateCacheKey(dailyKey), today);
        this._localCacheMgr.setNumber(LocalCacheModule.USER, this.getCountCacheKey(dailyKey), 0);
        this._localCacheMgr.setBoolean(LocalCacheModule.USER, this.getCompletedCacheKey(dailyKey), false);
    }

    /** 获取日期缓存键 */
    private getDateCacheKey(dailyKey: string) {
        return `${this._dateCacheKeyPrefix}${dailyKey}`;
    }

    /** 获取次数缓存键 */
    private getCountCacheKey(dailyKey: string) {
        return `${this._countCacheKeyPrefix}${dailyKey}`;
    }

    /** 获取完成状态缓存键 */
    private getCompletedCacheKey(dailyKey: string) {
        return `${this._completedCacheKeyPrefix}${dailyKey}`;
    }

    /** 获取本地日期标识 */
    private getLocalDate() {
        /** 当前时间 */
        const now = new Date(Date.now());
        /** 年份 */
        const year = now.getFullYear();
        /** 月份 */
        const month = `${now.getMonth() + 1}`.padStart(2, '0');
        /** 日期 */
        const day = `${now.getDate()}`.padStart(2, '0');
        return `${year}-${month}-${day}`;
    }
}
