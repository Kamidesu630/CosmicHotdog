/** 帧等待任务返回类型 */
interface BattleFrameWaitTask {
    /** 剩余等待秒数 */
    remainingSeconds: number;
    /** 已累计等待秒数 */
    elapsedSeconds: number;
    /** 完成回调 */
    resolve: (completed: boolean) => void;
}

/** 帧测量任务返回类型 */
interface BattleFrameMeasureTask {
    /** 剩余等待秒数 */
    remainingSeconds: number;
    /** 已累计等待秒数 */
    elapsedSeconds: number;
    /** 完成回调 */
    resolve: (elapsedSeconds: number) => void;
}

/** 战斗帧计时器接口 */
export interface BattleFrameTimer {
    /** 等待指定秒数，返回是否正常完成 */
    wait(seconds: number): Promise<boolean>;
    /** 等待指定秒数并返回真实累计秒数，取消时返回 -1 */
    waitAndMeasure(seconds: number): Promise<number>;
}

/** 基于 BattleSkillSystem.update 驱动的帧计时器 */
export class BattleFrameTimerRunner implements BattleFrameTimer {
    /** 普通等待任务列表 */
    private _waitTaskList: BattleFrameWaitTask[] = [];

    /** 需要回传真实累计时间的等待任务列表 */
    private _measureTaskList: BattleFrameMeasureTask[] = [];

    /** 等待指定秒数，返回是否正常完成 */
    public wait(seconds: number) {
        const safeSeconds = Math.max(0, seconds);
        return new Promise<boolean>((resolve) => {
            if (safeSeconds <= 0) {
                resolve(true);
                return;
            }
            this._waitTaskList.push({
                remainingSeconds: safeSeconds,
                elapsedSeconds: 0,
                resolve: resolve,
            });
        });
    }

    /** 等待指定秒数并返回真实累计秒数，取消时返回 -1 */
    public waitAndMeasure(seconds: number) {
        const safeSeconds = Math.max(0, seconds);
        return new Promise<number>((resolve) => {
            if (safeSeconds <= 0) {
                resolve(0);
                return;
            }
            this._measureTaskList.push({
                remainingSeconds: safeSeconds,
                elapsedSeconds: 0,
                resolve: resolve,
            });
        });
    }

    /** 由外部 update 驱动推进全部等待任务 */
    public update(deltaTime: number) {
        this._updateWaitTaskList(deltaTime);
        this._updateMeasureTaskList(deltaTime);
    }

    /** 取消全部未完成等待任务 */
    public cancelAll() {
        for (let i = 0; i < this._waitTaskList.length; i++) {
            this._waitTaskList[i].resolve(false);
        }
        this._waitTaskList.length = 0;

        for (let i = 0; i < this._measureTaskList.length; i++) {
            this._measureTaskList[i].resolve(-1);
        }
        this._measureTaskList.length = 0;
    }

    /** 推进普通等待任务 */
    private _updateWaitTaskList(deltaTime: number) {
        for (let i = this._waitTaskList.length - 1; i >= 0; i--) {
            const waitTask = this._waitTaskList[i];
            waitTask.remainingSeconds -= deltaTime;
            waitTask.elapsedSeconds += deltaTime;
            if (waitTask.remainingSeconds > 0) {
                continue;
            }
            this._waitTaskList.splice(i, 1);
            waitTask.resolve(true);
        }
    }

    /** 推进测量等待任务 */
    private _updateMeasureTaskList(deltaTime: number) {
        for (let i = this._measureTaskList.length - 1; i >= 0; i--) {
            const measureTask = this._measureTaskList[i];
            measureTask.remainingSeconds -= deltaTime;
            measureTask.elapsedSeconds += deltaTime;
            if (measureTask.remainingSeconds > 0) {
                continue;
            }
            this._measureTaskList.splice(i, 1);
            measureTask.resolve(measureTask.elapsedSeconds);
        }
    }
}
