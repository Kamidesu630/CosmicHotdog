import app from '../../../app';
import type { TreasureBoxSystem } from './treasureBoxSystem';
import { evaluateTreasureLocation, TreasureLocationProfile, TreasureLocationSaveData, TreasureLocationTarget, validateTreasureLocationProfile } from './treasureLocationData';

/** 单个来源的被动冷却状态 */
interface LocationSource {
    /** 完整精度配置 */
    profile: TreasureLocationProfile;
    /** 冷却完成的战斗时刻 */
    readyAt: number;
}

/** 统一宝箱定位入口，技能按周期探测，宝图无目标保留就绪状态 */
export class TreasureLocationSystem {
    /** 当前生效来源 */
    private readonly _sources = new Map<string, LocationSource>();
    /** 最近目标复用列表 */
    private readonly _targets: TreasureLocationTarget[] = [];
    /** 本轮就绪来源复用列表 */
    private readonly _readySources: LocationSource[] = [];
    /** 已经查询过的玩家横坐标 */
    private _lastX = Number.NaN;
    /** 已经查询过的玩家纵坐标 */
    private _lastY = Number.NaN;
    /** 已经查询过的宝箱变化编号 */
    private _lastRevision = -1;
    /** 下一次需要重新检查冷却的时间 */
    private _nextReadyAt = Number.POSITIVE_INFINITY;
    /** 上次空查询的玩家横坐标 */
    private _emptySearchX = 0;
    /** 上次空查询的玩家纵坐标 */
    private _emptySearchY = 0;
    /** 上次空查询的探测范围 */
    private _emptySearchRange = 0;
    /** 空查询时最近已知宝箱的距离，用三角不等式排除无效重复遍历 */
    private _emptySearchDistance = 0;
    /** 是否正在异步创建提示 */
    private _isLoading = false;
    /** 已报告的资源异常，本局不逐帧重复加载同一失败资源 */
    private _loadFailed = false;
    /** 来源变化批次，用于取消加载期间已经移除的技能请求 */
    private _sourceVersion = 0;
    /** 本局系统是否已经退出 */
    private _closed = false;
    /** 当前宝图所属的使用批次 */
    public mapToken = '';

    constructor(
        /** 复用现有宝箱记录 */
        private readonly _boxes: TreasureBoxSystem,
    ) {}

    /** 添加或更新一个完整来源，升级保留已经经过的冷却进度 */
    public setSource(key: string, profile: TreasureLocationProfile) {
        validateTreasureLocationProfile(profile);
        /** 已有来源状态 */
        const previous = this._sources.get(key);
        /** 当前战斗时间 */
        const now = app.combatData.battleTimeSystem.elapsedSeconds;
        this._sources.set(key, { profile: { ...profile }, readyAt: previous === undefined ? now + profile.initialDelay : previous.readyAt });
        this._sourceVersion++;
        this.invalidate();
    }

    /** 技能移除后取消其定位贡献 */
    public removeSource(key: string) {
        if (this._closed) return;
        this._sources.delete(key);
        this._sourceVersion++;
        this.invalidate();
        app.combatData.commonBattleHUD.stopTreasureLocation();
    }

    /** 刷新冷却或候选缓存 */
    private invalidate() {
        this._lastRevision = -1;
        this._nextReadyAt = 0;
    }

    /** 利用已有更新入口检查就绪状态，不在每帧遍历宝箱 */
    public tick() {
        if (this._closed || this._isLoading || this._loadFailed || this._sources.size === 0 || !app.commonModel.gameStatus
            || app.combatData.isBattleTransitionPlaying) return;
        /** 当前战斗时刻 */
        const now = app.combatData.battleTimeSystem.elapsedSeconds;
        /** 玩家最新世界位置 */
        const position = app.combatData.heroData.node.worldPosition;
        if (this._emptySearchRange > 0 && this._lastRevision === this._boxes.locationRevision && now < this._nextReadyAt
            && Math.hypot(position.x - this._emptySearchX, position.y - this._emptySearchY)
                < this._emptySearchDistance - this._emptySearchRange) return;
        if (position.x === this._lastX && position.y === this._lastY
            && this._lastRevision === this._boxes.locationRevision && now < this._nextReadyAt) return;
        this._lastX = position.x;
        this._lastY = position.y;
        this._lastRevision = this._boxes.locationRevision;
        this._nextReadyAt = Number.POSITIVE_INFINITY;
        /** 本次可用来源最大探测距离 */
        let maxDistance = 0;
        this._readySources.length = 0;
        for (const source of this._sources.values()) {
            if (source.readyAt <= now) {
                this._readySources.push(source);
                maxDistance = Math.max(maxDistance, source.profile.maxDistance);
                if (source.profile.periodic === true) {
                    source.readyAt = now + source.profile.cooldown;
                    this._nextReadyAt = Math.min(this._nextReadyAt, source.readyAt);
                }
            }
            else this._nextReadyAt = Math.min(this._nextReadyAt, source.readyAt);
        }
        if (maxDistance === 0) return;
        /** 同时取得最近的已知宝箱距离，不需要额外扫描 */
        const nearestSquared = this._boxes.findLocationTargets(position.x, position.y, maxDistance, 1, this._targets);
        this._emptySearchRange = 0;
        if (this._targets.length === 0) {
            this._emptySearchX = position.x;
            this._emptySearchY = position.y;
            this._emptySearchRange = maxDistance;
            this._emptySearchDistance = Math.sqrt(nearestSquared);
            return;
        }
        /** 当前最近宝箱距离 */
        const distance = Math.sqrt(this._targets[0].distanceSquared);
        /** 覆盖目标且冷却完成的最佳完整配置 */
        let best: LocationSource = null;
        for (const source of this._readySources) {
            if (source.profile.maxDistance >= distance) {
                if (best === null || this.isMorePrecise(source.profile, best.profile, distance)) best = source;
            }
        }
        this._boxes.findLocationTargets(position.x, position.y, best.profile.maxDistance, best.profile.maxTargets, this._targets);
        this._isLoading = true;
        this.show(best.profile).catch(error => {
            this._loadFailed = true;
            console.error('[TreasureLocationSystem] 寻宝提示加载或播放失败', error);
        }).finally(() => { this._isLoading = false; });
    }

    /** 只比较整档精度，冲突时使用显式优先级 */
    private isMorePrecise(left: TreasureLocationProfile, right: TreasureLocationProfile, distance: number) {
        /** 左侧来源的实际精度 */
        const leftValue = evaluateTreasureLocation(distance, left);
        /** 右侧来源的实际精度 */
        const rightValue = evaluateTreasureLocation(distance, right);
        if (leftValue.bgScaleX <= rightValue.bgScaleX && leftValue.maxErrorDeg <= rightValue.maxErrorDeg) return true;
        if (leftValue.bgScaleX >= rightValue.bgScaleX && leftValue.maxErrorDeg >= rightValue.maxErrorDeg) return false;
        return left.priority > right.priority;
    }

    /** 宝图在提示开始后消耗冷却，周期技能已经在探测时计时 */
    private async show(profile: TreasureLocationProfile) {
        /** 当前这一批目标快照 */
        const targets = this._targets.slice();
        /** 异步开始时的来源批次 */
        const sourceVersion = this._sourceVersion;
        /** 查询时的玩家横坐标 */
        const queryX = this._lastX;
        /** 查询时的玩家纵坐标 */
        const queryY = this._lastY;
        /** 查询时的宝箱记录版本 */
        const queryRevision = this._lastRevision;
        /** 加载后仍属于本局且目标有效的检查 */
        const isCurrent = () => !this._closed && sourceVersion === this._sourceVersion
            && targets.every(target => this._boxes.isLocationTargetAvailable(target));
        /** 此次提示是否成功开始 */
        const shown = await app.combatData.commonBattleHUD.showTreasureLocation({ profile, targets, isCurrent,
            canStart: () => {
                /** 资源加载完成后的玩家位置 */
                const position = app.combatData.heroData.node.worldPosition;
                return position.x === queryX && position.y === queryY && this._boxes.locationRevision === queryRevision;
            },
        });
        if (shown && !this._closed) {
            /** 提示开始时的战斗时间 */
            const now = app.combatData.battleTimeSystem.elapsedSeconds;
            for (const source of this._sources.values()) {
                if (source.profile.periodic !== true && source.readyAt <= now
                    && source.profile.maxDistance * source.profile.maxDistance >= targets[0].distanceSquared) {
                    source.readyAt = now + source.profile.cooldown;
                }
            }
            this.invalidate();
        } else if (!this._closed) {
            this.invalidate();
        }
    }

    /** 构建本局增益与剩余冷却快照 */
    public getSaveData(): TreasureLocationSaveData {
        /** 保存时的战斗时刻 */
        const now = app.combatData.battleTimeSystem.elapsedSeconds;
        return { mapToken: this.mapToken, sources: Array.from(this._sources, ([key, source]) => ({
            key, profile: { ...source.profile }, remaining: Math.max(0, source.readyAt - now),
        })) };
    }

    /** 读档只恢复本局增益，不读取新使用的局外宝图 */
    public restore(data: TreasureLocationSaveData | undefined) {
        if (data === undefined) return;
        if (typeof data.mapToken !== 'string' || !Array.isArray(data.sources)) throw new Error('[TreasureLocation] 寻宝存档结构非法');
        this.mapToken = data.mapToken;
        for (const saved of data.sources) {
            if (typeof saved.key !== 'string' || !Number.isFinite(saved.remaining) || saved.remaining < 0
                || this._sources.has(saved.key)) throw new Error('[TreasureLocation] 寻宝来源存档非法');
            validateTreasureLocationProfile(saved.profile);
            this._sources.set(saved.key, { profile: { ...saved.profile }, readyAt: saved.remaining });
        }
    }

    /** 存档时间恢复后将剩余冷却转换成同一战斗时钟 */
    public rebaseRestoredTime(elapsed: number) {
        for (const source of this._sources.values()) source.readyAt += elapsed;
        this.invalidate();
    }

    /** 退出本局，使异步加载返回的旧请求失效 */
    public shutdown() {
        this._closed = true;
        this._sources.clear();
        this._targets.length = 0;
    }
}
