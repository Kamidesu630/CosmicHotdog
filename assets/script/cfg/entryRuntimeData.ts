import { DataConfig, DataConfigRow } from './dataConfig';
import { EffectRuntime, EffectRuntimeData } from './effectRuntimeData';
import { buildEndlessEntryLevel } from './endlessEntryGrowth';

/** 词条原始配置 */
interface OptionRow extends DataConfigRow {
    /** 词条类型 */
    optionType: 'attribute' | 'weapon' | 'instant';
    /** 一次性词条入池生命百分比阈值 */
    healthBelowPercent: number;
    /** 一次性增益持续秒数，回血为零 */
    duration: number;
    /** 是否需要任意持有词条达到满级 */
    requiresMaxLevel: boolean;
    /** 词条编号 */
    optionId: number;
    /** 词条稳定键 */
    entryKey: string;
    /** 词条名称 */
    name: string;
    /** 图标路径 */
    icon: string;
    /** 当前等级 */
    level: number;
    /** 当前等级抽取权重 */
    weight: number;
    /** 效果编号 */
    effectId: number;
    /** 当前等级效果数值 */
    value: number;
    /** 当前等级描述 */
    desc: string;
    /** 是否默认解锁 */
    defaultUnlocked: boolean;
}

/** 词条等级运行时数据 */
export interface EntryLevelRuntime {
    /** 是否为领取后立即消耗的一次性效果 */
    isInstant: boolean;
    /** 词条编号 */
    entryId: number;
    /** 词条名称 */
    name: string;
    /** 当前等级描述 */
    desc: string;
    /** 等级 */
    level: number;
    /** 图标所在bundle */
    bundle: string;
    /** 图标路径 */
    icon: string;
    /** 当前等级抽取权重 */
    weight: number;
    /** 效果编号 */
    effectId: number;
    /** 当前等级效果数值 */
    effectValue: number;
    /** 效果列表 */
    effectList: EffectRuntime[];
}

/** 词条运行时数据 */
export interface EntryRuntime {
    /** 是否需要任意持有词条达到满级后才入池 */
    requiresMaxLevel: boolean;
    /** 是否为不占槽位的一次性词条 */
    isInstant: boolean;
    /** 入池生命百分比阈值，普通属性词条不使用 */
    healthBelowPercent: number;
    /** 词条编号 */
    entryId: number;
    /** 词条稳定键 */
    key: string;
    /** 词条名称 */
    name: string;
    /** 是否默认解锁 */
    defaultUnlocked: boolean;
    /** 最大等级 */
    maxLevel: number;
    /** 等级配置列表 */
    levelList: EntryLevelRuntime[];
    /** 等级配置索引 */
    levelMap: Map<number, EntryLevelRuntime>;
}

export class EntryRuntimeData {
    /** 无尽按需推导属性等级，不把无限等级写入静态索引。 */
    public getEntryLevelRuntime(entryId: number, level: number, endless = false) {
        /** 当前词条基础配置。 */
        const runtime = this.getEntryRuntime(entryId);
        return endless && !runtime.isInstant && level > runtime.maxLevel
            ? buildEndlessEntryLevel(runtime, level) : runtime.levelMap.get(level);
    }
    /** 配置表缓存中心 */
    private _dataConfig: DataConfig;

    /** 通用效果运行时整理器 */
    private _effectRuntimeData: EffectRuntimeData;

    /** 是否已完成整理 */
    private _isReady = false;

    /** 词条运行时索引 */
    private _entryRuntimeMap: Map<number, EntryRuntime> = new Map();

    /** 普通属性词条列表，避免候选查询重复分配和筛选 */
    private _attributeRuntimeList: EntryRuntime[] = [];

    /** 一次性词条列表，不参与永久解锁和等级记录 */
    private _instantRuntimeList: EntryRuntime[] = [];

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
     * @param entryId 词条编号，对应 optionData 顶层键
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
     * @param entryId 词条编号，对应 optionData 顶层键
     * @returns EntryLevelRuntime[] 当前词条的等级配置列表
     * - `entryId`：词条编号
     * - `name`：词条名称
     * - `level`：等级
     * - `bundle`：图标所在 bundle 名
     * - `icon`：图标资源路径
     * - `weight`：当前等级抽取权重
     * - `effectId`：效果编号
     * - `effectValue`：当前等级效果数值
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
     * 获取可持有的属性词条运行时列表
     * @returns EntryRuntime[]
     * - 每一项都是单条 EntryRuntime 词条结构
     * - 列表顺序与 optionData 配置行顺序一致
     */
    public get entryRuntimeList() {
        this.ensureReady();
        return this._attributeRuntimeList;
    }

    /** 一次性词条独立参与候选，不进入永久解锁和持有列表 */
    public get instantEntryRuntimeList() {
        this.ensureReady();
        return this._instantRuntimeList;
    }

    /** 构建完整运行时缓存 */
    private buildRuntimeData() {
        /** 词条原始配置表 */
        const optionTable = this._dataConfig.getTable<Record<string, OptionRow>>('optionData');
        /** 属性词条配置表 */
        const attributeOptionTable: Record<string, OptionRow> = Object.create(null);
        for (const optionRowKey of Object.keys(optionTable)) {
            /** 当前词条配置 */
            const optionRow = optionTable[optionRowKey];
            if (optionRow.optionType === 'attribute' || optionRow.optionType === 'instant') {
                attributeOptionTable[optionRowKey] = optionRow;
            } else if (optionRow.optionType !== 'weapon') {
                throw new Error(`[EntryRuntimeData] 词条类型非法: row=${optionRowKey}, optionType=${optionRow.optionType}`);
            }
        }
        /** 效果运行时索引 */
        const effectRuntimeMap = this._effectRuntimeData.effectRuntimeMap;

        this._entryLevelRuntimeMapByEntryId = this.buildEntryLevelRuntimeMapByEntryId(attributeOptionTable, effectRuntimeMap);
        this._entryRuntimeMap = this.buildEntryRuntimeMap(attributeOptionTable, this._entryLevelRuntimeMapByEntryId);
        /** 一次整理后缓存两类词条，候选生成直接复用 */
        for (const entryRuntime of this._entryRuntimeMap.values()) {
            if (entryRuntime.isInstant) {
                this._instantRuntimeList.push(entryRuntime);
            } else {
                this._attributeRuntimeList.push(entryRuntime);
            }
        }
    }

    /** 构建词条等级运行时索引 */
    private buildEntryLevelRuntimeMapByEntryId(
        optionTable: Record<string, OptionRow>,
        effectRuntimeMap: Map<number, EffectRuntime>,
    ) {
        /** 词条等级运行时索引 */
        const entryLevelRuntimeMapByEntryId: Map<number, EntryLevelRuntime[]> = new Map();
        /** 配置行编号列表 */
        const optionRowKeyList = Object.keys(optionTable);
        optionRowKeyList.sort((left, right) => Number(left) - Number(right));
        for (let i = 0; i < optionRowKeyList.length; i++) {
            /** 当前配置键 */
            const optionRowKey = optionRowKeyList[i];
            /** 当前词条配置 */
            const optionRow = optionTable[optionRowKey];
            /** 词条编号 */
            const entryId = this.parseRequiredNumber(optionRow.optionId, 'optionData', optionRowKey, true, 'optionId');
            /** 词条名称 */
            const name = this.parseRequiredString(optionRow.name, 'optionData', optionRowKey, 'name');
            /** 图标所在分包 */
            const bundle = 'common';
            if (Object.prototype.hasOwnProperty.call(optionRow, 'bundle')) {
                throw new Error(`[EntryRuntimeData] 词条配置不再使用 bundle 字段: row=${optionRowKey}`);
            }
            /** 图标路径 */
            const iconName = this.parseRequiredString(optionRow.icon, 'optionData', optionRowKey, 'icon');
            if (iconName.indexOf('/') >= 0) {
                throw new Error(`[EntryRuntimeData] 词条图标只需配置文件名: row=${optionRowKey}, icon=${iconName}`);
            }
            const icon = `icon/${iconName}`;
            /** 当前等级 */
            const level = optionRow.optionType === 'instant' ? 1
                : this.parseRequiredNumber(optionRow.level, 'optionData', optionRowKey, true, 'level');
            /** 当前抽取权重 */
            const weight = this.parseRequiredNumber(optionRow.weight, 'optionData', optionRowKey, true, 'weight');
            /** 属性词条效果编号 */
            const effectId = this.parseRequiredNumber(optionRow.effectId, 'optionData', optionRowKey, true, 'effectId');
            /** 当前等级效果数值 */
            const effectValue = this.parseRequiredFloat(optionRow.value, 'optionData', optionRowKey, 'value');
            /** 一次性词条独立配置时长，固定为战斗秒，不受持续时间属性放大 */
            const duration = optionRow.optionType === 'instant'
                ? this.parseRequiredFloat(optionRow.duration, 'optionData', optionRowKey, 'duration') : 0;
            if (duration < 0) {
                throw new Error(`[EntryRuntimeData] 一次性词条持续时间不能小于零: row=${optionRowKey}`);
            }
            /** 当前等级描述 */
            const desc = this.parseRequiredString(optionRow.desc, 'optionData', optionRowKey, 'desc');
            /** 效果模板 */
            const effectTemplate = effectRuntimeMap.get(effectId);
            if (!effectTemplate) {
                throw new Error(`[EntryRuntimeData] 词条效果不存在: table=optionData, row=${optionRowKey}, effectId=${effectId}`);
            }

            /** 当前词条等级运行时列表 */
            let entryLevelRuntimeList = entryLevelRuntimeMapByEntryId.get(entryId);
            if (entryLevelRuntimeList === undefined) {
                entryLevelRuntimeList = [];
                entryLevelRuntimeMapByEntryId.set(entryId, entryLevelRuntimeList);
            }
            if (level !== entryLevelRuntimeList.length + 1) {
                throw new Error(`[EntryRuntimeData] 词条等级重复或不连续: table=optionData, row=${optionRowKey}, level=${level}`);
            }
            /** 当前等级效果列表 */
            const effectList: EffectRuntime[] = [{
                effectId: effectTemplate.effectId,
                name: effectTemplate.name,
                effectKey: effectTemplate.effectKey,
                value: effectValue,
                duration: optionRow.optionType === 'instant' ? duration : effectTemplate.duration,
                durationIsFinal: optionRow.optionType === 'instant',
            }];
            entryLevelRuntimeList.push({
                isInstant: optionRow.optionType === 'instant',
                entryId: entryId,
                name: name,
                desc: desc,
                level: level,
                bundle: bundle,
                icon: icon,
                weight: weight,
                effectId: effectId,
                effectValue: effectValue,
                effectList: effectList,
            });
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
        /** 配置行编号列表 */
        const optionRowKeyList = Object.keys(optionTable);
        optionRowKeyList.sort((left, right) => Number(left) - Number(right));
        for (let i = 0; i < optionRowKeyList.length; i++) {
            /** 当前配置键 */
            const optionRowKey = optionRowKeyList[i];
            /** 当前词条原始配置 */
            const optionRow = optionTable[optionRowKey];
            /** 当前词条编号 */
            const entryId = this.parseRequiredNumber(optionRow.optionId, 'optionData', optionRowKey, true, 'optionId');
            if (entryRuntimeMap.has(entryId)) {
                continue;
            }
            /** 当前词条等级列表 */
            const entryLevelRuntimeList = entryLevelRuntimeMapByEntryId.get(entryId);
            if (!entryLevelRuntimeList) {
                throw new Error(`[EntryRuntimeData] 词条等级配置不存在: table=optionData, entryId=${entryId}`);
            }

            /** 词条稳定键 */
            const entryKey = this.parseRequiredString(optionRow.entryKey, 'optionData', optionRowKey, 'entryKey');
            /** 是否默认解锁 */
            const defaultUnlocked = this.parseRequiredBoolean(optionRow.defaultUnlocked, 'optionData', optionRowKey, 'defaultUnlocked');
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
            /** 一次性词条仅使用单条效果配置，内部首项用于复用描述和卡牌 */
            const isInstant = optionRow.optionType === 'instant';
            /** 普通属性词条不参与生命阈值筛选 */
            const healthBelowPercent = isInstant
                ? this.parseRequiredFloat(optionRow.healthBelowPercent, 'optionData', optionRowKey, 'healthBelowPercent') : 0;
            if (isInstant && (healthBelowPercent < 0 || healthBelowPercent > 100)) {
                throw new Error(`[EntryRuntimeData] 一次性词条生命阈值须在0到100之间，零表示不限生命: row=${optionRowKey}`);
            }
            entryRuntimeMap.set(entryId, {
                requiresMaxLevel: isInstant
                    ? this.parseRequiredBoolean(optionRow.requiresMaxLevel, 'optionData', optionRowKey, 'requiresMaxLevel') : false,
                isInstant: isInstant,
                healthBelowPercent: healthBelowPercent,
                entryId: entryId,
                key: entryKey,
                name: firstLevelRuntime.name,
                defaultUnlocked: defaultUnlocked,
                maxLevel: maxLevel,
                levelList: entryLevelRuntimeList,
                levelMap: levelMap,
            });
        }
        return entryRuntimeMap;
    }

    /** 解析必填布尔字段 */
    private parseRequiredBoolean(rawValue: unknown, tableName: string, rowKey: string, fieldName: string) {
        if (typeof rawValue !== 'boolean') {
            throw new Error(`[EntryRuntimeData] 配置字段必须是布尔值: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        return rawValue;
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

    /** 解析必填浮点字段 */
    private parseRequiredFloat(
        rawValue: unknown,
        tableName: string,
        rowKey: string,
        fieldName: string,
    ) {
        /** 数值结果 */
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[EntryRuntimeData] 配置字段不是数字: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        return numberValue;
    }

    /** 解析必填字符串字段 */
    private parseRequiredString(
        rawValue: unknown,
        tableName: string,
        rowKey: string,
        fieldName: string,
    ) {
        if (typeof rawValue !== 'string') {
            throw new Error(`[EntryRuntimeData] 配置字段不是字符串: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        /** 字符串结果 */
        const stringValue = rawValue.trim();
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
