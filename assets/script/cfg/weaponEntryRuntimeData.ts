import { DataConfig } from './dataConfig';
import { buildEndlessWeaponDescription } from './endlessEntryGrowth';

/** 暂停开放进化词条，保留配置与旧存档兼容能力 */
export const WEAPON_ADVANCE_ENABLED: boolean = false;

/** 武器词条原始配置 */
interface WeaponOptionRow {
    /** 武器词条编号 */
    optionId: number;
    /** 词条类型 */
    optionType: 'attribute' | 'weapon' | 'instant';
    /** 武器词条稳定键 */
    entryKey: string;
    /** 武器词条名称 */
    name: string;
    /** 图标路径 */
    icon: string;
    /** 当前等级 */
    level: number;
    /** 当前等级权重 */
    weight: number;
    /** 当前等级描述 */
    desc: string;
    /** 关联技能编号 */
    skillId: number;
    /** 是否默认解锁 */
    defaultUnlocked: boolean;
}

/** 武器进化原始配置 */
interface WeaponAdvanceRow extends Omit<WeaponOptionRow, 'level' | 'weight' | 'desc'> {
    /** 进化等级列表 */
    level: number[];
    /** 进化权重列表 */
    weight: number[];
    /** 进化说明 */
    desc?: string;
    /** 来源武器词条编号 */
    sourceWeaponId: number;
    /** 进化依赖属性词条编号列表 */
    requiredOptionIds: number[];
}

/** 武器词条等级运行时数据 */
export interface WeaponEntryLevelRuntime {
    /** 武器词条编号 */
    entryId: number;
    /** 武器词条名称 */
    name: string;
    /** 当前等级描述 */
    desc: string;
    /** 等级 */
    level: number;
    /** 图标所在 bundle */
    bundle: string;
    /** 图标路径 */
    icon: string;
    /** 当前等级权重 */
    weight: number;
    /** 关联技能编号 */
    skillId: number;
    /** 是否进化词条 */
    isAdvance: boolean;
    /** 来源武器词条编号 */
    sourceWeaponEntryId: number;
    /** 来源武器技能编号 */
    sourceWeaponSkillId: number;
    /** 进化依赖属性词条编号列表 */
    requiredOptionIds: number[];
}

/** 武器词条运行时数据 */
export interface WeaponEntryRuntime {
    /** 武器词条编号 */
    entryId: number;
    /** 武器词条稳定键 */
    key: string;
    /** 武器词条名称 */
    name: string;
    /** 最大等级 */
    maxLevel: number;
    /** 关联技能编号 */
    skillId: number;
    /** 是否进化词条 */
    isAdvance: boolean;
    /** 是否默认解锁 */
    defaultUnlocked: boolean;
    /** 来源武器词条编号 */
    sourceWeaponEntryId: number;
    /** 来源武器技能编号 */
    sourceWeaponSkillId: number;
    /** 进化依赖属性词条编号列表 */
    requiredOptionIds: number[];
    /** 等级配置列表 */
    levelList: WeaponEntryLevelRuntime[];
    /** 等级配置索引 */
    levelMap: Map<number, WeaponEntryLevelRuntime>;
}

export class WeaponEntryRuntimeData {
    /** 无尽允许基础武器继续升级，进化规则仍沿用原配置。 */
    public getWeaponEntryLevelRuntime(entryId: number, level: number, endless = false) {
        /** 当前武器与原满级模板。 */
        const runtime = this.getWeaponEntryRuntime(entryId);
        if (endless && !runtime.isAdvance && level > runtime.maxLevel) {
            if (!Number.isSafeInteger(level)) throw new Error(`[WeaponEntryRuntimeData] 无尽武器等级非法: ${level}`);
            return { ...runtime.levelMap.get(runtime.maxLevel), level,
                desc: buildEndlessWeaponDescription(runtime.skillId, level - runtime.maxLevel) };
        }
        return runtime.levelMap.get(level);
    }
    /** 配置表缓存中心 */
    private _dataConfig: DataConfig;

    /** 是否已完成整理 */
    private _isReady = false;

    /** 武器词条运行时索引 */
    private _weaponEntryRuntimeMap: Map<number, WeaponEntryRuntime> = new Map();

    /** 按技能编号索引武器词条运行时 */
    private _weaponEntryRuntimeMapBySkillId: Map<number, WeaponEntryRuntime> = new Map();

    /** 按武器词条编号分组的等级运行时索引 */
    private _weaponEntryLevelRuntimeMapByEntryId: Map<number, WeaponEntryLevelRuntime[]> = new Map();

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

    /** 获取单个武器词条运行时数据 */
    public getWeaponEntryRuntime(entryId: number) {
        this.ensureReady();

        const safeEntryId = entryId | 0;
        const weaponEntryRuntime = this._weaponEntryRuntimeMap.get(safeEntryId);
        if (!weaponEntryRuntime) {
            throw new Error(`[WeaponEntryRuntimeData] 武器词条运行时数据不存在: entryId=${safeEntryId}`);
        }
        return weaponEntryRuntime;
    }

    /** 按技能编号获取武器词条运行时数据 */
    public getWeaponEntryRuntimeBySkillId(skillId: number) {
        this.ensureReady();

        const safeSkillId = skillId | 0;
        const weaponEntryRuntime = this._weaponEntryRuntimeMapBySkillId.get(safeSkillId);
        if (!weaponEntryRuntime) {
            throw new Error(`[WeaponEntryRuntimeData] 技能关联的武器词条运行时数据不存在: skillId=${safeSkillId}`);
        }
        return weaponEntryRuntime;
    }

    /** 按技能编号查找武器词条运行时数据 */
    public findWeaponEntryRuntimeBySkillId(skillId: number) {
        this.ensureReady();

        const safeSkillId = skillId | 0;
        const weaponEntryRuntime = this._weaponEntryRuntimeMapBySkillId.get(safeSkillId);
        if (weaponEntryRuntime === undefined) {
            return null;
        }
        return weaponEntryRuntime;
    }

    /** 获取全部武器词条运行时列表 */
    public get weaponEntryRuntimeList() {
        this.ensureReady();
        return Array.from(this._weaponEntryRuntimeMap.values());
    }

    /** 构建完整运行时缓存 */
    private buildRuntimeData() {
        /** 统一词条配置表 */
        const optionTable = this._dataConfig.getTable<Record<string, WeaponOptionRow>>('optionData');
        /** 武器词条配置表 */
        const weaponOptionTable: Record<string, WeaponOptionRow> = Object.create(null);
        for (const optionRowKey of Object.keys(optionTable)) {
            /** 当前词条配置 */
            const optionRow = optionTable[optionRowKey];
            if (optionRow.optionType === 'weapon') {
                weaponOptionTable[optionRowKey] = optionRow;
            } else if (optionRow.optionType !== 'attribute' && optionRow.optionType !== 'instant') {
                throw new Error(`[WeaponEntryRuntimeData] 词条类型非法: row=${optionRowKey}, optionType=${optionRow.optionType}`);
            }
        }
        const weaponAdvanceTable = this._dataConfig.getTable<Record<string, WeaponAdvanceRow>>('weaponAdvanceData');
        const mergedWeaponOptionTable = this.buildMergedWeaponOptionTable(weaponOptionTable, weaponAdvanceTable);
        this._weaponEntryLevelRuntimeMapByEntryId = this.buildWeaponEntryLevelRuntimeMapByEntryId(mergedWeaponOptionTable);
        this._weaponEntryRuntimeMap = this.buildWeaponEntryRuntimeMap(mergedWeaponOptionTable, this._weaponEntryLevelRuntimeMapByEntryId);
        this._weaponEntryRuntimeMapBySkillId = this.buildWeaponEntryRuntimeMapBySkillId(this._weaponEntryRuntimeMap);
    }

    /** 合并普通武器词条与进化武器词条配置 */
    private buildMergedWeaponOptionTable(
        weaponOptionTable: Record<string, WeaponOptionRow>,
        weaponAdvanceTable: Record<string, WeaponAdvanceRow>,
    ) {
        const mergedWeaponOptionTable: Record<string, WeaponOptionRow | WeaponAdvanceRow> = Object.create(null);
        const weaponOptionRowKeyList = Object.keys(weaponOptionTable);
        for (let i = 0; i < weaponOptionRowKeyList.length; i++) {
            const optionRowKey = weaponOptionRowKeyList[i];
            mergedWeaponOptionTable[optionRowKey] = weaponOptionTable[optionRowKey];
        }

        const weaponAdvanceRowKeyList = Object.keys(weaponAdvanceTable);
        for (let i = 0; i < weaponAdvanceRowKeyList.length; i++) {
            const advanceRowKey = weaponAdvanceRowKeyList[i];
            if (mergedWeaponOptionTable[advanceRowKey] !== undefined) {
                throw new Error(`[WeaponEntryRuntimeData] 武器进化配置行编号重复: row=${advanceRowKey}`);
            }
            mergedWeaponOptionTable[advanceRowKey] = weaponAdvanceTable[advanceRowKey];
        }
        return mergedWeaponOptionTable;
    }

    /** 构建武器词条等级运行时索引 */
    private buildWeaponEntryLevelRuntimeMapByEntryId(
        weaponOptionTable: Record<string, WeaponOptionRow | WeaponAdvanceRow>,
    ) {
        const weaponEntryLevelRuntimeMapByEntryId: Map<number, WeaponEntryLevelRuntime[]> = new Map();
        const optionRowKeyList = Object.keys(weaponOptionTable);
        optionRowKeyList.sort((left, right) => this.readWeaponOptionSortValue(left) - this.readWeaponOptionSortValue(right));
        for (let i = 0; i < optionRowKeyList.length; i++) {
            const optionRowKey = optionRowKeyList[i];
            const optionRow = weaponOptionTable[optionRowKey];
            const entryId = this.parseRequiredNumber(this.isAdvanceWeaponRow(optionRow) ? optionRowKey : optionRow.optionId, 'optionData', optionRowKey, true, 'optionId');
            const name = this.parseRequiredString(optionRow.name, 'optionData', optionRowKey, 'name');
            /** 图标所在分包 */
            const bundle = 'common';
            if (Object.prototype.hasOwnProperty.call(optionRow, 'bundle')) {
                throw new Error(`[WeaponEntryRuntimeData] 武器词条配置不再使用 bundle 字段: row=${optionRowKey}`);
            }
            /** 图标路径 */
            const iconName = this.parseRequiredString(optionRow.icon, 'optionData', optionRowKey, 'icon');
            if (iconName.indexOf('/') >= 0) {
                throw new Error(`[WeaponEntryRuntimeData] 武器词条图标只需配置文件名: row=${optionRowKey}, icon=${iconName}`);
            }
            const icon = `icon/${iconName}`;
            const skillId = this.parseRequiredNumber(optionRow.skillId, 'optionData', optionRowKey, true, 'skillId');
            const isAdvance = this.isAdvanceWeaponRow(optionRow);
            const levelList = isAdvance ? this.parseRequiredNumberArray(optionRow.level, 'weaponAdvanceData', optionRowKey, 'level', true) : [this.parseRequiredNumber(optionRow.level, 'optionData', optionRowKey, true, 'level')];
            const weightList = isAdvance ? this.parseRequiredNumberArray(optionRow.weight, 'weaponAdvanceData', optionRowKey, 'weight', true) : [this.parseRequiredNumber(optionRow.weight, 'optionData', optionRowKey, true, 'weight')];
            const sourceWeaponEntryId = isAdvance
                ? this.parseRequiredNumber(optionRow.sourceWeaponId, 'weaponAdvanceData', optionRowKey, true, 'sourceWeaponId')
                : 0;
            const requiredOptionIds = isAdvance
                ? this.parseRequiredNumberArray(optionRow.requiredOptionIds, 'weaponAdvanceData', optionRowKey, 'requiredOptionIds', true)
                : [];
            const sourceWeaponSkillId = isAdvance
                ? this.readSourceWeaponSkillId(sourceWeaponEntryId, weaponOptionTable, optionRowKey)
                : 0;
            if (weightList.length < levelList.length) {
                throw new Error(`[WeaponEntryRuntimeData] 权重数量不足: table=optionData, row=${optionRowKey}, level.length=${levelList.length}, weight.length=${weightList.length}`);
            }
            let weaponEntryLevelRuntimeList = weaponEntryLevelRuntimeMapByEntryId.get(entryId);
            if (weaponEntryLevelRuntimeList === undefined) {
                weaponEntryLevelRuntimeList = [];
                weaponEntryLevelRuntimeMapByEntryId.set(entryId, weaponEntryLevelRuntimeList);
            }
            for (let j = 0; j < levelList.length; j++) {
                const level = levelList[j];
                const expectedLevel = weaponEntryLevelRuntimeList.length + 1;
                if (level !== expectedLevel) {
                    throw new Error(`[WeaponEntryRuntimeData] 武器词条等级不连续: table=optionData, row=${optionRowKey}, level=${level}, expectedLevel=${expectedLevel}`);
                }

                weaponEntryLevelRuntimeList.push({
                    entryId: entryId,
                    name: name,
                    desc: isAdvance ? '' : this.parseRequiredString(optionRow.desc, 'optionData', optionRowKey, 'desc'),
                    level: level,
                    bundle: bundle,
                    icon: icon,
                    weight: weightList[j],
                    skillId: skillId,
                    isAdvance: isAdvance,
                    sourceWeaponEntryId: sourceWeaponEntryId,
                    sourceWeaponSkillId: sourceWeaponSkillId,
                    requiredOptionIds: requiredOptionIds.slice(),
                });
            }

        }

        return weaponEntryLevelRuntimeMapByEntryId;
    }

    /** 构建武器词条运行时索引 */
    private buildWeaponEntryRuntimeMap(
        weaponOptionTable: Record<string, WeaponOptionRow | WeaponAdvanceRow>,
        weaponEntryLevelRuntimeMapByEntryId: Map<number, WeaponEntryLevelRuntime[]>,
    ) {
        const weaponEntryRuntimeMap: Map<number, WeaponEntryRuntime> = new Map();
        const optionRowKeyList = Object.keys(weaponOptionTable);
        optionRowKeyList.sort((left, right) => this.readWeaponOptionSortValue(left) - this.readWeaponOptionSortValue(right));
        for (let i = 0; i < optionRowKeyList.length; i++) {
            const optionRowKey = optionRowKeyList[i];
            const optionRow = weaponOptionTable[optionRowKey];
            const entryId = this.parseRequiredNumber(this.isAdvanceWeaponRow(optionRow) ? optionRowKey : optionRow.optionId, 'optionData', optionRowKey, true, 'optionId');
            if (weaponEntryRuntimeMap.has(entryId)) {
                continue;
            }
            const weaponEntryLevelRuntimeList = weaponEntryLevelRuntimeMapByEntryId.get(entryId);
            if (!weaponEntryLevelRuntimeList) {
                throw new Error(`[WeaponEntryRuntimeData] 武器词条等级配置不存在: table=optionData, entryId=${entryId}`);
            }

            const entryKey = this.parseRequiredString(optionRow.entryKey, 'optionData', optionRowKey, 'entryKey');
            /** 是否进化词条 */
            const isAdvance = this.isAdvanceWeaponRow(optionRow);
            /** 是否默认解锁 */
            const defaultUnlocked = isAdvance
                ? false
                : this.parseRequiredBoolean(optionRow.defaultUnlocked, 'optionData', optionRowKey, 'defaultUnlocked');
            const levelMap: Map<number, WeaponEntryLevelRuntime> = new Map();
            for (let j = 0; j < weaponEntryLevelRuntimeList.length; j++) {
                const weaponEntryLevelRuntime = weaponEntryLevelRuntimeList[j];
                levelMap.set(weaponEntryLevelRuntime.level, weaponEntryLevelRuntime);
            }

            const firstLevelRuntime = weaponEntryLevelRuntimeList[0];
            const maxLevel = weaponEntryLevelRuntimeList[weaponEntryLevelRuntimeList.length - 1].level;
            weaponEntryRuntimeMap.set(entryId, {
                entryId: entryId,
                key: entryKey,
                name: firstLevelRuntime.name,
                maxLevel: maxLevel,
                skillId: firstLevelRuntime.skillId,
                isAdvance: firstLevelRuntime.isAdvance,
                defaultUnlocked: defaultUnlocked,
                sourceWeaponEntryId: firstLevelRuntime.sourceWeaponEntryId,
                sourceWeaponSkillId: firstLevelRuntime.sourceWeaponSkillId,
                requiredOptionIds: firstLevelRuntime.requiredOptionIds.slice(),
                levelList: weaponEntryLevelRuntimeList,
                levelMap: levelMap,
            });
        }
        return weaponEntryRuntimeMap;
    }

    /** 构建按技能编号反查武器词条的索引 */
    private buildWeaponEntryRuntimeMapBySkillId(weaponEntryRuntimeMap: Map<number, WeaponEntryRuntime>) {
        const weaponEntryRuntimeMapBySkillId: Map<number, WeaponEntryRuntime> = new Map();
        const weaponEntryRuntimeList = Array.from(weaponEntryRuntimeMap.values());
        for (let i = 0; i < weaponEntryRuntimeList.length; i++) {
            const weaponEntryRuntime = weaponEntryRuntimeList[i];
            const skillId = weaponEntryRuntime.skillId | 0;
            if (weaponEntryRuntimeMapBySkillId.has(skillId)) {
                throw new Error(`[WeaponEntryRuntimeData] 技能编号重复关联多个武器词条: skillId=${skillId}, entryId=${weaponEntryRuntime.entryId}`);
            }
            weaponEntryRuntimeMapBySkillId.set(skillId, weaponEntryRuntime);
        }
        return weaponEntryRuntimeMapBySkillId;
    }

    /** 判断当前配置行是否为进化武器 */
    private isAdvanceWeaponRow(optionRow: WeaponOptionRow | WeaponAdvanceRow): optionRow is WeaponAdvanceRow {
        return Object.prototype.hasOwnProperty.call(optionRow, 'sourceWeaponId');
    }

    /** 解析必填布尔字段 */
    private parseRequiredBoolean(rawValue: unknown, tableName: string, rowKey: string, fieldName: string) {
        if (typeof rawValue !== 'boolean') {
            throw new Error(`[WeaponEntryRuntimeData] 配置字段必须是布尔值: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        return rawValue;
    }

    /** 读取武器词条配置排序值 */
    private readWeaponOptionSortValue(optionRowKey: string) {
        return this.parseRequiredNumber(optionRowKey, 'optionData', optionRowKey, true, 'optionId');
    }

    /** 读取来源武器技能编号 */
    private readSourceWeaponSkillId(
        sourceWeaponEntryId: number,
        weaponOptionTable: Record<string, WeaponOptionRow | WeaponAdvanceRow>,
        rowKey: string,
    ) {
        for (const sourceWeaponRowKey of Object.keys(weaponOptionTable)) {
            /** 来源武器配置 */
            const sourceWeaponRow = weaponOptionTable[sourceWeaponRowKey];
            if (!this.isAdvanceWeaponRow(sourceWeaponRow) && sourceWeaponRow.optionId === sourceWeaponEntryId) {
                return this.parseRequiredNumber(sourceWeaponRow.skillId, 'optionData', sourceWeaponRowKey, true, 'skillId');
            }
        }
        throw new Error(`[WeaponEntryRuntimeData] 进化来源武器不存在: row=${rowKey}, sourceWeaponId=${sourceWeaponEntryId}`);
    }

    /** 解析必填数字数组字段 */
    private parseRequiredNumberArray(
        rawValue: unknown,
        tableName: string,
        rowKey: string,
        fieldName: string,
        mustBePositive: boolean,
    ) {
        if (!Array.isArray(rawValue)) {
            throw new Error(`[WeaponEntryRuntimeData] 配置字段不是数组: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        if (rawValue.length <= 0) {
            throw new Error(`[WeaponEntryRuntimeData] 配置数组不能为空: table=${tableName}, row=${rowKey}, field=${fieldName}`);
        }

        const numberList: number[] = [];
        for (let i = 0; i < rawValue.length; i++) {
            numberList.push(this.parseRequiredNumber(rawValue[i], tableName, rowKey, mustBePositive, `${fieldName}[${i}]`));
        }
        return numberList;
    }

    /** 解析必填数字字段 */
    private parseRequiredNumber(
        rawValue: unknown,
        tableName: string,
        rowKey: string,
        mustBePositive: boolean,
        fieldName: string,
    ) {
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[WeaponEntryRuntimeData] 配置字段不是数字: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        if (mustBePositive && numberValue <= 0) {
            throw new Error(`[WeaponEntryRuntimeData] 配置字段必须大于0: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${numberValue}`);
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
        if (typeof rawValue !== 'string') {
            throw new Error(`[WeaponEntryRuntimeData] 配置字段不是字符串: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        const stringValue = rawValue.trim();
        if (stringValue.length <= 0) {
            throw new Error(`[WeaponEntryRuntimeData] 配置字段不能为空字符串: table=${tableName}, row=${rowKey}, field=${fieldName}`);
        }
        return stringValue;
    }

    /** 确保当前实例已完成整理 */
    private ensureReady() {
        if (!this._isReady) {
            throw new Error('[WeaponEntryRuntimeData] 运行时数据尚未初始化，请先调用 ensureInitialized()');
        }
    }
}
