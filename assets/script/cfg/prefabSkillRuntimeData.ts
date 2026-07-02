import { instantiate, Node, Prefab } from 'cc';
import { LoadResMgr } from '../framework/manager/loadResMgr';
import { DataConfig } from './dataConfig';
import { BattleSkillPrefabConfigPreview } from '../game/battle/systems/battleSkillSystem/battleSkillTypes';
import { BaseSkillConfig } from '../game/battle/systems/battleSkillSystem/skill/baseSkillConfig';
import '../game/battle/systems/battleSkillSystem/skill/registerSkillConfigScripts';

/** 新技能索引原始配置 */
interface NewSkillRow {
    /** 技能编号 */
    skillId: number;
    /** 技能预制体分包 */
    prefabBundle: string;
    /** 技能预制体路径 */
    prefabPath: string;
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
    prefab: Prefab;
}

/** prefab 技能定义缓存中心 */
export class PrefabSkillRuntimeData {
    /** 配置表缓存中心 */
    private _dataConfig: DataConfig;

    /** 资源加载器 */
    private _loadResMgr: LoadResMgr;

    /** 是否已完成初始化 */
    private _isReady = false;

    /** 技能定义索引 */
    private _skillDefinitionMap: Map<number, PrefabSkillDefinitionRuntime> = new Map();

    constructor(dataConfig: DataConfig, loadResMgr: LoadResMgr) {
        this._dataConfig = dataConfig;
        this._loadResMgr = loadResMgr;
    }

    /** 确保 prefab 技能定义缓存完成 */
    public async ensureInitialized() {
        if (this._isReady) {
            return;
        }

        await this._dataConfig.ensureLoaded();
        this._skillDefinitionMap = await this.buildSkillDefinitionMap();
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

    /** 获取全部 prefab 技能定义索引 */
    public get skillDefinitionMap() {
        this.ensureReady();
        return this._skillDefinitionMap;
    }

    /** 构建 prefab 技能定义索引 */
    private async buildSkillDefinitionMap() {
        const newSkillTable = this._dataConfig.getTable<Record<string, NewSkillRow>>('newSkillData');
        const skillDefinitionMap: Map<number, PrefabSkillDefinitionRuntime> = new Map();
        const skillRowKeyList = Object.keys(newSkillTable);
        for (let i = 0; i < skillRowKeyList.length; i++) {
            const skillRowKey = skillRowKeyList[i];
            const skillRow = newSkillTable[skillRowKey];
            const skillId = this.readRequiredNumberField(skillRow, 'skillId', 'newSkillData', skillRowKey);
            if (skillDefinitionMap.has(skillId)) {
                throw new Error(`[PrefabSkillRuntimeData] 技能编号重复: table=newSkillData, row=${skillRowKey}, skillId=${skillId}`);
            }

            const prefabBundle = this.readRequiredStringField(skillRow, 'prefabBundle', 'newSkillData', skillRowKey);
            const prefabPath = this.readRequiredStringField(skillRow, 'prefabPath', 'newSkillData', skillRowKey);
            const skillDefinition = await this.loadSkillDefinition(skillId, prefabBundle, prefabPath);
            skillDefinitionMap.set(skillId, skillDefinition);
        }
        return skillDefinitionMap;
    }

    /** 加载单个技能定义 */
    private async loadSkillDefinition(skillId: number, prefabBundle: string, prefabPath: string) {
        await this._loadResMgr.loadBundle(prefabBundle);
        const prefab = await this._loadResMgr.loadAsset<Prefab>(prefabPath, Prefab, prefabBundle);
        const prefabNode = instantiate(prefab);
        const skillConfig = this.findSkillConfigComponent(prefabNode, skillId, prefabBundle, prefabPath);
        const preview = skillConfig.buildPrefabConfigPreview();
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

    /** 读取必填数字字段 */
    private readRequiredNumberField(row: object, fieldName: string, tableName: string, rowKey: string) {
        const rowRecord = row as { [key: string]: unknown };
        const rawValue = rowRecord[fieldName];
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[PrefabSkillRuntimeData] 配置字段不是数字: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        return numberValue | 0;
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

    /** 确保实例已初始化 */
    private ensureReady() {
        if (!this._isReady) {
            throw new Error('[PrefabSkillRuntimeData] prefab 技能定义尚未初始化，请先调用 ensureInitialized()');
        }
    }
}
