import { DataConfig } from './dataConfig';
import { EffectRuntime, EffectRuntimeData } from './effectRuntimeData';

/** 技能主表原始配置 */
interface SkillRow {
    /** 技能名称 */
    name: string;
    /** 触发配置编号 */
    triggerId: number;
    /** 目标配置编号 */
    targetId: number;
    /** 命中配置编号 */
    hitId: number;
    /** 效果池编号 */
    effectPoolId: number;
    /** 施法模式 */
    castMode: string;
    /** 目标关系 */
    targetRelation: string;
}

/** 技能触发表原始配置 */
interface SkillTriggerRow {
    /** 触发配置编号 */
    triggerId: number;
    /** 触发键 */
    triggerKey: string;
    /** 触发参数 */
    value: number;
}

/** 技能目标表原始配置 */
interface SkillTargetRow {
    /** 目标配置编号 */
    targetId: number;
    /** 目标键 */
    targetKey: string;
}

/** 技能命中表原始配置 */
interface SkillHitRow {
    /** 命中配置编号 */
    hitId: number;
    /** 命中键 */
    hitKey: string;
    /** 半径 */
    radius: number;
    /** 长度 */
    length: number;
    /** 宽度 */
    width: number;
    /** 角度 */
    angle: number;
}

/** 技能触发运行时数据 */
export interface SkillTriggerRuntime {
    /** 触发配置编号 */
    triggerId: number;
    /** 触发键 */
    triggerKey: string;
    /** 触发参数 */
    value: number;
}

/** 技能目标运行时数据 */
export interface SkillTargetRuntime {
    /** 目标配置编号 */
    targetId: number;
    /** 目标键 */
    targetKey: string;
}

/** 技能命中运行时数据 */
export interface SkillHitRuntime {
    /** 命中配置编号 */
    hitId: number;
    /** 命中键 */
    hitKey: string;
    /** 半径 */
    radius: number;
    /** 长度 */
    length: number;
    /** 宽度 */
    width: number;
    /** 角度 */
    angle: number;
}

/** 技能完整运行时数据 */
export interface SkillRuntime {
    /** 技能编号 */
    skillId: number;
    /** 技能名称 */
    name: string;
    /** 触发配置编号 */
    triggerId: number;
    /** 目标配置编号 */
    targetId: number;
    /** 命中配置编号 */
    hitId: number;
    /** 效果池编号 */
    effectPoolId: number;
    /** 施法模式 */
    castMode: string;
    /** 目标关系 */
    targetRelation: string;
    /** 触发运行时数据 */
    triggerRuntime: SkillTriggerRuntime;
    /** 目标运行时数据 */
    targetRuntime: SkillTargetRuntime;
    /** 命中运行时数据 */
    hitRuntime: SkillHitRuntime;
    /** 技能效果列表 */
    effectList: EffectRuntime[];
}

export class SkillRuntimeData {
    /** 配置表缓存中心 */
    private _dataConfig: DataConfig;

    /** 通用效果运行时整理器 */
    private _effectRuntimeData: EffectRuntimeData;

    /** 是否已完成整理 */
    private _isReady = false;

    /** 技能运行时索引 */
    private _skillRuntimeMap: Map<number, SkillRuntime> = new Map();

    /** 触发运行时索引 */
    private _skillTriggerRuntimeMap: Map<number, SkillTriggerRuntime> = new Map();

    /** 目标运行时索引 */
    private _skillTargetRuntimeMap: Map<number, SkillTargetRuntime> = new Map();

    /** 命中运行时索引 */
    private _skillHitRuntimeMap: Map<number, SkillHitRuntime> = new Map();

    constructor(dataConfig: DataConfig, effectRuntimeData: EffectRuntimeData) {
        this._dataConfig = dataConfig;
        this._effectRuntimeData = effectRuntimeData;
    }

    /**
     * 确保技能运行时整理完成
     * @returns Promise<void>
     * - 首次调用时会读取 `skillData`、`skillTriggerData`、`skillTargetData`、`skillHitData`
     * - 同时会校验 `effectPoolId` 引用是否存在
     * - 重复调用会直接复用已整理结果
     */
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
     * 获取单个技能运行时数据
     * @param skillId 技能编号，对应 `skillData` 表主键
     * @returns SkillRuntime 技能完整运行时结构
     * - `skillId`：技能编号
     * - `name`：技能名称
     * - `triggerId`：触发配置编号
     * - `targetId`：目标配置编号
     * - `hitId`：命中配置编号
     * - `effectPoolId`：效果池编号
     * - `castMode`：施法模式
     * - `targetRelation`：目标关系
     * - `triggerRuntime`：触发运行时数据，包含 `triggerKey`、`value`
     * - `targetRuntime`：目标运行时数据，包含 `targetKey`
     * - `hitRuntime`：命中运行时数据，包含 `hitKey`、`radius`、`length`、`width`、`angle`
     * - `effectList`：技能效果列表，按效果池配置顺序展开
     */
    public getSkillRuntime(skillId: number) {
        this.ensureReady();

        /** 安全技能编号 */
        const safeSkillId = skillId | 0;
        /** 目标技能运行时数据 */
        const skillRuntime = this._skillRuntimeMap.get(safeSkillId);
        if (!skillRuntime) {
            throw new Error(`[SkillRuntimeData] 技能运行时数据不存在: skillId=${safeSkillId}`);
        }
        return skillRuntime;
    }

    /**
     * 获取全部技能运行时索引
     * @returns Map<number, SkillRuntime>
     * - key：技能编号 `skillId`
     * - value：`SkillRuntime` 技能完整运行时结构
     */
    public get skillRuntimeMap() {
        this.ensureReady();
        return this._skillRuntimeMap;
    }

    /** 构建完整运行时缓存 */
    private buildRuntimeData() {
        /** 技能主表 */
        const skillTable = this._dataConfig.getTable<Record<string, SkillRow>>('skillData');
        /** 技能触发表 */
        const triggerTable = this._dataConfig.getTable<Record<string, SkillTriggerRow>>('skillTriggerData');
        /** 技能目标表 */
        const targetTable = this._dataConfig.getTable<Record<string, SkillTargetRow>>('skillTargetData');
        /** 技能命中表 */
        const hitTable = this._dataConfig.getTable<Record<string, SkillHitRow>>('skillHitData');
        /** 效果池运行时索引 */
        const effectPoolRuntimeMap = this._effectRuntimeData.effectPoolRuntimeMap;

        this._skillTriggerRuntimeMap = this.buildSkillTriggerRuntimeMap(triggerTable);
        this._skillTargetRuntimeMap = this.buildSkillTargetRuntimeMap(targetTable);
        this._skillHitRuntimeMap = this.buildSkillHitRuntimeMap(hitTable);
        this._skillRuntimeMap = this.buildSkillRuntimeMap(
            skillTable,
            this._skillTriggerRuntimeMap,
            this._skillTargetRuntimeMap,
            this._skillHitRuntimeMap,
            effectPoolRuntimeMap,
        );
    }

    /** 构建技能触发运行时索引 */
    private buildSkillTriggerRuntimeMap(triggerTable: Record<string, SkillTriggerRow>) {
        /** 技能触发运行时索引 */
        const triggerRuntimeMap: Map<number, SkillTriggerRuntime> = new Map();
        /** 触发表键列表 */
        const triggerRowKeyList = Object.keys(triggerTable);
        for (let i = 0; i < triggerRowKeyList.length; i++) {
            /** 触发表键 */
            const triggerRowKey = triggerRowKeyList[i];
            /** 触发表配置 */
            const triggerRow = triggerTable[triggerRowKey];
            /** 触发配置编号 */
            const triggerId = this.readRequiredNumberField(triggerRow, 'triggerId', 'skillTriggerData', triggerRowKey);

            triggerRuntimeMap.set(triggerId, {
                triggerId: triggerId,
                triggerKey: String(triggerRow.triggerKey),
                value: this.parseRequiredNumber(triggerRow.value, 'skillTriggerData', triggerRowKey, false, 'value'),
            });
        }
        return triggerRuntimeMap;
    }

    /** 构建技能目标运行时索引 */
    private buildSkillTargetRuntimeMap(targetTable: Record<string, SkillTargetRow>) {
        /** 技能目标运行时索引 */
        const targetRuntimeMap: Map<number, SkillTargetRuntime> = new Map();
        /** 目标表键列表 */
        const targetRowKeyList = Object.keys(targetTable);
        for (let i = 0; i < targetRowKeyList.length; i++) {
            /** 目标表键 */
            const targetRowKey = targetRowKeyList[i];
            /** 目标表配置 */
            const targetRow = targetTable[targetRowKey];
            /** 目标配置编号 */
            const targetId = this.readRequiredNumberField(targetRow, 'targetId', 'skillTargetData', targetRowKey);

            targetRuntimeMap.set(targetId, {
                targetId: targetId,
                targetKey: String(targetRow.targetKey),
            });
        }
        return targetRuntimeMap;
    }

    /** 构建技能命中运行时索引 */
    private buildSkillHitRuntimeMap(hitTable: Record<string, SkillHitRow>) {
        /** 技能命中运行时索引 */
        const hitRuntimeMap: Map<number, SkillHitRuntime> = new Map();
        /** 命中表键列表 */
        const hitRowKeyList = Object.keys(hitTable);
        for (let i = 0; i < hitRowKeyList.length; i++) {
            /** 命中表键 */
            const hitRowKey = hitRowKeyList[i];
            /** 命中表配置 */
            const hitRow = hitTable[hitRowKey];
            /** 命中配置编号 */
            const hitId = this.readRequiredNumberField(hitRow, 'hitId', 'skillHitData', hitRowKey);

            hitRuntimeMap.set(hitId, {
                hitId: hitId,
                hitKey: String(hitRow.hitKey),
                radius: this.readOptionalNumberField(hitRow, 'radius'),
                length: this.readOptionalNumberField(hitRow, 'length'),
                width: this.readOptionalNumberField(hitRow, 'width'),
                angle: this.readOptionalNumberField(hitRow, 'angle'),
            });
        }
        return hitRuntimeMap;
    }

    /** 构建技能运行时索引 */
    private buildSkillRuntimeMap(
        skillTable: Record<string, SkillRow>,
        triggerRuntimeMap: Map<number, SkillTriggerRuntime>,
        targetRuntimeMap: Map<number, SkillTargetRuntime>,
        hitRuntimeMap: Map<number, SkillHitRuntime>,
        effectPoolRuntimeMap: Map<number, EffectRuntime[]>,
    ) {
        /** 技能运行时索引 */
        const skillRuntimeMap: Map<number, SkillRuntime> = new Map();
        /** 技能主表键列表 */
        const skillRowKeyList = Object.keys(skillTable);
        for (let i = 0; i < skillRowKeyList.length; i++) {
            /** 技能主表键 */
            const skillRowKey = skillRowKeyList[i];
            /** 技能主表配置 */
            const skillRow = skillTable[skillRowKey];
            /** 技能编号 */
            const skillId = this.parseRequiredNumber(skillRowKey, 'skillData', skillRowKey, true);
            /** 触发配置编号 */
            const triggerId = this.readRequiredNumberField(skillRow, 'triggerId', 'skillData', skillRowKey);
            /** 目标配置编号 */
            const targetId = this.readRequiredNumberField(skillRow, 'targetId', 'skillData', skillRowKey);
            /** 命中配置编号 */
            const hitId = this.readRequiredNumberField(skillRow, 'hitId', 'skillData', skillRowKey);
            /** 效果池编号 */
            const effectPoolId = this.readRequiredNumberField(skillRow, 'effectPoolId', 'skillData', skillRowKey);
            /** 施法模式 */
            const castMode = this.readRequiredStringField(skillRow, 'castMode', 'skillData', skillRowKey);
            /** 目标关系 */
            const targetRelation = this.readRequiredStringField(skillRow, 'targetRelation', 'skillData', skillRowKey);
            /** 目标触发运行时数据 */
            const triggerRuntime = triggerRuntimeMap.get(triggerId);
            if (!triggerRuntime) {
                throw new Error(`[SkillRuntimeData] 技能触发配置不存在: table=skillData, row=${skillRowKey}, triggerId=${triggerId}`);
            }
            /** 目标运行时数据 */
            const targetRuntime = targetRuntimeMap.get(targetId);
            if (!targetRuntime) {
                throw new Error(`[SkillRuntimeData] 技能目标配置不存在: table=skillData, row=${skillRowKey}, targetId=${targetId}`);
            }
            /** 目标命中运行时数据 */
            const hitRuntime = hitRuntimeMap.get(hitId);
            if (!hitRuntime) {
                throw new Error(`[SkillRuntimeData] 技能命中配置不存在: table=skillData, row=${skillRowKey}, hitId=${hitId}`);
            }
            /** 目标效果列表 */
            const effectRuntimeList = effectPoolRuntimeMap.get(effectPoolId);
            if (!effectRuntimeList) {
                throw new Error(`[SkillRuntimeData] 技能效果池不存在: table=skillData, row=${skillRowKey}, effectPoolId=${effectPoolId}`);
            }

            skillRuntimeMap.set(skillId, {
                skillId: skillId,
                name: String(skillRow.name),
                triggerId: triggerId,
                targetId: targetId,
                hitId: hitId,
                effectPoolId: effectPoolId,
                castMode: castMode,
                targetRelation: targetRelation,
                triggerRuntime: triggerRuntime,
                targetRuntime: targetRuntime,
                hitRuntime: hitRuntime,
                effectList: effectRuntimeList,
            });
        }
        return skillRuntimeMap;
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
        throw new Error(`[SkillRuntimeData] 配置缺少字段: table=${tableName}, row=${rowKey}, field=${fieldName}`);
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
        throw new Error(`[SkillRuntimeData] 配置缺少字段: table=${tableName}, row=${rowKey}, field=${fieldName}`);
    }

    /** 读取可选数字字段，不存在时返回 0 */
    private readOptionalNumberField(row: object, fieldName: string) {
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
            return this.parseRequiredNumber(rawValue, 'skillHitData', fieldName, false, fieldName);
        }
        return 0;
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
            throw new Error(`[SkillRuntimeData] 配置字段不是数字: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        if (mustBePositive) {
            if (numberValue <= 0) {
                throw new Error(`[SkillRuntimeData] 配置字段必须大于0: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${numberValue}`);
            }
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
        const stringValue = String(rawValue).trim();
        if (stringValue.length === 0) {
            throw new Error(`[SkillRuntimeData] 配置字段不能为空字符串: table=${tableName}, row=${rowKey}, field=${fieldName}`);
        }
        return stringValue;
    }

    /** 确保当前实例已完成整理 */
    private ensureReady() {
        if (!this._isReady) {
            throw new Error('[SkillRuntimeData] 运行时数据尚未初始化，请先调用 ensureInitialized()');
        }
    }
}
