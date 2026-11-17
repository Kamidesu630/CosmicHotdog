import { DataConfig } from './dataConfig';
import { EquipmentRow } from '../model/equipmentData';

/** 品质成长配置，品质编号来自 JSON 顶层键，对应 Excel 的 id */
export interface EquipmentGrowthRow {
    /** 当前品质最高强化等级 */
    maxLevel: number;
    /** 品质基础属性倍率，战力由最终属性评分 */
    attributeRate: number;
    /** 每一级强化按当前完整精度属性计算的成长率 */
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

/** 所有装备共用的强化材料规则 */
interface EquipmentEnhanceMaterialRow {
    /** 消耗品表中的材料编号 */
    itemId: number;
    /** 开始消耗材料的目标等级，包含该等级 */
    startLevel: number;
    /** 材料消耗的二次项系数 */
    quadraticRate: number;
    /** 材料消耗的一次项系数 */
    linearRate: number;
}

/** 当次强化的一项费用，金币使用物品编号501 */
export interface EquipmentEnhanceCost {
    /** 消耗物品编号 */
    itemId: number;
    /** 本次消耗数量 */
    count: number;
}

/** 装备品质成长配置整理器，仅在初始化时校验，不计算或修改玩家装备 */
export class EquipmentGrowthData {
    /** 品质配置缓存 */
    private _growthMap = new Map<number, EquipmentGrowthRuntime>();
    /** 初始化完成后复用的强化材料规则 */
    private _materialRules: EquipmentEnhanceMaterialRow[] = [];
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
        /** 材料规则原表 */
        const materialTable = this._dataConfig.getTable<Record<string, EquipmentEnhanceMaterialRow>>('equipmentEnhanceMaterialData');
        /** 材料关联的消耗品配置 */
        const consumableTable = this._dataConfig.getTable<Record<string, { itemType: string; itemPath: string }>>('consumableData');
        /** 校验完成后统一发布的材料规则 */
        const materialRules: EquipmentEnhanceMaterialRow[] = [];
        /** 同一种材料只能配置一条规则，避免重复扣除 */
        const materialIds = new Set<number>();
        for (const [ruleId, rule] of Object.entries(materialTable)) {
            /** 规则引用的材料配置 */
            const material = consumableTable[rule.itemId];
            if (!Number.isSafeInteger(Number(ruleId)) || Number(ruleId) <= 0 || String(Number(ruleId)) !== ruleId ||
                !Number.isSafeInteger(rule.itemId) || rule.itemId <= 0 || materialIds.has(rule.itemId) ||
                !Number.isSafeInteger(rule.startLevel) || rule.startLevel < 2 ||
                !Number.isFinite(rule.quadraticRate) || rule.quadraticRate < 0 ||
                !Number.isFinite(rule.linearRate) || rule.linearRate < 0 ||
                material === undefined || material.itemType !== 'enhanceMat' ||
                typeof material.itemPath !== 'string' || material.itemPath.trim().length === 0) {
                throw new Error(`[EquipmentGrowthData] 强化材料规则非法: ruleId=${ruleId}, itemId=${rule.itemId}`);
            }
            materialIds.add(rule.itemId);
            materialRules.push({ ...rule });
        }
        if (materialRules.length === 0) throw new Error('[EquipmentGrowthData] 强化材料规则缺失');
        this._materialRules = materialRules;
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

    /** 按目标等级计算当次材料费用，未达到材料起始等级时不消耗 */
    public getEnhanceMaterialCosts(targetLevel: number) {
        if (!this._isReady) throw new Error('[EquipmentGrowthData] 成长配置尚未初始化');
        if (!Number.isSafeInteger(targetLevel) || targetLevel < 1) {
            throw new Error(`[EquipmentGrowthData] 强化目标等级非法: targetLevel=${targetLevel}`);
        }
        /** 仅包含本次实际需要的材料 */
        const costs: EquipmentEnhanceCost[] = [];
        for (const rule of this._materialRules) {
            if (targetLevel >= rule.startLevel) {
                /** 目标等级相对材料起始等级的序号 */
                const n = targetLevel - rule.startLevel + 1;
                /** 四舍五入后的单次材料消耗，最低一个 */
                const count = Math.max(1, Math.round(rule.quadraticRate * n * n + rule.linearRate * n));
                if (!Number.isSafeInteger(count)) throw new Error(`[EquipmentGrowthData] 强化材料消耗非法: itemId=${rule.itemId}, targetLevel=${targetLevel}`);
                costs.push({ itemId: rule.itemId, count });
            }
        }
        return costs;
    }
}
