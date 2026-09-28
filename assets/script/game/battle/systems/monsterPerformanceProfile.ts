/** 真机怪物性能采样开关，本轮 225 怪瓶颈定位后应关闭 */
export const MONSTER_PERFORMANCE_PROFILE_ENABLED = true;

/** 仅用于真机渲染对照测试，正常构建必须保持关闭 */
export const MONSTER_HIDE_ENEMY_SPRITE_PERFORMANCE_TEST = false;

/** 汇总怪物相关高频路径的耗时与调用量，关闭时不执行计时 */
export class MonsterPerformanceProfile {
    /** 本轮累计秒数 */
    private static _elapsedSeconds: number = 0;
    /** 本轮帧数 */
    private static _frameCount: number = 0;
    /** 本轮超过 16.67 毫秒的帧数 */
    private static _slowFrameCount: number = 0;
    /** 本轮最大帧间隔毫秒数 */
    private static _maxFrameMs: number = 0;
    /** 本轮移动处理总耗时 */
    private static _movementMs: number = 0;
    /** 本轮移动处理次数 */
    private static _movementCount: number = 0;
    /** 本轮索敌处理总耗时 */
    private static _targetMs: number = 0;
    /** 本轮索敌处理次数 */
    private static _targetCount: number = 0;
    /** 本轮普通怪 AI 调度总耗时 */
    private static _aiMs: number = 0;
    /** 本轮 RVO 处理总耗时 */
    private static _rvoMs: number = 0;
    /** 本轮 RVO 处理次数 */
    private static _rvoCount: number = 0;
    /** 本轮 RVO 邻居粗筛与最近邻选择总耗时 */
    private static _rvoQueryMs: number = 0;
    /** 本轮 RVO 邻居速度数据准备总耗时 */
    private static _rvoPrepareMs: number = 0;
    /** 本轮 RVO 速度求解总耗时 */
    private static _rvoSolveMs: number = 0;
    /** 本轮进入完整方向采样的 RVO 次数 */
    private static _rvoFullSolveCount: number = 0;
    /** 本轮 RVO 粗筛候选总数 */
    private static _rvoCandidateCount: number = 0;
    /** 本轮实际执行的 RVO 粗筛次数 */
    private static _rvoQueryCount: number = 0;
    /** 本轮 RVO 单次粗筛最大候选数 */
    private static _maxRvoCandidateCount: number = 0;
    /** 本轮单位坐标及空间索引维护总耗时 */
    private static _registryMs: number = 0;
    /** 本轮单位坐标及空间索引维护次数 */
    private static _registryCount: number = 0;
    /** 本轮层级排序总耗时 */
    private static _sortMs: number = 0;
    /** 本轮层级排序次数 */
    private static _sortCount: number = 0;
    /** 本轮处理的最大活跃移动单位数 */
    private static _maxMovingCount: number = 0;

    public static recordMovement(durationMs: number, unitCount: number) {
        this._movementMs += durationMs;
        this._movementCount += unitCount;
    }

    public static recordTarget(durationMs: number) {
        this._targetMs += durationMs;
        this._targetCount += 1;
    }

    public static recordAi(durationMs: number) {
        this._aiMs += durationMs;
    }

    public static recordRvo(durationMs: number) {
        this._rvoMs += durationMs;
        this._rvoCount += 1;
    }

    public static recordRvoQuery(durationMs: number) {
        this._rvoQueryMs += durationMs;
    }

    public static recordRvoPrepare(durationMs: number) {
        this._rvoPrepareMs += durationMs;
    }

    public static recordRvoSolve(durationMs: number) {
        this._rvoSolveMs += durationMs;
    }

    public static recordRvoFullSolve() {
        this._rvoFullSolveCount += 1;
    }

    public static recordRvoCandidates(candidateCount: number) {
        this._rvoQueryCount += 1;
        this._rvoCandidateCount += candidateCount;
        this._maxRvoCandidateCount = Math.max(this._maxRvoCandidateCount, candidateCount);
    }

    public static recordRegistry(durationMs: number) {
        this._registryMs += durationMs;
        this._registryCount += 1;
    }

    public static recordSort(durationMs: number) {
        this._sortMs += durationMs;
        this._sortCount += 1;
    }

    /** 每五秒输出一次聚合数据，避免逐帧日志干扰测量 */
    public static advanceFrame(deltaTime: number, movingCount: number) {
        this._elapsedSeconds += deltaTime;
        this._frameCount += 1;
        if (deltaTime * 1000 > 16.67) {
            this._slowFrameCount += 1;
        }
        this._maxFrameMs = Math.max(this._maxFrameMs, deltaTime * 1000);
        this._maxMovingCount = Math.max(this._maxMovingCount, movingCount);
        if (this._elapsedSeconds < 5) {
            return;
        }
        console.log(
            `[MonsterProfile] movers=${this._maxMovingCount} frames=${this._frameCount} `
            + `slow=${this._slowFrameCount} maxFrame=${this._maxFrameMs.toFixed(2)}ms `
            + `move=${(this._movementMs / this._frameCount).toFixed(2)}ms/f(${this._movementCount}) `
            + `target=${(this._targetMs / this._frameCount).toFixed(2)}ms/f(${this._targetCount}) `
            + `ai=${(this._aiMs / this._frameCount).toFixed(2)}ms/f `
            + `rvo=${(this._rvoMs / this._frameCount).toFixed(2)}ms/f(${this._rvoCount}) `
            + `rvoQuery=${(this._rvoQueryMs / this._frameCount).toFixed(2)}ms/f `
            + `rvoPrepare=${(this._rvoPrepareMs / this._frameCount).toFixed(2)}ms/f `
            + `rvoSolve=${(this._rvoSolveMs / this._frameCount).toFixed(2)}ms/f `
            + `rvoFull=${this._rvoFullSolveCount}/${this._rvoQueryCount} `
            + `rvoCandidates=${(this._rvoCandidateCount / Math.max(this._rvoQueryCount, 1)).toFixed(1)}/${this._maxRvoCandidateCount} `
            + `registry=${(this._registryMs / this._frameCount).toFixed(2)}ms/f(${this._registryCount}) `
            + `sort=${(this._sortMs / this._frameCount).toFixed(2)}ms/f(${this._sortCount})`,
        );
        this.reset();
    }

    /** 开始下一轮采样 */
    private static reset() {
        this._elapsedSeconds = 0;
        this._frameCount = 0;
        this._slowFrameCount = 0;
        this._maxFrameMs = 0;
        this._movementMs = 0;
        this._movementCount = 0;
        this._targetMs = 0;
        this._targetCount = 0;
        this._aiMs = 0;
        this._rvoMs = 0;
        this._rvoCount = 0;
        this._rvoQueryMs = 0;
        this._rvoPrepareMs = 0;
        this._rvoSolveMs = 0;
        this._rvoFullSolveCount = 0;
        this._rvoCandidateCount = 0;
        this._rvoQueryCount = 0;
        this._maxRvoCandidateCount = 0;
        this._registryMs = 0;
        this._registryCount = 0;
        this._sortMs = 0;
        this._sortCount = 0;
        this._maxMovingCount = 0;
    }
}
