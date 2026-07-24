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
    /** 生成对象编号列表 */
    pool: number[];
    /** 生成对象类型列表 */
    poolType: string[];
    /** 对应生成对象数量列表 */
    count: number[];
    /** 对应生成对象持续生成时间列表 */
    duration: number[];
    /** 对应单个生成对象存活时间列表 */
    poolDuration: number[];
}

/** 地图掉落生成对象类型 */
export type MapDropSpawnType = 'unit' | 'building' | 'item';

/** 单种地图掉落生成运行时数据 */
export interface MapDropSpawnRuntime {
    /** 生成对象编号 */
    spawnId: number;
    /** 生成对象类型 */
    spawnType: MapDropSpawnType;
    /** 总数量 */
    count: number;
    /** 持续生成时长 */
    duration: number;
    /** 单个生成对象存活时长，0 表示永不自动回收 */
    poolDuration: number;
    /** 单个生成对象生成间隔 */
    spawnInterval: number;
}

/** 地图掉落单波运行时数据 */
export interface MapDropWaveRuntime {
    /** 波次编号 */
    wave: number;
    /** 开局后开始刷新的绝对时间 */
    startTime: number;
    /** 当前波次全部掉落生成配置 */
    spawnList: MapDropSpawnRuntime[];
    /** 当前波次生成对象总量 */
    totalCount: number;
}

/** 地图掉落对象池预热统计 */
export interface MapDropWarmupSummary {
    /** 本地图会出现的单位编号列表 */
    unitIdList: number[];
    /** 本地图会出现的建筑编号列表 */
    buildingIdList: number[];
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
                buildingIdList: [],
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

        /** 生成对象编号列表 */
        const spawnIdList = this.parseRequiredIntegerArray(row.pool, 'mapDropData', rowKey, 'pool', true);
        /** 生成对象类型列表 */
        const spawnTypeList = this.parseRequiredSpawnTypeArray(row.poolType, rowKey);
        const countList = this.parseRequiredIntegerArray(row.count, 'mapDropData', rowKey, 'count', true);
        const durationList = this.parseRequiredNumberArray(row.duration, 'mapDropData', rowKey, 'duration', false);
        const poolDurationList = this.parseRequiredNumberArray(row.poolDuration, 'mapDropData', rowKey, 'poolDuration', false);
        this.assertSameArrayLength(rowKey, 'pool', spawnIdList.length, 'poolType', spawnTypeList.length);
        this.assertSameArrayLength(rowKey, 'pool', spawnIdList.length, 'count', countList.length);
        this.assertSameArrayLength(rowKey, 'pool', spawnIdList.length, 'duration', durationList.length);
        this.assertSameArrayLength(rowKey, 'pool', spawnIdList.length, 'poolDuration', poolDurationList.length);

        /** 当前波次生成对象列表 */
        const spawnList: MapDropSpawnRuntime[] = [];
        let totalCount = 0;
        for (let i = 0; i < spawnIdList.length; i++) {
            /** 当前生成对象编号 */
            const spawnId = spawnIdList[i];
            /** 当前生成对象类型 */
            const spawnType = spawnTypeList[i];
            const count = countList[i];
            const duration = durationList[i];
            const poolDuration = poolDurationList[i];
            let spawnInterval = 0;
            if (count > 0) {
                if (duration > 0) {
                    spawnInterval = duration / count;
                }
            }
            spawnList.push({
                spawnId: spawnId,
                spawnType: spawnType,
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
            spawnList: spawnList,
            totalCount: totalCount,
        };
    }

    /** 构建对象池预热统计 */
    private buildWarmupSummary(stageRuntime: MapDropStageRuntime) {
        const unitIdSet: Set<number> = new Set();
        /** 建筑编号去重集合 */
        const buildingIdSet: Set<number> = new Set();
        const maxCountByUnitId: Map<number, number> = new Map();

        for (let i = 0; i < stageRuntime.waveList.length; i++) {
            const waveRuntime = stageRuntime.waveList[i];
            for (let j = 0; j < waveRuntime.spawnList.length; j++) {
                const spawnRuntime = waveRuntime.spawnList[j];
                if (spawnRuntime.spawnType !== 'unit') {
                    if (spawnRuntime.spawnType === 'building') {
                        buildingIdSet.add(spawnRuntime.spawnId);
                    }
                    continue;
                }
                unitIdSet.add(spawnRuntime.spawnId);
                const oldMaxCount = maxCountByUnitId.get(spawnRuntime.spawnId);
                if (oldMaxCount === undefined || spawnRuntime.count > oldMaxCount) {
                    maxCountByUnitId.set(spawnRuntime.spawnId, spawnRuntime.count);
                }
            }
        }

        stageRuntime.warmupSummary.unitIdList = Array.from(unitIdSet.values()).sort(this.sortNumber);
        stageRuntime.warmupSummary.buildingIdList = Array.from(buildingIdSet.values()).sort(this.sortNumber);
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

    /** 解析必填生成对象类型数组 */
    private parseRequiredSpawnTypeArray(rawValue: unknown, rowKey: string) {
        if (!Array.isArray(rawValue)) {
            throw new Error(`[MapDropData] 配置字段不是数组: table=mapDropData, row=${rowKey}, field=poolType, value=${rawValue}`);
        }
        if (rawValue.length <= 0) {
            throw new Error(`[MapDropData] 配置数组不能为空: table=mapDropData, row=${rowKey}, field=poolType`);
        }

        const spawnTypeList: MapDropSpawnType[] = [];
        for (let i = 0; i < rawValue.length; i++) {
            const spawnType = rawValue[i];
            if (spawnType !== 'unit' && spawnType !== 'building' && spawnType !== 'item') {
                throw new Error(`[MapDropData] 生成对象类型非法: table=mapDropData, row=${rowKey}, field=poolType, index=${i}, value=${spawnType}`);
            }
            spawnTypeList.push(spawnType);
        }
        return spawnTypeList;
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

    /** 获取当前地图涉及的建筑编号列表 */
    public getCurrentStageBuildingIdList() {
        if (!this._currentStageRuntime) {
            return [];
        }
        return this._currentStageRuntime.warmupSummary.buildingIdList;
    }
}
