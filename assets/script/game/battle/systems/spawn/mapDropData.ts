import app from '../../../../app';
import { MapDropSpawnType, resolveMapDropSpawnType } from './mapDropSpawnType';
import { BattleMode } from '../../../../model/combatData';
import { ENDLESS_SPAWN_WAVE_TABLE_NAME } from './enemySpawnData';

/** 地图配置 */
interface MapRow {
    /** 地图名称 */
    name: string;
    /** 刷怪与掉落波次配置表名称 */
    spawnWave: string;
}

/** 地图掉落波次配置 */
interface MapDropRow {
    /** 开局后开始刷新的绝对时间 */
    startTime?: number;
    /** 是否为 Boss 波次 */
    bossWave?: boolean;
    /** 随机事件生成对象编号列表 */
    eventPool?: number[];
    /** 对应随机事件生成对象数量列表 */
    eventCount?: number[];
    /** 对应随机事件生成对象持续生成时间列表 */
    eventDuration?: number[];
    /** 对应单个随机事件生成对象存活时间列表 */
    eventDuration_1?: number[];
}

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
        const mapRow = mapTable[String(this._mapId)];
        if (!mapRow) {
            throw new Error(`[MapDropData] 地图配置不存在: mapId=${this._mapId}`);
        }

        /** 当前地图统一波次配置表名称 */
        const spawnWaveTableName = app.combatData.battleMode === BattleMode.ENDLESS
            ? ENDLESS_SPAWN_WAVE_TABLE_NAME
            : String(mapRow.spawnWave);
        /** 当前地图统一波次配置表 */
        const spawnWaveTable = app.dataConfig.getTable<Record<string, MapDropRow>>(spawnWaveTableName);
        this._currentStageRuntime = this.buildStageRuntime(this._mapId, mapRow, spawnWaveTableName, spawnWaveTable);
    }

    /** 构建当前地图掉落运行时数据 */
    private buildStageRuntime(
        mapId: number,
        mapRow: MapRow,
        spawnWaveTableName: string,
        spawnWaveTable: Record<string, MapDropRow>,
    ) {
        const stageRuntime: MapDropStageRuntime = {
            mapId: mapId,
            name: String(mapRow.name),
            waveList: [],
            waveMap: new Map(),
            warmupSummary: {
                unitIdList: [],
                buildingIdList: [],
                maxCountByUnitId: new Map(),
            },
        };

        const rowKeyList = Object.keys(spawnWaveTable);
        rowKeyList.sort((left, right) => Number(left) - Number(right));
        for (let i = 0; i < rowKeyList.length; i++) {
            const rowKey = rowKeyList[i];
            const row = spawnWaveTable[rowKey];
            const waveRuntime = this.buildWaveRuntime(rowKey, row);
            if (stageRuntime.waveMap.has(waveRuntime.wave)) {
                throw new Error(`[MapDropData] 波次编号重复: table=${spawnWaveTableName}, wave=${waveRuntime.wave}`);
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
        const wave = Number(rowKey);
        if (!Number.isFinite(wave) || wave <= 0) {
            throw new Error(`[MapDropData] 波次编号非法: wave=${rowKey}`);
        }

        /** 波次运行时起始时间，Boss 波不依赖配置时间 */
        let startTime = 0;
        if (row.bossWave !== true) {
            startTime = Number(row.startTime);
            if (!Number.isFinite(startTime) || startTime < 0) {
                throw new Error(`[MapDropData] 波次开始时间非法: row=${rowKey}, startTime=${row.startTime}`);
            }
        }

        /** 当前波次事件数组解析结果 */
        const eventArrayData = this.parseOptionalEventArrayData(row, rowKey);
        /** 生成对象编号列表 */
        const spawnIdList = eventArrayData.spawnIdList;
        const countList = eventArrayData.countList;
        const durationList = eventArrayData.durationList;
        const poolDurationList = eventArrayData.poolDurationList;
        this.assertSameArrayLength(rowKey, 'eventPool', spawnIdList.length, 'eventCount', countList.length);
        this.assertSameArrayLength(rowKey, 'eventPool', spawnIdList.length, 'eventDuration', durationList.length);
        this.assertSameArrayLength(rowKey, 'eventPool', spawnIdList.length, 'eventDuration_1', poolDurationList.length);

        /** 当前波次生成对象列表 */
        const spawnList: MapDropSpawnRuntime[] = [];
        let totalCount = 0;
        for (let i = 0; i < spawnIdList.length; i++) {
            /** 当前生成对象编号 */
            const spawnId = spawnIdList[i];
            /** 当前生成对象类型 */
            const spawnType = resolveMapDropSpawnType(spawnId);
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

    /** 解析可选地图事件数组，整组缺失表示当前波次没有地图事件 */
    private parseOptionalEventArrayData(row: MapDropRow, rowKey: string) {
        /** 事件对象编号字段是否缺失 */
        const isEventPoolMissing = row.eventPool === undefined;
        /** 事件对象数量字段是否缺失 */
        const isEventCountMissing = row.eventCount === undefined;
        /** 事件生成时长字段是否缺失 */
        const isEventDurationMissing = row.eventDuration === undefined;
        /** 事件存活时长字段是否缺失 */
        const isEventPoolDurationMissing = row.eventDuration_1 === undefined;

        if (isEventPoolMissing && isEventCountMissing && isEventDurationMissing && isEventPoolDurationMissing) {
            return {
                spawnIdList: [],
                countList: [],
                durationList: [],
                poolDurationList: [],
            };
        }

        if (isEventPoolMissing || isEventCountMissing || isEventDurationMissing || isEventPoolDurationMissing) {
            throw new Error(`[MapDropData] 地图事件配置字段不完整: table=spawnWave, row=${rowKey}`);
        }

        return {
            spawnIdList: this.parseRequiredIntegerArray(row.eventPool, 'spawnWave', rowKey, 'eventPool', true),
            countList: this.parseRequiredIntegerArray(row.eventCount, 'spawnWave', rowKey, 'eventCount', true),
            durationList: this.parseRequiredNumberArray(row.eventDuration, 'spawnWave', rowKey, 'eventDuration', false),
            poolDurationList: this.parseRequiredNumberArray(row.eventDuration_1, 'spawnWave', rowKey, 'eventDuration_1', false),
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

    /** 获取当前地图涉及的建筑编号列表 */
    public getCurrentStageBuildingIdList() {
        if (!this._currentStageRuntime) {
            return [];
        }
        return this._currentStageRuntime.warmupSummary.buildingIdList;
    }
}
