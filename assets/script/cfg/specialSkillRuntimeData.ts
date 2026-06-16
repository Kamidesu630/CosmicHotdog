import { DataConfig } from './dataConfig';
import { LevelNumberValue, parseLevelNumberValue, resolveLevelNumberValue } from './levelValueResolver';

/** 特殊技能原始配置 */
interface SpecialSkillRow {
    /** 特殊技能编号 */
    specialSkillId: number;
    /** 特殊技能名称 */
    name: string;
    /** 特殊技能脚本名 */
    scriptName: string;
    /** 最大跳跃次数 */
    jumpCount?: LevelNumberValue;
    /** 单次跳跃半径 */
    jumpRadius?: LevelNumberValue;
    /** 每跳伤害衰减比例 */
    damageDecay?: LevelNumberValue;
    /** 相邻两跳的时间间隔 */
    jumpInterval?: LevelNumberValue;
    /** 扇形最小半径 */
    minRadius?: LevelNumberValue;
    /** 投射物随机半径 */
    spawnRadius?: LevelNumberValue;
}

/** 特殊技能运行时数据 */
export interface SpecialSkillRuntime {
    /** 特殊技能编号 */
    specialSkillId: number;
    /** 特殊技能名称 */
    name: string;
    /** 特殊技能脚本名 */
    scriptName: string;
    /** 最大跳跃次数 */
    jumpCount: LevelNumberValue;
    /** 单次跳跃半径 */
    jumpRadius: LevelNumberValue;
    /** 每跳伤害衰减比例 */
    damageDecay: LevelNumberValue;
    /** 相邻两跳的时间间隔 */
    jumpInterval: LevelNumberValue;
    /** 扇形最小半径 */
    minRadius: LevelNumberValue;
    /** 投射物随机半径 */
    spawnRadius: LevelNumberValue;
}

/** 特殊技能运行时整理器 */
export class SpecialSkillRuntimeData {
    /** 配置表缓存中心 */
    private _dataConfig: DataConfig;

    /** 是否已经初始化完成 */
    private _isReady = false;

    /** 特殊技能运行时索引 */
    private _specialSkillRuntimeMap: Map<number, SpecialSkillRuntime> = new Map();

    constructor(dataConfig: DataConfig) {
        this._dataConfig = dataConfig;
    }

    /** 确保特殊技能运行时整理完成 */
    public async ensureInitialized(): Promise<void> {
        if (this._isReady) {
            return;
        }

        await this._dataConfig.ensureLoaded();
        this.buildRuntimeData();
        this._isReady = true;
    }

    /** 获取特殊技能运行时数据 */
    public getSpecialSkillRuntime(specialSkillId: number) {
        this.ensureReady();

        /** 安全特殊技能编号 */
        const safeSpecialSkillId = specialSkillId | 0;
        /** 目标特殊技能运行时 */
        const specialSkillRuntime = this._specialSkillRuntimeMap.get(safeSpecialSkillId);
        if (!specialSkillRuntime) {
            throw new Error(`[SpecialSkillRuntimeData] 特殊技能运行时数据不存在: specialSkillId=${safeSpecialSkillId}`);
        }
        return specialSkillRuntime;
    }

    /** 获取全部特殊技能运行时索引 */
    public get specialSkillRuntimeMap() {
        this.ensureReady();
        return this._specialSkillRuntimeMap;
    }

    /** 按技能等级读取特殊技能数值字段 */
    public resolveSpecialSkillLevelNumberValue(levelValue: LevelNumberValue, skillLevel: number, fieldName: string) {
        return resolveLevelNumberValue(levelValue, skillLevel, 'specialSkillData', fieldName);
    }

    /** 构建完整运行时缓存 */
    private buildRuntimeData() {
        /** 特殊技能原始配置表 */
        const specialSkillTable = this._dataConfig.getTable<Record<string, SpecialSkillRow>>('specialSkillData');
        this._specialSkillRuntimeMap = this.buildSpecialSkillRuntimeMap(specialSkillTable);
    }

    /** 构建特殊技能运行时索引 */
    private buildSpecialSkillRuntimeMap(specialSkillTable: Record<string, SpecialSkillRow>) {
        /** 特殊技能运行时索引 */
        const specialSkillRuntimeMap: Map<number, SpecialSkillRuntime> = new Map();
        /** 配置键列表 */
        const specialSkillRowKeyList = Object.keys(specialSkillTable);
        for (let i = 0; i < specialSkillRowKeyList.length; i++) {
            /** 当前配置键 */
            const specialSkillRowKey = specialSkillRowKeyList[i];
            /** 当前配置行 */
            const specialSkillRow = specialSkillTable[specialSkillRowKey];
            /** 特殊技能编号 */
            const specialSkillId = this.readRequiredNumberField(specialSkillRow, 'specialSkillId', 'specialSkillData', specialSkillRowKey);
            /** 特殊技能脚本名 */
            const scriptName = this.readRequiredStringField(specialSkillRow, 'scriptName', 'specialSkillData', specialSkillRowKey);
            /** 特殊技能名称 */
            const name = this.readRequiredStringField(specialSkillRow, 'name', 'specialSkillData', specialSkillRowKey);
            /** 最大跳跃次数 */
            const jumpCount = this.readOptionalLevelNumberField(specialSkillRow, 'jumpCount', 'specialSkillData', specialSkillRowKey);
            /** 单次跳跃半径 */
            const jumpRadius = this.readOptionalLevelNumberField(specialSkillRow, 'jumpRadius', 'specialSkillData', specialSkillRowKey);
            /** 每跳伤害衰减比例 */
            const damageDecay = this.readOptionalLevelNumberField(specialSkillRow, 'damageDecay', 'specialSkillData', specialSkillRowKey);
            /** 相邻两跳的时间间隔 */
            const jumpInterval = this.readOptionalLevelNumberField(specialSkillRow, 'jumpInterval', 'specialSkillData', specialSkillRowKey);
            /** 扇形最小半径 */
            const minRadius = this.readOptionalLevelNumberField(specialSkillRow, 'minRadius', 'specialSkillData', specialSkillRowKey);
            /** 投射物随机半径 */
            const spawnRadius = this.readOptionalLevelNumberField(specialSkillRow, 'spawnRadius', 'specialSkillData', specialSkillRowKey);
            if (specialSkillRuntimeMap.has(specialSkillId)) {
                throw new Error(`[SpecialSkillRuntimeData] 特殊技能编号重复: table=specialSkillData, row=${specialSkillRowKey}, specialSkillId=${specialSkillId}`);
            }

            specialSkillRuntimeMap.set(specialSkillId, {
                specialSkillId: specialSkillId,
                name: name,
                scriptName: scriptName,
                jumpCount: jumpCount,
                jumpRadius: jumpRadius,
                damageDecay: damageDecay,
                jumpInterval: jumpInterval,
                minRadius: minRadius,
                spawnRadius: spawnRadius,
            });
        }
        return specialSkillRuntimeMap;
    }

    /** 读取允许尾部空格的必填数字字段 */
    private readRequiredNumberField(
        row: object,
        fieldName: string,
        tableName: string,
        rowKey: string,
        mustBePositive: boolean = true,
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
            return this.parseRequiredNumber(rowRecord[fieldKey], tableName, rowKey, fieldName, mustBePositive);
        }
        throw new Error(`[SpecialSkillRuntimeData] 配置缺少字段: table=${tableName}, row=${rowKey}, field=${fieldName}`);
    }

    /** 读取必填字符串字段 */
    private readRequiredStringField(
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
            return this.parseRequiredString(rowRecord[fieldKey], tableName, rowKey, fieldName);
        }
        throw new Error(`[SpecialSkillRuntimeData] 配置缺少字段: table=${tableName}, row=${rowKey}, field=${fieldName}`);
    }

    /** 读取可选数字字段，不存在时返回 0 */
    private readOptionalNumberField(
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
            const rawValue = rowRecord[fieldKey];
            if (rawValue === '' || rawValue === null || rawValue === undefined) {
                return 0;
            }
            return this.parseRequiredNumber(rawValue, tableName, rowKey, fieldName, false);
        }
        return 0;
    }

    /** 读取可选等级数字字段，不存在时返回 0 */
    private readOptionalLevelNumberField(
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
            const rawValue = rowRecord[fieldKey];
            if (rawValue === '' || rawValue === null || rawValue === undefined) {
                return 0;
            }
            return parseLevelNumberValue(rawValue, tableName, rowKey, fieldName);
        }
        return 0;
    }

    /** 解析必填数字字段 */
    private parseRequiredNumber(
        rawValue: unknown,
        tableName: string,
        rowKey: string,
        fieldName: string,
        mustBePositive: boolean,
    ) {
        /** 数值结果 */
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[SpecialSkillRuntimeData] 配置字段不是数字: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        if (mustBePositive && numberValue <= 0) {
            throw new Error(`[SpecialSkillRuntimeData] 配置字段必须大于0: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${numberValue}`);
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
        /** 字符串结果 */
        const stringValue = String(rawValue).trim();
        if (stringValue.length <= 0) {
            throw new Error(`[SpecialSkillRuntimeData] 配置字段不能为空字符串: table=${tableName}, row=${rowKey}, field=${fieldName}`);
        }
        return stringValue;
    }

    /** 确保当前实例已经初始化 */
    private ensureReady() {
        if (!this._isReady) {
            throw new Error('[SpecialSkillRuntimeData] 运行时数据尚未初始化，请先调用 ensureInitialized()');
        }
    }
}
