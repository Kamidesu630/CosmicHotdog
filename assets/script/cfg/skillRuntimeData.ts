import { DataConfig } from './dataConfig';
import { EffectRuntime, EffectRuntimeData } from './effectRuntimeData';
import { SpecialSkillRuntimeData } from './specialSkillRuntimeData';

/** 技能主表原始配置 */
interface SkillRow {
    name: string;
    triggerId: number;
    targetId: number;
    castId: number;
    hitId: number;
    castModeId: number;
    bulletId?: number;
    effectPoolId: number;
    bundle?: string;
    icon?: string;
    targetRelation: string;
    specialSkillId?: number;
    effectBundle?: string;
    effectPrefab?: string;
}

/** 技能触发表原始配置 */
interface SkillTriggerRow {
    triggerId: number;
    triggerKey: string;
    value: number;
}

/** 技能目标表原始配置 */
interface SkillTargetRow {
    targetId: number;
    targetKey: string;
}

/** 技能执行表原始配置 */
interface SkillCastRow {
    castId: number;
    castTypeKey: string;
    projectileCount?: number;
    waveCount?: number;
    waveInterval?: number;
    duration?: number;
    spawnMode?: string;
    spawnRadius?: number;
    spawnCenterType?: string;
    fallbackCenterType?: string;
    noneSpawnPattern?: string;
    directionMode?: string;
    landingPointMode?: string;
}

/** 技能施法模式原始配置 */
interface SkillCastModeRow {
    castModeId: number;
    castMode: string;
    range?: number;
    manualShape?: string;
    length?: number;
    width?: number;
    radius?: number;
}

/** 技能命中表原始配置 */
interface SkillHitRow {
    hitId: number;
    hitKey: string;
    radius: number;
    length: number;
    width: number;
    angle: number;
}

export interface SkillTriggerRuntime {
    triggerId: number;
    triggerKey: string;
    value: number;
}

export interface SkillTargetRuntime {
    targetId: number;
    targetKey: string;
}

export interface SkillCastRuntime {
    castId: number;
    castTypeKey: string;
    projectileCount: number;
    waveCount: number;
    waveInterval: number;
    duration: number;
    spawnMode: string;
    spawnRadius: number;
    spawnCenterType: string;
    fallbackCenterType: string;
    noneSpawnPattern: string;
    directionMode: string;
    landingPointMode: string;
}

export interface SkillHitRuntime {
    hitId: number;
    hitKey: string;
    radius: number;
    length: number;
    width: number;
    angle: number;
}

export interface SkillCastModeRuntime {
    castModeId: number;
    castMode: string;
    range: number;
    manualShape: string;
    length: number;
    width: number;
    radius: number;
}

export interface SkillRuntime {
    skillId: number;
    name: string;
    triggerId: number;
    targetId: number;
    castId: number;
    hitId: number;
    castModeId: number;
    bulletId: number;
    effectPoolId: number;
    bundle: string;
    icon: string;
    castMode: string;
    searchRange: number;
    targetRelation: string;
    specialSkillId: number;
    effectBundle: string;
    effectPrefab: string;
    triggerRuntime: SkillTriggerRuntime;
    targetRuntime: SkillTargetRuntime;
    castRuntime: SkillCastRuntime;
    castModeRuntime: SkillCastModeRuntime;
    hitRuntime: SkillHitRuntime;
    effectList: EffectRuntime[];
}

export class SkillRuntimeData {
    /** 配置表缓存中心 */
    private _dataConfig: DataConfig;

    /** 通用效果运行时整理器 */
    private _effectRuntimeData: EffectRuntimeData;

    /** 特殊技能运行时整理器 */
    private _specialSkillRuntimeData: SpecialSkillRuntimeData;

    /** 是否已经初始化完成 */
    private _isReady = false;

    /** 技能运行时索引 */
    private _skillRuntimeMap: Map<number, SkillRuntime> = new Map();

    /** 技能触发运行时索引 */
    private _skillTriggerRuntimeMap: Map<number, SkillTriggerRuntime> = new Map();

    /** 技能目标运行时索引 */
    private _skillTargetRuntimeMap: Map<number, SkillTargetRuntime> = new Map();

    /** 技能执行运行时索引 */
    private _skillCastRuntimeMap: Map<number, SkillCastRuntime> = new Map();

    /** 技能施法模式运行时索引 */
    private _skillCastModeRuntimeMap: Map<number, SkillCastModeRuntime> = new Map();

    /** 技能命中运行时索引 */
    private _skillHitRuntimeMap: Map<number, SkillHitRuntime> = new Map();

    constructor(
        dataConfig: DataConfig,
        effectRuntimeData: EffectRuntimeData,
        specialSkillRuntimeData: SpecialSkillRuntimeData,
    ) {
        this._dataConfig = dataConfig;
        this._effectRuntimeData = effectRuntimeData;
        this._specialSkillRuntimeData = specialSkillRuntimeData;
    }

    /** 确保技能运行时整理完成 */
    public async ensureInitialized(): Promise<void> {
        if (this._isReady) {
            return;
        }

        await this._dataConfig.ensureLoaded();
        await this._effectRuntimeData.ensureInitialized();
        await this._specialSkillRuntimeData.ensureInitialized();
        this.buildRuntimeData();
        this._isReady = true;
    }

    /** 获取单个技能运行时数据 */
    public getSkillRuntime(skillId: number) {
        this.ensureReady();

        const safeSkillId = skillId | 0;
        const skillRuntime = this._skillRuntimeMap.get(safeSkillId);
        if (!skillRuntime) {
            throw new Error(`[SkillRuntimeData] 技能运行时数据不存在: skillId=${safeSkillId}`);
        }
        return skillRuntime;
    }

    /** 获取全部技能运行时索引 */
    public get skillRuntimeMap() {
        this.ensureReady();
        return this._skillRuntimeMap;
    }

    /** 获取单个命中运行时数据 */
    public getSkillHitRuntime(hitId: number) {
        this.ensureReady();

        const safeHitId = hitId | 0;
        const hitRuntime = this._skillHitRuntimeMap.get(safeHitId);
        if (!hitRuntime) {
            throw new Error(`[SkillRuntimeData] 技能命中运行时数据不存在: hitId=${safeHitId}`);
        }
        return hitRuntime;
    }

    /** 构建完整运行时缓存 */
    private buildRuntimeData() {
        const skillTable = this._dataConfig.getTable<Record<string, SkillRow>>('skillData');
        const triggerTable = this._dataConfig.getTable<Record<string, SkillTriggerRow>>('skillTriggerData');
        const targetTable = this._dataConfig.getTable<Record<string, SkillTargetRow>>('skillTargetData');
        const castTable = this._dataConfig.getTable<Record<string, SkillCastRow>>('skillCastData');
        const castModeTable = this._dataConfig.getTable<Record<string, SkillCastModeRow>>('castModeData');
        const hitTable = this._dataConfig.getTable<Record<string, SkillHitRow>>('skillHitData');
        const effectPoolRuntimeMap = this._effectRuntimeData.effectPoolRuntimeMap;
        const specialSkillRuntimeMap = this._specialSkillRuntimeData.specialSkillRuntimeMap;

        this._skillTriggerRuntimeMap = this.buildSkillTriggerRuntimeMap(triggerTable);
        this._skillTargetRuntimeMap = this.buildSkillTargetRuntimeMap(targetTable);
        this._skillCastRuntimeMap = this.buildSkillCastRuntimeMap(castTable);
        this._skillCastModeRuntimeMap = this.buildSkillCastModeRuntimeMap(castModeTable);
        this._skillHitRuntimeMap = this.buildSkillHitRuntimeMap(hitTable);
        this._skillRuntimeMap = this.buildSkillRuntimeMap(
            skillTable,
            this._skillTriggerRuntimeMap,
            this._skillTargetRuntimeMap,
            this._skillCastRuntimeMap,
            this._skillCastModeRuntimeMap,
            this._skillHitRuntimeMap,
            effectPoolRuntimeMap,
            specialSkillRuntimeMap,
        );
    }

    /** 构建技能触发运行时索引 */
    private buildSkillTriggerRuntimeMap(triggerTable: Record<string, SkillTriggerRow>) {
        const triggerRuntimeMap: Map<number, SkillTriggerRuntime> = new Map();
        const triggerRowKeyList = Object.keys(triggerTable);
        for (let i = 0; i < triggerRowKeyList.length; i++) {
            const triggerRowKey = triggerRowKeyList[i];
            const triggerRow = triggerTable[triggerRowKey];
            const triggerId = this.readRequiredNumberField(triggerRow, 'triggerId', 'skillTriggerData', triggerRowKey);

            triggerRuntimeMap.set(triggerId, {
                triggerId: triggerId,
                triggerKey: this.readRequiredStringField(triggerRow, 'triggerKey', 'skillTriggerData', triggerRowKey),
                value: this.parseRequiredNumber(triggerRow.value, 'skillTriggerData', triggerRowKey, false, 'value'),
            });
        }
        return triggerRuntimeMap;
    }

    /** 构建技能目标运行时索引 */
    private buildSkillTargetRuntimeMap(targetTable: Record<string, SkillTargetRow>) {
        const targetRuntimeMap: Map<number, SkillTargetRuntime> = new Map();
        const targetRowKeyList = Object.keys(targetTable);
        for (let i = 0; i < targetRowKeyList.length; i++) {
            const targetRowKey = targetRowKeyList[i];
            const targetRow = targetTable[targetRowKey];
            const targetId = this.readRequiredNumberField(targetRow, 'targetId', 'skillTargetData', targetRowKey);

            targetRuntimeMap.set(targetId, {
                targetId: targetId,
                targetKey: this.readRequiredStringField(targetRow, 'targetKey', 'skillTargetData', targetRowKey),
            });
        }
        return targetRuntimeMap;
    }

    /** 构建技能执行运行时索引 */
    private buildSkillCastRuntimeMap(castTable: Record<string, SkillCastRow>) {
        const castRuntimeMap: Map<number, SkillCastRuntime> = new Map();
        const castRowKeyList = Object.keys(castTable);
        for (let i = 0; i < castRowKeyList.length; i++) {
            const castRowKey = castRowKeyList[i];
            const castRow = castTable[castRowKey];
            const castId = this.readRequiredNumberField(castRow, 'castId', 'skillCastData', castRowKey);

            castRuntimeMap.set(castId, {
                castId: castId,
                castTypeKey: this.readRequiredStringField(castRow, 'castTypeKey', 'skillCastData', castRowKey),
                projectileCount: this.readOptionalNumberField(castRow, 'projectileCount', 'skillCastData', castRowKey),
                waveCount: this.readOptionalNumberField(castRow, 'waveCount', 'skillCastData', castRowKey),
                waveInterval: this.readOptionalNumberField(castRow, 'waveInterval', 'skillCastData', castRowKey),
                duration: this.readOptionalNumberField(castRow, 'duration', 'skillCastData', castRowKey),
                spawnMode: this.readOptionalStringField(castRow, 'spawnMode', 'skillCastData', castRowKey),
                spawnRadius: this.readOptionalNumberField(castRow, 'spawnRadius', 'skillCastData', castRowKey),
                spawnCenterType: this.readOptionalStringField(castRow, 'spawnCenterType', 'skillCastData', castRowKey),
                fallbackCenterType: this.readOptionalStringField(castRow, 'fallbackCenterType', 'skillCastData', castRowKey),
                noneSpawnPattern: this.readOptionalStringField(castRow, 'noneSpawnPattern', 'skillCastData', castRowKey),
                directionMode: this.readOptionalStringField(castRow, 'directionMode', 'skillCastData', castRowKey),
                landingPointMode: this.readOptionalStringField(castRow, 'landingPointMode', 'skillCastData', castRowKey),
            });
        }
        return castRuntimeMap;
    }

    /** 构建技能命中运行时索引 */
    private buildSkillHitRuntimeMap(hitTable: Record<string, SkillHitRow>) {
        const hitRuntimeMap: Map<number, SkillHitRuntime> = new Map();
        const hitRowKeyList = Object.keys(hitTable);
        for (let i = 0; i < hitRowKeyList.length; i++) {
            const hitRowKey = hitRowKeyList[i];
            const hitRow = hitTable[hitRowKey];
            const hitId = this.readRequiredNumberField(hitRow, 'hitId', 'skillHitData', hitRowKey);

            hitRuntimeMap.set(hitId, {
                hitId: hitId,
                hitKey: this.readRequiredStringField(hitRow, 'hitKey', 'skillHitData', hitRowKey),
                radius: this.readOptionalNumberField(hitRow, 'radius', 'skillHitData', hitRowKey),
                length: this.readOptionalNumberField(hitRow, 'length', 'skillHitData', hitRowKey),
                width: this.readOptionalNumberField(hitRow, 'width', 'skillHitData', hitRowKey),
                angle: this.readOptionalNumberField(hitRow, 'angle', 'skillHitData', hitRowKey),
            });
        }
        return hitRuntimeMap;
    }

    /** 构建技能施法模式运行时索引 */
    private buildSkillCastModeRuntimeMap(castModeTable: Record<string, SkillCastModeRow>) {
        const castModeRuntimeMap: Map<number, SkillCastModeRuntime> = new Map();
        const castModeRowKeyList = Object.keys(castModeTable);
        for (let i = 0; i < castModeRowKeyList.length; i++) {
            const castModeRowKey = castModeRowKeyList[i];
            const castModeRow = castModeTable[castModeRowKey];
            const castModeId = this.readRequiredNumberField(castModeRow, 'castModeId', 'castModeData', castModeRowKey);
            if (castModeRuntimeMap.has(castModeId)) {
                throw new Error(`[SkillRuntimeData] 技能施法模式编号重复: table=castModeData, row=${castModeRowKey}, castModeId=${castModeId}`);
            }

            castModeRuntimeMap.set(castModeId, {
                castModeId: castModeId,
                castMode: this.readRequiredStringField(castModeRow, 'castMode', 'castModeData', castModeRowKey),
                range: this.readOptionalNumberField(castModeRow, 'range', 'castModeData', castModeRowKey),
                manualShape: this.readOptionalStringField(castModeRow, 'manualShape', 'castModeData', castModeRowKey),
                length: this.readOptionalNumberField(castModeRow, 'length', 'castModeData', castModeRowKey),
                width: this.readOptionalNumberField(castModeRow, 'width', 'castModeData', castModeRowKey),
                radius: this.readOptionalNumberField(castModeRow, 'radius', 'castModeData', castModeRowKey),
            });
        }
        return castModeRuntimeMap;
    }

    /** 读取可选字符串字段，不存在时返回空字符串 */
    private readOptionalStringField(
        row: object,
        fieldName: string,
        tableName: string,
        rowKey: string,
    ) {
        const rowRecord = row as { [key: string]: unknown };
        const fieldKeyList = Object.keys(rowRecord);
        for (let i = 0; i < fieldKeyList.length; i++) {
            const fieldKey = fieldKeyList[i];
            if (fieldKey.trim() !== fieldName) {
                continue;
            }
            const rawValue = rowRecord[fieldKey];
            if (rawValue === '' || rawValue === null || rawValue === undefined) {
                return '';
            }
            return this.parseRequiredString(rawValue, tableName, rowKey, fieldName);
        }
        return '';
    }

    /** 构建技能运行时索引 */
    private buildSkillRuntimeMap(
        skillTable: Record<string, SkillRow>,
        triggerRuntimeMap: Map<number, SkillTriggerRuntime>,
        targetRuntimeMap: Map<number, SkillTargetRuntime>,
        castRuntimeMap: Map<number, SkillCastRuntime>,
        castModeRuntimeMap: Map<number, SkillCastModeRuntime>,
        hitRuntimeMap: Map<number, SkillHitRuntime>,
        effectPoolRuntimeMap: Map<number, EffectRuntime[]>,
        specialSkillRuntimeMap: Map<number, unknown>,
    ) {
        const skillRuntimeMap: Map<number, SkillRuntime> = new Map();
        const skillRowKeyList = Object.keys(skillTable);
        for (let i = 0; i < skillRowKeyList.length; i++) {
            const skillRowKey = skillRowKeyList[i];
            const skillRow = skillTable[skillRowKey];
            const skillId = this.parseRequiredNumber(skillRowKey, 'skillData', skillRowKey, true);
            const triggerId = this.readRequiredNumberField(skillRow, 'triggerId', 'skillData', skillRowKey);
            const targetId = this.readRequiredNumberField(skillRow, 'targetId', 'skillData', skillRowKey);
            const castId = this.readRequiredNumberField(skillRow, 'castId', 'skillData', skillRowKey);
            const hitId = this.readRequiredNumberField(skillRow, 'hitId', 'skillData', skillRowKey);
            const castModeId = this.readRequiredNumberField(skillRow, 'castModeId', 'skillData', skillRowKey);
            const bulletId = this.readOptionalNumberField(skillRow, 'bulletId', 'skillData', skillRowKey);
            const effectPoolId = this.readRequiredNumberField(skillRow, 'effectPoolId', 'skillData', skillRowKey);
            const bundle = this.readOptionalStringField(skillRow, 'bundle', 'skillData', skillRowKey);
            const icon = this.readOptionalStringField(skillRow, 'icon', 'skillData', skillRowKey);
            const targetRelation = this.readRequiredStringField(skillRow, 'targetRelation', 'skillData', skillRowKey);
            const specialSkillId = this.readOptionalNumberField(skillRow, 'specialSkillId', 'skillData', skillRowKey);
            const effectBundle = this.readOptionalStringField(skillRow, 'effectBundle', 'skillData', skillRowKey);
            const effectPrefab = this.readOptionalStringField(skillRow, 'effectPrefab', 'skillData', skillRowKey);

            const triggerRuntime = triggerRuntimeMap.get(triggerId);
            if (!triggerRuntime) {
                throw new Error(`[SkillRuntimeData] 技能触发配置不存在: table=skillData, row=${skillRowKey}, triggerId=${triggerId}`);
            }

            const targetRuntime = targetRuntimeMap.get(targetId);
            if (!targetRuntime) {
                throw new Error(`[SkillRuntimeData] 技能目标配置不存在: table=skillData, row=${skillRowKey}, targetId=${targetId}`);
            }

            const castRuntime = castRuntimeMap.get(castId);
            if (!castRuntime) {
                throw new Error(`[SkillRuntimeData] 技能执行配置不存在: table=skillData, row=${skillRowKey}, castId=${castId}`);
            }

            const castModeRuntime = castModeRuntimeMap.get(castModeId);
            if (!castModeRuntime) {
                throw new Error(`[SkillRuntimeData] 技能施法模式配置不存在: table=skillData, row=${skillRowKey}, castModeId=${castModeId}`);
            }

            const hitRuntime = hitRuntimeMap.get(hitId);
            if (!hitRuntime) {
                throw new Error(`[SkillRuntimeData] 技能命中配置不存在: table=skillData, row=${skillRowKey}, hitId=${hitId}`);
            }

            const effectRuntimeList = effectPoolRuntimeMap.get(effectPoolId);
            if (!effectRuntimeList) {
                throw new Error(`[SkillRuntimeData] 技能效果池不存在: table=skillData, row=${skillRowKey}, effectPoolId=${effectPoolId}`);
            }
            if (specialSkillId > 0 && !specialSkillRuntimeMap.has(specialSkillId)) {
                throw new Error(`[SkillRuntimeData] 特殊技能配置不存在: table=skillData, row=${skillRowKey}, specialSkillId=${specialSkillId}`);
            }

            skillRuntimeMap.set(skillId, {
                skillId: skillId,
                name: this.readRequiredStringField(skillRow, 'name', 'skillData', skillRowKey),
                triggerId: triggerId,
                targetId: targetId,
                castId: castId,
                hitId: hitId,
                castModeId: castModeId,
                bulletId: bulletId,
                effectPoolId: effectPoolId,
                bundle: bundle,
                icon: icon,
                castMode: castModeRuntime.castMode,
                searchRange: castModeRuntime.range,
                targetRelation: targetRelation,
                specialSkillId: specialSkillId,
                effectBundle: effectBundle,
                effectPrefab: effectPrefab,
                triggerRuntime: triggerRuntime,
                targetRuntime: targetRuntime,
                castRuntime: castRuntime,
                castModeRuntime: castModeRuntime,
                hitRuntime: hitRuntime,
                effectList: effectRuntimeList,
            });
        }
        return skillRuntimeMap;
    }

    /** 读取允许尾部空格的必填数字字段 */
    private readRequiredNumberField(
        row: object,
        fieldName: string,
        tableName: string,
        rowKey: string,
    ) {
        const rowRecord = row as { [key: string]: unknown };
        const fieldKeyList = Object.keys(rowRecord);
        for (let i = 0; i < fieldKeyList.length; i++) {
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
        const rowRecord = row as { [key: string]: unknown };
        const fieldKeyList = Object.keys(rowRecord);
        for (let i = 0; i < fieldKeyList.length; i++) {
            const fieldKey = fieldKeyList[i];
            if (fieldKey.trim() !== fieldName) {
                continue;
            }
            return this.parseRequiredString(rowRecord[fieldKey], tableName, rowKey, fieldName);
        }
        throw new Error(`[SkillRuntimeData] 配置缺少字段: table=${tableName}, row=${rowKey}, field=${fieldName}`);
    }

    /** 读取可选数字字段，不存在时返回 0 */
    private readOptionalNumberField(
        row: object,
        fieldName: string,
        tableName: string,
        rowKey: string,
    ) {
        const rowRecord = row as { [key: string]: unknown };
        const fieldKeyList = Object.keys(rowRecord);
        for (let i = 0; i < fieldKeyList.length; i++) {
            const fieldKey = fieldKeyList[i];
            if (fieldKey.trim() !== fieldName) {
                continue;
            }
            const rawValue = rowRecord[fieldKey];
            if (rawValue === '' || rawValue === null || rawValue === undefined) {
                return 0;
            }
            return this.parseRequiredNumber(rawValue, tableName, rowKey, false, fieldName);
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
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[SkillRuntimeData] 配置字段不是数字: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        if (mustBePositive && numberValue <= 0) {
            throw new Error(`[SkillRuntimeData] 配置字段必须大于0: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${numberValue}`);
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

    /** 确保当前实例已经完成初始化 */
    private ensureReady() {
        if (!this._isReady) {
            throw new Error('[SkillRuntimeData] 运行时数据尚未初始化，请先调用 ensureInitialized()');
        }
    }
}
