import app from '../../../../app';

/** 地图配置 */
interface MapRow {
    /** 地图名称 */
    name: string;
    /** 关卡编号 */
    stageId: number;
    /** 场上敌人最大数量 */
    enemyMaxCount: number;
}

/** 波次配置 */
interface SpawnWaveRow {
    /** 关卡编号 */
    stageId: number;
    /** 波次编号 */
    wave: number;
    /** 开局后开始刷新的绝对时间 */
    startTime: number;
    /** 本波怪物编号列表 */
    enemyId: number[];
    /** 对应怪物数量列表 */
    count: number[];
    /** 对应怪物持续时间列表 */
    duration: number[];
    /** 对应怪物基础倍率列表 */
    baseMultiplier: number[];
    /** 是否为 Boss 波次 */
    bossWave?: boolean;
    /** 是否需要清空前置敌人后才触发 */
    clearPrevEnemy?: boolean;
}

/** 单种怪物的波次运行时数据 */
export interface SpawnEnemyRuntime {
    /** 怪物编号 */
    enemyId: number;
    /** 本波该怪物总数量 */
    count: number;
    /** 本波该怪物持续时间 */
    duration: number;
    /** 本波该怪物基础倍率 */
    baseMultiplier: number;
    /** 单只怪物生成间隔 */
    spawnInterval: number;
}

/** 单波运行时数据 */
export interface SpawnWaveRuntime {
    /** 波次编号 */
    wave: number;
    /** 开局后开始刷新的绝对时间 */
    startTime: number;
    /** 当前波次的全部怪物配置 */
    enemySpawnList: SpawnEnemyRuntime[];
    /** 当前波次怪物总量 */
    totalCount: number;
    /** 是否为 Boss 波次 */
    bossWave: boolean;
    /** 是否需要清空前置敌人后才触发 */
    clearPrevEnemy: boolean;
}

/** 对象池预热统计 */
export interface SpawnWarmupSummary {
    /** 本关涉及的怪物编号列表 */
    enemyIdList: number[];
    /** 每种怪物的建议预热上限 */
    maxCountByEnemyId: Map<number, number>;
    /** 单波最高刷怪数 */
    maxWaveCount: number;
    /** 全关总刷怪数 */
    totalSpawnCount: number;
}

/** 关卡运行时数据 */
export interface SpawnStageRuntime {
    /** 关卡编号 */
    stageId: number;
    /** 地图编号 */
    mapId: number;
    /** 关卡名称 */
    name: string;
    /** 场上敌人最大数量 */
    enemyMaxCount: number;
    /** 波次列表 */
    waveList: SpawnWaveRuntime[];
    /** 波次索引 */
    waveMap: Map<number, SpawnWaveRuntime>;
    /** 本关对象池预热统计 */
    warmupSummary: SpawnWarmupSummary;
}

export class EnemySpawnData {
    /** 当前关卡编号 */
    private _stageId: number = 1;

    /** 关卡运行时缓存 */
    private _stageRuntimeMap: Map<number, SpawnStageRuntime> = new Map();

    /** 当前关卡运行时数据 */
    private _currentStageRuntime: SpawnStageRuntime = null;

    constructor() {
    }

    public initUI(data?: unknown) {
        this._stageId = Number(data);
        this.addListener();
    }

    public addListener() {
        this.buildSpawnRuntime();
    }

    /** 整理刷怪配置并构建当前关卡缓存 */
    private buildSpawnRuntime() {
        const mapTable = app.dataConfig.getTable<Record<string, MapRow>>('mapData');
        const spawnWaveTable = app.dataConfig.getTable<Record<string, SpawnWaveRow>>('spawnWaveData');

        this._stageRuntimeMap = this.buildStageRuntimeMap(mapTable, spawnWaveTable);

        const currentStageRuntime = this._stageRuntimeMap.get(this._stageId);
        if (!currentStageRuntime) {
            throw new Error(`[EnemySpawnData] 当前关卡刷怪数据不存在: stageId=${this._stageId}`);
        }
        this._currentStageRuntime = currentStageRuntime;
    }

    /** 构建关卡运行时缓存 */
    private buildStageRuntimeMap(
        mapTable: Record<string, MapRow>,
        spawnWaveTable: Record<string, SpawnWaveRow>,
    ) {
        const stageRuntimeMap: Map<number, SpawnStageRuntime> = new Map();
        const mapKeyList = Object.keys(mapTable);
        for (let i = 0; i < mapKeyList.length; i++) {
            const mapKey = mapKeyList[i];
            const mapRow = mapTable[mapKey];
            const stageId = Number(mapRow.stageId);
            const mapId = Number(mapKey);
            if (stageRuntimeMap.has(stageId)) {
                continue;
            }

            stageRuntimeMap.set(stageId, {
                stageId: stageId,
                mapId: mapId,
                name: String(mapRow.name),
                enemyMaxCount: this.parseRequiredPositiveNumber(mapRow.enemyMaxCount, 'mapData', mapKey, 'enemyMaxCount'),
                waveList: [],
                waveMap: new Map(),
                warmupSummary: {
                    enemyIdList: [],
                    maxCountByEnemyId: new Map(),
                    maxWaveCount: 0,
                    totalSpawnCount: 0,
                },
            });
        }

        const waveKeyList = Object.keys(spawnWaveTable);
        waveKeyList.sort((left, right) => Number(left) - Number(right));
        for (let i = 0; i < waveKeyList.length; i++) {
            const waveKey = waveKeyList[i];
            const waveRow = spawnWaveTable[waveKey];
            const stageId = Number(waveRow.stageId);
            const stageRuntime = stageRuntimeMap.get(stageId);
            if (!stageRuntime) {
                throw new Error(`[EnemySpawnData] 刷怪波次关联关卡不存在: row=${waveKey}, stageId=${stageId}`);
            }

            const waveRuntime = this.buildWaveRuntime(waveKey, waveRow);
            if (stageRuntime.waveMap.has(waveRuntime.wave)) {
                throw new Error(`[EnemySpawnData] 波次编号重复: row=${waveKey}, stageId=${stageId}, wave=${waveRuntime.wave}`);
            }

            stageRuntime.waveMap.set(waveRuntime.wave, waveRuntime);
            stageRuntime.waveList.push(waveRuntime);
        }

        const stageRuntimeList = Array.from(stageRuntimeMap.values());
        for (let i = 0; i < stageRuntimeList.length; i++) {
            const stageRuntime = stageRuntimeList[i];
            stageRuntime.waveList.sort(this.sortWaveRuntime);
            this.buildStageWarmupSummary(stageRuntime);
        }

        return stageRuntimeMap;
    }

    /** 构建单波运行时数据 */
    private buildWaveRuntime(waveKey: string, waveRow: SpawnWaveRow) {
        const wave = Number(waveRow.wave);
        const startTime = Number(waveRow.startTime);
        if (!Number.isFinite(wave) || wave <= 0) {
            throw new Error(`[EnemySpawnData] 波次编号非法: row=${waveKey}, wave=${waveRow.wave}`);
        }
        if (!Number.isFinite(startTime) || startTime < 0) {
            throw new Error(`[EnemySpawnData] 波次开始时间非法: row=${waveKey}, startTime=${waveRow.startTime}`);
        }

        const enemyIdList = this.parseRequiredIntegerArray(waveRow.enemyId, 'spawnWaveData', waveKey, 'enemyId', true);
        const countList = this.parseRequiredIntegerArray(waveRow.count, 'spawnWaveData', waveKey, 'count', true);
        const durationList = this.parseRequiredNumberArray(waveRow.duration, 'spawnWaveData', waveKey, 'duration', false);
        const baseMultiplierList = this.parseRequiredNumberArray(waveRow.baseMultiplier, 'spawnWaveData', waveKey, 'baseMultiplier', true);
        this.assertSameArrayLength(waveKey, 'enemyId', enemyIdList.length, 'count', countList.length);
        this.assertSameArrayLength(waveKey, 'enemyId', enemyIdList.length, 'duration', durationList.length);
        this.assertSameArrayLength(waveKey, 'enemyId', enemyIdList.length, 'baseMultiplier', baseMultiplierList.length);

        const enemySpawnList: SpawnEnemyRuntime[] = [];
        let totalCount = 0;
        for (let i = 0; i < enemyIdList.length; i++) {
            const enemyId = enemyIdList[i];
            const count = countList[i];
            const duration = durationList[i];
            const baseMultiplier = baseMultiplierList[i];
            const spawnInterval = count > 0 && duration > 0 ? duration / count : 0;
            enemySpawnList.push({
                enemyId: enemyId,
                count: count,
                duration: duration,
                baseMultiplier: baseMultiplier,
                spawnInterval: spawnInterval,
            });
            totalCount += count;
        }

        return {
            wave: wave,
            startTime: startTime,
            enemySpawnList: enemySpawnList,
            totalCount: totalCount,
            bossWave: waveRow.bossWave === true,
            clearPrevEnemy: waveRow.clearPrevEnemy === true,
        };
    }

    /** 构建单关预热统计 */
    private buildStageWarmupSummary(stageRuntime: SpawnStageRuntime) {
        const warmupSummary = stageRuntime.warmupSummary;
        const enemyIdSet: Set<number> = new Set();
        const maxCountByEnemyId: Map<number, number> = new Map();

        for (let i = 0; i < stageRuntime.waveList.length; i++) {
            const waveRuntime = stageRuntime.waveList[i];
            warmupSummary.totalSpawnCount += waveRuntime.totalCount;
            if (waveRuntime.totalCount > warmupSummary.maxWaveCount) {
                warmupSummary.maxWaveCount = waveRuntime.totalCount;
            }

            for (let j = 0; j < waveRuntime.enemySpawnList.length; j++) {
                const enemySpawnRuntime = waveRuntime.enemySpawnList[j];
                enemyIdSet.add(enemySpawnRuntime.enemyId);

                const oldMaxCount = maxCountByEnemyId.get(enemySpawnRuntime.enemyId);
                if (oldMaxCount === undefined || enemySpawnRuntime.count > oldMaxCount) {
                    maxCountByEnemyId.set(enemySpawnRuntime.enemyId, enemySpawnRuntime.count);
                }
            }
        }

        warmupSummary.enemyIdList = Array.from(enemyIdSet.values()).sort(this.sortNumber);
        warmupSummary.maxCountByEnemyId = maxCountByEnemyId;
    }

    /** 波次排序 */
    private sortWaveRuntime(left: SpawnWaveRuntime, right: SpawnWaveRuntime) {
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
            throw new Error(`[EnemySpawnData] 配置字段不是数组: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        if (rawValue.length <= 0) {
            throw new Error(`[EnemySpawnData] 配置数组不能为空: table=${tableName}, row=${rowKey}, field=${fieldName}`);
        }

        const numberList: number[] = [];
        for (let i = 0; i < rawValue.length; i++) {
            const currentValue = Number(rawValue[i]);
            if (!Number.isFinite(currentValue)) {
                throw new Error(`[EnemySpawnData] 配置数组存在非法数字: table=${tableName}, row=${rowKey}, field=${fieldName}, index=${i}, value=${rawValue[i]}`);
            }
            if (mustBePositive && currentValue <= 0) {
                throw new Error(`[EnemySpawnData] 配置数组项必须大于0: table=${tableName}, row=${rowKey}, field=${fieldName}, index=${i}, value=${currentValue}`);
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
            throw new Error(`[EnemySpawnData] 配置字段不是数组: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        if (rawValue.length <= 0) {
            throw new Error(`[EnemySpawnData] 配置数组不能为空: table=${tableName}, row=${rowKey}, field=${fieldName}`);
        }

        const numberList: number[] = [];
        for (let i = 0; i < rawValue.length; i++) {
            const currentValue = Number(rawValue[i]);
            if (!Number.isFinite(currentValue)) {
                throw new Error(`[EnemySpawnData] 配置数组存在非法数字: table=${tableName}, row=${rowKey}, field=${fieldName}, index=${i}, value=${rawValue[i]}`);
            }
            if (mustBePositive && currentValue <= 0) {
                throw new Error(`[EnemySpawnData] 配置数组项必须大于0: table=${tableName}, row=${rowKey}, field=${fieldName}, index=${i}, value=${currentValue}`);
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
        throw new Error(`[EnemySpawnData] 配置数组长度不一致: row=${rowKey}, ${leftFieldName}.length=${leftLength}, ${rightFieldName}.length=${rightLength}`);
    }

    /** 解析必填正整数配置 */
    private parseRequiredPositiveNumber(
        rawValue: unknown,
        tableName: string,
        rowKey: string,
        fieldName: string,
    ) {
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue) || numberValue <= 0) {
            throw new Error(`[EnemySpawnData] 配置字段必须大于0: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        return numberValue | 0;
    }

    /** 获取当前关卡运行时数据 */
    public getCurrentStageRuntime() {
        return this._currentStageRuntime;
    }

    /** 获取当前关卡会出现的怪物编号列表 */
    public getCurrentStageEnemyIdList() {
        return this.getCurrentStageRuntime().warmupSummary.enemyIdList;
    }

    /** 获取当前关卡单波最高刷怪数量 */
    public getCurrentStageMaxWaveCount() {
        return this.getCurrentStageRuntime().warmupSummary.maxWaveCount;
    }

    /** 获取当前关卡总刷怪数量 */
    public getCurrentStageTotalSpawnCount() {
        return this.getCurrentStageRuntime().warmupSummary.totalSpawnCount;
    }

    /** 获取当前关卡每种怪物的建议预热上限 */
    public getCurrentStageWarmupCountByEnemyId() {
        return this.getCurrentStageRuntime().warmupSummary.maxCountByEnemyId;
    }
}
