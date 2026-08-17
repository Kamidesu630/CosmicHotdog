import { assetManager, AssetManager, JsonAsset } from 'cc';

/** 游戏配置远程资源包名称 */
const GAME_CONFIG_BUNDLE_NAME = 'gameConfig';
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

/**
 * 通用数据配置缓存中心（单例）
 * - 数据源：gameConfig 远程 Bundle 根目录下全部 Json 配置
 * - 启动加载一次后全局复用，避免运行期重复解析
 */
export class DataConfig {
    private static _instance: DataConfig = null;

    /** 是否已完成配置加载 */
    private _loaded = false;
    /** 配置加载失败信息（失败后复用，避免重复加载） */
    private _loadError: Error = null;
    /** 加载中的 Promise（并发复用） */
    private _loadingTask: Promise<void> = null;
    /** 配置表缓存：tableName -> 任意结构（数组/对象） */
    private _tableMap: { [tableName: string]: unknown } = Object.create(null);
    /** 数组表索引缓存：tableName -> (rowId -> 配置行) */
    private _idMapByTable: { [tableName: string]: { [id: number]: DataConfigRow } } = Object.create(null);

    public static get instance(): DataConfig {
        if (!this._instance) {
            this._instance = new DataConfig();
        }
        return this._instance;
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

        this._loadingTask = this.loadFromGameConfigBundle(onProgress).then(() => {
            this._loadingTask = null;
        }).catch((error) => {
            this._loadingTask = null;
            this._loadError = error instanceof Error ? error : new Error(`${error}`);
            throw error;
        });
        return this._loadingTask;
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

    /** 从 gameConfig 远程 Bundle 读取并构建全量缓存。 */
    private async loadFromGameConfigBundle(onProgress?: DataConfigLoadProgressHandler): Promise<void> {
        /** 新配置缓存（整包替换，避免半更新） */
        const nextTableMap: { [tableName: string]: unknown } = Object.create(null);
        /** 新数组索引缓存（整包替换，避免半更新） */
        const nextIdMapByTable: { [tableName: string]: { [id: number]: DataConfigRow } } = Object.create(null);
        this.notifyLoadProgress(onProgress, '正在加载游戏配置...');
        /** gameConfig Bundle 根目录下的全部 json 资源 */
        const jsonAssetList = await this.loadConfigJsonAssetList(onProgress);
        this.notifyLoadProgress(onProgress, '正在校验游戏配置...');
        for (let i = 0; i < jsonAssetList.length; i++) {
            /** 当前 json 资源 */
            const jsonAsset = jsonAssetList[i];
            /** 表名（默认取文件名） */
            const tableName = this.getTableNameFromJsonAsset(jsonAsset);
            if (nextTableMap[tableName] !== undefined) {
                throw new Error(`[DataConfig] 配置表重名: table=${tableName}`);
            }

            /** 当前表原始数据 */
            const rawSection = jsonAsset.json as unknown;
            if (!rawSection || typeof rawSection !== 'object') {
                throw new Error(`[DataConfig] 配置表根节点非法: table=${tableName}`);
            }

            if (Array.isArray(rawSection)) {
                /** 数组型配置列表 */
                const parsedList: DataConfigRow[] = [];
                /** 数组型配置索引 */
                const idMap: { [id: number]: DataConfigRow } = Object.create(null);
                for (let j = 0; j < rawSection.length; j++) {
                    /** 当前配置行 */
                    const row = rawSection[j] as { [key: string]: unknown };
                    const parsedRow = this.parseRow(row);
                    if (!parsedRow) {
                        continue;
                    }
                    /** 当前行ID */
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

        this._tableMap = nextTableMap;
        this._idMapByTable = nextIdMapByTable;
        this._loaded = true;
    }

    /** 读取 gameConfig 远程 Bundle 根目录下全部 Json 配置。 */
    private async loadConfigJsonAssetList(onProgress?: DataConfigLoadProgressHandler): Promise<JsonAsset[]> {
        const bundle = await this.loadGameConfigBundle();
        this.notifyLoadProgress(onProgress, '正在读取游戏配置...');
        return new Promise<JsonAsset[]>((resolve, reject) => {
            bundle.loadDir('', JsonAsset, (finished, total) => {
                this.notifyLoadProgress(onProgress, `正在读取游戏配置 (${finished}/${total})...`);
            }, (error, assets) => {
                if (error) {
                    reject(error);
                    return;
                }
                if (assets.length <= 0) {
                    reject(new Error('[DataConfig] gameConfig Bundle 下未找到配置表'));
                    return;
                }
                resolve(assets);
            });
        });
    }

    /** 加载游戏配置远程 Bundle。 */
    private async loadGameConfigBundle(): Promise<AssetManager.Bundle> {
        return new Promise<AssetManager.Bundle>((resolve, reject) => {
            assetManager.loadBundle(GAME_CONFIG_BUNDLE_NAME, (error, bundle) => {
                if (error) {
                    reject(error);
                    return;
                }
                if (bundle === null) {
                    reject(new Error(`[DataConfig] gameConfig Bundle 加载失败: bundle=${GAME_CONFIG_BUNDLE_NAME}`));
                    return;
                }
                resolve(bundle);
            });
        });
    }

    /** 通知当前配置加载阶段。 */
    private notifyLoadProgress(onProgress: DataConfigLoadProgressHandler | undefined, description: string) {
        if (onProgress !== undefined) {
            onProgress(description);
        }
    }

    /** 从 JsonAsset 提取表名：默认使用文件名。 */
    private getTableNameFromJsonAsset(jsonAsset: JsonAsset): string {
        const tableName = (jsonAsset.name || '').trim();
        if (!tableName) {
            throw new Error('[DataConfig] 配置表文件名为空');
        }
        return tableName;
    }

    /** 解析单条配置行（仅要求是对象，字段完全自由扩展）。 */
    private parseRow(rawRow: { [key: string]: unknown }): DataConfigRow | null {
        if (!rawRow || typeof rawRow !== 'object') {
            return null;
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
