import app from '../../../../app';

/** 地图配置 */
interface MapRow {
    /** 地图名称 */
    name: string;
    /** 地图掉落事件编号 */
    mapDropId?: number;
}

/** 地图掉落波次配置 */
interface MapDropRow {
    /**
     * 地图掉落分组编号
     * 当前配置表沿用 stageId 字段保存 mapDropId
     */
    stageId: number;
    /** 波次编号 */
    wave: number;
    /** 开局后开始刷新的绝对时间 */
    startTime: number;
    /** 单位编号列表 */
    pool: number[];
    /** 对应单位数量列表 */
    count: number[];
    /** 对应单位持续生成时间列表 */
    duration: number[];
    /** 对应单个单位存活时间列表 */
    poolDuration: number[];
}

/** 单种地图掉落运行时数据 */
export interface MapDropUnitRuntime {
    /** 单位编号 */
    unitId: number;
    /** 总数量 */
    count: number;
    /** 持续生成时长 */
    duration: number;
    /** 单个单位存活时长 */
    poolDuration: number;
    /** 单只单位生成间隔 */
    spawnInterval: number;
}

/** 地图掉落单波运行时数据 */
export interface MapDropWaveRuntime {
    /** 波次编号 */
    wave: number;
    /** 开局后开始刷新的绝对时间 */
    startTime: number;
    /** 当前波次全部掉落单位配置 */
    unitSpawnList: MapDropUnitRuntime[];
    /** 当前波次单位总量 */
    totalCount: number;
}

/** 地图掉落对象池预热统计 */
export interface MapDropWarmupSummary {
    /** 本地图会出现的单位编号列表 */
    unitIdList: number[];
    /** 每种单位的建议预热上限 */
    maxCountByUnitId: Map<number, number>;
}

/** 当前地图掉落运行时数据 */
export interface MapDropStageRuntime {
    /** 地图编号 */
    mapId: number;
    /** 地图名称 */
    name: string;
    /** 地图掉落事件编号 */
    mapDropId: number;
    /** 波次列表 */
    waveList: MapDropWaveRuntime[];
    /** 波次索引 */
    waveMap: Map<number, MapDropWaveRuntime>;
    /** 本图对象池预热统计 */
    warmupSummary: MapDropWarmupSummary;
}

export class MapDropData {
    /** 当前地图编号 */
    private _mapId: number = 1;

    /** 当前地图掉落运行时数据 */
    private _currentStageRuntime: MapDropStageRuntime = null;

    constructor() {
    }

    public initUI(data?: unknown) {
        this._mapId = Number(data);
        this.addListener();
    }

    public addListener() {
        this.buildMapDropRuntime();
    }

    /** 整理地图掉落配置并构建当前地图缓存 */
    private buildMapDropRuntime() {
        const mapTable = app.dataConfig.getTable<Record<string, MapRow>>('mapData');
        const mapDropTable = app.dataConfig.getTable<Record<string, MapDropRow>>('mapDropData');
        const mapRow = mapTable[String(this._mapId)];
        if (!mapRow) {
            throw new Error(`[MapDropData] 地图配置不存在: mapId=${this._mapId}`);
        }

        const mapDropId = Number(mapRow.mapDropId);
        if (!Number.isFinite(mapDropId) || mapDropId <= 0) {
            this._currentStageRuntime = null;
            return;
        }

        this._currentStageRuntime = this.buildStageRuntime(this._mapId, mapRow, mapDropId, mapDropTable);
    }

    /** 构建当前地图掉落运行时数据 */
    private buildStageRuntime(
        mapId: number,
        mapRow: MapRow,
        mapDropId: number,
        mapDropTable: Record<string, MapDropRow>,
    ) {
        const stageRuntime: MapDropStageRuntime = {
            mapId: mapId,
            name: String(mapRow.name),
            mapDropId: mapDropId,
            waveList: [],
            waveMap: new Map(),
            warmupSummary: {
                unitIdList: [],
                maxCountByUnitId: new Map(),
            },
        };

        const rowKeyList = Object.keys(mapDropTable);
        rowKeyList.sort((left, right) => Number(left) - Number(right));
        for (let i = 0; i < rowKeyList.length; i++) {
            const rowKey = rowKeyList[i];
            const row = mapDropTable[rowKey];
            const rowMapDropId = Number(row.stageId);
            if (rowMapDropId !== mapDropId) {
                continue;
            }

            const waveRuntime = this.buildWaveRuntime(rowKey, row);
            if (stageRuntime.waveMap.has(waveRuntime.wave)) {
                throw new Error(`[MapDropData] 波次编号重复: row=${rowKey}, mapDropId=${mapDropId}, wave=${waveRuntime.wave}`);
            }

            stageRuntime.waveMap.set(waveRuntime.wave, waveRuntime);
            stageRuntime.waveList.push(waveRuntime);
        }

        stageRuntime.waveList.sort(this.sortWaveRuntime);
        this.buildWarmupSummary(stageRuntime);
        return stageRuntime;
    }

    /** 构建单波运行时数据 */
    private buildWaveRuntime(rowKey: string, row: MapDropRow) {
        const wave = Number(row.wave);
        const startTime = Number(row.startTime);
        if (!Number.isFinite(wave) || wave <= 0) {
            throw new Error(`[MapDropData] 波次编号非法: row=${rowKey}, wave=${row.wave}`);
        }
        if (!Number.isFinite(startTime) || startTime < 0) {
            throw new Error(`[MapDropData] 波次开始时间非法: row=${rowKey}, startTime=${row.startTime}`);
        }

        const unitIdList = this.parseRequiredIntegerArray(row.pool, 'mapDropData', rowKey, 'pool', true);
        const countList = this.parseRequiredIntegerArray(row.count, 'mapDropData', rowKey, 'count', true);
        const durationList = this.parseRequiredNumberArray(row.duration, 'mapDropData', rowKey, 'duration', false);
        const poolDurationList = this.parseRequiredNumberArray(row.poolDuration, 'mapDropData', rowKey, 'poolDuration', false);
        this.assertSameArrayLength(rowKey, 'pool', unitIdList.length, 'count', countList.length);
        this.assertSameArrayLength(rowKey, 'pool', unitIdList.length, 'duration', durationList.length);
        this.assertSameArrayLength(rowKey, 'pool', unitIdList.length, 'poolDuration', poolDurationList.length);

        const unitSpawnList: MapDropUnitRuntime[] = [];
        let totalCount = 0;
        for (let i = 0; i < unitIdList.length; i++) {
            const unitId = unitIdList[i];
            const count = countList[i];
            const duration = durationList[i];
            const poolDuration = poolDurationList[i];
            let spawnInterval = 0;
            if (count > 0) {
                if (duration > 0) {
                    spawnInterval = duration / count;
                }
            }
            unitSpawnList.push({
                unitId: unitId,
                count: count,
                duration: duration,
                poolDuration: poolDuration,
                spawnInterval: spawnInterval,
            });
            totalCount += count;
        }

        return {
            wave: wave,
            startTime: startTime,
            unitSpawnList: unitSpawnList,
            totalCount: totalCount,
        };
    }

    /** 构建对象池预热统计 */
    private buildWarmupSummary(stageRuntime: MapDropStageRuntime) {
        const unitIdSet: Set<number> = new Set();
        const maxCountByUnitId: Map<number, number> = new Map();

        for (let i = 0; i < stageRuntime.waveList.length; i++) {
            const waveRuntime = stageRuntime.waveList[i];
            for (let j = 0; j < waveRuntime.unitSpawnList.length; j++) {
                const unitRuntime = waveRuntime.unitSpawnList[j];
                unitIdSet.add(unitRuntime.unitId);
                const oldMaxCount = maxCountByUnitId.get(unitRuntime.unitId);
                if (oldMaxCount === undefined || unitRuntime.count > oldMaxCount) {
                    maxCountByUnitId.set(unitRuntime.unitId, unitRuntime.count);
                }
            }
        }

        stageRuntime.warmupSummary.unitIdList = Array.from(unitIdSet.values()).sort(this.sortNumber);
        stageRuntime.warmupSummary.maxCountByUnitId = maxCountByUnitId;
    }

    /** 波次排序 */
    private sortWaveRuntime(left: MapDropWaveRuntime, right: MapDropWaveRuntime) {
        if (left.startTime !== right.startTime) {
            return left.startTime - right.startTime;
        }
        return left.wave - right.wave;
    }

    /** 数字升序 */
    private sortNumber(left: number, right: number) {
        return left - right;
    }

    /** 解析必填整数数组 */
    private parseRequiredIntegerArray(
        rawValue: unknown,
        tableName: string,
        rowKey: string,
        fieldName: string,
        mustBePositive: boolean,
    ) {
        if (!Array.isArray(rawValue)) {
            throw new Error(`[MapDropData] 配置字段不是数组: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        if (rawValue.length <= 0) {
            throw new Error(`[MapDropData] 配置数组不能为空: table=${tableName}, row=${rowKey}, field=${fieldName}`);
        }

        const numberList: number[] = [];
        for (let i = 0; i < rawValue.length; i++) {
            const currentValue = Number(rawValue[i]);
            if (!Number.isFinite(currentValue)) {
                throw new Error(`[MapDropData] 配置数组存在非法数字: table=${tableName}, row=${rowKey}, field=${fieldName}, index=${i}, value=${rawValue[i]}`);
            }
            if (mustBePositive) {
                if (currentValue <= 0) {
                    throw new Error(`[MapDropData] 配置数组项必须大于0: table=${tableName}, row=${rowKey}, field=${fieldName}, index=${i}, value=${currentValue}`);
                }
            }
            numberList.push(currentValue | 0);
        }
        return numberList;
    }

    /** 解析必填数字数组 */
    private parseRequiredNumberArray(
        rawValue: unknown,
        tableName: string,
        rowKey: string,
        fieldName: string,
        mustBePositive: boolean,
    ) {
        if (!Array.isArray(rawValue)) {
            throw new Error(`[MapDropData] 配置字段不是数组: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        if (rawValue.length <= 0) {
            throw new Error(`[MapDropData] 配置数组不能为空: table=${tableName}, row=${rowKey}, field=${fieldName}`);
        }

        const numberList: number[] = [];
        for (let i = 0; i < rawValue.length; i++) {
            const currentValue = Number(rawValue[i]);
            if (!Number.isFinite(currentValue)) {
                throw new Error(`[MapDropData] 配置数组存在非法数字: table=${tableName}, row=${rowKey}, field=${fieldName}, index=${i}, value=${rawValue[i]}`);
            }
            if (mustBePositive) {
                if (currentValue <= 0) {
                    throw new Error(`[MapDropData] 配置数组项必须大于0: table=${tableName}, row=${rowKey}, field=${fieldName}, index=${i}, value=${currentValue}`);
                }
            }
            numberList.push(currentValue);
        }
        return numberList;
    }

    /** 校验两个配置数组长度一致 */
    private assertSameArrayLength(
        rowKey: string,
        leftFieldName: string,
        leftLength: number,
        rightFieldName: string,
        rightLength: number,
    ) {
        if (leftLength === rightLength) {
            return;
        }
        throw new Error(`[MapDropData] 配置数组长度不一致: row=${rowKey}, ${leftFieldName}.length=${leftLength}, ${rightFieldName}.length=${rightLength}`);
    }

    /** 获取当前地图运行时数据 */
    public getCurrentStageRuntime() {
        return this._currentStageRuntime;
    }

    /** 当前地图是否存在掉落事件 */
    public hasCurrentStageRuntime() {
        return this._currentStageRuntime !== null;
    }

    /** 获取当前地图涉及的单位编号列表 */
    public getCurrentStageUnitIdList() {
        if (!this._currentStageRuntime) {
            return [];
        }
        return this._currentStageRuntime.warmupSummary.unitIdList;
    }

    /** 获取当前地图每种单位的建议预热上限 */
    public getCurrentStageWarmupCountByUnitId() {
        if (!this._currentStageRuntime) {
            return new Map<number, number>();
        }
        return this._currentStageRuntime.warmupSummary.maxCountByUnitId;
    }
}
