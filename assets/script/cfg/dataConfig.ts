import { JsonAsset } from 'cc';
import app from '../app';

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
 * - 数据源：bundle=itemData, path=item_skinData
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

    /** 分组缓存：section -> 配置数组 */
    private _sectionMap: { [section: string]: DataConfigRow[] } = Object.create(null);
    /** 分组索引：section -> (rowId -> 配置行) */
    private _idMapBySection: { [section: string]: { [id: number]: DataConfigRow } } = Object.create(null);
    public static get instance(): DataConfig {
        if (!this._instance) {
            this._instance = new DataConfig();
        }
        return this._instance;
    }

    /** 预加载配置（可重复调用）。 */
    public async ensureLoaded(): Promise<void> {
        if (this._loaded) {
            return;
        }
        if (this._loadError) {
            throw this._loadError;
        }
        if (this._loadingTask) {
            return this._loadingTask;
        }

        this._loadingTask = this.loadFromResources().then(() => {
            this._loadingTask = null;
        }).catch((error) => {
            this._loadingTask = null;
            this._loadError = error instanceof Error ? error : new Error(`${error}`);
            throw error;
        });
        return this._loadingTask;
    }

    /** 获取指定分组全部配置（返回浅拷贝，避免外部篡改缓存）。 */
    public getList<T extends DataConfigRow = DataConfigRow>(section: string): T[] {
        const list = this._sectionMap[section];
        if (!list) {
            throw new Error(`[DataConfig] 配置分组不存在: section=${section}`);
        }
        return list.map((row) => this.cloneRow(row)) as T[];
    }

    /** 按分组与 id 读取单条配置（返回浅拷贝）。 */
    public getRow<T extends DataConfigRow = DataConfigRow>(section: string, id: number): T {
        const idMap = this._idMapBySection[section];
        const safeId = id | 0;
        const row = idMap?.[safeId];
        if (!row) {
            throw new Error(`[DataConfig] 配置不存在: section=${section}, id=${safeId}`);
        }
        return this.cloneRow(row) as T;
    }

    /** 安全读取：不存在时返回 null。 */
    public tryGetRow<T extends DataConfigRow = DataConfigRow>(section: string, id: number): T | null {
        try {
            return this.getRow<T>(section, id);
        }
        catch {
            return null;
        }
    }

    /** 从 itemData/item_skinData 读取并构建全量缓存。 */
    private async loadFromResources(): Promise<void> {
        const jsonAsset = await app.loadResMgr.loadAsset<JsonAsset>('item_skinData', JsonAsset, 'itemData');
        const rawTable = (jsonAsset?.json || null) as RawDataConfigTable;
        if (!rawTable || typeof rawTable !== 'object') {
            throw new Error('[DataConfig] itemData/item_skinData.json 根节点非法');
        }

        const nextSectionMap: { [section: string]: DataConfigRow[] } = Object.create(null);
        const nextIdMapBySection: { [section: string]: { [id: number]: DataConfigRow } } = Object.create(null);
        const sectionList = Object.keys(rawTable);
        for (let i = 0; i < sectionList.length; i++) {
            const section = sectionList[i];
            const rawSection = rawTable[section];
            if (!Array.isArray(rawSection)) {
                continue;
            }

            const parsedList: DataConfigRow[] = [];
            const idMap: { [id: number]: DataConfigRow } = Object.create(null);
            for (let j = 0; j < rawSection.length; j++) {
                const row = rawSection[j] as { [key: string]: unknown };
                const parsedRow = this.parseRow(row);
                if (!parsedRow) {
                    continue;
                }
                const rowId = this.getRowId(parsedRow, j);
                if (idMap[rowId]) {
                    throw new Error(`[DataConfig] 重复配置索引: section=${section}, id=${rowId}`);
                }
                parsedList.push(parsedRow);
                idMap[rowId] = parsedRow;
            }

            nextSectionMap[section] = parsedList;
            nextIdMapBySection[section] = idMap;
        }

        this._sectionMap = nextSectionMap;
        this._idMapBySection = nextIdMapBySection;
        this._loaded = true;
    }

    /** 解析单条配置行（仅要求是对象，字段完全自由扩展）。 */
    private parseRow(rawRow: { [key: string]: unknown }): DataConfigRow | null {
        if (!rawRow || typeof rawRow !== 'object') {
            return null;
        }
        return { ...rawRow };
    }

    /** 获取配置行索引 id：优先使用 row.id，否则使用顺序索引（1 开始）。 */
    private getRowId(row: DataConfigRow, index: number): number {
        const rawId = Number(row.id);
        if (Number.isFinite(rawId) && rawId > 0) {
            return rawId | 0;
        }
        return (index + 1) | 0;
    }

    /** 拷贝配置行，避免外部修改缓存内容。 */
    private cloneRow(row: DataConfigRow): DataConfigRow {
        return { ...row };
    }
}
