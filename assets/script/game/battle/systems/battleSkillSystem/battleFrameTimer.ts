/** 帧计时等待结果 */
interface BattleFrameTimerTask {
    /** 剩余等待时间 */
    remainSeconds: number;
    /** 原始等待时间 */
    totalSeconds: number;
    /** 是否需要回传真实耗时 */
    measureElapsed: boolean;
    /** Promise 结束回调 */
    resolve: ((result: boolean) => void) | ((result: number) => void);
}

/** 技能脚本使用的帧计时器接口 */
export interface BattleFrameTimer {
    /** 等待一段秒数，返回是否正常等待完成 */
    wait(seconds: number): Promise<boolean>;

    /** 等待一段秒数，并返回本次真实经过时间 */
    waitAndMeasure(seconds: number): Promise<number>;
}

/** 基于 BattleSkillSystem.update 推进的技能帧计时器 */
export class BattleFrameTimerRunner implements BattleFrameTimer {
    /** 当前所有等待任务 */
    private _taskList: BattleFrameTimerTask[] = [];

    /** 等待指定秒数 */
    public wait(seconds: number) {
        const safeSeconds = Number(seconds);
        if (!Number.isFinite(safeSeconds)) {
            throw new Error(`[BattleFrameTimerRunner] 等待秒数非法: seconds=${seconds}`);
        }
        if (safeSeconds <= 0) {
            return Promise.resolve(true);
        }
        return new Promise<boolean>((resolve) => {
            this._taskList.push({
                remainSeconds: safeSeconds,
                totalSeconds: safeSeconds,
                measureElapsed: false,
                resolve: resolve,
            });
        });
    }

    /** 等待并返回真实经过时间 */
    public waitAndMeasure(seconds: number) {
        const safeSeconds = Number(seconds);
        if (!Number.isFinite(safeSeconds)) {
            throw new Error(`[BattleFrameTimerRunner] 等待秒数非法: seconds=${seconds}`);
        }
        if (safeSeconds <= 0) {
            return Promise.resolve(0);
        }
        return new Promise<number>((resolve) => {
            this._taskList.push({
                remainSeconds: safeSeconds,
                totalSeconds: safeSeconds,
                measureElapsed: true,
                resolve: resolve,
            });
        });
    }

    /** 推进计时器 */
    public update(deltaTime: number) {
        if (!Number.isFinite(deltaTime)) {
            throw new Error(`[BattleFrameTimerRunner] 帧增量非法: deltaTime=${deltaTime}`);
        }
        if (deltaTime <= 0) {
            return;
        }
        if (this._taskList.length <= 0) {
            return;
        }

        for (let i = this._taskList.length - 1; i >= 0; i--) {
            const task = this._taskList[i];
            task.remainSeconds -= deltaTime;
            if (task.remainSeconds > 0) {
                continue;
            }

            this._taskList.splice(i, 1);
            if (task.measureElapsed) {
                (task.resolve as (result: number) => void)(task.totalSeconds);
                continue;
            }
            (task.resolve as (result: boolean) => void)(true);
        }
    }

    /** 取消全部等待任务 */
    public cancelAll() {
        if (this._taskList.length <= 0) {
            return;
        }

        const taskList = this._taskList.slice();
        this._taskList.length = 0;
        for (let i = 0; i < taskList.length; i++) {
            const task = taskList[i];
            if (task.measureElapsed) {
                (task.resolve as (result: number) => void)(-1);
                continue;
            }
            (task.resolve as (result: boolean) => void)(false);
        }
    }
}
