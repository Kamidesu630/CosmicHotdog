import { DataConfig } from './dataConfig';
import { EquipmentRow } from '../model/equipmentData';

/** 品质成长配置，品质编号来自 JSON 顶层键，对应 Excel 的 id */
export interface EquipmentGrowthRow {
    /** 当前品质最高强化等级 */
    maxLevel: number;
    /** 品质基础属性倍率，战力由最终属性评分 */
    attributeRate: number;
    /** 每一级强化的线性成长率 */
    enhanceRate: number;
    /** 装备一级升到二级的金币成本 */
    costBase: number;
    /** 强化金币成本的指数增长倍率 */
    costRate: number;
}

/** 按品质缓存的成长配置 */
export interface EquipmentGrowthRuntime extends EquipmentGrowthRow {
    /** 品质编号 */
    grade: number;
}

/** 装备品质成长配置整理器，仅在初始化时校验，不计算或修改玩家装备 */
export class EquipmentGrowthData {
    /** 品质配置缓存 */
    private _growthMap = new Map<number, EquipmentGrowthRuntime>();
    /** 是否完成配置初始化 */
    private _isReady = false;

    constructor(
        /** 项目已有的统一配置缓存 */
        private readonly _dataConfig: DataConfig,
    ) {}

    /** 加载并校验品质倍率与装备初始强化等级 */
    public async ensureInitialized(): Promise<void> {
        if (this._isReady) {
            return;
        }
        await this._dataConfig.ensureLoaded();
        /** 原始品质配置 */
        const table = this._dataConfig.getTable<Record<string, EquipmentGrowthRow>>('equipmentGrowthData');
        /** 本次校验完成后统一发布的缓存 */
        const growthMap = new Map<number, EquipmentGrowthRuntime>();
        for (const rowKey of Object.keys(table)) {
            /** 品质编号 */
            const grade = Number(rowKey);
            /** 当前品质成长配置 */
            const row = table[rowKey];
            if (!Number.isInteger(grade) || grade < 1 || grade > 5 || String(grade) !== rowKey || growthMap.has(grade)) {
                throw new Error(`[EquipmentGrowthData] 品质编号非法或重复: grade=${rowKey}`);
            }
            if (!Number.isSafeInteger(row.maxLevel) || row.maxLevel < 1 ||
                !Number.isFinite(row.attributeRate) || row.attributeRate <= 0 ||
                !Number.isFinite(row.enhanceRate) || row.enhanceRate < 0 ||
                !Number.isFinite(row.costBase) || row.costBase < 0 ||
                !Number.isFinite(row.costRate) || row.costRate < 1) {
                throw new Error(`[EquipmentGrowthData] 品质成长配置非法: grade=${grade}`);
            }
            growthMap.set(grade, { ...row, grade });
        }
        /** 校验五档品质配置完整，缺失时明确报错 */
        for (let grade = 1; grade <= 5; grade++) {
            if (!growthMap.has(grade)) {
                throw new Error(`[EquipmentGrowthData] 品质成长配置缺失: grade=${grade}`);
            }
        }
        /** 原始装备静态配置 */
        const equipmentTable = this._dataConfig.getTable<Record<string, EquipmentRow>>('equipmentData');
        for (const itemId of Object.keys(equipmentTable)) {
            /** 当前装备的默认品质和强化等级 */
            const row = equipmentTable[itemId];
            /** 装备默认品质对应的成长配置 */
            const growth = growthMap.get(row.grade);
            if (growth === undefined || !Number.isSafeInteger(row.initEnhanceLevel) ||
                row.initEnhanceLevel < 1 || row.initEnhanceLevel > growth.maxLevel) {
                throw new Error(`[EquipmentGrowthData] 装备初始品质或强化等级非法: itemId=${itemId}, grade=${row.grade}, initEnhanceLevel=${row.initEnhanceLevel}`);
            }
        }
        this._growthMap = growthMap;
        this._isReady = true;
    }

    /** 获取指定品质的成长参数，未初始化或缺失配置直接报错 */
    public getGrowth(grade: number) {
        if (!this._isReady) {
            throw new Error('[EquipmentGrowthData] 成长配置尚未初始化');
        }
        /** 当前品质成长配置 */
        const growth = this._growthMap.get(grade);
        if (growth === undefined) {
            throw new Error(`[EquipmentGrowthData] 品质成长配置不存在: grade=${grade}`);
        }
        return growth;
    }
}
