import { LocalCacheMgr } from '../framework/manager/localCacheMgr';
import { assetManager, AssetManager, JsonAsset, sys } from 'cc';

/** 是否使用本地 gameConfig 分包配置；false 时读取远端配置表 */
const USE_LOCAL_GAME_CONFIG = false;
/** 本地配置资源分包名称 */
const LOCAL_GAME_CONFIG_BUNDLE_NAME = 'gameConfig';
/** 游戏配置 CDN 根地址 
 * https://cdn.taozigame.com/lt/iaa2/CosmicHotdog/production/wx/9.01/gameConfig
 * https://cdn.taozigame.com/lt/iaa2/CosmicHotdog/gameConfig
*/
const GAME_CONFIG_CDN_URL = 'https://cdn.taozigame.com/lt/iaa2/CosmicHotdog/production/wx/1.0.25/gameConfig';
/** 单张配置表下载超时时间（毫秒） */
const CONFIG_REQUEST_TIMEOUT = 3000;
/** 配置表并发下载数量，抖音小游戏按平台请求上限使用十五路 */
const CONFIG_REQUEST_CONCURRENCY = sys.platform === sys.Platform.BYTEDANCE_MINI_GAME ? 15 : 10;
/** 远程配置本地缓存模块键 */
const REMOTE_CONFIG_CACHE_MODULE = 'remoteConfig';
/** 本地配置 JSON 缓存键前缀 */
const REMOTE_CONFIG_CONTENT_PREFIX = 'content:';
/** 启动阶段必需的配置表，常规关卡波次在入场时按需加载 */
const REMOTE_CONFIG_TABLE_NAME_LIST = [
    'treasureHunt', 'spawnWaveData0',
    'armorUpgrade', 'attackUpgrade', 'attributeData', 'buildingData', 'bulletData',
    'colorAffixData', 'combatPowerWeightData', 'consumableData', 'cooldownReduceUpgrade', 'critRateUpgrade', 'dailyShopSlotData', 'dailySignData', 'dropItemData', 'dropPoolItemData', 'durationUpgrade',
    'effectData', 'enemySkillData', 'endlessData', 'equipmentData', 'equipmentEnhanceMaterialData', 'equipmentGrowthData', 'equipmentSetData', 'expData', 'expGainUpgrade', 'gameRules', 'globalDropData', 'gmWhitelist', 'goldGainUpgrade', 'healthRegenUpgrade',
    'monsterEcologyData', 'radialBarrage', 'scatterBarrage', 'deathTransference', 'selfDestruct', 'summonUnits', 'bell', 'damageResistance', 'heroData', 'heroStarGrowthData', 'mapData', 'maxHpUpgrade', 'moveSpeedUpgrade', 'optionData', 'pickupRangeUpgrade',
    'projectileCountUpgrade', 'shopGoodsPoolData', 'shopUpgradeData', 'talentData', 'skillData', 'skillRangeUpgrade',
    'questData', 'sideQuestData', 'sideQuestRules', 'taskData', 'taskActivityRewardData', 'unitData', 'vitalityUpgrade', 'weaponAdvanceData',
    'boomerang', 'chainLightning', 'explodeProjectile', 'extraAmmo', 'fireBow', 'foxRush',
    'goldenShield', 'iceArmor', 'killingSpree', 'orbitalCannon', 'orbitSword', 'pierceProjectile', 'rabbitGun',
    'rocketStorm', 'runeStrike', 'shotgunBurst', 'shotgunPierce', 'trainCharge',
    'deathCharge', 'donutBlast', 'groundFire', 'halfSlash', 'shockwave', 'waveBarrage',
] as const;

/** 配置加载阶段通知 */
export type DataConfigLoadProgressHandler = (description: string) => void;

/** data.json 的自由扩展配置行结构（不限制字段） */
export interface DataConfigRow {
    [key: string]: unknown;
}

/** data.json 原始结构（支持扩展分组） */
interface RawDataConfigTable {
    [section: string]: unknown;
}

/** 本地或远端读取到的单张配置表 */
interface RemoteConfigTableData {
    /** 配置表名称 */
    tableName: string;
    /** 配置表原始内容 */
    rawTable: unknown;
    /** 配置表 JSON 原文 */
    content: string;
    /** 是否需要写入本地缓存 */
    needPersist: boolean;
}

/** 完整配置缓存构建结果 */
interface DataConfigCache {
    /** 配置表缓存 */
    tableMap: { [tableName: string]: unknown };
    /** 数组表索引缓存 */
    idMapByTable: { [tableName: string]: { [id: number]: DataConfigRow } };
}

/**
 * 通用数据配置缓存中心（单例）
 * - 数据源：本地 gameConfig 分包或 CDN gameConfig 目录下的 JSON 配置
 * - 启动加载一次后全局复用，避免运行期重复解析
 */
export class DataConfig {
    private static _instance: DataConfig = null;

    /** 是否已完成配置加载 */
    private _loaded = false;
    /** 本次启动配置的实际来源，仅用于异常诊断。 */
    private _configLoadSource = '未加载';
    /** 本次启动回退旧缓存时的远程更新失败原因。 */
    private _configUpdateError = '';
    /** 配置加载失败信息（失败后复用，避免重复加载） */
    private _loadError: Error = null;
    /** 加载中的 Promise（并发复用） */
    private _loadingTask: Promise<void> = null;
    /** 配置表缓存：tableName -> 任意结构（数组/对象） */
    private _tableMap: { [tableName: string]: unknown } = Object.create(null);
    /** 数组表索引缓存：tableName -> (rowId -> 配置行) */
    private _idMapByTable: { [tableName: string]: { [id: number]: DataConfigRow } } = Object.create(null);
    /** 远程配置本地缓存管理器 */
    private _localCacheMgr: LocalCacheMgr = null;
    /** 当前仍在进行的远程配置请求 */
    private _activeRemoteRequestSet: Set<XMLHttpRequest> = new Set();
    /** 当前按需加载的关卡波次任务，同关卡并发请求共用一次加载 */
    private readonly _spawnWaveLoadingTaskMap: Map<string, Promise<void>> = new Map();
    /** 单张关卡波次表的远端请求上限，包含首次请求 */
    private readonly _spawnWaveRequestLimit = 5;

    public static get instance(): DataConfig {
        if (!this._instance) {
            this._instance = new DataConfig();
        }
        return this._instance;
    }

    /** 注入远程配置缓存管理器。 */
    public configure(localCacheMgr: LocalCacheMgr) {
        if (this._localCacheMgr !== null) {
            throw new Error('[DataConfig] 缓存管理器不能重复配置');
        }
        this._localCacheMgr = localCacheMgr;
    }

    /** 初始化配置（语义化入口） */
    public async init(onProgress?: DataConfigLoadProgressHandler): Promise<void> {
        await this.ensureLoaded(onProgress);
    }

    /** 预加载配置（可重复调用）。 */
    public async ensureLoaded(onProgress?: DataConfigLoadProgressHandler): Promise<void> {
        if (this._loaded) {
            return;
        }
        if (this._loadError) {
            throw this._loadError;
        }
        if (this._loadingTask) {
            return this._loadingTask;
        }
        const loadConfigTask = USE_LOCAL_GAME_CONFIG
            ? this.loadFromLocalConfig(onProgress)
            : this.loadFromRemoteConfig(onProgress);
        this._loadingTask = loadConfigTask.then(() => {
            this._loadingTask = null;
        }).catch((error) => {
            this._loadingTask = null;
            this._loadError = error instanceof Error ? error : new Error(`${error}`);
            throw error;
        });
        return this._loadingTask;
    }

    /** 入场前加载当前关卡波次，同次启动重复进入时复用内存缓存 */
    public async ensureSpawnWaveLoaded(tableName: string) {
        await this.ensureLoaded();
        if (!/^spawnWaveData\d+$/.test(tableName)) {
            throw new Error(`[DataConfig] 关卡波次表名非法: table=${tableName}`);
        }
        if (this._tableMap[tableName] !== undefined) {
            try {
                this.validateRawTable(tableName, this._tableMap[tableName]);
                return;
            } catch (error) {
                console.warn(`[DataConfig] 内存关卡波次无效，重新加载: table=${tableName}, error=${this.getErrorMessage(error)}`);
                delete this._tableMap[tableName];
                delete this._idMapByTable[tableName];
            }
        }
        /** 当前波次正在进行的加载任务 */
        let task = this._spawnWaveLoadingTaskMap.get(tableName);
        if (task === undefined) {
            task = this.loadSpawnWaveTable(tableName).finally(() => {
                this._spawnWaveLoadingTaskMap.delete(tableName);
            });
            this._spawnWaveLoadingTaskMap.set(tableName, task);
        }
        await task;
    }

    /** 主页资源预热结束后逐张补齐关卡波次，进入战斗即停止派发下一张 */
    public async preloadSpawnWaveTables(shouldContinue: () => boolean) {
        await this.ensureLoaded();
        /** 从正式地图配置取得波次表并去重，不硬编码关卡数量 */
        const tableNames = new Set(Object.values(this.getTable<Record<string, { spawnWave: string }>>('mapData'))
            .map(map => map.spawnWave));
        /** 本轮失败仍继续处理其他关卡，下次回主页再补齐 */
        let completed = true;
        for (const tableName of tableNames) {
            if (!shouldContinue()) return false;
            try {
                await this.ensureSpawnWaveLoaded(tableName);
            } catch (error) {
                completed = false;
                console.warn(`[DataConfig] 后台关卡波次下载失败: table=${tableName}, error=${this.getErrorMessage(error)}`);
            }
        }
        return completed;
    }

    /** 加载并发布单张波次表，远程不可用时沿用该表已校验的本地缓存 */
    private async loadSpawnWaveTable(tableName: string) {
        /** 本次加载并校验的波次表 */
        let table: RemoteConfigTableData;
        if (USE_LOCAL_GAME_CONFIG) {
            /** 本地配置分包 */
            const bundle = await this.loadLocalConfigBundle();
            table = await this.loadLocalTable(bundle, tableName);
        } else {
            /** 当前波次表的历史缓存 */
            const cachedTable = this.loadCachedTableList([tableName])[0];
            // 无缓存时只对超时、网络异常和服务端临时失败重试。
            /** 当前远端请求次数，包含首次请求 */
            for (let attempt = 0; attempt < this._spawnWaveRequestLimit; attempt++) {
                try {
                    table = await this.loadRemoteTable(tableName, cachedTable);
                    break;
                } catch (error) {
                    if (cachedTable !== undefined) {
                        console.warn(`[DataConfig] 关卡波次更新失败，已使用本地缓存: table=${tableName}, error=${this.getErrorMessage(error)}`);
                        table = cachedTable;
                        break;
                    }
                    if (attempt + 1 < this._spawnWaveRequestLimit && /请求超时|网络请求失败|status=(?:5\d\d|429)\b/.test(this.getErrorMessage(error))) {
                        console.warn(`[DataConfig] 关卡波次请求失败，正在重试: table=${tableName}, error=${this.getErrorMessage(error)}`);
                        continue;
                    }
                    throw new Error(`[DataConfig] 关卡波次加载失败且无有效缓存: table=${tableName}, error=${this.getErrorMessage(error)}`);
                }
            }
        }
        /** 校验完成后再写入缓存，失败不得发布半张配置 */
        const nextCache = this.buildDataConfigCache([table]);
        this.persistChangedTableList([table]);
        this._tableMap[tableName] = nextCache.tableMap[tableName];
        this._idMapByTable[tableName] = nextCache.idMapByTable[tableName];
    }

    /** 从本地 gameConfig 分包加载并构建启动配置缓存。 */
    private async loadFromLocalConfig(onProgress?: DataConfigLoadProgressHandler): Promise<void> {
        this.notifyLoadProgress(onProgress, '正在加载本地游戏配置...');
        /** 本地配置资源分包 */
        const configBundle = await this.loadLocalConfigBundle();
        /** 本地完整配置表 */
        const tableList = await this.loadLocalTableList(configBundle, onProgress);
        this.notifyLoadProgress(onProgress, '正在校验本地游戏配置...');
        /** 校验完成的本地配置缓存 */
        const nextCache = this.buildDataConfigCache(tableList);
        this._tableMap = nextCache.tableMap;
        this._idMapByTable = nextCache.idMapByTable;
        this._configLoadSource = '本地分包';
        this._loaded = true;
    }

    /** 加载本地 gameConfig 分包。 */
    private loadLocalConfigBundle(): Promise<AssetManager.Bundle> {
        return new Promise((resolve, reject) => {
            assetManager.loadBundle(LOCAL_GAME_CONFIG_BUNDLE_NAME, (error, bundle) => {
                if (error || bundle === null) {
                    reject(error || new Error('[DataConfig] 本地 gameConfig 分包加载失败'));
                    return;
                }
                resolve(bundle);
            });
        });
    }

    /** 并发加载本地 gameConfig 分包中的全部配置表。 */
    private async loadLocalTableList(configBundle: AssetManager.Bundle, onProgress?: DataConfigLoadProgressHandler): Promise<RemoteConfigTableData[]> {
        /** 本地完整配置表 */
        const tableList: RemoteConfigTableData[] = new Array(REMOTE_CONFIG_TABLE_NAME_LIST.length);
        /** 下一个待加载的配置表索引 */
        let nextTableIndex = 0;
        /** 已完成加载的配置表数量 */
        let finishedCount = 0;
        /** 单个本地配置加载任务 */
        const worker = async () => {
            while (nextTableIndex < REMOTE_CONFIG_TABLE_NAME_LIST.length) {
                /** 当前表索引 */
                const tableIndex = nextTableIndex;
                nextTableIndex++;
                /** 当前表名 */
                const tableName = REMOTE_CONFIG_TABLE_NAME_LIST[tableIndex];
                tableList[tableIndex] = await this.loadLocalTable(configBundle, tableName);
                finishedCount++;
                this.notifyLoadProgress(onProgress, `正在加载本地游戏配置 (${finishedCount}/${REMOTE_CONFIG_TABLE_NAME_LIST.length})...`);
            }
        };
        /** 实际并发任务数量 */
        const workerCount = Math.min(CONFIG_REQUEST_CONCURRENCY, REMOTE_CONFIG_TABLE_NAME_LIST.length);
        /** 并发任务列表 */
        const workerTaskList: Promise<void>[] = [];
        for (let i = 0; i < workerCount; i++) {
            workerTaskList.push(worker());
        }
        await Promise.all(workerTaskList);
        return tableList;
    }

    /** 加载并校验单张本地配置表。 */
    private loadLocalTable(configBundle: AssetManager.Bundle, tableName: string): Promise<RemoteConfigTableData> {
        return new Promise((resolve, reject) => {
            configBundle.load(tableName, JsonAsset, (error, asset) => {
                if (error || asset === null) {
                    reject(error || new Error(`[DataConfig] 本地配置表加载失败: table=${tableName}`));
                    return;
                }
                try {
                    /** 本地配置表内容 */
                    const rawTable = asset.json as unknown;
                    this.validateRawTable(tableName, rawTable);
                    resolve({ tableName, rawTable, content: '', needPersist: false });
                } catch (loadError) {
                    reject(loadError);
                }
            });
        });
    }

    /** 异常时读取本次启动的配置来源，不重新请求或序列化配置。 */
    public getLoadDiagnostics() {
        return {
            source: this._configLoadSource,
            cdnUrl: GAME_CONFIG_CDN_URL,
            updateError: this._configUpdateError,
        };
    }

    /** 获取指定分组全部配置（仅适用于“数组型表”）。 */
    public getList<T extends DataConfigRow = DataConfigRow>(section: string): T[] {
        const list = this._tableMap[section];
        if (!Array.isArray(list)) {
            throw new Error(`[DataConfig] 配置分组不是数组结构: section=${section}`);
        }
        return list as T[];
    }

    /** 获取任意表结构（数组/对象均可）。 */
    public getTable<T = unknown>(tableName: string): T {
        const table = this._tableMap[tableName];
        if (table === undefined) {
            throw new Error(`[DataConfig] 配置分组不存在: section=${tableName}`);
        }
        return table as T;
    }

    /** 按分组与 id 读取单条配置（仅适用于“数组型表”）。 */
    public getRow<T extends DataConfigRow = DataConfigRow>(section: string, id: number): T {
        const idMap = this._idMapByTable[section];
        if (!idMap) {
            throw new Error(`[DataConfig] 配置分组不存在或不是数组结构: section=${section}`);
        }
        const safeId = id | 0;
        const row = idMap[safeId];
        if (!row) {
            throw new Error(`[DataConfig] 配置不存在: section=${section}, id=${safeId}`);
        }
        return row as T;
    }

    /** 从 CDN 检查、下载并构建全量配置缓存。 */
    private async loadFromRemoteConfig(onProgress?: DataConfigLoadProgressHandler): Promise<void> {
        if (this._localCacheMgr === null) {
            throw new Error('[DataConfig] 未配置远程配置缓存管理器');
        }
        this.notifyLoadProgress(onProgress, '正在检查游戏配置...');
        /** 本地完整旧配置 */
        const cachedTableList = this.loadCachedTableList();
        /** 本地是否有可整体回退的配置 */
        const hasCompleteCache = cachedTableList.length === REMOTE_CONFIG_TABLE_NAME_LIST.length;
        /** 本次启动的完整配置表 */
        let nextTableList: RemoteConfigTableData[];
        try {
            nextTableList = await this.loadRemoteTableList(cachedTableList, onProgress);
            this._configLoadSource = '远程下载';
        } catch (error) {
            if (!hasCompleteCache) {
                throw new Error(`[DataConfig] 远程配置更新失败且本地缓存不完整: ${this.getErrorMessage(error)}`);
            }
            console.warn(`[DataConfig] 远程配置更新失败，已使用完整本地缓存: ${this.getErrorMessage(error)}`);
            nextTableList = cachedTableList;
            this._configLoadSource = '本地缓存';
            this._configUpdateError = this.getErrorMessage(error);
            this.notifyLoadProgress(onProgress, '网络不可用，正在使用本地游戏配置...');
        }
        this.notifyLoadProgress(onProgress, '正在校验游戏配置...');
        /** 校验完成的新配置缓存 */
        const nextCache = this.buildDataConfigCache(nextTableList);
        this.persistChangedTableList(nextTableList);
        this._tableMap = nextCache.tableMap;
        this._idMapByTable = nextCache.idMapByTable;
        this._loaded = true;
    }

    /** 读取本地所有有效配置表；存在缺失或损坏时不返回该表。 */
    private loadCachedTableList(tableNameList: readonly string[] = REMOTE_CONFIG_TABLE_NAME_LIST): RemoteConfigTableData[] {
        /** 本地有效配置表列表 */
        const cachedTableList: RemoteConfigTableData[] = [];
        for (let i = 0; i < tableNameList.length; i++) {
            /** 当前表名 */
            const tableName = tableNameList[i];
            /** 本地缓存的 JSON 字符串 */
            const content = this._localCacheMgr.getString(REMOTE_CONFIG_CACHE_MODULE, `${REMOTE_CONFIG_CONTENT_PREFIX}${tableName}`, '');
            if (content.length <= 0) {
                continue;
            }
            try {
                /** 仅移除正文开头的 UTF-8 BOM，兼容已缓存的带标记配置 */
                const rawTable = JSON.parse(content.charCodeAt(0) === 0xFEFF ? content.slice(1) : content) as unknown;
                this.validateRawTable(tableName, rawTable);
                cachedTableList.push({ tableName, rawTable, content, needPersist: false });
            } catch (error) {
                console.warn(`[DataConfig] 本地配置缓存损坏: table=${tableName}, error=${this.getErrorMessage(error)}`);
            }
        }
        return cachedTableList;
    }

    /** 并发检查所有远程配置表。 */
    private async loadRemoteTableList(cachedTableList: RemoteConfigTableData[], onProgress?: DataConfigLoadProgressHandler): Promise<RemoteConfigTableData[]> {
        /** 表名对应的本地缓存 */
        const cachedTableMap: { [tableName: string]: RemoteConfigTableData } = Object.create(null);
        for (let i = 0; i < cachedTableList.length; i++) {
            /** 当前本地配置表 */
            const cachedTable = cachedTableList[i];
            cachedTableMap[cachedTable.tableName] = cachedTable;
        }
        /** 本次读取结果 */
        const nextTableList: RemoteConfigTableData[] = new Array(REMOTE_CONFIG_TABLE_NAME_LIST.length);
        /** 下一个待检查的表索引 */
        let nextTableIndex = 0;
        /** 已完成的表数量 */
        let finishedCount = 0;
        /** 本轮远程配置是否已经失败 */
        let hasLoadFailed = false;
        /** 单个并发工作任务 */
        const worker = async () => {
            while (!hasLoadFailed && nextTableIndex < REMOTE_CONFIG_TABLE_NAME_LIST.length) {
                /** 当前表索引 */
                const tableIndex = nextTableIndex;
                nextTableIndex++;
                /** 当前表名 */
                const tableName = REMOTE_CONFIG_TABLE_NAME_LIST[tableIndex];
                /** 当前表的本地缓存 */
                const cachedTable = cachedTableMap[tableName];
                try {
                    nextTableList[tableIndex] = await this.loadRemoteTable(tableName, cachedTable);
                } catch (error) {
                    if (!hasLoadFailed) {
                        hasLoadFailed = true;
                        this.abortActiveRemoteRequests();
                    }
                    throw error;
                }
                finishedCount++;
                this.notifyLoadProgress(onProgress, `正在检查游戏配置 (${finishedCount}/${REMOTE_CONFIG_TABLE_NAME_LIST.length})...`);
            }
        };
        /** 实际并发任务数量 */
        const workerCount = Math.min(CONFIG_REQUEST_CONCURRENCY, REMOTE_CONFIG_TABLE_NAME_LIST.length);
        /** 并发任务列表 */
        const workerTaskList: Promise<void>[] = [];
        for (let i = 0; i < workerCount; i++) {
            workerTaskList.push(worker());
        }
        await Promise.all(workerTaskList);
        return nextTableList;
    }

    /** 请求单张远程配置表，并与本地 JSON 原文对比。 */
    private async loadRemoteTable(tableName: string, cachedTable: RemoteConfigTableData): Promise<RemoteConfigTableData> {
        /** 远程请求结果 */
        const content = await this.requestRemoteTable(tableName);
        if (cachedTable !== undefined && cachedTable.content === content) {
            return cachedTable;
        }
        /** 远程 JSON 解析结果 */
        const rawTable = this.parseRemoteTable(tableName, content);
        return { tableName, rawTable, content, needPersist: true };
    }

    /** 请求远程配置表。 */
    private requestRemoteTable(tableName: string): Promise<string> {
        return new Promise((resolve, reject) => {
            /** 当前网络请求 */
            const request = new XMLHttpRequest();
            /** 当前表地址 */
            const url = `${GAME_CONFIG_CDN_URL}/${tableName}.json`;
            request.open('GET', url, true);
            request.timeout = CONFIG_REQUEST_TIMEOUT;
            request.setRequestHeader('Accept', 'application/json');
            request.onload = () => {
                this._activeRemoteRequestSet.delete(request);
                if (request.status !== 200) {
                    reject(new Error(`[DataConfig] 配置表请求失败: table=${tableName}, status=${request.status}`));
                    return;
                }
                resolve(request.responseText);
            };
            request.onerror = () => {
                this._activeRemoteRequestSet.delete(request);
                reject(new Error(`[DataConfig] 配置表网络请求失败: table=${tableName}`));
            };
            request.ontimeout = () => {
                this._activeRemoteRequestSet.delete(request);
                reject(new Error(`[DataConfig] 配置表请求超时: table=${tableName}`));
            };
            request.onabort = () => {
                this._activeRemoteRequestSet.delete(request);
                reject(new Error(`[DataConfig] 配置表请求已中止: table=${tableName}`));
            };
            this._activeRemoteRequestSet.add(request);
            request.send();
        });
    }

    /** 中止本轮仍在进行的全部远程配置请求 */
    private abortActiveRemoteRequests() {
        /** 当前请求列表快照 */
        const activeRequestList = Array.from(this._activeRemoteRequestSet);
        this._activeRemoteRequestSet.clear();
        for (let i = 0; i < activeRequestList.length; i++) {
            activeRequestList[i].abort();
        }
    }

    /** 解析并校验远程 JSON 内容。 */
    private parseRemoteTable(tableName: string, content: string): unknown {
        try {
            /** 仅移除正文开头的 UTF-8 BOM，配置正文仍按标准 JSON 严格解析 */
            const rawTable = JSON.parse(content.charCodeAt(0) === 0xFEFF ? content.slice(1) : content) as unknown;
            this.validateRawTable(tableName, rawTable);
            return rawTable;
        } catch (error) {
            throw new Error(`[DataConfig] 配置表 JSON 非法: table=${tableName}, error=${this.getErrorMessage(error)}`);
        }
    }

    /** 校验配置表根节点结构。 */
    private validateRawTable(tableName: string, rawTable: unknown) {
        if (!rawTable || typeof rawTable !== 'object') {
            throw new Error(`[DataConfig] 配置表根节点非法: table=${tableName}`);
        }
        if (/^spawnWaveData\d+$/.test(tableName)
            && (Array.isArray(rawTable) || Object.keys(rawTable).length === 0
                || Object.values(rawTable).some(row => row === null || typeof row !== 'object' || Array.isArray(row)))) {
            throw new Error(`[DataConfig] 关卡波次表为空或结构非法: table=${tableName}`);
        }
    }

    /** 构建全量内存配置缓存，不允许半套数据生效。 */
    private buildDataConfigCache(tableList: RemoteConfigTableData[]): DataConfigCache {
        /** 新配置缓存 */
        const nextTableMap: { [tableName: string]: unknown } = Object.create(null);
        /** 新数组索引缓存 */
        const nextIdMapByTable: { [tableName: string]: { [id: number]: DataConfigRow } } = Object.create(null);
        for (let i = 0; i < tableList.length; i++) {
            /** 当前配置表 */
            const tableData = tableList[i];
            const tableName = tableData.tableName;
            const rawSection = tableData.rawTable;
            this.validateRawTable(tableName, rawSection);
            if (nextTableMap[tableName] !== undefined) {
                throw new Error(`[DataConfig] 配置表重名: table=${tableName}`);
            }
            if (Array.isArray(rawSection)) {
                /** 数组型配置列表 */
                const parsedList: DataConfigRow[] = [];
                /** 数组型配置索引 */
                const idMap: { [id: number]: DataConfigRow } = Object.create(null);
                for (let j = 0; j < rawSection.length; j++) {
                    /** 当前配置行 */
                    const row = rawSection[j] as { [key: string]: unknown };
                    /** 已校验的配置行 */
                    const parsedRow = this.parseRow(row, tableName, j);
                    /** 当前行 ID */
                    const rowId = this.getRowId(parsedRow, j);
                    if (idMap[rowId]) {
                        throw new Error(`[DataConfig] 重复配置索引: table=${tableName}, id=${rowId}`);
                    }
                    parsedList.push(parsedRow);
                    idMap[rowId] = parsedRow;
                }
                nextTableMap[tableName] = parsedList;
                nextIdMapByTable[tableName] = idMap;
                continue;
            }
            nextTableMap[tableName] = rawSection as RawDataConfigTable;
        }
        return { tableMap: nextTableMap, idMapByTable: nextIdMapByTable };
    }

    /** 持久化本次成功更新的配置表。 */
    private persistChangedTableList(tableList: RemoteConfigTableData[]) {
        /** 本次实际变更的配置内容，统一更新缓存模块索引 */
        const entries: { cacheKey: string; value: string }[] = [];
        for (let i = 0; i < tableList.length; i++) {
            /** 当前配置表 */
            const tableData = tableList[i];
            if (!tableData.needPersist) {
                continue;
            }
            entries.push({ cacheKey: `${REMOTE_CONFIG_CONTENT_PREFIX}${tableData.tableName}`, value: tableData.content });
        }
        if (entries.length > 0) {
            this._localCacheMgr.setStrings(REMOTE_CONFIG_CACHE_MODULE, entries);
        }
    }

    /** 通知当前配置加载阶段。 */
    private notifyLoadProgress(onProgress: DataConfigLoadProgressHandler | undefined, description: string) {
        if (onProgress !== undefined) {
            onProgress(description);
        }
    }

    /** 提取异常信息文本。 */
    private getErrorMessage(error: unknown) {
        if (error instanceof Error) {
            return error.message;
        }
        return String(error);
    }

    /** 解析单条配置行（仅要求是对象，字段完全自由扩展）。 */
    private parseRow(rawRow: { [key: string]: unknown }, tableName: string, rowIndex: number): DataConfigRow {
        if (!rawRow || typeof rawRow !== 'object') {
            throw new Error(`[DataConfig] 配置行非法: table=${tableName}, index=${rowIndex}`);
        }
        return rawRow;
    }

    /** 获取配置行索引 id：优先使用 row.id，否则使用顺序索引（1 开始）。 */
    private getRowId(row: DataConfigRow, index: number): number {
        const rawId = Number(row.id);
        if (Number.isFinite(rawId) && rawId > 0) {
            return rawId | 0;
        }
        return (index + 1) | 0;
    }
}



