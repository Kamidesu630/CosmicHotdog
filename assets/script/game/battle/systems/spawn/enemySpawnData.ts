import { _decorator } from 'cc';
import app from '../../../../app';
import { BaseWindow } from '../../../../framework/base/baseWindow';
const { ccclass } = _decorator;

/** 刷怪池配置 */
interface SpawnEnemyPoolRow {
    /** 池组编号 */
    poolGroupId: number;
    /** 怪物编号 */
    enemyId: number;
    /** 权重 */
    weight: number;
}

/** 关卡配置 */
interface SpawnStageRow {
    /** 地图编号 */
    mapId: number;
    /** 关卡名称 */
    name: string;
}

/** 波次配置 */
interface SpawnWaveRow {
    /** 关卡编号 */
    stageId: number;
    /** 波次编号 */
    wave: number;
    /** 刷怪间隔 */
    interval: number;
    /** 刷怪类型 */
    spawnType: string;
    /** 本条刷怪数量 */
    count: number;
    /** 刷怪池组编号 */
    poolGroupId: number;
}

/** 刷怪池条目 */
interface SpawnPoolEntry {
    /** 怪物编号 */
    enemyId: number;
    /** 权重 */
    weight: number;
}

/** 刷怪池运行时数据 */
interface SpawnPoolRuntime {
    /** 池组编号 */
    poolGroupId: number;
    /** 怪物池条目列表 */
    enemyList: SpawnPoolEntry[];
    /** 总权重 */
    totalWeight: number;
}

/** 单条刷怪项运行时数据 */
interface SpawnEntryRuntime {
    /** 波次编号 */
    wave: number;
    /** 刷怪间隔 */
    interval: number;
    /** 刷怪类型 */
    spawnType: string;
    /** 本条刷怪数量 */
    count: number;
    /** 刷怪池组编号 */
    poolGroupId: number;
    /** 对应刷怪池 */
    poolRuntime: SpawnPoolRuntime;
}

/** 单波运行时数据 */
interface SpawnWaveRuntime {
    /** 波次编号 */
    wave: number;
    /** 当前波次的全部刷怪项 */
    spawnEntryList: SpawnEntryRuntime[];
    /** 当前波次怪物总量 */
    totalCount: number;
}

/** 对象池预热统计 */
interface SpawnWarmupSummary {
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
interface SpawnStageRuntime {
    /** 关卡编号 */
    stageId: number;
    /** 地图编号 */
    mapId: number;
    /** 关卡名称 */
    name: string;
    /** 波次列表 */
    waveList: SpawnWaveRuntime[];
    /** 波次索引 */
    waveMap: Map<number, SpawnWaveRuntime>;
    /** 本关对象池预热统计 */
    warmupSummary: SpawnWarmupSummary;
}

@ccclass('EnemySpawnData')
export class EnemySpawnData extends BaseWindow {
    /** 当前关卡编号 */
    private _stageId: number = 1;

    /** 关卡运行时缓存 */
    private _stageRuntimeMap: Map<number, SpawnStageRuntime> = new Map();

    /** 刷怪池运行时缓存 */
    private _poolRuntimeMap: Map<number, SpawnPoolRuntime> = new Map();

    /** 当前关卡运行时数据 */
    private _currentStageRuntime: SpawnStageRuntime = null;

    constructor(){
        super();
    }

    public initUI(data?: any) {
        super.initUI();
        if (data && data.stageId !== undefined) {
            this._stageId = Number(data.stageId);
        }
        this.addListener();
    }
    
    public addListener(){
        this.buildSpawnRuntime();
    }

    /** 整理刷怪配置并构建当前关卡缓存 */
    private buildSpawnRuntime() {
        const spawnStageTable = app.dataConfig.getTable<Record<string, SpawnStageRow>>('spawnStageData');
        const spawnWaveTable = app.dataConfig.getTable<Record<string, SpawnWaveRow>>('spawnWaveData');
        const spawnEnemyPoolTable = app.dataConfig.getTable<Record<string, SpawnEnemyPoolRow>>('spawnEnemyPoolData');

        this._poolRuntimeMap = this.buildPoolRuntimeMap(spawnEnemyPoolTable);
        this._stageRuntimeMap = this.buildStageRuntimeMap(spawnStageTable, spawnWaveTable, this._poolRuntimeMap);

        // 获取当前关卡运行时数据
        const currentStageRuntime = this._stageRuntimeMap.get(this._stageId);

        this._currentStageRuntime = currentStageRuntime;
    }

    /** 构建刷怪池运行时缓存 */
    private buildPoolRuntimeMap(spawnEnemyPoolTable: Record<string, SpawnEnemyPoolRow>) {
        const poolRuntimeMap: Map<number, SpawnPoolRuntime> = new Map();
        const poolKeyList = Object.keys(spawnEnemyPoolTable);
        for (let i = 0; i < poolKeyList.length; i++) {
            // 刷怪池项键
            const poolKey = poolKeyList[i];
            // 刷怪池项
            const poolRow = spawnEnemyPoolTable[poolKey];
            // 刷怪池组编号
            const poolGroupId = Number(poolRow.poolGroupId);
            // 怪物编号
            const enemyId = Number(poolRow.enemyId);
            // 权重
            const weight = Number(poolRow.weight);

            let poolRuntime = poolRuntimeMap.get(poolGroupId);
            if (poolRuntime === undefined) {
                poolRuntime = {
                    poolGroupId: poolGroupId,
                    enemyList: [],
                    totalWeight: 0,
                };
                poolRuntimeMap.set(poolGroupId, poolRuntime);
            }

            poolRuntime.enemyList.push({
                enemyId: enemyId,
                weight: weight,
            });
            poolRuntime.totalWeight += weight;
        }

        return poolRuntimeMap;
    }

    /** 构建关卡运行时缓存 */
    private buildStageRuntimeMap(
        spawnStageTable: Record<string, SpawnStageRow>,
        spawnWaveTable: Record<string, SpawnWaveRow>,
        poolRuntimeMap: Map<number, SpawnPoolRuntime>,
    ) {
        const stageRuntimeMap: Map<number, SpawnStageRuntime> = new Map();
        const stageKeyList = Object.keys(spawnStageTable);
        for (let i = 0; i < stageKeyList.length; i++) {
            const stageKey = stageKeyList[i];
            const stageRow = spawnStageTable[stageKey];
            const stageId = Number(stageKey);

            if (!Number.isFinite(stageId) || stageId <= 0) {
                throw new Error(`[EnemySpawnerSystems] 关卡编号非法: stageKey=${stageKey}`);
            }

            stageRuntimeMap.set(stageId, {
                stageId: stageId,
                mapId: Number(stageRow.mapId),
                name: String(stageRow.name),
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
        for (let i = 0; i < waveKeyList.length; i++) {
            // 波次编号
            const waveKey = waveKeyList[i];
            // 波次配置
            const waveRow = spawnWaveTable[waveKey];
            // 关卡编号
            const stageId = Number(waveRow.stageId);
            // 波次编号
            const wave = Number(waveRow.wave);
            // 间隔时间
            const interval = Number(waveRow.interval);
            // 刷怪数量
            const count = Number(waveRow.count);
            // 刷怪池组编号
            const poolGroupId = Number(waveRow.poolGroupId);

            // 关联关卡
            const stageRuntime = stageRuntimeMap.get(stageId);

            // 关联刷怪池组
            const poolRuntime = poolRuntimeMap.get(poolGroupId);

            let waveRuntime = stageRuntime.waveMap.get(wave);
            if (waveRuntime === undefined) {
                waveRuntime = {
                    wave: wave,
                    spawnEntryList: [],
                    totalCount: 0,
                };
                stageRuntime.waveMap.set(wave, waveRuntime);
                stageRuntime.waveList.push(waveRuntime);
            }

            waveRuntime.spawnEntryList.push({
                wave: wave,
                interval: interval,
                spawnType: String(waveRow.spawnType),
                count: count,
                poolGroupId: poolGroupId,
                poolRuntime: poolRuntime,
            });
            waveRuntime.totalCount += count;
        }

        const stageRuntimeList = Array.from(stageRuntimeMap.values());
        for (let i = 0; i < stageRuntimeList.length; i++) {
            const stageRuntime = stageRuntimeList[i];
            stageRuntime.waveList.sort(this.sortWaveRuntime);
            this.buildStageWarmupSummary(stageRuntime);
        }

        return stageRuntimeMap;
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

            /** 当前波次下各怪物的理论上限 */
            const waveEnemyMaxCountMap: Map<number, number> = new Map();
            for (let j = 0; j < waveRuntime.spawnEntryList.length; j++) {
                const spawnEntry = waveRuntime.spawnEntryList[j];
                const enemyList = spawnEntry.poolRuntime.enemyList;
                for (let k = 0; k < enemyList.length; k++) {
                    const enemyEntry = enemyList[k];
                    enemyIdSet.add(enemyEntry.enemyId);

                    const oldWaveCount = waveEnemyMaxCountMap.get(enemyEntry.enemyId);
                    if (oldWaveCount === undefined) {
                        waveEnemyMaxCountMap.set(enemyEntry.enemyId, spawnEntry.count);
                    } else {
                        waveEnemyMaxCountMap.set(enemyEntry.enemyId, oldWaveCount + spawnEntry.count);
                    }
                }
            }

            const waveEnemyIdList = Array.from(waveEnemyMaxCountMap.keys());
            for (let j = 0; j < waveEnemyIdList.length; j++) {
                const enemyId = waveEnemyIdList[j];
                const waveMaxCount = waveEnemyMaxCountMap.get(enemyId);
                const oldMaxCount = maxCountByEnemyId.get(enemyId);
                if (oldMaxCount === undefined || waveMaxCount > oldMaxCount) {
                    maxCountByEnemyId.set(enemyId, waveMaxCount);
                }
            }
        }

        warmupSummary.enemyIdList = Array.from(enemyIdSet.values()).sort(this.sortNumber);
        warmupSummary.maxCountByEnemyId = maxCountByEnemyId;
    }

    /** 波次排序 */
    private sortWaveRuntime(a: SpawnWaveRuntime, b: SpawnWaveRuntime) {
        return a.wave - b.wave;
    }

    /** 数字升序 */
    private sortNumber(a: number, b: number) {
        return a - b;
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
