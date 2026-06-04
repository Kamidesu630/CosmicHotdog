import { DataConfig } from './dataConfig';

/** 效果原始配置 */
interface EffectRow {
    /** 效果名称 */
    name: string;
    /** 效果键 */
    effectKey: string;
    /** 效果数值 */
    value: number;
    /** 效果持续时间，0 表示即时生效，>0 表示持续秒数 */
    duration: number;
}

/** 效果池原始配置 */
interface EffectPoolRow {
    /** 效果名称 */
    name: string;
    /** 效果编号 */
    effectId: number;
}

/** 效果运行时数据 */
export interface EffectRuntime {
    /** 效果编号 */
    effectId: number;
    /** 效果名称 */
    name: string;
    /** 效果键 */
    effectKey: string;
    /** 效果数值 */
    value: number;
    /** 效果持续时间，0 表示即时生效，>0 表示持续秒数 */
    duration: number;
}

export class EffectRuntimeData {
    /** 配置表缓存中心 */
    private _dataConfig: DataConfig;

    /** 是否已完成整理 */
    private _isReady = false;

    /** 效果运行时索引 */
    private _effectRuntimeMap: Map<number, EffectRuntime> = new Map();

    /** 效果池运行时索引 */
    private _effectPoolRuntimeMap: Map<number, EffectRuntime[]> = new Map();

    constructor(dataConfig: DataConfig) {
        this._dataConfig = dataConfig;
    }

    /** 确保运行时整理完成 */
    public async ensureInitialized(): Promise<void> {
        if (this._isReady) {
            return;
        }

        await this._dataConfig.ensureLoaded();
        this.buildRuntimeData();
        this._isReady = true;
    }

    /**
     * 获取效果运行时数据
     * @param effectId 效果编号，对应 effectData 表主键
     * @returns EffectRuntime 效果运行时结构
     * - `effectId`：效果编号
     * - `effectKey`：效果执行键，用于决定具体逻辑分支
     * - `value`：效果数值
     * - `duration`：持续时间，0 表示即时效果
     */
    public getEffectRuntime(effectId: number) {
        this.ensureReady();

        /** 安全效果编号 */
        const safeEffectId = effectId | 0;
        /** 目标效果运行时数据 */
        const effectRuntime = this._effectRuntimeMap.get(safeEffectId);
        if (!effectRuntime) {
            throw new Error(`[EffectRuntimeData] 效果运行时数据不存在: effectId=${safeEffectId}`);
        }
        return effectRuntime;
    }

    /**
     * 尝试获取效果运行时数据
     * @param effectId 效果编号，对应 effectData 表主键
     * @returns EffectRuntime | null
     * - 成功时返回 EffectRuntime 结构，字段同 `getEffectRuntime`
     * - 未命中时返回 `null`
     */
    public tryGetEffectRuntime(effectId: number) {
        this.ensureReady();
        /** 目标效果运行时数据 */
        const effectRuntime = this._effectRuntimeMap.get(effectId | 0);
        if (!effectRuntime) {
            return null;
        }
        return effectRuntime;
    }

    /**
     * 获取效果池运行时数据
     * @param effectPoolId 效果池编号，对应 effectPoolData 表中的 effectPoolId
     * @returns EffectRuntime[] 效果池运行时列表
     * - 每一项都是单条 EffectRuntime 效果结构
     * - 列表顺序与 effectPoolData 配表顺序一致
     */
    public getEffectPoolRuntime(effectPoolId: number) {
        this.ensureReady();

        /** 安全效果池编号 */
        const safeEffectPoolId = effectPoolId | 0;
        /** 目标效果池运行时数据 */
        const effectPoolRuntime = this._effectPoolRuntimeMap.get(safeEffectPoolId);
        if (!effectPoolRuntime) {
            throw new Error(`[EffectRuntimeData] 效果池运行时数据不存在: effectPoolId=${safeEffectPoolId}`);
        }
        return effectPoolRuntime;
    }

    /**
     * 尝试获取效果池运行时数据
     * @param effectPoolId 效果池编号，对应 effectPoolData 表中的 effectPoolId
     * @returns EffectRuntime[] | null
     * - 成功时返回 EffectRuntime[] 效果列表
     * - 未命中时返回 `null`
     */
    public tryGetEffectPoolRuntime(effectPoolId: number) {
        this.ensureReady();
        /** 目标效果池运行时数据 */
        const effectPoolRuntime = this._effectPoolRuntimeMap.get(effectPoolId | 0);
        if (!effectPoolRuntime) {
            return null;
        }
        return effectPoolRuntime;
    }

    /**
     * 获取全部效果运行时索引
     * @returns Map<number, EffectRuntime>
     * - key：效果编号 effectId
     * - value：EffectRuntime 效果运行时结构
     */
    public get effectRuntimeMap() {
        this.ensureReady();
        return this._effectRuntimeMap;
    }

    /**
     * 获取全部效果池运行时索引
     * @returns Map<number, EffectRuntime[]>
     * - key：效果池编号 effectPoolId
     * - value：EffectRuntime[] 效果列表
     */
    public get effectPoolRuntimeMap() {
        this.ensureReady();
        return this._effectPoolRuntimeMap;
    }

    /** 构建完整运行时缓存 */
    private buildRuntimeData() {
        /** 效果原始配置表 */
        const effectTable = this._dataConfig.getTable<Record<string, EffectRow>>('effectData');
        /** 效果池原始配置表 */
        const effectPoolTable = this._dataConfig.getTable<Record<string, EffectPoolRow>>('effectPoolData');

        this._effectRuntimeMap = this.buildEffectRuntimeMap(effectTable);
        this._effectPoolRuntimeMap = this.buildEffectPoolRuntimeMap(effectPoolTable, this._effectRuntimeMap);
    }

    /** 构建效果运行时索引 */
    private buildEffectRuntimeMap(effectTable: Record<string, EffectRow>) {
        /** 效果运行时索引 */
        const effectRuntimeMap: Map<number, EffectRuntime> = new Map();
        /** 效果配置键列表 */
        const effectKeyList = Object.keys(effectTable);
        for (let i = 0; i < effectKeyList.length; i++) {
            /** 效果配置键 */
            const effectRowKey = effectKeyList[i];
            /** 效果配置 */
            const effectRow = effectTable[effectRowKey];
            /** 效果编号 */
            const effectId = this.parseRequiredNumber(effectRowKey, 'effectData', effectRowKey, true);

            effectRuntimeMap.set(effectId, {
                effectId: effectId,
                name: String(effectRow.name),
                effectKey: String(effectRow.effectKey),
                value: Number(effectRow.value),
                duration: Number(effectRow.duration),
            });
        }
        return effectRuntimeMap;
    }

    /** 构建效果池运行时索引 */
    private buildEffectPoolRuntimeMap(
        effectPoolTable: Record<string, EffectPoolRow>,
        effectRuntimeMap: Map<number, EffectRuntime>,
    ) {
        /** 效果池运行时索引 */
        const effectPoolRuntimeMap: Map<number, EffectRuntime[]> = new Map();
        /** 效果池配置键列表 */
        const effectPoolRowKeyList = Object.keys(effectPoolTable);
        for (let i = 0; i < effectPoolRowKeyList.length; i++) {
            /** 效果池配置键 */
            const effectPoolRowKey = effectPoolRowKeyList[i];
            /** 效果池配置 */
            const effectPoolRow = effectPoolTable[effectPoolRowKey];
            /** 效果池编号 */
            const effectPoolId = this.readRequiredNumberField(effectPoolRow, 'effectPoolId', 'effectPoolData', effectPoolRowKey);
            /** 效果编号 */
            const effectId = this.parseRequiredNumber(effectPoolRow.effectId, 'effectPoolData', effectPoolRowKey, true);
            /** 目标效果运行时数据 */
            const effectRuntime = effectRuntimeMap.get(effectId);
            if (!effectRuntime) {
                throw new Error(`[EffectRuntimeData] 效果不存在: table=effectPoolData, row=${effectPoolRowKey}, effectId=${effectId}`);
            }

            let effectRuntimeList = effectPoolRuntimeMap.get(effectPoolId);
            if (!effectRuntimeList) {
                effectRuntimeList = [];
                effectPoolRuntimeMap.set(effectPoolId, effectRuntimeList);
            }

            effectRuntimeList.push(effectRuntime);
        }
        return effectPoolRuntimeMap;
    }

    /** 读取允许存在尾部空格的必填数字字段 */
    private readRequiredNumberField(
        row: object,
        fieldName: string,
        tableName: string,
        rowKey: string,
    ) {
        /** 行数据键值对象 */
        const rowRecord = row as { [key: string]: unknown };
        /** 字段键列表 */
        const fieldKeyList = Object.keys(rowRecord);
        for (let i = 0; i < fieldKeyList.length; i++) {
            /** 当前字段键 */
            const fieldKey = fieldKeyList[i];
            if (fieldKey.trim() !== fieldName) {
                continue;
            }
            return this.parseRequiredNumber(rowRecord[fieldKey], tableName, rowKey, false, fieldName);
        }
        throw new Error(`[EffectRuntimeData] 配置缺少字段: table=${tableName}, row=${rowKey}, field=${fieldName}`);
    }

    /** 解析必填数字字段 */
    private parseRequiredNumber(
        rawValue: unknown,
        tableName: string,
        rowKey: string,
        mustBePositive: boolean,
        fieldName: string = 'id',
    ) {
        /** 数值结果 */
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[EffectRuntimeData] 配置字段不是数字: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        if (mustBePositive) {
            if (numberValue <= 0) {
                throw new Error(`[EffectRuntimeData] 配置字段必须大于0: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${numberValue}`);
            }
        }
        return numberValue | 0;
    }

    /** 确保当前实例已完成整理 */
    private ensureReady() {
        if (!this._isReady) {
            throw new Error('[EffectRuntimeData] 运行时数据尚未初始化，请先调用 ensureInitialized()');
        }
    }
}
