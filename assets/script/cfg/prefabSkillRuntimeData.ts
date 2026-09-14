import { instantiate, js, Node, Prefab } from 'cc';
import { EffectRuntime } from './effectRuntimeData';
import { LoadResMgr } from '../framework/manager/loadResMgr';

/** 技能预制体运行时初始化进度回调 */
export type PrefabSkillRuntimeLoadProgressHandler = (completedCount: number, totalCount: number) => void;
import { DataConfig } from './dataConfig';
import {
    BaseSkillConfig,
    BattleSkillCastMode,
    BattleSkillPrefabConfigPreview,
} from '../game/battle/systems/battleSkillSystem/skill/baseSkillConfig';
import '../game/battle/systems/battleSkillSystem/skill/registerSkillConfigScripts';

/** 已脱离配置预制体的技能脚本名索引 */
const HARDCODED_SKILL_SCRIPT_NAME_MAP: Map<number, string> = new Map([
    [101, 'PierceProjectile'],
    [102, 'ExplodeProjectile'],
    [103, 'KillingSpree'],
    [104, 'ShotgunBurst'],
    [105, 'GoldenShield'],
    [106, 'ExtraAmmo'],
    [107, 'FoxRush'],
    [1001, 'RocketStorm'],
    [1002, 'ChainLightning'],
    [1003, 'TrainCharge'],
    [1004, 'RabbitGun'],
    [1005, 'OrbitSword'],
    [1006, 'RuneStrike'],
    [1007, 'FireBow'],
    [1008, 'IceArmor'],
    [1009, 'Boomerang'],
    [1010, 'OrbitalCannon'],
    [1011, 'ShotgunPierce'],
    [10002, 'LightningStrike'],
    [10001, 'TrackingRocketStorm'],
    [10004, 'RabbitGun'],
    [10005, 'OrbitSword'],
    [10006, 'RuneStrikePierce'],
    [10008, 'IceArmor'],
    [10009, 'Boomerang'],
    [10010, 'OrbitalCannon'],
]);

/** 支持按技能编号初始化硬编码配置的技能脚本 */
type HardcodedSkillConfig = BaseSkillConfig & {
    initializeSkillConfig(skillId: number): void;
};

/** 读取预览字符串字段 */
export function readSkillPreviewString(skillPreview: BattleSkillPrefabConfigPreview, fieldName: string) {
    const rawValue = skillPreview[fieldName];
    if (rawValue === undefined || rawValue === null) {
        return '';
    }
    return String(rawValue);
}

/** 读取预览数字字段 */
export function readSkillPreviewNumber(skillPreview: BattleSkillPrefabConfigPreview, fieldName: string) {
    const rawValue = skillPreview[fieldName];
    if (rawValue === undefined || rawValue === null || rawValue === '') {
        return 0;
    }
    const numberValue = Number(rawValue);
    if (!Number.isFinite(numberValue)) {
        throw new Error(`[PrefabSkillRuntimeData] 技能预览数字字段非法: skillId=${skillPreview.skillId}, field=${fieldName}, value=${rawValue}`);
    }
    return numberValue;
}

/** 读取预览数组数字字段 */
export function readSkillPreviewNumberArray(skillPreview: BattleSkillPrefabConfigPreview, fieldName: string) {
    const rawValue = skillPreview[fieldName];
    if (rawValue === undefined || rawValue === null) {
        return [];
    }
    if (!Array.isArray(rawValue)) {
        throw new Error(`[PrefabSkillRuntimeData] 技能预览数组字段非法: skillId=${skillPreview.skillId}, field=${fieldName}`);
    }
    const result: number[] = new Array<number>(rawValue.length);
    for (let i = 0; i < rawValue.length; i++) {
        const numberValue = Number(rawValue[i]);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[PrefabSkillRuntimeData] 技能预览数组项非法: skillId=${skillPreview.skillId}, field=${fieldName}, value=${rawValue[i]}`);
        }
        result[i] = numberValue;
    }
    return result;
}

/** 按等级读取预览数值 */
export function readSkillPreviewLevelNumberValue(skillPreview: BattleSkillPrefabConfigPreview, fieldName: string, skillLevel: number) {
    const rawValue = skillPreview[fieldName];
    if (!Array.isArray(rawValue)) {
        return readSkillPreviewNumber(skillPreview, fieldName);
    }
    const levelArray = readSkillPreviewNumberArray(skillPreview, fieldName);
    const safeSkillLevel = skillLevel | 0;
    if (safeSkillLevel <= 0) {
        throw new Error(`[PrefabSkillRuntimeData] 技能等级非法: skillId=${skillPreview.skillId}, field=${fieldName}, skillLevel=${skillLevel}`);
    }
    const levelIndex = Math.min(levelArray.length - 1, safeSkillLevel - 1);
    return levelArray[levelIndex];
}

/** 读取图标分包 */
export function readSkillIconBundle(skillPreview: BattleSkillPrefabConfigPreview) {
    const iconBundle = readSkillPreviewString(skillPreview, 'iconBundle');
    if (iconBundle.length > 0) {
        return iconBundle;
    }
    return readSkillPreviewString(skillPreview, 'bundleName');
}

/** 读取图标路径 */
export function readSkillIconPath(skillPreview: BattleSkillPrefabConfigPreview) {
    return readSkillPreviewString(skillPreview, 'iconPath');
}

/** 读取施法模式 */
export function readSkillCastMode(skillPreview: BattleSkillPrefabConfigPreview) {
    const castMode = readSkillPreviewString(skillPreview, 'castMode');
    if (castMode !== BattleSkillCastMode.AUTO) {
        if (castMode !== BattleSkillCastMode.MANUAL) {
            if (castMode !== BattleSkillCastMode.PASSIVE) {
                throw new Error(`[PrefabSkillRuntimeData] 技能施法模式非法: skillId=${skillPreview.skillId}, castMode=${castMode}`);
            }
        }
    }
    return castMode;
}

/** 是否命中指定词条 */
export function hasPreviewAffectedEntryId(skillPreview: BattleSkillPrefabConfigPreview, entryId: number) {
    const entryIdList = readSkillPreviewNumberArray(skillPreview, 'affectedEntryIdList');
    for (let i = 0; i < entryIdList.length; i++) {
        if ((entryIdList[i] | 0) === (entryId | 0)) {
            return true;
        }
    }
    return false;
}

/** 是否命中指定属性键 */
export function hasPreviewAffectedAttrKey(skillPreview: BattleSkillPrefabConfigPreview, attrKey: string) {
    const attrIdList = readSkillPreviewNumberArray(skillPreview, 'affectedAttrIdList');
    if (attrIdList.length <= 0) {
        return false;
    }
    if ((attrIdList[0] | 0) === 1) {
        return true;
    }
    const affectedAttrKeyList = skillPreview['affectedAttrKeyList'];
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

/** 读取有效伤害范围比例基数 */
export function readSkillEffectiveDamageRangeScaleBase(skillPreview: BattleSkillPrefabConfigPreview) {
    const scaleBase = readSkillPreviewNumber(skillPreview, 'effectiveDamageRangeScaleBase');
    if (scaleBase < 0) {
        throw new Error(`[PrefabSkillRuntimeData] 技能有效伤害范围比例基数非法: skillId=${skillPreview.skillId}, scaleBase=${scaleBase}`);
    }
    return scaleBase;
}

/** 构建技能伤害效果列表 */
export function buildSkillPreviewEffectList(skillPreview: BattleSkillPrefabConfigPreview, skillLevel: number) {
    const effectList: EffectRuntime[] = [];
    const damageValue = readSkillPreviewLevelNumberValue(skillPreview, 'damageByLevel', skillLevel);
    if (damageValue > 0) {
        effectList.push({
            effectId: 0,
            name: 'skillDamage',
            effectKey: 'damage',
            value: damageValue,
            duration: 0,
        });
    }
    return effectList;
}

/** 技能索引配置 */
interface SkillIndexRow {
    /** 技能拆分表名称 */
    table: string;
}

/** 技能拆分表原始配置 */
interface NewSkillRow {
    /** 技能名称 */
    name: string;
    /** 技能图标资源名 */
    iconPath: string;
    /** 是否在注册战斗技能后默认进入冷却 */
    defaultCooldown: boolean;
    /** 技能说明；填写后覆盖预制体字段 */
    desc: string;
    /** 每级基础伤害；填写后覆盖预制体字段 */
    damage?: number[];
    /** 每级冷却；填写后覆盖预制体字段 */
    cooldown?: number[];
    /** 受影响基础属性编号；填写后覆盖预制体字段 */
    attrId?: number[];
    /** 受影响词条编号；填写后覆盖预制体字段 */
    entryIdList?: number[];
}

/** 技能配置表名 */
const SKILL_DATA_TABLE_NAME = 'skillData';
/** 技能图标固定资源分包 */
const SKILL_ICON_BUNDLE_NAME = 'common';
/** 技能图标固定目录 */
const SKILL_ICON_DIRECTORY = 'icon/';
/** 技能资源固定分包 */
const SKILL_PREFAB_BUNDLE_NAME = 'skill';

/** 基础属性配置行 */
interface AttributeRow {
    /** 属性结算键 */
    statsKey?: string;
}

/** prefab 技能定义运行时 */
export interface PrefabSkillDefinitionRuntime {
    /** 技能编号 */
    skillId: number;
    /** 预制体分包 */
    prefabBundle: string;
    /** 预制体路径 */
    prefabPath: string;
    /** 技能脚本名 */
    scriptName: string;
    /** 技能预览配置 */
    preview: BattleSkillPrefabConfigPreview;
    /** 技能预制体资源 */
    prefab: Prefab | null;
}

/** prefab 技能定义缓存中心 */
export class PrefabSkillRuntimeData {
    /** 配置表缓存中心 */
    private _dataConfig: DataConfig;

    /** 资源加载器 */
    private _loadResMgr: LoadResMgr;

    /** 是否已完成初始化 */
    private _isReady = false;

    /** 初始化中的技能预制体任务 */
    private _initializationTask: Promise<void> = null;

    /** 技能定义索引 */
    private _skillDefinitionMap: Map<number, PrefabSkillDefinitionRuntime> = new Map();

    constructor(dataConfig: DataConfig, loadResMgr: LoadResMgr) {
        this._dataConfig = dataConfig;
        this._loadResMgr = loadResMgr;
    }

    /** 确保 prefab 技能定义缓存完成 */
    public async ensureInitialized(onProgress?: PrefabSkillRuntimeLoadProgressHandler) {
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

    /** 初始化技能预制体运行时数据 */
    private async initializeRuntimeData(onProgress?: PrefabSkillRuntimeLoadProgressHandler) {
        await this._dataConfig.ensureLoaded();
        this._skillDefinitionMap = await this.buildSkillDefinitionMap(onProgress);
        this._isReady = true;
    }

    /** 获取单个 prefab 技能定义 */
    public getSkillDefinition(skillId: number) {
        this.ensureReady();

        const safeSkillId = skillId | 0;
        const skillDefinition = this._skillDefinitionMap.get(safeSkillId);
        if (!skillDefinition) {
            throw new Error(`[PrefabSkillRuntimeData] prefab 技能定义不存在: skillId=${safeSkillId}`);
        }
        return skillDefinition;
    }

    /** 获取单个技能预览配置 */
    public getSkillPreview(skillId: number) {
        return this.getSkillDefinition(skillId).preview;
    }

    /** 创建技能脚本节点 */
    public createSkillConfigNode(skillId: number) {
        const skillDefinition = this.getSkillDefinition(skillId);
        if (skillDefinition.prefab !== null) {
            return instantiate(skillDefinition.prefab);
        }
        if (HARDCODED_SKILL_SCRIPT_NAME_MAP.has(skillId)) {
            return this.createHardcodedSkillConfigNode(skillId, skillDefinition.scriptName, `skill_${skillId}`);
        }
        throw new Error(`[PrefabSkillRuntimeData] 技能缺少创建方式: skillId=${skillId}, scriptName=${skillDefinition.scriptName}`);
    }

    /** 获取单个技能预制体分包 */
    public getSkillPrefabBundle(skillId: number) {
        return this.getSkillDefinition(skillId).prefabBundle;
    }

    /** 获取技能公共资源统一分包 */
    public getSharedSkillBundle() {
        this.ensureReady();

        const skillDefinitionList = Array.from(this._skillDefinitionMap.values());
        if (skillDefinitionList.length <= 0) {
            throw new Error('[PrefabSkillRuntimeData] 技能定义列表为空，无法读取技能公共资源分包');
        }

        const sharedBundle = skillDefinitionList[0].prefabBundle;
        for (let i = 1; i < skillDefinitionList.length; i++) {
            const currentBundle = skillDefinitionList[i].prefabBundle;
            if (currentBundle !== sharedBundle) {
                throw new Error(`[PrefabSkillRuntimeData] 技能公共资源分包不唯一: expected=${sharedBundle}, current=${currentBundle}, skillId=${skillDefinitionList[i].skillId}`);
            }
        }
        return sharedBundle;
    }

    /** 获取全部 prefab 技能定义索引 */
    public get skillDefinitionMap() {
        this.ensureReady();
        return this._skillDefinitionMap;
    }

    /** 构建 prefab 技能定义索引 */
    private async buildSkillDefinitionMap(onProgress?: PrefabSkillRuntimeLoadProgressHandler) {
        const skillIndexTable = this._dataConfig.getTable<Record<string, SkillIndexRow>>(SKILL_DATA_TABLE_NAME);
        const skillDefinitionMap: Map<number, PrefabSkillDefinitionRuntime> = new Map();
        const skillRowKeyList = Object.keys(skillIndexTable);
        /** 技能预制体总数量 */
        const totalCount = skillRowKeyList.length;
        for (let i = 0; i < skillRowKeyList.length; i++) {
            const skillRowKey = skillRowKeyList[i];
            const skillIndexRow = skillIndexTable[skillRowKey];
            const skillId = this.readSkillId(skillRowKey);
            if (skillDefinitionMap.has(skillId)) {
                throw new Error(`[PrefabSkillRuntimeData] 技能编号重复: table=${SKILL_DATA_TABLE_NAME}, row=${skillRowKey}, skillId=${skillId}`);
            }

            const tableName = this.readRequiredStringField(skillIndexRow, 'table', SKILL_DATA_TABLE_NAME, skillRowKey);
            const skillTable = this._dataConfig.getTable<Record<string, NewSkillRow>>(tableName);
            const skillRow = skillTable[skillRowKey];
            if (skillRow === undefined) {
                throw new Error(`[PrefabSkillRuntimeData] 技能拆分表缺少配置: table=${tableName}, skillId=${skillId}`);
            }
            const skillDefinition = await this.loadSkillDefinition(
                skillId,
                skillRow,
                SKILL_PREFAB_BUNDLE_NAME,
                '',
            );
            skillDefinitionMap.set(skillId, skillDefinition);
            if (onProgress) {
                onProgress(i + 1, totalCount);
            }
        }
        return skillDefinitionMap;
    }

    /** 加载单个技能定义 */
    private async loadSkillDefinition(skillId: number, skillRow: NewSkillRow, prefabBundle: string, prefabPath: string) {
        const hardcodedScriptName = HARDCODED_SKILL_SCRIPT_NAME_MAP.get(skillId);
        if (hardcodedScriptName !== undefined) {
            const configNode = this.createHardcodedSkillConfigNode(skillId, hardcodedScriptName, `skill_preview_${skillId}`);
            const skillConfig = configNode.getComponent(BaseSkillConfig);
            if (skillConfig === null) {
                throw new Error(`[PrefabSkillRuntimeData] 硬编码技能节点缺少 BaseSkillConfig: skillId=${skillId}, scriptName=${hardcodedScriptName}`);
            }
            const preview = this.buildMergedSkillPreview(skillId, skillRow, skillConfig.getPrefabConfigPreview());
            configNode.destroy();
            return {
                skillId: skillId,
                prefabBundle: prefabBundle,
                prefabPath: prefabPath,
                scriptName: hardcodedScriptName,
                preview: preview,
                prefab: null,
            };
        }
        await this._loadResMgr.loadBundle(prefabBundle);
        const prefab = await this._loadResMgr.loadAsset<Prefab>(prefabPath, Prefab, prefabBundle);
        const prefabNode = instantiate(prefab);
        const skillConfig = this.findSkillConfigComponent(prefabNode, skillId, prefabBundle, prefabPath);
        const preview = this.buildMergedSkillPreview(skillId, skillRow, skillConfig.getPrefabConfigPreview());
        if ((preview.skillId | 0) !== skillId) {
            throw new Error(`[PrefabSkillRuntimeData] 技能 prefab 配置编号不匹配: skillId=${skillId}, previewSkillId=${preview.skillId}, bundle=${prefabBundle}, path=${prefabPath}`);
        }

        const scriptName = this.readScriptName(skillConfig, skillId, prefabBundle, prefabPath);
        prefabNode.destroy();
        return {
            skillId: skillId,
            prefabBundle: prefabBundle,
            prefabPath: prefabPath,
            scriptName: scriptName,
            preview: preview,
            prefab: prefab,
        };
    }

    /** 按已注册脚本名创建硬编码技能组件 */
    private createHardcodedSkillConfigNode(skillId: number, scriptName: string, nodeName: string) {
        const scriptCtor = js.getClassByName(scriptName) as (new () => HardcodedSkillConfig) | null | undefined;
        if (scriptCtor === null || scriptCtor === undefined) {
            throw new Error(`[PrefabSkillRuntimeData] 硬编码技能脚本未注册: skillId=${skillId}, scriptName=${scriptName}`);
        }
        const configNode = new Node(nodeName);
        const skillConfig = configNode.addComponent(scriptCtor);
        skillConfig.initializeSkillConfig(skillId);
        return configNode;
    }

    /** 合并技能表公共字段与技能脚本扩展字段 */
    private buildMergedSkillPreview(
        skillId: number,
        skillRow: NewSkillRow,
        scriptPreview: BattleSkillPrefabConfigPreview,
    ) {
        const skillName = this.readRequiredStringField(skillRow, 'name', SKILL_DATA_TABLE_NAME, `${skillId}`);
        const iconName = this.readRequiredStringField(skillRow, 'iconPath', SKILL_DATA_TABLE_NAME, `${skillId}`);
        const defaultCooldown = this.readRequiredBooleanField(
            skillRow,
            'defaultCooldown',
            SKILL_DATA_TABLE_NAME,
            `${skillId}`,
        );
        const tableDesc = this.readOptionalStringField(skillRow, 'desc');
        const tableDamageByLevel = this.readOptionalNumberArrayField(skillRow, 'damage', skillId);
        const tableCooldownByLevel = this.readOptionalNumberArrayField(skillRow, 'cooldown', skillId);
        const tableAffectedAttrIdList = this.readOptionalNumberArrayField(skillRow, 'attrId', skillId);
        const tableAffectedEntryIdList = this.readOptionalNumberArrayField(skillRow, 'entryIdList', skillId);
        const mergedPreview: BattleSkillPrefabConfigPreview = {
            ...scriptPreview,
            desc: tableDesc.length > 0 ? tableDesc : scriptPreview.desc,
            affectedAttrIdList: tableAffectedAttrIdList ?? scriptPreview.affectedAttrIdList,
            affectedEntryIdList: tableAffectedEntryIdList ?? scriptPreview.affectedEntryIdList,
            damageByLevel: tableDamageByLevel ?? scriptPreview.damageByLevel,
            cooldownByLevel: tableCooldownByLevel ?? scriptPreview.cooldownByLevel,
        };
        const affectedAttrKeyList = this.buildAffectedAttrKeyList(skillId, mergedPreview);
        return {
            ...mergedPreview,
            skillId: skillId,
            skillName: skillName,
            iconPath: `${SKILL_ICON_DIRECTORY}${iconName}`,
            bundleName: SKILL_ICON_BUNDLE_NAME,
            iconBundle: SKILL_ICON_BUNDLE_NAME,
            defaultCooldown: defaultCooldown,
            affectedAttrKeyList: affectedAttrKeyList,
        };
    }

    /** 构建技能受影响基础属性结算键列表 */
    private buildAffectedAttrKeyList(
        skillId: number,
        scriptPreview: BattleSkillPrefabConfigPreview,
    ) {
        const rawAffectedAttrIdList = scriptPreview['affectedAttrIdList'];
        if (rawAffectedAttrIdList === undefined || rawAffectedAttrIdList === null) {
            return [];
        }
        if (!Array.isArray(rawAffectedAttrIdList)) {
            throw new Error(`[PrefabSkillRuntimeData] 技能受影响基础属性字段非法: skillId=${skillId}`);
        }

        /** 技能受影响基础属性编号列表 */
        const affectedAttrIdList: number[] = new Array<number>(rawAffectedAttrIdList.length);
        for (let i = 0; i < rawAffectedAttrIdList.length; i++) {
            const attrId = Number(rawAffectedAttrIdList[i]);
            if (!Number.isSafeInteger(attrId) || attrId < 0) {
                throw new Error(`[PrefabSkillRuntimeData] 技能受影响基础属性编号非法: skillId=${skillId}, index=${i}, value=${rawAffectedAttrIdList[i]}`);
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
                throw new Error(`[PrefabSkillRuntimeData] attributeData 缺少技能受影响基础属性映射: skillId=${skillId}, attributeId=${attrId}`);
            }
            /** 当前属性结算键 */
            const statsKey = String(attributeRow.statsKey).trim();
            if (statsKey.length <= 0) {
                throw new Error(`[PrefabSkillRuntimeData] attributeData 结算键为空: row=${attributeRowKey}, attributeId=${attrId}`);
            }
            affectedAttrKeyList.push(statsKey);
        }
        return affectedAttrKeyList;
    }

    /** 查找技能配置脚本 */
    private findSkillConfigComponent(prefabNode: Node, skillId: number, prefabBundle: string, prefabPath: string) {
        const skillConfig = prefabNode.getComponent(BaseSkillConfig);
        if (skillConfig === null) {
            throw new Error(`[PrefabSkillRuntimeData] 技能 prefab 根节点缺少 BaseSkillConfig 组件: skillId=${skillId}, bundle=${prefabBundle}, path=${prefabPath}`);
        }
        return skillConfig;
    }

    /** 读取技能脚本名 */
    private readScriptName(skillConfig: BaseSkillConfig, skillId: number, prefabBundle: string, prefabPath: string) {
        const ctor = skillConfig.constructor as { name?: string };
        const scriptName = String(ctor.name || '').trim();
        if (scriptName.length <= 0) {
            throw new Error(`[PrefabSkillRuntimeData] 技能脚本名为空: skillId=${skillId}, bundle=${prefabBundle}, path=${prefabPath}`);
        }
        return scriptName;
    }

    /** 读取必填字符串字段 */
    private readRequiredStringField(row: object, fieldName: string, tableName: string, rowKey: string) {
        const rowRecord = row as { [key: string]: unknown };
        const rawValue = rowRecord[fieldName];
        if (rawValue === undefined || rawValue === null) {
            throw new Error(`[PrefabSkillRuntimeData] 配置字段不能为空: table=${tableName}, row=${rowKey}, field=${fieldName}`);
        }
        const stringValue = String(rawValue).trim();
        if (stringValue.length <= 0) {
            throw new Error(`[PrefabSkillRuntimeData] 配置字段不能为空: table=${tableName}, row=${rowKey}, field=${fieldName}`);
        }
        return stringValue;
    }

    /** 读取可选字符串字段 */
    private readOptionalStringField(row: object, fieldName: string) {
        const rowRecord = row as { [key: string]: unknown };
        const rawValue = rowRecord[fieldName];
        if (rawValue === undefined || rawValue === null) {
            return '';
        }
        return String(rawValue).trim();
    }

    /** 读取必填布尔字段 */
    private readRequiredBooleanField(row: object, fieldName: string, tableName: string, rowKey: string) {
        const rowRecord = row as { [key: string]: unknown };
        const rawValue = rowRecord[fieldName];
        if (rawValue === undefined || rawValue === null) {
            throw new Error(`[PrefabSkillRuntimeData] 配置字段不能为空: table=${tableName}, row=${rowKey}, field=${fieldName}`);
        }
        if (typeof rawValue !== 'boolean') {
            throw new Error(`[PrefabSkillRuntimeData] 配置布尔字段非法: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        return rawValue;
    }

    /** 读取可选数值数组字段；未填写时返回 undefined，以便回退预制体配置 */
    private readOptionalNumberArrayField(row: object, fieldName: string, skillId: number) {
        const rowRecord = row as { [key: string]: unknown };
        const rawValue = rowRecord[fieldName];
        if (rawValue === undefined || rawValue === null) {
            return undefined;
        }
        if (typeof rawValue === 'number') {
            if (!Number.isFinite(rawValue)) {
                throw new Error(`[PrefabSkillRuntimeData] 技能表数值字段非法: skillId=${skillId}, field=${fieldName}, value=${rawValue}`);
            }
            return [rawValue];
        }
        if (!Array.isArray(rawValue)) {
            throw new Error(`[PrefabSkillRuntimeData] 技能表数值数组字段非法: skillId=${skillId}, field=${fieldName}`);
        }
        const result: number[] = new Array<number>(rawValue.length);
        for (let i = 0; i < rawValue.length; i++) {
            const value = Number(rawValue[i]);
            if (!Number.isFinite(value)) {
                throw new Error(`[PrefabSkillRuntimeData] 技能表数组项非法: skillId=${skillId}, field=${fieldName}, index=${i}, value=${rawValue[i]}`);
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
            throw new Error(`[PrefabSkillRuntimeData] 配置键不是整数: table=${tableName}, row=${rowKey}, field=${fieldName}`);
        }
        if (mustBePositive) {
            if (keyId <= 0) {
                throw new Error(`[PrefabSkillRuntimeData] 配置键必须大于0: table=${tableName}, row=${rowKey}, field=${fieldName}`);
            }
        } else if (keyId < 0) {
            throw new Error(`[PrefabSkillRuntimeData] 配置键不能小于0: table=${tableName}, row=${rowKey}, field=${fieldName}`);
        }
        return keyId;
    }

    /** 确保实例已初始化 */
    private ensureReady() {
        if (!this._isReady) {
            throw new Error('[PrefabSkillRuntimeData] prefab 技能定义尚未初始化，请先调用 ensureInitialized()');
        }
    }
}
