import { DataConfig } from './dataConfig';
import { EffectRuntime, EffectRuntimeData } from './effectRuntimeData';
import { LevelNumberValue, parseLevelNumberValue, resolveLevelNumberValue } from './levelValueResolver';
import { SpecialSkillRuntimeData } from './specialSkillRuntimeData';

/** 技能可受影响属性位标记 */
export const enum SkillAffectAttribute {
    /** 不受任何属性影响 */
    NONE = 0,
    /** 技能范围类属性 */
    RANGE = 1 << 0,
    /** 技能冷却类属性 */
    COOLDOWN = 1 << 1,
    /** 技能暴击类属性 */
    CRIT = 1 << 2,
}

/** 技能主表原始配置 */
interface SkillRow {
    name: string;
    desc?: string;
    isUpgrade?: boolean;
    triggerKey: string;
    triggerValue: LevelNumberValue;
    skillEffectId: number;
    targetKey: string;
    castId: number;
    hitId: number;
    castModeId: number;
    bulletId?: number;
    bundle?: string;
    icon?: string;
    targetRelation: string;
    specialSkillId?: number;
    effectBundle?: string;
    effectPrefab?: string;
    /** 技能受影响属性列表，使用 | 分隔 */
    affectedAttr?: string;
    /** 技能受影响词条编号列表 */
    affectedEntryIdList?: number[];
}

/** 技能效果实例原始配置 */
interface SkillEffectRow {
    skillEffectId: number;
    effectId: number;
    value: LevelNumberValue;
    duration: LevelNumberValue;
}

/** 技能执行表原始配置 */
interface SkillCastRow {
    castId: number;
    castTypeKey: string;
    projectileCount?: LevelNumberValue;
    waveCount?: LevelNumberValue;
    waveInterval?: LevelNumberValue;
    duration?: LevelNumberValue;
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
    range?: LevelNumberValue;
    manualShape?: string;
    length?: LevelNumberValue;
    width?: LevelNumberValue;
    radius?: LevelNumberValue;
}

/** 技能命中表原始配置 */
interface SkillHitRow {
    hitId: number;
    hitKey: string;
    radius: LevelNumberValue;
    length: LevelNumberValue;
    width: LevelNumberValue;
    angle: LevelNumberValue;
}

export interface SkillTriggerRuntime {
    triggerKey: string;
    value: LevelNumberValue;
}

export interface SkillTargetRuntime {
    targetKey: string;
}

export interface SkillCastRuntime {
    castId: number;
    castTypeKey: string;
    projectileCount: LevelNumberValue;
    waveCount: LevelNumberValue;
    waveInterval: LevelNumberValue;
    duration: LevelNumberValue;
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
    radius: LevelNumberValue;
    length: LevelNumberValue;
    width: LevelNumberValue;
    angle: LevelNumberValue;
}

export interface SkillCastModeRuntime {
    castModeId: number;
    castMode: string;
    range: LevelNumberValue;
    manualShape: string;
    length: LevelNumberValue;
    width: LevelNumberValue;
    radius: LevelNumberValue;
}

export interface SkillRuntime {
    skillId: number;
    name: string;
    desc: string;
    isUpgrade: boolean;
    skillEffectId: number;
    castId: number;
    hitId: number;
    castModeId: number;
    bulletId: number;
    effectIdList: number[];
    bundle: string;
    icon: string;
    castMode: string;
    searchRange: LevelNumberValue;
    targetRelation: string;
    specialSkillId: number;
    effectBundle: string;
    effectPrefab: string;
    /** 技能受影响属性位标记 */
    affectedAttrMask: SkillAffectAttribute;
    /** 技能受影响词条编号列表 */
    affectedEntryIdList: number[];
    triggerRuntime: SkillTriggerRuntime;
    targetRuntime: SkillTargetRuntime;
    castRuntime: SkillCastRuntime;
    castModeRuntime: SkillCastModeRuntime;
    hitRuntime: SkillHitRuntime;
    skillEffectList: SkillEffectLevelRuntime[];
}

/** 判断技能是否受指定属性影响 */
export function hasSkillAffectAttribute(skillRuntime: SkillRuntime, attribute: SkillAffectAttribute) {
    return (skillRuntime.affectedAttrMask & attribute) !== 0;
}

/** 判断技能是否受指定词条影响 */
export function hasSkillAffectedEntryId(skillRuntime: SkillRuntime, entryId: number) {
    const safeEntryId = entryId | 0;
    for (let i = 0; i < skillRuntime.affectedEntryIdList.length; i++) {
        if ((skillRuntime.affectedEntryIdList[i] | 0) === safeEntryId) {
            return true;
        }
    }
    return false;
}

/** 技能效果等级运行时数据 */
export interface SkillEffectLevelRuntime {
    effectId: number;
    name: string;
    effectKey: string;
    value: LevelNumberValue;
    duration: LevelNumberValue;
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

    /** 按技能等级读取数值字段 */
    public resolveSkillLevelNumberValue(levelValue: LevelNumberValue, skillLevel: number, fieldName: string) {
        return resolveLevelNumberValue(levelValue, skillLevel, 'skillData', fieldName);
    }

    /** 获取全部技能运行时索引 */
    public get skillRuntimeMap() {
        this.ensureReady();
        return this._skillRuntimeMap;
    }

    /** 按技能等级构建最终效果列表 */
    public buildSkillEffectList(skillRuntime: SkillRuntime, skillLevel: number) {
        this.ensureReady();

        /** 当前技能效果列表 */
        const effectList: EffectRuntime[] = [];
        for (let i = 0; i < skillRuntime.skillEffectList.length; i++) {
            /** 当前技能效果 */
            const skillEffectRuntime = skillRuntime.skillEffectList[i];
            effectList.push({
                effectId: skillEffectRuntime.effectId,
                name: skillEffectRuntime.name,
                effectKey: skillEffectRuntime.effectKey,
                value: this.resolveSkillLevelNumberValue(skillEffectRuntime.value, skillLevel, `skillEffect.value.${skillEffectRuntime.effectId}`),
                duration: this.resolveSkillLevelNumberValue(skillEffectRuntime.duration, skillLevel, `skillEffect.duration.${skillEffectRuntime.effectId}`),
            });
        }
        return effectList;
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
        const skillEffectTable = this._dataConfig.getTable<Record<string, SkillEffectRow>>('skillEffectData');
        const castTable = this._dataConfig.getTable<Record<string, SkillCastRow>>('skillCastData');
        const castModeTable = this._dataConfig.getTable<Record<string, SkillCastModeRow>>('castModeData');
        const hitTable = this._dataConfig.getTable<Record<string, SkillHitRow>>('skillHitData');
        const effectRuntimeMap = this._effectRuntimeData.effectRuntimeMap;
        const specialSkillRuntimeMap = this._specialSkillRuntimeData.specialSkillRuntimeMap;
        const skillEffectMapByGroupId = this.buildSkillEffectMapByGroupId(skillEffectTable, effectRuntimeMap);

        this._skillCastRuntimeMap = this.buildSkillCastRuntimeMap(castTable);
        this._skillCastModeRuntimeMap = this.buildSkillCastModeRuntimeMap(castModeTable);
        this._skillHitRuntimeMap = this.buildSkillHitRuntimeMap(hitTable);
        this._skillRuntimeMap = this.buildSkillRuntimeMap(
            skillTable,
            this._skillCastRuntimeMap,
            this._skillCastModeRuntimeMap,
            this._skillHitRuntimeMap,
            skillEffectMapByGroupId,
            specialSkillRuntimeMap,
        );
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
                projectileCount: this.readOptionalLevelNumberField(castRow, 'projectileCount', 'skillCastData', castRowKey),
                waveCount: this.readOptionalLevelNumberField(castRow, 'waveCount', 'skillCastData', castRowKey),
                waveInterval: this.readOptionalLevelNumberField(castRow, 'waveInterval', 'skillCastData', castRowKey),
                duration: this.readOptionalLevelNumberField(castRow, 'duration', 'skillCastData', castRowKey),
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
                radius: this.readOptionalLevelNumberField(hitRow, 'radius', 'skillHitData', hitRowKey),
                length: this.readOptionalLevelNumberField(hitRow, 'length', 'skillHitData', hitRowKey),
                width: this.readOptionalLevelNumberField(hitRow, 'width', 'skillHitData', hitRowKey),
                angle: this.readOptionalLevelNumberField(hitRow, 'angle', 'skillHitData', hitRowKey),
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
                range: this.readOptionalLevelNumberField(castModeRow, 'range', 'castModeData', castModeRowKey),
                manualShape: this.readOptionalStringField(castModeRow, 'manualShape', 'castModeData', castModeRowKey),
                length: this.readOptionalLevelNumberField(castModeRow, 'length', 'castModeData', castModeRowKey),
                width: this.readOptionalLevelNumberField(castModeRow, 'width', 'castModeData', castModeRowKey),
                radius: this.readOptionalLevelNumberField(castModeRow, 'radius', 'castModeData', castModeRowKey),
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
        castRuntimeMap: Map<number, SkillCastRuntime>,
        castModeRuntimeMap: Map<number, SkillCastModeRuntime>,
        hitRuntimeMap: Map<number, SkillHitRuntime>,
        skillEffectMapByGroupId: Map<number, SkillEffectLevelRuntime[]>,
        specialSkillRuntimeMap: Map<number, unknown>,
    ) {
        const skillRuntimeMap: Map<number, SkillRuntime> = new Map();
        const skillRowKeyList = Object.keys(skillTable);
        for (let i = 0; i < skillRowKeyList.length; i++) {
            const skillRowKey = skillRowKeyList[i];
            const skillRow = skillTable[skillRowKey];
            const skillId = this.parseRequiredNumber(skillRowKey, 'skillData', skillRowKey, true);
            const isUpgrade = this.readOptionalBooleanField(skillRow, 'isUpgrade', 'skillData', skillRowKey);
            const desc = this.readOptionalStringField(skillRow, 'desc', 'skillData', skillRowKey);
            const triggerKey = this.readRequiredStringField(skillRow, 'triggerKey', 'skillData', skillRowKey);
            const triggerValue = this.readRequiredLevelNumberField(skillRow, 'triggerValue', 'skillData', skillRowKey);
            const skillEffectId = this.readRequiredNumberField(skillRow, 'skillEffectId', 'skillData', skillRowKey);
            const targetKey = this.readRequiredStringField(skillRow, 'targetKey', 'skillData', skillRowKey);
            const castId = this.readRequiredNumberField(skillRow, 'castId', 'skillData', skillRowKey);
            const hitId = this.readRequiredNumberField(skillRow, 'hitId', 'skillData', skillRowKey);
            const castModeId = this.readRequiredNumberField(skillRow, 'castModeId', 'skillData', skillRowKey);
            const bulletId = this.readOptionalNumberField(skillRow, 'bulletId', 'skillData', skillRowKey);
            const bundle = this.readOptionalStringField(skillRow, 'bundle', 'skillData', skillRowKey);
            const icon = this.readOptionalStringField(skillRow, 'icon', 'skillData', skillRowKey);
            const targetRelation = this.readRequiredStringField(skillRow, 'targetRelation', 'skillData', skillRowKey);
            const specialSkillId = this.readOptionalNumberField(skillRow, 'specialSkillId', 'skillData', skillRowKey);
            const effectBundle = this.readOptionalStringField(skillRow, 'effectBundle', 'skillData', skillRowKey);
            const effectPrefab = this.readOptionalStringField(skillRow, 'effectPrefab', 'skillData', skillRowKey);
            /** 技能受影响属性位标记 */
            const affectedAttrMask = this.readOptionalSkillAffectAttributeField(skillRow, 'affectedAttr', 'skillData', skillRowKey);
            /** 技能受影响词条编号列表 */
            const affectedEntryIdList = this.readOptionalNumberArrayField(skillRow, 'affectedEntryIdList', 'skillData', skillRowKey);

            const triggerRuntime: SkillTriggerRuntime = {
                triggerKey: triggerKey,
                value: triggerValue,
            };
            const targetRuntime: SkillTargetRuntime = {
                targetKey: targetKey,
            };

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

            const skillEffectList = skillEffectMapByGroupId.get(skillEffectId);
            if (!skillEffectList) {
                throw new Error(`[SkillRuntimeData] 技能效果实例组不存在: table=skillData, row=${skillRowKey}, skillEffectId=${skillEffectId}`);
            }
            if (specialSkillId > 0 && !specialSkillRuntimeMap.has(specialSkillId)) {
                throw new Error(`[SkillRuntimeData] 特殊技能配置不存在: table=skillData, row=${skillRowKey}, specialSkillId=${specialSkillId}`);
            }

            const effectIdList: number[] = [];
            for (let j = 0; j < skillEffectList.length; j++) {
                effectIdList.push(skillEffectList[j].effectId);
            }

            skillRuntimeMap.set(skillId, {
                skillId: skillId,
                name: this.readRequiredStringField(skillRow, 'name', 'skillData', skillRowKey),
                desc: desc,
                isUpgrade: isUpgrade,
                skillEffectId: skillEffectId,
                castId: castId,
                hitId: hitId,
                castModeId: castModeId,
                bulletId: bulletId,
                effectIdList: effectIdList,
                bundle: bundle,
                icon: icon,
                castMode: castModeRuntime.castMode,
                searchRange: castModeRuntime.range,
                targetRelation: targetRelation,
                specialSkillId: specialSkillId,
                effectBundle: effectBundle,
                effectPrefab: effectPrefab,
                affectedAttrMask: affectedAttrMask,
                affectedEntryIdList: affectedEntryIdList,
                triggerRuntime: triggerRuntime,
                targetRuntime: targetRuntime,
                castRuntime: castRuntime,
                castModeRuntime: castModeRuntime,
                hitRuntime: hitRuntime,
                skillEffectList: skillEffectList,
            });
        }
        return skillRuntimeMap;
    }

    /** 构建按效果实例组分组的技能效果索引 */
    private buildSkillEffectMapByGroupId(
        skillEffectTable: Record<string, SkillEffectRow>,
        effectRuntimeMap: Map<number, EffectRuntime>,
    ) {
        const skillEffectMapByGroupId: Map<number, SkillEffectLevelRuntime[]> = new Map();
        const skillEffectRowKeyList = Object.keys(skillEffectTable);
        skillEffectRowKeyList.sort((left, right) => Number(left) - Number(right));
        for (let i = 0; i < skillEffectRowKeyList.length; i++) {
            const skillEffectRowKey = skillEffectRowKeyList[i];
            const skillEffectRow = skillEffectTable[skillEffectRowKey];
            const skillEffectId = this.readRequiredNumberField(skillEffectRow, 'skillEffectId', 'skillEffectData', skillEffectRowKey);
            const effectId = this.readRequiredNumberField(skillEffectRow, 'effectId', 'skillEffectData', skillEffectRowKey);
            const effectTemplate = effectRuntimeMap.get(effectId);
            if (!effectTemplate) {
                throw new Error(`[SkillRuntimeData] 技能效果模板不存在: table=skillEffectData, row=${skillEffectRowKey}, effectId=${effectId}`);
            }

            let skillEffectList = skillEffectMapByGroupId.get(skillEffectId);
            if (!skillEffectList) {
                skillEffectList = [];
                skillEffectMapByGroupId.set(skillEffectId, skillEffectList);
            }

            skillEffectList.push({
                effectId: effectId,
                name: effectTemplate.name,
                effectKey: effectTemplate.effectKey,
                value: parseLevelNumberValue(skillEffectRow.value, 'skillEffectData', skillEffectRowKey, 'value'),
                duration: parseLevelNumberValue(skillEffectRow.duration, 'skillEffectData', skillEffectRowKey, 'duration'),
            });
        }
        return skillEffectMapByGroupId;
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

    /** 读取必填等级数值字段 */
    private readRequiredLevelNumberField(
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
            return parseLevelNumberValue(rowRecord[fieldKey], tableName, rowKey, fieldName);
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

    /** 读取可选布尔字段，不存在时返回 false */
    private readOptionalBooleanField(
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
            if (typeof rawValue === 'boolean') {
                return rawValue;
            }
            if (rawValue === '' || rawValue === null || rawValue === undefined) {
                return false;
            }

            const lowerValue = String(rawValue).trim().toLowerCase();
            if (lowerValue === 'true' || lowerValue === '1') {
                return true;
            }
            if (lowerValue === 'false' || lowerValue === '0') {
                return false;
            }
            throw new Error(`[SkillRuntimeData] 配置字段不是布尔值: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        return false;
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

    /** 读取可选技能受影响属性字段，不存在时返回 NONE */
    private readOptionalSkillAffectAttributeField(
        row: object,
        fieldName: string,
        tableName: string,
        rowKey: string,
    ) {
        const rawValue = this.readOptionalStringField(row, fieldName, tableName, rowKey);
        if (rawValue.length <= 0) {
            return SkillAffectAttribute.NONE;
        }
        return this.parseSkillAffectAttributeMask(rawValue, tableName, rowKey, fieldName);
    }

    /** 读取可选数字数组字段，不存在时返回空数组 */
    private readOptionalNumberArrayField(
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
                return [];
            }
            if (!Array.isArray(rawValue)) {
                throw new Error(`[SkillRuntimeData] 配置字段不是数组: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
            }

            /** 数字数组结果 */
            const numberList: number[] = [];
            for (let j = 0; j < rawValue.length; j++) {
                /** 当前数组项 */
                const currentValue = rawValue[j];
                numberList.push(this.parseRequiredNumber(currentValue, tableName, rowKey, false, `${fieldName}[${j}]`));
            }
            return numberList;
        }
        return [];
    }

    /** 读取可选等级数字字段，不存在时返回 0 */
    private readOptionalLevelNumberField(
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
            return parseLevelNumberValue(rawValue, tableName, rowKey, fieldName);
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

    /** 解析技能受影响属性位标记 */
    private parseSkillAffectAttributeMask(
        rawValue: string,
        tableName: string,
        rowKey: string,
        fieldName: string,
    ) {
        /** 属性名称列表 */
        const attributeNameList = rawValue.split('|');
        /** 属性位标记结果 */
        let attributeMask = SkillAffectAttribute.NONE;
        for (let i = 0; i < attributeNameList.length; i++) {
            /** 当前属性名称 */
            const attributeName = attributeNameList[i].trim();
            if (attributeName.length <= 0) {
                continue;
            }
            if (attributeName === 'range') {
                attributeMask |= SkillAffectAttribute.RANGE;
                continue;
            }
            if (attributeName === 'cooldown') {
                attributeMask |= SkillAffectAttribute.COOLDOWN;
                continue;
            }
            if (attributeName === 'crit') {
                attributeMask |= SkillAffectAttribute.CRIT;
                continue;
            }

            throw new Error(`[SkillRuntimeData] 未支持的技能受影响属性: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${attributeName}`);
        }
        return attributeMask;
    }

    /** 确保当前实例已经完成初始化 */
    private ensureReady() {
        if (!this._isReady) {
            throw new Error('[SkillRuntimeData] 运行时数据尚未初始化，请先调用 ensureInitialized()');
        }
    }
}
