import { DataConfig, DataConfigRow } from './dataConfig';
import { EffectRuntime, EffectRuntimeData } from './effectRuntimeData';

/** 词条主表原始配置 */
interface EntryRow extends DataConfigRow {
    /** 词条键 */
    key: string;
    /** 词条名称 */
    name: string;
    /** bundle名 */
    bundle: string;
    /** 词条图标 */
    icon: string;
    /** 抽取权重 */
    weight: number;
    /** 最大等级 */
    maxLevel: number;
}

/** 词条等级表原始配置 */
interface EntryLevelRow extends DataConfigRow {
    /** 词条编号 */
    entryId: number;
    /** 等级 */
    level: number;
    /** 效果池编号 */
    effectPoolId: number;
}

/** 词条等级运行时数据 */
export interface EntryLevelRuntime {
    /** 配置行编号 */
    rowId: number;
    /** 词条编号 */
    entryId: number;
    /** 等级 */
    level: number;
    /** 效果池编号 */
    effectPoolId: number;
    /** 效果列表 */
    effectList: EffectRuntime[];
}

/** 词条运行时数据 */
export interface EntryRuntime {
    /** 词条编号 */
    entryId: number;
    /** 词条键 */
    key: string;
    /** 词条名称 */
    name: string;
    /** bundle名 */
    bundle: string;
    /** 词条图标 */
    icon: string;
    /** 抽取权重 */
    weight: number;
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
     * @param entryId 词条编号，对应 entryData 表主键
     * @returns EntryRuntime 词条运行时结构
     * - `entryId`：词条编号
     * - `key`：词条唯一键
     * - `name`：词条名称
     * - `weight`：词条抽取权重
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
     * @param entryId 词条编号，对应 entryData 表主键
     * @returns EntryLevelRuntime[] 当前词条的等级配置列表
     * - `rowId`：entryLevelData 配置行编号
     * - `entryId`：词条编号
     * - `level`：等级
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

    /** 构建完整运行时缓存 */
    private buildRuntimeData() {
        /** 词条主表 */
        const entryList = this._dataConfig.getList<EntryRow>('entryData');
        /** 词条等级表 */
        const entryLevelList = this._dataConfig.getList<EntryLevelRow>('entryLevelData');
        /** 效果池运行时索引 */
        const effectPoolRuntimeMap = this._effectRuntimeData.effectPoolRuntimeMap;

        this._entryLevelRuntimeMapByEntryId = this.buildEntryLevelRuntimeMapByEntryId(entryLevelList, effectPoolRuntimeMap);
        this._entryRuntimeMap = this.buildEntryRuntimeMap(entryList, this._entryLevelRuntimeMapByEntryId);
    }

    /** 构建词条等级运行时索引 */
    private buildEntryLevelRuntimeMapByEntryId(
        entryLevelList: EntryLevelRow[],
        effectPoolRuntimeMap: Map<number, EffectRuntime[]>,
    ) {
        /** 词条等级运行时索引 */
        const entryLevelRuntimeMapByEntryId: Map<number, EntryLevelRuntime[]> = new Map();
        for (let i = 0; i < entryLevelList.length; i++) {
            /** 当前词条等级配置 */
            const entryLevelRow = entryLevelList[i];
            /** 配置行编号 */
            const rowId = this.parseRequiredNumber(entryLevelRow.id, 'entryLevelData', `${i + 1}`, true, 'id');
            /** 词条编号 */
            const entryId = this.parseRequiredNumber(entryLevelRow.entryId, 'entryLevelData', `${rowId}`, true, 'entryId');
            /** 等级 */
            const level = this.parseRequiredNumber(entryLevelRow.level, 'entryLevelData', `${rowId}`, true, 'level');
            /** 效果池编号 */
            const effectPoolId = this.parseRequiredNumber(entryLevelRow.effectPoolId, 'entryLevelData', `${rowId}`, true, 'effectPoolId');
            /** 效果列表 */
            const effectRuntimeList = effectPoolRuntimeMap.get(effectPoolId);
            if (!effectRuntimeList) {
                throw new Error(`[EntryRuntimeData] 词条效果池不存在: table=entryLevelData, row=${rowId}, effectPoolId=${effectPoolId}`);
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
                    throw new Error(`[EntryRuntimeData] 词条等级重复: table=entryLevelData, row=${rowId}, entryId=${entryId}, level=${level}`);
                }
            }

            entryLevelRuntimeList.push({
                rowId: rowId,
                entryId: entryId,
                level: level,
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
                    throw new Error(`[EntryRuntimeData] 词条等级不连续: table=entryLevelData, entryId=${entryId}, level=${entryLevelRuntime.level}, expectedLevel=${expectedLevel}`);
                }
            }
        }

        return entryLevelRuntimeMapByEntryId;
    }

    /** 构建词条运行时索引 */
    private buildEntryRuntimeMap(
        entryList: EntryRow[],
        entryLevelRuntimeMapByEntryId: Map<number, EntryLevelRuntime[]>,
    ) {
        /** 词条运行时索引 */
        const entryRuntimeMap: Map<number, EntryRuntime> = new Map();
        for (let i = 0; i < entryList.length; i++) {
            /** 当前词条配置 */
            const entryRow = entryList[i];
            /** 词条编号 */
            const entryId = this.parseRequiredNumber(entryRow.id, 'entryData', `${i + 1}`, true, 'id');
            /** 最大等级 */
            const maxLevel = this.parseRequiredNumber(entryRow.maxLevel, 'entryData', `${entryId}`, true, 'maxLevel');
            /** 等级运行时列表 */
            const entryLevelRuntimeList = entryLevelRuntimeMapByEntryId.get(entryId);
            if (!entryLevelRuntimeList) {
                throw new Error(`[EntryRuntimeData] 词条等级配置不存在: table=entryData, row=${entryId}, entryId=${entryId}`);
            }
            if (entryLevelRuntimeList.length !== maxLevel) {
                throw new Error(`[EntryRuntimeData] 词条最大等级与等级表数量不一致: table=entryData, row=${entryId}, entryId=${entryId}, maxLevel=${maxLevel}, levelCount=${entryLevelRuntimeList.length}`);
            }

            /** 词条等级索引 */
            const levelMap: Map<number, EntryLevelRuntime> = new Map();
            for (let j = 0; j < entryLevelRuntimeList.length; j++) {
                /** 当前等级配置 */
                const entryLevelRuntime = entryLevelRuntimeList[j];
                levelMap.set(entryLevelRuntime.level, entryLevelRuntime);
            }

            entryRuntimeMap.set(entryId, {
                entryId: entryId,
                key: this.parseRequiredString(entryRow.key, 'entryData', `${entryId}`, 'key'),
                name: this.parseRequiredString(entryRow.name, 'entryData', `${entryId}`, 'name'),
                bundle: this.parseRequiredString(entryRow.description, 'entryData', `${entryId}`, 'bundle'),
                icon: this.parseRequiredString(entryRow.icon, 'entryData', `${entryId}`, 'icon'),
                weight: this.parseRequiredNumber(entryRow.weight, 'entryData', `${entryId}`, true, 'weight'),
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
