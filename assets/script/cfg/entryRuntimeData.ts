import { DataConfig, DataConfigRow } from './dataConfig';
import { EffectRuntime, EffectRuntimeData } from './effectRuntimeData';

/** 词条原始配置 */
interface OptionRow extends DataConfigRow {
    /** 词条稳定键 */
    entryKey: string;
    /** 词条名称 */
    name: string;
    /** 图标所在bundle */
    bundle: string;
    /** 图标路径 */
    icon: string;
    /** 等级 */
    level: number;
    /** 抽取权重 */
    weight: number;
    /** 效果池编号 */
    effectPoolId: number;
}

/** 词条等级运行时数据 */
export interface EntryLevelRuntime {
    /** 配置行编号 */
    rowId: number;
    /** 词条编号 */
    entryId: number;
    /** 词条名称 */
    name: string;
    /** 等级 */
    level: number;
    /** 图标所在bundle */
    bundle: string;
    /** 图标路径 */
    icon: string;
    /** 当前等级抽取权重 */
    weight: number;
    /** 效果池编号 */
    effectPoolId: number;
    /** 效果列表 */
    effectList: EffectRuntime[];
}

/** 词条运行时数据 */
export interface EntryRuntime {
    /** 词条编号 */
    entryId: number;
    /** 词条稳定键 */
    key: string;
    /** 词条名称 */
    name: string;
    /** 最大等级 */
    maxLevel: number;
    /** 等级配置列表 */
    levelList: EntryLevelRuntime[];
    /** 等级配置索引 */
    levelMap: Map<number, EntryLevelRuntime>;
}

export class EntryRuntimeData {
    /** 配置表缓存中心 */
    private _dataConfig: DataConfig;

    /** 通用效果运行时整理器 */
    private _effectRuntimeData: EffectRuntimeData;

    /** 是否已完成整理 */
    private _isReady = false;

    /** 词条运行时索引 */
    private _entryRuntimeMap: Map<number, EntryRuntime> = new Map();

    /** 按词条编号分组的等级运行时索引 */
    private _entryLevelRuntimeMapByEntryId: Map<number, EntryLevelRuntime[]> = new Map();

    constructor(dataConfig: DataConfig, effectRuntimeData: EffectRuntimeData) {
        this._dataConfig = dataConfig;
        this._effectRuntimeData = effectRuntimeData;
    }

    /** 确保运行时整理完成 */
    public async ensureInitialized(): Promise<void> {
        if (this._isReady) {
            return;
        }

        await this._dataConfig.ensureLoaded();
        await this._effectRuntimeData.ensureInitialized();
        this.buildRuntimeData();
        this._isReady = true;
    }

    /**
     * 获取词条运行时数据
     * @param entryId 词条编号，对应 optionData 分组后的词条编号
     * @returns EntryRuntime 词条运行时结构
     * - `entryId`：词条编号
     * - `key`：词条稳定键
     * - `name`：词条名称
     * - `maxLevel`：词条最大等级
     * - `levelList`：当前词条全部等级配置列表
     * - `levelMap`：按等级索引的等级配置
     */
    public getEntryRuntime(entryId: number) {
        this.ensureReady();

        /** 安全词条编号 */
        const safeEntryId = entryId | 0;
        /** 目标词条运行时数据 */
        const entryRuntime = this._entryRuntimeMap.get(safeEntryId);
        if (!entryRuntime) {
            throw new Error(`[EntryRuntimeData] 词条运行时数据不存在: entryId=${safeEntryId}`);
        }
        return entryRuntime;
    }

    /**
     * 获取词条等级配置列表
     * @param entryId 词条编号，对应 optionData 分组后的词条编号
     * @returns EntryLevelRuntime[] 当前词条的等级配置列表
     * - `rowId`：optionData 配置行编号
     * - `entryId`：词条编号
     * - `name`：词条名称
     * - `level`：等级
     * - `bundle`：图标所在 bundle 名
     * - `icon`：图标资源路径
     * - `weight`：当前等级抽取权重
     * - `effectPoolId`：效果池编号
     * - `effectList`：当前等级对应的效果列表
     */
    public getEntryLevelRuntimeList(entryId: number) {
        this.ensureReady();

        /** 安全词条编号 */
        const safeEntryId = entryId | 0;
        /** 目标等级运行时列表 */
        const entryLevelRuntimeList = this._entryLevelRuntimeMapByEntryId.get(safeEntryId);
        if (!entryLevelRuntimeList) {
            throw new Error(`[EntryRuntimeData] 词条等级配置不存在: entryId=${safeEntryId}`);
        }
        return entryLevelRuntimeList;
    }

    /**
     * 获取全部词条运行时索引
     * @returns Map<number, EntryRuntime>
     * - key：词条编号 entryId
     * - value：EntryRuntime 词条运行时结构
     */
    public get entryRuntimeMap() {
        this.ensureReady();
        return this._entryRuntimeMap;
    }

    /**
     * 获取全部词条等级运行时索引
     * @returns Map<number, EntryLevelRuntime[]>
     * - key：词条编号 entryId
     * - value：EntryLevelRuntime[] 等级配置列表
     */
    public get entryLevelRuntimeMapByEntryId() {
        this.ensureReady();
        return this._entryLevelRuntimeMapByEntryId;
    }

    /**
     * 获取全部词条运行时列表
     * @returns EntryRuntime[]
     * - 每一项都是单条 EntryRuntime 词条结构
     * - 列表顺序与 optionData 首次出现顺序一致
     */
    public get entryRuntimeList() {
        this.ensureReady();
        return Array.from(this._entryRuntimeMap.values());
    }

    /** 构建完整运行时缓存 */
    private buildRuntimeData() {
        /** 词条原始配置表 */
        const optionTable = this._dataConfig.getTable<Record<string, OptionRow>>('optionData');
        /** 效果池运行时索引 */
        const effectPoolRuntimeMap = this._effectRuntimeData.effectPoolRuntimeMap;

        this._entryLevelRuntimeMapByEntryId = this.buildEntryLevelRuntimeMapByEntryId(optionTable, effectPoolRuntimeMap);
        this._entryRuntimeMap = this.buildEntryRuntimeMap(optionTable, this._entryLevelRuntimeMapByEntryId);
    }

    /** 构建词条等级运行时索引 */
    private buildEntryLevelRuntimeMapByEntryId(
        optionTable: Record<string, OptionRow>,
        effectPoolRuntimeMap: Map<number, EffectRuntime[]>,
    ) {
        /** 词条等级运行时索引 */
        const entryLevelRuntimeMapByEntryId: Map<number, EntryLevelRuntime[]> = new Map();
        /** 词条编号索引 */
        const entryIdMapByKey: Map<string, number> = new Map();
        /** 配置行编号列表 */
        const optionRowKeyList = Object.keys(optionTable);
        optionRowKeyList.sort((left, right) => Number(left) - Number(right));
        for (let i = 0; i < optionRowKeyList.length; i++) {
            /** 当前配置键 */
            const optionRowKey = optionRowKeyList[i];
            /** 当前词条等级配置 */
            const optionRow = optionTable[optionRowKey];
            /** 配置行编号 */
            const rowId = this.parseRequiredNumber(optionRowKey, 'optionData', optionRowKey, true, 'id');
            /** 词条稳定键 */
            const entryKey = this.parseRequiredString(optionRow.entryKey, 'optionData', optionRowKey, 'entryKey');
            /** 词条名称 */
            const name = this.parseRequiredString(optionRow.name, 'optionData', optionRowKey, 'name');
            /** 词条编号 */
            let entryId = entryIdMapByKey.get(entryKey);
            if (entryId === undefined) {
                entryId = rowId;
                entryIdMapByKey.set(entryKey, entryId);
            }
            /** 等级 */
            const level = this.parseRequiredNumber(optionRow.level, 'optionData', optionRowKey, true, 'level');
            /** 图标所在bundle */
            const bundle = this.parseRequiredString(optionRow.bundle, 'optionData', optionRowKey, 'bundle');
            /** 图标路径 */
            const icon = this.parseRequiredString(optionRow.icon, 'optionData', optionRowKey, 'icon');
            /** 当前等级抽取权重 */
            const weight = this.parseRequiredNumber(optionRow.weight, 'optionData', optionRowKey, true, 'weight');
            /** 效果池编号 */
            const effectPoolId = this.parseRequiredNumber(optionRow.effectPoolId, 'optionData', optionRowKey, true, 'effectPoolId');
            /** 效果列表 */
            const effectRuntimeList = effectPoolRuntimeMap.get(effectPoolId);
            if (!effectRuntimeList) {
                throw new Error(`[EntryRuntimeData] 词条效果池不存在: table=optionData, row=${rowId}, effectPoolId=${effectPoolId}`);
            }

            let entryLevelRuntimeList = entryLevelRuntimeMapByEntryId.get(entryId);
            if (!entryLevelRuntimeList) {
                entryLevelRuntimeList = [];
                entryLevelRuntimeMapByEntryId.set(entryId, entryLevelRuntimeList);
            }

            for (let j = 0; j < entryLevelRuntimeList.length; j++) {
                /** 当前已存在等级配置 */
                const currentEntryLevelRuntime = entryLevelRuntimeList[j];
                if (currentEntryLevelRuntime.level === level) {
                    throw new Error(`[EntryRuntimeData] 词条等级重复: table=optionData, row=${rowId}, entryId=${entryId}, level=${level}`);
                }
            }

            entryLevelRuntimeList.push({
                rowId: rowId,
                entryId: entryId,
                name: name,
                level: level,
                bundle: bundle,
                icon: icon,
                weight: weight,
                effectPoolId: effectPoolId,
                effectList: effectRuntimeList,
            });
        }

        /** 词条编号列表 */
        const entryIdList = Array.from(entryLevelRuntimeMapByEntryId.keys());
        for (let i = 0; i < entryIdList.length; i++) {
            /** 当前词条编号 */
            const entryId = entryIdList[i];
            /** 当前词条等级列表 */
            const entryLevelRuntimeList = entryLevelRuntimeMapByEntryId.get(entryId);
            entryLevelRuntimeList.sort((left, right) => left.level - right.level);

            for (let j = 0; j < entryLevelRuntimeList.length; j++) {
                /** 当前等级配置 */
                const entryLevelRuntime = entryLevelRuntimeList[j];
                /** 期望等级 */
                const expectedLevel = j + 1;
                if (entryLevelRuntime.level !== expectedLevel) {
                    throw new Error(`[EntryRuntimeData] 词条等级不连续: table=optionData, entryId=${entryId}, level=${entryLevelRuntime.level}, expectedLevel=${expectedLevel}`);
                }
            }
        }

        return entryLevelRuntimeMapByEntryId;
    }

    /** 构建词条运行时索引 */
    private buildEntryRuntimeMap(
        optionTable: Record<string, OptionRow>,
        entryLevelRuntimeMapByEntryId: Map<number, EntryLevelRuntime[]>,
    ) {
        /** 词条运行时索引 */
        const entryRuntimeMap: Map<number, EntryRuntime> = new Map();
        /** 词条编号列表 */
        const entryIdList = Array.from(entryLevelRuntimeMapByEntryId.keys());
        for (let i = 0; i < entryIdList.length; i++) {
            /** 当前词条编号 */
            const entryId = entryIdList[i];
            /** 等级运行时列表 */
            const entryLevelRuntimeList = entryLevelRuntimeMapByEntryId.get(entryId);
            if (!entryLevelRuntimeList) {
                throw new Error(`[EntryRuntimeData] 词条等级配置不存在: table=optionData, entryId=${entryId}`);
            }

            /** 词条等级索引 */
            const levelMap: Map<number, EntryLevelRuntime> = new Map();
            for (let j = 0; j < entryLevelRuntimeList.length; j++) {
                /** 当前等级配置 */
                const entryLevelRuntime = entryLevelRuntimeList[j];
                levelMap.set(entryLevelRuntime.level, entryLevelRuntime);
            }
            /** 当前词条首级配置 */
            const firstLevelRuntime = entryLevelRuntimeList[0];
            /** 最大等级 */
            const maxLevel = entryLevelRuntimeList[entryLevelRuntimeList.length - 1].level;
            /** 对应配置行编号 */
            const rowId = firstLevelRuntime.rowId;
            /** 当前词条原始配置 */
            const optionRow = optionTable[`${rowId}`];
            /** 词条稳定键 */
            const entryKey = this.parseRequiredString(optionRow.entryKey, 'optionData', `${rowId}`, 'entryKey');

            entryRuntimeMap.set(entryId, {
                entryId: entryId,
                key: entryKey,
                name: firstLevelRuntime.name,
                maxLevel: maxLevel,
                levelList: entryLevelRuntimeList,
                levelMap: levelMap,
            });
        }
        return entryRuntimeMap;
    }

    /** 解析必填数字字段 */
    private parseRequiredNumber(
        rawValue: unknown,
        tableName: string,
        rowKey: string,
        mustBePositive: boolean,
        fieldName: string,
    ) {
        /** 数值结果 */
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[EntryRuntimeData] 配置字段不是数字: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        if (mustBePositive) {
            if (numberValue <= 0) {
                throw new Error(`[EntryRuntimeData] 配置字段必须大于0: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${numberValue}`);
            }
        }
        return numberValue | 0;
    }

    /** 解析必填字符串字段 */
    private parseRequiredString(
        rawValue: unknown,
        tableName: string,
        rowKey: string,
        fieldName: string,
    ) {
        /** 字符串结果 */
        const stringValue = String(rawValue).trim();
        if (stringValue.length <= 0) {
            throw new Error(`[EntryRuntimeData] 配置字段不能为空字符串: table=${tableName}, row=${rowKey}, field=${fieldName}`);
        }
        return stringValue;
    }

    /** 确保当前实例已完成整理 */
    private ensureReady() {
        if (!this._isReady) {
            throw new Error('[EntryRuntimeData] 运行时数据尚未初始化，请先调用 ensureInitialized()');
        }
    }
}
