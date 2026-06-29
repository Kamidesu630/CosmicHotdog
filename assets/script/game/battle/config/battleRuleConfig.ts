import { DataConfig } from '../../../cfg/dataConfig';

/** 词条槽固定总上限 */
export const BATTLE_ENTRY_SLOT_CAPACITY: number = 6;

/** 武器槽固定总上限 */
export const BATTLE_WEAPON_SLOT_CAPACITY: number = 5;

/** 默认属性词条池组编号 */
const DEFAULT_OPTION_GROUP_ID: number = 1;

/** 默认武器词条池组编号 */
const DEFAULT_WEAPON_GROUP_ID: number = 1;

/** 词条池配置行 */
interface OptionGroupRow {
    /** 词条池名称 */
    name: string;
    /** 词条编号列表 */
    optionIds: number[];
}

/** 战斗规则配置 */
export class BattleRuleConfig {
    /** 配置表缓存中心 */
    private _dataConfig: DataConfig;

    /** 是否已完成初始化 */
    private _isReady: boolean = false;

    /** 默认可用属性词条池 */
    private _defaultAvailableEntryIdList: number[] = [];

    /** 默认可用武器词条池 */
    private _defaultAvailableWeaponEntryIdList: number[] = [];

    constructor(dataConfig: DataConfig) {
        this._dataConfig = dataConfig;
    }

    /** 确保规则配置初始化完成 */
    public async ensureInitialized() {
        if (this._isReady) {
            return;
        }
        await this._dataConfig.ensureLoaded();
        this.buildRuntimeData();
        this._isReady = true;
    }

    /** 获取默认可用属性词条池 */
    public getDefaultAvailableEntryIdList() {
        this.ensureReady();
        return this._defaultAvailableEntryIdList.slice();
    }

    /** 获取默认可用武器词条池 */
    public getDefaultAvailableWeaponEntryIdList() {
        this.ensureReady();
        return this._defaultAvailableWeaponEntryIdList.slice();
    }

    /** 构建运行时配置 */
    private buildRuntimeData() {
        /** 属性词条池配置表 */
        const optionGroupTable = this._dataConfig.getTable<Record<string, OptionGroupRow>>('optionGroupData');
        /** 武器词条池配置表 */
        const weaponGroupTable = this._dataConfig.getTable<Record<string, OptionGroupRow>>('weaponGroupData');
        this._defaultAvailableEntryIdList = this.readOptionIdList(optionGroupTable, DEFAULT_OPTION_GROUP_ID, 'optionGroupData');
        this._defaultAvailableWeaponEntryIdList = this.readOptionIdList(weaponGroupTable, DEFAULT_WEAPON_GROUP_ID, 'weaponGroupData');
    }

    /** 读取指定池组的词条编号列表 */
    private readOptionIdList(
        groupTable: Record<string, OptionGroupRow>,
        groupId: number,
        tableName: string,
    ) {
        /** 当前池组配置 */
        const groupRow = groupTable[String(groupId)];
        if (groupRow === undefined) {
            throw new Error(`[BattleRuleConfig] 词条池组不存在: table=${tableName}, groupId=${groupId}`);
        }
        if (!Array.isArray(groupRow.optionIds)) {
            throw new Error(`[BattleRuleConfig] 词条池编号列表非法: table=${tableName}, groupId=${groupId}`);
        }

        /** 词条编号列表 */
        const optionIdList: number[] = [];
        for (let i = 0; i < groupRow.optionIds.length; i++) {
            /** 当前词条编号 */
            const optionId = Number(groupRow.optionIds[i]);
            if (!Number.isFinite(optionId) || optionId <= 0) {
                throw new Error(`[BattleRuleConfig] 词条池编号非法: table=${tableName}, groupId=${groupId}, index=${i}, optionId=${groupRow.optionIds[i]}`);
            }
            optionIdList.push(optionId | 0);
        }
        return optionIdList;
    }

    /** 确保已完成初始化 */
    private ensureReady() {
        if (!this._isReady) {
            throw new Error('[BattleRuleConfig] 规则配置尚未初始化，请先调用 ensureInitialized()');
        }
    }
}
