import { js, Node } from 'cc';
import { buildEndlessWeaponSkill } from './endlessEntryGrowth';

/** 技能运行时初始化进度回调 */
export type SkillRuntimeLoadProgressHandler = (completedCount: number, totalCount: number) => void;
import { DataConfig } from './dataConfig';
import {
    BaseSkillConfig,
    BattleSkillCastMode,
    BattleSkillRuntimeConfig,
} from '../game/battle/systems/battleSkillSystem/skill/baseSkillConfig';
import '../game/battle/systems/battleSkillSystem/skill/registerSkillConfigScripts';

/** 技能脚本注册信息 */
interface SkillScriptRegistration {
    /** 技能脚本名 */
    scriptName: string;
    /** 技能施法模式 */
    castMode: BattleSkillCastMode;
    /** 是否允许升级 */
    isUpgrade: boolean;
    /** 兼容技能脚本表外固定初始化的标准编号 */
    initializationSkillId: number;
}

/** 技能类型对应脚本注册索引 */
const SKILL_SCRIPT_REGISTRATION_MAP: Map<string, SkillScriptRegistration> = new Map([
    ['treasureHunt', { scriptName: 'TreasureHunt', castMode: BattleSkillCastMode.AUTO, isUpgrade: true, initializationSkillId: 108 }],
    ['pierceProjectile', { scriptName: 'PierceProjectile', castMode: BattleSkillCastMode.MANUAL, isUpgrade: false, initializationSkillId: 101 }],
    ['explodeProjectile', { scriptName: 'ExplodeProjectile', castMode: BattleSkillCastMode.MANUAL, isUpgrade: false, initializationSkillId: 102 }],
    ['killingSpree', { scriptName: 'KillingSpree', castMode: BattleSkillCastMode.AUTO, isUpgrade: true, initializationSkillId: 103 }],
    ['shotgunBurst', { scriptName: 'ShotgunBurst', castMode: BattleSkillCastMode.MANUAL, isUpgrade: false, initializationSkillId: 104 }],
    ['goldenShield', { scriptName: 'GoldenShield', castMode: BattleSkillCastMode.MANUAL, isUpgrade: false, initializationSkillId: 105 }],
    ['extraAmmo', { scriptName: 'ExtraAmmo', castMode: BattleSkillCastMode.AUTO, isUpgrade: true, initializationSkillId: 106 }],
    ['foxRush', { scriptName: 'FoxRush', castMode: BattleSkillCastMode.MANUAL, isUpgrade: false, initializationSkillId: 107 }],
    ['rocketStorm', { scriptName: 'RocketStorm', castMode: BattleSkillCastMode.AUTO, isUpgrade: true, initializationSkillId: 1001 }],
    ['chainLightning', { scriptName: 'ChainLightning', castMode: BattleSkillCastMode.AUTO, isUpgrade: true, initializationSkillId: 1002 }],
    ['trainCharge', { scriptName: 'TrainCharge', castMode: BattleSkillCastMode.AUTO, isUpgrade: true, initializationSkillId: 1003 }],
    ['rabbitGun', { scriptName: 'RabbitGun', castMode: BattleSkillCastMode.AUTO, isUpgrade: true, initializationSkillId: 1004 }],
    ['orbitSword', { scriptName: 'OrbitSword', castMode: BattleSkillCastMode.AUTO, isUpgrade: true, initializationSkillId: 1005 }],
    ['runeStrike', { scriptName: 'RuneStrike', castMode: BattleSkillCastMode.AUTO, isUpgrade: true, initializationSkillId: 1006 }],
    ['fireBow', { scriptName: 'FireBow', castMode: BattleSkillCastMode.AUTO, isUpgrade: true, initializationSkillId: 1007 }],
    ['iceArmor', { scriptName: 'IceArmor', castMode: BattleSkillCastMode.AUTO, isUpgrade: true, initializationSkillId: 1008 }],
    ['boomerang', { scriptName: 'Boomerang', castMode: BattleSkillCastMode.AUTO, isUpgrade: true, initializationSkillId: 1009 }],
    ['orbitalCannon', { scriptName: 'OrbitalCannon', castMode: BattleSkillCastMode.AUTO, isUpgrade: true, initializationSkillId: 1010 }],
    ['shotgunPierce', { scriptName: 'ShotgunPierce', castMode: BattleSkillCastMode.AUTO, isUpgrade: true, initializationSkillId: 1011 }],
    ['trackingRocketStorm', { scriptName: 'TrackingRocketStorm', castMode: BattleSkillCastMode.AUTO, isUpgrade: true, initializationSkillId: 10001 }],
    ['lightningStrike', { scriptName: 'LightningStrike', castMode: BattleSkillCastMode.AUTO, isUpgrade: true, initializationSkillId: 10002 }],
    ['rabbitGunAdvanced', { scriptName: 'RabbitGun', castMode: BattleSkillCastMode.AUTO, isUpgrade: true, initializationSkillId: 10004 }],
    ['orbitSwordAdvanced', { scriptName: 'OrbitSword', castMode: BattleSkillCastMode.AUTO, isUpgrade: true, initializationSkillId: 10005 }],
    ['runeStrikePierce', { scriptName: 'RuneStrikePierce', castMode: BattleSkillCastMode.AUTO, isUpgrade: true, initializationSkillId: 10006 }],
    ['iceArmorAdvanced', { scriptName: 'IceArmor', castMode: BattleSkillCastMode.AUTO, isUpgrade: true, initializationSkillId: 10008 }],
    ['boomerangAdvanced', { scriptName: 'Boomerang', castMode: BattleSkillCastMode.AUTO, isUpgrade: true, initializationSkillId: 10009 }],
    ['orbitalCannonAdvanced', { scriptName: 'OrbitalCannon', castMode: BattleSkillCastMode.AUTO, isUpgrade: true, initializationSkillId: 10010 }],
]);

/** 支持按技能编号初始化硬编码配置的技能脚本 */
type HardcodedSkillConfig = BaseSkillConfig & {
    initializeSkillConfig(skillId: number): void;
};

/** 读取预览字符串字段 */
export function readSkillRuntimeString(skillRuntimeConfig: BattleSkillRuntimeConfig, fieldName: string) {
    const rawValue = skillRuntimeConfig[fieldName];
    if (rawValue === undefined || rawValue === null) {
        return '';
    }
    return String(rawValue);
}

/** 读取预览数字字段 */
export function readSkillRuntimeNumber(skillRuntimeConfig: BattleSkillRuntimeConfig, fieldName: string) {
    const rawValue = skillRuntimeConfig[fieldName];
    if (rawValue === undefined || rawValue === null || rawValue === '') {
        return 0;
    }
    const numberValue = Number(rawValue);
    if (!Number.isFinite(numberValue)) {
        throw new Error(`[SkillRuntimeData] 技能运行数字字段非法: skillId=${skillRuntimeConfig.skillId}, field=${fieldName}, value=${rawValue}`);
    }
    return numberValue;
}

/** 读取预览数组数字字段 */
export function readSkillRuntimeNumberArray(skillRuntimeConfig: BattleSkillRuntimeConfig, fieldName: string) {
    const rawValue = skillRuntimeConfig[fieldName];
    if (rawValue === undefined || rawValue === null) {
        return [];
    }
    if (!Array.isArray(rawValue)) {
        throw new Error(`[SkillRuntimeData] 技能运行数组字段非法: skillId=${skillRuntimeConfig.skillId}, field=${fieldName}`);
    }
    const result: number[] = new Array<number>(rawValue.length);
    for (let i = 0; i < rawValue.length; i++) {
        const numberValue = Number(rawValue[i]);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[SkillRuntimeData] 技能运行数组项非法: skillId=${skillRuntimeConfig.skillId}, field=${fieldName}, value=${rawValue[i]}`);
        }
        result[i] = numberValue;
    }
    return result;
}

/** 按等级读取预览数值 */
export function readSkillRuntimeLevelNumberValue(skillRuntimeConfig: BattleSkillRuntimeConfig, fieldName: string, skillLevel: number) {
    const rawValue = skillRuntimeConfig[fieldName];
    if (!Array.isArray(rawValue)) {
        return readSkillRuntimeNumber(skillRuntimeConfig, fieldName);
    }
    const levelArray = readSkillRuntimeNumberArray(skillRuntimeConfig, fieldName);
    const safeSkillLevel = skillLevel | 0;
    if (safeSkillLevel <= 0) {
        throw new Error(`[SkillRuntimeData] 技能等级非法: skillId=${skillRuntimeConfig.skillId}, field=${fieldName}, skillLevel=${skillLevel}`);
    }
    const levelIndex = Math.min(levelArray.length - 1, safeSkillLevel - 1);
    return levelArray[levelIndex];
}

/** 读取图标分包 */
export function readSkillIconBundle(skillRuntimeConfig: BattleSkillRuntimeConfig) {
    const iconBundle = readSkillRuntimeString(skillRuntimeConfig, 'iconBundle');
    if (iconBundle.length > 0) {
        return iconBundle;
    }
    return readSkillRuntimeString(skillRuntimeConfig, 'bundleName');
}

/** 读取图标路径 */
export function readSkillIconPath(skillRuntimeConfig: BattleSkillRuntimeConfig) {
    return readSkillRuntimeString(skillRuntimeConfig, 'iconPath');
}

/** 读取施法模式 */
export function readSkillCastMode(skillRuntimeConfig: BattleSkillRuntimeConfig) {
    const castMode = readSkillRuntimeString(skillRuntimeConfig, 'castMode');
    if (castMode !== BattleSkillCastMode.AUTO) {
        if (castMode !== BattleSkillCastMode.MANUAL) {
            if (castMode !== BattleSkillCastMode.PASSIVE) {
                throw new Error(`[SkillRuntimeData] 技能施法模式非法: skillId=${skillRuntimeConfig.skillId}, castMode=${castMode}`);
            }
        }
    }
    return castMode;
}

/** 是否命中指定词条 */
export function hasSkillRuntimeAffectedEntryId(skillRuntimeConfig: BattleSkillRuntimeConfig, entryId: number) {
    const entryIdList = readSkillRuntimeNumberArray(skillRuntimeConfig, 'affectedEntryIdList');
    for (let i = 0; i < entryIdList.length; i++) {
        if ((entryIdList[i] | 0) === (entryId | 0)) {
            return true;
        }
    }
    return false;
}

/** 是否命中指定属性键 */
export function hasSkillRuntimeAffectedAttrKey(skillRuntimeConfig: BattleSkillRuntimeConfig, attrKey: string) {
    const attrIdList = readSkillRuntimeNumberArray(skillRuntimeConfig, 'affectedAttrIdList');
    if (attrIdList.length <= 0) {
        return false;
    }
    if ((attrIdList[0] | 0) === 1) {
        return true;
    }
    const affectedAttrKeyList = skillRuntimeConfig['affectedAttrKeyList'];
    if (!Array.isArray(affectedAttrKeyList)) {
        return false;
    }
    for (let i = 0; i < affectedAttrKeyList.length; i++) {
        if (String(affectedAttrKeyList[i]) === attrKey) {
            return true;
        }
    }
    return false;
}

/** 技能索引配置 */
interface SkillIndexRow {
    /** 技能逻辑类型 */
    skillType: string;
    /** 技能拆分表名称 */
    table: string;
}

/** 技能拆分表原始配置 */
interface NewSkillRow {
    /** 技能业务编号，与 JSON 行索引无关 */
    skillId: number;
    /** 当前配置行的技能等级 */
    level: number;
    /** 技能名称 */
    name: string;
    /** 技能图标资源名 */
    iconPath: string;
    /** 是否在注册战斗技能后默认进入冷却 */
    defaultCooldown: boolean;
    /** 技能说明 */
    desc: string;
    /** 每级基础伤害 */
    damage?: number[];
    /** 每级冷却 */
    cooldown?: number[];
    /** 受影响基础属性编号 */
    attrId?: number[];
    /** 受影响词条编号 */
    entryIdList?: number[];
    /** 技能专属配置字段 */
    [key: string]: unknown;
}

/** 技能配置表名 */
const SKILL_DATA_TABLE_NAME = 'skillData';
/** 技能图标固定资源分包 */
const SKILL_ICON_BUNDLE_NAME = 'common';
/** 技能图标固定目录 */
const SKILL_ICON_DIRECTORY = 'icon/';
/** 技能公共资源固定分包 */
const SKILL_RESOURCE_BUNDLE_NAME = 'battleCommon';

/** 基础属性配置行 */
interface AttributeRow {
    /** 属性结算键 */
    statsKey?: string;
}

/** 技能脚本构造器 */
type SkillConfigConstructor = new () => HardcodedSkillConfig;

/** 技能定义运行时 */
export interface SkillRuntimeDefinition {
    /** 技能编号 */
    skillId: number;
    /** 技能逻辑类型 */
    skillType: string;
    /** 技能脚本表外固定初始化使用的标准编号 */
    configInitializationSkillId: number;
    /** 技能脚本名 */
    scriptName: string;
    /** 技能脚本构造器 */
    scriptCtor: SkillConfigConstructor;
    /** 技能运行时配置 */
    config: BattleSkillRuntimeConfig;
    /** 技能等级对应的运行时配置 */
    configByLevel: Map<number, BattleSkillRuntimeConfig>;
}

/** 技能定义缓存中心 */
export class SkillRuntimeData {
    /** 每个无尽武器只缓存最近一次等级，不累计历史突破配置。 */
    private _endlessSkillConfigMap = new Map<number, { level: number; config: BattleSkillRuntimeConfig }>();
    /** 配置表缓存中心 */
    private _dataConfig: DataConfig;

    /** 是否已完成初始化 */
    private _isReady = false;

    /** 初始化中的技能定义任务 */
    private _initializationTask: Promise<void> = null;

    /** 技能定义索引 */
    private _skillDefinitionMap: Map<number, SkillRuntimeDefinition> = new Map();

    constructor(dataConfig: DataConfig) {
        this._dataConfig = dataConfig;
    }

    /** 确保技能定义缓存完成 */
    public async ensureInitialized(onProgress?: SkillRuntimeLoadProgressHandler) {
        if (this._isReady) {
            return;
        }
        if (this._initializationTask !== null) {
            return this._initializationTask;
        }
        this._initializationTask = this.initializeRuntimeData(onProgress);
        try {
            await this._initializationTask;
        }
        finally {
            this._initializationTask = null;
        }
    }

    /** 初始化技能运行时数据 */
    private async initializeRuntimeData(onProgress?: SkillRuntimeLoadProgressHandler) {
        await this._dataConfig.ensureLoaded();
        this._skillDefinitionMap = this.buildSkillDefinitionMap(onProgress);
        this._isReady = true;
    }

    /** 获取单个技能定义 */
    public getSkillDefinition(skillId: number) {
        this.ensureReady();

        const safeSkillId = skillId | 0;
        const skillDefinition = this._skillDefinitionMap.get(safeSkillId);
        if (!skillDefinition) {
            throw new Error(`[SkillRuntimeData] 技能定义不存在: skillId=${safeSkillId}`);
        }
        return skillDefinition;
    }

    /** 获取单个技能运行时配置 */
    public getSkillRuntimeConfig(skillId: number, skillLevel: number = 1, endless = false) {
        if (!Number.isSafeInteger(skillLevel) || skillLevel <= 0) {
            throw new Error(`[SkillRuntimeData] 技能等级非法: skillId=${skillId}, skillLevel=${skillLevel}`);
        }
        /** 当前技能定义及等级配置 */
        const definition = this.getSkillDefinition(skillId);
        if (endless && skillId >= 1001 && skillId <= 1011) {
            /** 直接遍历原配置等级，避免小游戏构建把迭代器展开错误转换为数组参数。 */
            let maxLevel = 1;
            definition.configByLevel.forEach((_config, level) => {
                if (level > maxLevel) maxLevel = level;
            });
            if (skillLevel > maxLevel) {
                /** 同等级重复刷新直接复用，避免重复应用组件配置。 */
                const cached = this._endlessSkillConfigMap.get(skillId);
                if (cached !== undefined && cached.level === skillLevel) return cached.config;
                /** 原满级模板缺失时保留完整现场，禁止以默认配置继续运行。 */
                const base = definition.configByLevel.get(maxLevel);
                if (base === undefined || base === null) {
                    /** 只在异常路径收集索引，不展开迭代器，不增加正常运行的序列化开销。 */
                    const levels: { key: string; keyType: string; config: BattleSkillRuntimeConfig | string | null }[] = [];
                    definition.configByLevel.forEach((config, level) => {
                        levels.push({ key: String(level), keyType: typeof level, config: config === undefined ? 'undefined' : config });
                    });
                    throw new Error(`[SkillRuntimeData] 无尽武器满级模板缺失: ${JSON.stringify({
                        build: 'endless-config-diag-20261116-01',
                        skillId,
                        skillLevel,
                        maxLevel: String(maxLevel),
                        mapSize: definition.configByLevel.size,
                        levels,
                        defaultConfig: definition.config,
                        configLoad: this._dataConfig.getLoadDiagnostics(),
                    })}`);
                }
                /** 本级突破配置仅由原满级数值推导。 */
                const config = buildEndlessWeaponSkill(base, skillLevel, maxLevel);
                this._endlessSkillConfigMap.set(skillId, { level: skillLevel, config });
                return config;
            }
        }
        // 主动、被动及进化技能保留原有单行数组，普通武器必须精确取等级行。
        if (definition.configByLevel.size === 1 && (skillId < 1001 || skillId > 1011)) {
            return definition.config;
        }
        /** 按等级拆行的技能必须具有对应等级配置 */
        const config = definition.configByLevel.get(skillLevel);
        if (config === undefined) {
            throw new Error(`[SkillRuntimeData] 技能等级配置不存在: skillId=${skillId}, level=${skillLevel}`);
        }
        return config;
    }

    /** 创建技能脚本节点 */
    public createSkillConfigNode(skillId: number) {
        const skillDefinition = this.getSkillDefinition(skillId);
        const configNode = new Node(`skill_${skillId}`);
        const skillConfig = configNode.addComponent(skillDefinition.scriptCtor);
        skillConfig.initializeSkillConfig(skillDefinition.configInitializationSkillId);
        return configNode;
    }

    /** 获取技能公共资源统一分包 */
    public getSharedSkillBundle() {
        this.ensureReady();

        if (this._skillDefinitionMap.size <= 0) {
            throw new Error('[SkillRuntimeData] 技能定义列表为空，无法读取技能公共资源分包');
        }
        return SKILL_RESOURCE_BUNDLE_NAME;
    }

    /** 获取全部技能定义索引 */
    public get skillDefinitionMap() {
        this.ensureReady();
        return this._skillDefinitionMap;
    }

    /** 构建技能定义索引 */
    private buildSkillDefinitionMap(onProgress?: SkillRuntimeLoadProgressHandler) {
        const skillIndexTable = this._dataConfig.getTable<Record<string, SkillIndexRow>>(SKILL_DATA_TABLE_NAME);
        const skillDefinitionMap: Map<number, SkillRuntimeDefinition> = new Map();
        const skillRowKeyList = Object.keys(skillIndexTable);
        /** 每张拆分表只扫描一次，按技能编号和等级建立索引 */
        const rowMapByTable: Map<string, Map<number, Map<number, NewSkillRow>>> = new Map();
        /** 技能定义总数量 */
        const totalCount = skillRowKeyList.length;
        for (let i = 0; i < skillRowKeyList.length; i++) {
            const skillRowKey = skillRowKeyList[i];
            const skillIndexRow = skillIndexTable[skillRowKey];
            const skillId = this.readSkillId(skillRowKey);
            if (skillDefinitionMap.has(skillId)) {
                throw new Error(`[SkillRuntimeData] 技能编号重复: table=${SKILL_DATA_TABLE_NAME}, row=${skillRowKey}, skillId=${skillId}`);
            }

            const skillType = this.readRequiredStringField(skillIndexRow, 'skillType', SKILL_DATA_TABLE_NAME, skillRowKey);
            const tableName = this.readRequiredStringField(skillIndexRow, 'table', SKILL_DATA_TABLE_NAME, skillRowKey);
            /** 当前拆分表的业务索引 */
            let skillRowMap = rowMapByTable.get(tableName);
            if (skillRowMap === undefined) {
                skillRowMap = this.buildSkillRowMap(tableName);
                rowMapByTable.set(tableName, skillRowMap);
            }
            /** 当前技能各等级的原始配置 */
            const skillRowsByLevel = skillRowMap.get(skillId);
            if (skillRowsByLevel === undefined) {
                throw new Error(`[SkillRuntimeData] 技能拆分表缺少配置: table=${tableName}, skillId=${skillId}`);
            }
            /** 技能注册和默认展示使用一级配置 */
            const skillRow = skillRowsByLevel.get(1);
            if (skillRow === undefined) {
                throw new Error(`[SkillRuntimeData] 技能拆分表缺少一级配置: table=${tableName}, skillId=${skillId}`);
            }
            const skillDefinition = this.buildSkillDefinition(skillId, skillType, skillRow, tableName);
            for (const [level, row] of skillRowsByLevel) {
                if (level !== 1) {
                    skillDefinition.configByLevel.set(level, this.buildSkillRuntimeConfig(
                        skillId, row, tableName, SKILL_SCRIPT_REGISTRATION_MAP.get(skillType),
                    ));
                }
            }
            skillDefinitionMap.set(skillId, skillDefinition);
            if (onProgress) {
                onProgress(i + 1, totalCount);
            }
        }
        return skillDefinitionMap;
    }

    /** 从行内字段建立技能和等级索引，禁止使用 JSON 键作为技能编号 */
    private buildSkillRowMap(tableName: string) {
        /** 原始拆分表 */
        const table = this._dataConfig.getTable<Record<string, NewSkillRow>>(tableName);
        /** 技能编号和等级索引 */
        const skillRowMap: Map<number, Map<number, NewSkillRow>> = new Map();
        for (const rowKey of Object.keys(table)) {
            /** 当前配置行 */
            const row = table[rowKey];
            for (const fieldName of ['skillId', 'level']) {
                /** 当前业务编号或等级 */
                const value = row[fieldName];
                if (!Number.isSafeInteger(value) || (value as number) <= 0) {
                    throw new Error(`[SkillRuntimeData] 技能表字段必须为正整数: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${value}`);
                }
            }
            /** 当前技能的等级索引 */
            let rowsByLevel = skillRowMap.get(row.skillId);
            if (rowsByLevel === undefined) {
                rowsByLevel = new Map();
                skillRowMap.set(row.skillId, rowsByLevel);
            }
            if (rowsByLevel.has(row.level)) {
                throw new Error(`[SkillRuntimeData] 技能等级配置重复: table=${tableName}, row=${rowKey}, skillId=${row.skillId}, level=${row.level}`);
            }
            rowsByLevel.set(row.level, row);
        }
        return skillRowMap;
    }

    /** 直接由配置表构建技能定义 */
    private buildSkillDefinition(skillId: number, skillType: string, skillRow: NewSkillRow, tableName: string) {
        const scriptRegistration = SKILL_SCRIPT_REGISTRATION_MAP.get(skillType);
        if (scriptRegistration === undefined) {
            throw new Error(`[SkillRuntimeData] 技能类型没有对应脚本: skillId=${skillId}, skillType=${skillType}`);
        }
        const scriptName = scriptRegistration.scriptName;
        const scriptCtor = js.getClassByName(scriptName) as (new () => HardcodedSkillConfig) | null | undefined;
        if (scriptCtor === null || scriptCtor === undefined) {
            throw new Error(`[SkillRuntimeData] 硬编码技能脚本未注册: skillId=${skillId}, scriptName=${scriptName}`);
        }
        /** 一级运行时配置，同时作为默认展示配置 */
        const config = this.buildSkillRuntimeConfig(skillId, skillRow, tableName, scriptRegistration);
        return {
            skillId: skillId,
            skillType: skillType,
            scriptName: scriptName,
            scriptCtor: scriptCtor,
            configInitializationSkillId: scriptRegistration.initializationSkillId,
            config: config,
            configByLevel: new Map([[1, config]]),
        } as SkillRuntimeDefinition;
    }

    /** 直接由技能表构建运行时配置 */
    private buildSkillRuntimeConfig(
        skillId: number,
        skillRow: NewSkillRow,
        tableName: string,
        scriptRegistration: SkillScriptRegistration,
    ) {
        const rowKey = `${skillId}`;
        const skillName = this.readRequiredStringField(skillRow, 'name', tableName, rowKey);
        const iconName = this.readRequiredStringField(skillRow, 'iconPath', tableName, rowKey);
        const defaultCooldown = this.readRequiredBooleanField(
            skillRow,
            'defaultCooldown',
            tableName,
            rowKey,
        );
        const tableDesc = this.readRequiredStringField(skillRow, 'desc', tableName, rowKey);
        const tableDamageByLevel = this.readOptionalNumberArrayField(skillRow, 'damage', skillId);
        const tableCooldownByLevel = this.readOptionalNumberArrayField(skillRow, 'cooldown', skillId);
        const tableAffectedAttrIdList = this.readOptionalNumberArrayField(skillRow, 'attrId', skillId);
        const tableAffectedEntryIdList = this.readOptionalNumberArrayField(skillRow, 'entryIdList', skillId);
        const preview: BattleSkillRuntimeConfig = {
            /** 新功能系数的中性配置，表中可明确覆盖。 */
            rangeCoefficient: 1,
            durationCoefficient: 1,
            minCooldownSeconds: 0.2,
            ...skillRow,
            skillId: skillId,
            skillName: skillName,
            iconPath: `${SKILL_ICON_DIRECTORY}${iconName}`,
            desc: tableDesc,
            isUpgrade: scriptRegistration.isUpgrade,
            castMode: scriptRegistration.castMode,
            bundleName: SKILL_ICON_BUNDLE_NAME,
            iconBundle: SKILL_ICON_BUNDLE_NAME,
            defaultCooldown: defaultCooldown,
        };
        if (tableDamageByLevel !== undefined) {
            preview['damageByLevel'] = tableDamageByLevel;
        }
        if (tableCooldownByLevel !== undefined) {
            preview['cooldownByLevel'] = tableCooldownByLevel;
        }
        if (tableAffectedAttrIdList !== undefined) {
            preview['affectedAttrIdList'] = tableAffectedAttrIdList;
        }
        if (tableAffectedEntryIdList !== undefined) {
            preview['affectedEntryIdList'] = tableAffectedEntryIdList;
        }
        const affectedAttrKeyList = this.buildAffectedAttrKeyList(skillId, preview);
        preview['affectedAttrKeyList'] = affectedAttrKeyList;
        preview.desc = this.buildHeroSkillDescription(preview);
        return preview;
    }

    /** 六个角色技能按当前等级的战斗配置生成描述，初始化后缓存。 */
    private buildHeroSkillDescription(config: BattleSkillRuntimeConfig) {
        if (config.skillId === 103) {
            /** 击杀门槛、增益持续时间及额外冷却速度百分比。 */
            const kills = this.readSkillDescriptionNumber(config, 'killCountTrigger');
            const duration = this.readSkillDescriptionNumber(config, 'buffDuration');
            const speed = this.readSkillDescriptionNumber(config, 'cooldownCountdownSpeedPercent');
            return `每击杀${kills}个敌人，自身获得持续${duration}秒的增益效果，主动冷却速度提升${speed}%。`;
        }
        if (config.skillId === 108) {
            /** 周期定位间隔、最远范围及同时提示的最近宝箱数量。 */
            const cooldown = this.readSkillDescriptionNumber(config, 'cooldownByLevel');
            const distance = this.readSkillDescriptionNumber(config, 'maxDistance');
            const targets = this.readSkillDescriptionNumber(config, 'maxTargets');
            return `每隔${cooldown}秒定位一次${distance}范围内距离角色最近的${targets}个未开启宝箱，距离越近指示越精确。`;
        }
        if (config.skillId !== 104 && config.skillId !== 102 && config.skillId !== 105 && config.skillId !== 107) {
            return config.desc;
        }
        /** 当前等级的基础伤害倍率与冷却秒数。 */
        const damage = this.readSkillDescriptionNumber(config, 'damageByLevel');
        const cooldown = this.readSkillDescriptionNumber(config, 'cooldownByLevel');
        switch (config.skillId) {
            case 104: {
                /** 每次释放的波数、每波弹丸数量及暴击继承条件。 */
                const waves = this.readSkillDescriptionNumber(config, 'waveCountByLevel');
                const projectiles = this.readSkillDescriptionNumber(config, 'projectileCountByLevel');
                const canCrit = hasSkillRuntimeAffectedAttrKey(config, 'critRate') || hasSkillRuntimeAffectedEntryId(config, 103);
                return `冷却${cooldown}秒，朝瞄准方向连续释放${waves}波、每波${projectiles}枚符箓，每枚造成${damage}%攻击力伤害${canCrit ? '，可暴击' : ''}。`;
            }
            case 102: {
                /** 爆弹实际配置半径。 */
                const radius = this.readSkillDescriptionNumber(config, 'explosionRadius');
                return `冷却${cooldown}秒，朝瞄准方向发射水灵弹，命中后在${radius}范围内爆炸，造成${damage}%攻击力伤害。`;
            }
            case 105: {
                /** 近身范围、无敌时间、伤害转盾比例与护盾持续时间。 */
                const radius = this.readSkillDescriptionNumber(config, 'damageRadius');
                const invincible = this.readSkillDescriptionNumber(config, 'invincibleDurationSeconds');
                const shieldPercent = Number((this.readSkillDescriptionNumber(config, 'damageToShieldRatio') * 100).toFixed(8));
                const shieldDuration = this.readSkillDescriptionNumber(config, 'shieldDurationSeconds');
                const shieldText = shieldDuration < 0 ? '永久护盾' : `持续${shieldDuration}秒的护盾`;
                return `冷却${cooldown}秒，对自身周围${radius}范围内敌人造成${damage}%攻击力伤害，获得${invincible}秒无敌，将本次造成总实际伤害的${shieldPercent}%转化为${shieldText}；重复释放保留较高护盾。`;
            }
            case 107: {
                /** 狐爷在边缘允许反弹的次数。 */
                const bounces = this.readSkillDescriptionNumber(config, 'bounceCount');
                return `冷却${cooldown}秒，朝瞄准方向释放狐爷，单次命中造成${damage}%攻击力伤害，贯穿路径敌人并削弱血线；在可视区域边缘最多反弹${bounces}次。`;
            }
        }
    }

    /** 与战斗读取方式一致，单行数组按等级取值；缺少必需字段时明确报错。 */
    private readSkillDescriptionNumber(config: BattleSkillRuntimeConfig, fieldName: string) {
        /** 当前字段及按技能等级选中的数值。 */
        const rawValue = config[fieldName];
        const value = Array.isArray(rawValue) ? rawValue[Math.min(rawValue.length - 1, Number(config.level) - 1)] : rawValue;
        if (typeof value !== 'number' || !Number.isFinite(value)) {
            throw new Error(`[SkillRuntimeData] 技能描述数值非法: skillId=${config.skillId}, level=${config.level}, field=${fieldName}`);
        }
        return value;
    }

    /** 构建技能受影响基础属性结算键列表 */
    private buildAffectedAttrKeyList(
        skillId: number,
        scriptPreview: BattleSkillRuntimeConfig,
    ) {
        const rawAffectedAttrIdList = scriptPreview['affectedAttrIdList'];
        if (rawAffectedAttrIdList === undefined || rawAffectedAttrIdList === null) {
            return [];
        }
        if (!Array.isArray(rawAffectedAttrIdList)) {
            throw new Error(`[SkillRuntimeData] 技能受影响基础属性字段非法: skillId=${skillId}`);
        }

        /** 技能受影响基础属性编号列表 */
        const affectedAttrIdList: number[] = new Array<number>(rawAffectedAttrIdList.length);
        for (let i = 0; i < rawAffectedAttrIdList.length; i++) {
            const attrId = Number(rawAffectedAttrIdList[i]);
            if (!Number.isSafeInteger(attrId) || attrId < 0) {
                throw new Error(`[SkillRuntimeData] 技能受影响基础属性编号非法: skillId=${skillId}, index=${i}, value=${rawAffectedAttrIdList[i]}`);
            }
            affectedAttrIdList[i] = attrId;
        }

        /** 基础属性配置表 */
        const attributeTable = this._dataConfig.getTable<Record<string, AttributeRow>>('attributeData');
        /** 技能受影响基础属性结算键列表 */
        const affectedAttrKeyList: string[] = [];
        for (let i = 0; i < affectedAttrIdList.length; i++) {
            const attrId = affectedAttrIdList[i];
            /** 当前属性配置键 */
            const attributeRowKey = String(attrId);
            /** 当前属性配置 */
            const attributeRow = attributeTable[attributeRowKey];
            if (!attributeRow) {
                throw new Error(`[SkillRuntimeData] attributeData 缺少技能受影响基础属性映射: skillId=${skillId}, attributeId=${attrId}`);
            }
            /** 当前属性结算键 */
            const statsKey = String(attributeRow.statsKey).trim();
            if (statsKey.length <= 0) {
                throw new Error(`[SkillRuntimeData] attributeData 结算键为空: row=${attributeRowKey}, attributeId=${attrId}`);
            }
            affectedAttrKeyList.push(statsKey);
        }
        return affectedAttrKeyList;
    }

    /** 读取必填字符串字段 */
    private readRequiredStringField(row: object, fieldName: string, tableName: string, rowKey: string) {
        const rowRecord = row as { [key: string]: unknown };
        const rawValue = rowRecord[fieldName];
        if (rawValue === undefined || rawValue === null) {
            throw new Error(`[SkillRuntimeData] 配置字段不能为空: table=${tableName}, row=${rowKey}, field=${fieldName}`);
        }
        const stringValue = String(rawValue).trim();
        if (stringValue.length <= 0) {
            throw new Error(`[SkillRuntimeData] 配置字段不能为空: table=${tableName}, row=${rowKey}, field=${fieldName}`);
        }
        return stringValue;
    }

    /** 读取必填布尔字段 */
    private readRequiredBooleanField(row: object, fieldName: string, tableName: string, rowKey: string) {
        const rowRecord = row as { [key: string]: unknown };
        const rawValue = rowRecord[fieldName];
        if (rawValue === undefined || rawValue === null) {
            throw new Error(`[SkillRuntimeData] 配置字段不能为空: table=${tableName}, row=${rowKey}, field=${fieldName}`);
        }
        if (typeof rawValue !== 'boolean') {
            throw new Error(`[SkillRuntimeData] 配置布尔字段非法: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        return rawValue;
    }

    /** 读取可选数值数组字段 */
    private readOptionalNumberArrayField(row: object, fieldName: string, skillId: number) {
        const rowRecord = row as { [key: string]: unknown };
        const rawValue = rowRecord[fieldName];
        if (rawValue === undefined || rawValue === null) {
            return undefined;
        }
        if (typeof rawValue === 'number') {
            if (!Number.isFinite(rawValue)) {
                throw new Error(`[SkillRuntimeData] 技能表数值字段非法: skillId=${skillId}, field=${fieldName}, value=${rawValue}`);
            }
            return [rawValue];
        }
        if (!Array.isArray(rawValue)) {
            throw new Error(`[SkillRuntimeData] 技能表数值数组字段非法: skillId=${skillId}, field=${fieldName}`);
        }
        const result: number[] = new Array<number>(rawValue.length);
        for (let i = 0; i < rawValue.length; i++) {
            const value = Number(rawValue[i]);
            if (!Number.isFinite(value)) {
                throw new Error(`[SkillRuntimeData] 技能表数组项非法: skillId=${skillId}, field=${fieldName}, index=${i}, value=${rawValue[i]}`);
            }
            result[i] = value;
        }
        return result;
    }

    /** 从配置键读取技能编号。 */
    private readSkillId(rowKey: string) {
        return this.readConfigKeyId(SKILL_DATA_TABLE_NAME, rowKey, 'skillId', true);
    }

    /** 读取对象型配置表的业务主键。 */
    private readConfigKeyId(tableName: string, rowKey: string, fieldName: string, mustBePositive: boolean) {
        /** 配置键数值 */
        const keyId = Number(rowKey);
        if (!Number.isSafeInteger(keyId)) {
            throw new Error(`[SkillRuntimeData] 配置键不是整数: table=${tableName}, row=${rowKey}, field=${fieldName}`);
        }
        if (mustBePositive) {
            if (keyId <= 0) {
                throw new Error(`[SkillRuntimeData] 配置键必须大于0: table=${tableName}, row=${rowKey}, field=${fieldName}`);
            }
        } else if (keyId < 0) {
            throw new Error(`[SkillRuntimeData] 配置键不能小于0: table=${tableName}, row=${rowKey}, field=${fieldName}`);
        }
        return keyId;
    }

    /** 确保实例已初始化 */
    private ensureReady() {
        if (!this._isReady) {
            throw new Error('[SkillRuntimeData] 技能定义尚未初始化，请先调用 ensureInitialized()');
        }
    }
}
