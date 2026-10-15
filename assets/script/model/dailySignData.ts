/** 每日签到奖励配置 */
export interface DailySignRow {
    /** 累计签到天数 */
    day: number;
    /** 奖励物品编号 */
    rewardIds: number;
    /** 奖励数量 */
    rewardCounts: number;
}

/** 每日签到存档，与奖励共用用户快照 */
export interface DailySignSnapshot {
    /** 已领取的累计天数 */
    claimedDays: number;
    /** 最近领取日期的本地零点时间戳 */
    lastClaimDate: number;
}

/** 累计七日签到，漏签保留进度，每个自然日最多领取一次 */
export class DailySignData {
    /** 七日签到配置，首次打开时校验并缓存 */
    private _rows: DailySignRow[] = null;
    /** 当前领取进度，未领取时日期为零 */
    private _state: DailySignSnapshot = { claimedDays: 0, lastClaimDate: 0 };

    constructor(
        /** 读取项目统一配置缓存 */
        private readonly _getTable: () => Record<string, DailySignRow>,
        /** 发放奖励并保存包含本次签到进度的用户快照 */
        private readonly _grantReward: (itemId: number, count: number) => void,
    ) {}

    /** 沿用每日商城的本地自然日规则 */
    public get today() {
        /** 当前本地日期 */
        const now = new Date();
        return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    }

    /** 七天奖励固定按天数排列，错误配置直接暴露 */
    public get rewards() {
        if (this._rows === null) {
            /** 完整签到配置表 */
            const table = this._getTable();
            /** 按累计天数排列的奖励 */
            const rows = Object.values(table).sort((left, right) => left.day - right.day);
            if (rows.length !== 7) throw new Error('[DailySignData] 签到配置必须为七天');
            for (let index = 0; index < rows.length; index++) {
                /** 当前待校验奖励 */
                const row = rows[index];
                if (row.day !== index + 1 || !Number.isSafeInteger(row.rewardIds) || row.rewardIds <= 0 ||
                    !Number.isSafeInteger(row.rewardCounts) || row.rewardCounts <= 0) {
                    throw new Error(`[DailySignData] 签到奖励配置非法: day=${row.day}`);
                }
            }
            this._rows = rows;
        }
        return this._rows;
    }

    /** 只允许领取尚未领取的下一天，时间回拨不会额外发奖 */
    public getStatus(day: number) {
        if (!Number.isInteger(day) || day < 1 || day > 7) throw new Error(`[DailySignData] 签到天数非法: day=${day}`);
        if (day <= this._state.claimedDays) return 'claimed';
        return day === this._state.claimedDays + 1 && this.today > this._state.lastClaimDate ? 'claimable' : 'locked';
    }

    /** 同步更新签到进度后发奖，重复点击按正常业务拒绝 */
    public claim(day: number) {
        /** 校验后的本日奖励 */
        const reward = this.rewards[day - 1];
        if (this.getStatus(day) !== 'claimable') return null;
        /** 发奖前进度，异常时恢复并继续抛出错误 */
        const previous = this._state;
        this._state = { claimedDays: day, lastClaimDate: this.today };
        try {
            this._grantReward(reward.rewardIds, reward.rewardCounts);
        } catch (error) {
            this._state = previous;
            throw error;
        }
        return reward;
    }

    /** 返回独立快照，供本地及云端保存 */
    public snapshot(): DailySignSnapshot {
        return { ...this._state };
    }

    /** 旧存档缺少签到字段时从第一天开始，非法存档明确报错 */
    public restore(snapshot: DailySignSnapshot | undefined) {
        if (snapshot === undefined) {
            this._state = { claimedDays: 0, lastClaimDate: 0 };
        } else {
            if (snapshot === null || !Number.isInteger(snapshot.claimedDays) || snapshot.claimedDays < 0 || snapshot.claimedDays > 7 ||
                !Number.isSafeInteger(snapshot.lastClaimDate) || snapshot.lastClaimDate < 0 ||
                (snapshot.claimedDays === 0) !== (snapshot.lastClaimDate === 0)) {
                throw new Error('[DailySignData] 签到存档非法');
            }
            this._state = { ...snapshot };
        }
    }
}
