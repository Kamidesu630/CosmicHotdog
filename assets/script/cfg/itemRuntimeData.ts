import { SpriteFrame } from 'cc';
import { DataConfig } from './dataConfig';
import { EffectRuntime, EffectRuntimeData } from './effectRuntimeData';
import { LoadResMgr } from '../framework/manager/loadResMgr';

/** 物品运行时初始化进度回调 */
export type ItemRuntimeLoadProgressHandler = (completedCount: number, totalCount: number) => void;

/** 独立掉落物原始配置，普通图标固定使用 common 分包 */
interface ItemRow {
    /** 物品键 */
    key: string;
    /** 物品名称 */
    name: string;
    /** 物品图片路径，宝箱类型不填写 */
    itemPath?: string;
    /** 特殊掉落预制体所属分包，仅特殊掉落物填写 */
    specialBundle?: string;
    /** 特殊掉落预制体路径，仅特殊掉落物填写 */
    specialPath?: string;
    /** 物品类型 */
    itemType: string;
    /** 效果编号，支持单值或数组，宝箱类型不填写 */
    effectId?: number | number[];
    /** 效果数值，支持单值或数组，宝箱类型不填写 */
    effectValue?: number | number[];
    /** 效果持续时间，支持单值或数组，宝箱类型不填写 */
    effectDuration?: number | number[];
    /** 掉落物持续时间，-1 表示永久，0 或不填表示沿用生成入口默认值 */
    dropDuration?: number;
}

/** 掉落池原始配置 */
interface DropPoolItemRow {
    /** 物品编号列表 */
    itemId: number[];
    /** 各物品独立掉落概率，使用零到一百的整数百分比 */
    weight: number[];
    /** 固定掉落数量列表 */
    count: number[];
}

/** 掉落物运行时数据，不包含装备和主动使用消耗品 */
export interface ItemRuntime {
    /** 物品编号 */
    itemId: number;
    /** 物品键 */
    key: string;
    /** 物品名称 */
    name: string;
    /** 兼容旧界面的图标路径 */
    icon: string;
    /** 物品图片路径 */
    itemPath: string;
    /** 是否使用特殊掉落预制体 */
    isSpecialDrop: boolean;
    /** 特殊掉落预制体所属分包，普通掉落物为 null */
    specialBundle: string | null;
    /** 特殊掉落预制体路径，普通掉落物为 null */
    specialPath: string | null;
    /** 物品类型 */
    itemType: string;
    /** 效果编号列表 */
    effectIdList: number[];
    /** 效果数值列表，与 effectIdList 按索引一一对应 */
    effectValueList: number[];
    /** 效果持续时间列表，与 effectIdList 按索引一一对应 */
    effectDurationList: number[];
    /** 掉落物持续时间，-1 表示永久，0 表示沿用生成入口默认值 */
    dropDuration: number;
    /** 效果列表 */
    effectList: EffectRuntime[];
    /** 物品图片资源 */
    spriteFrame: SpriteFrame;
}

/** 掉落条目运行时数据 */
export interface DropEntryRuntime {
    /** 物品编号 */
    itemId: number;
    /** 当前物品独立掉落概率，使用零到一百的整数百分比 */
    weight: number;
    /** 固定掉落数量 */
    count: number;
    /** 关联物品运行时数据 */
    itemRuntime: ItemRuntime;
}

/** 掉落池运行时数据 */
export interface DropPoolRuntime {
    /** 掉落池编号 */
    dropPoolId: number;
    /** 掉落条目列表 */
    entryList: DropEntryRuntime[];
}

export class ItemRuntimeData {
    /** 配置表缓存中心 */
    private _dataConfig: DataConfig;

    /** 通用效果运行时整理器 */
    private _effectRuntimeData: EffectRuntimeData;

    /** 资源加载管理器 */
    private _loadResMgr: LoadResMgr;

    /** 是否已完成整理 */
    private _isReady = false;

    /** 物品运行时索引 */
    private _itemRuntimeMap: Map<number, ItemRuntime> = new Map();

    /** 掉落池运行时索引 */
    private _dropPoolRuntimeMap: Map<number, DropPoolRuntime> = new Map();

    /** 按物品类型分组的物品编号列表 */
    private _itemIdListByTypeMap: Map<string, number[]> = new Map();

    constructor(dataConfig: DataConfig, effectRuntimeData: EffectRuntimeData, loadResMgr: LoadResMgr) {
        this._dataConfig = dataConfig;
        this._effectRuntimeData = effectRuntimeData;
        this._loadResMgr = loadResMgr;
    }

    /** 确保运行时整理完成 */
    public async ensureInitialized(onProgress?: ItemRuntimeLoadProgressHandler): Promise<void> {
        if (this._isReady) {
            return;
        }

        await this._dataConfig.ensureLoaded();
        await this._effectRuntimeData.ensureInitialized();
        await this.buildRuntimeData(onProgress);
        this._isReady = true;
    }

    /**
     * 获取物品运行时数据
     * @param itemId 物品编号，对应 dropItemData 顶层键
     * @returns ItemRuntime 物品运行时结构
     * - `itemId`：物品编号
     * - `key`：物品键
     * - `itemPath`：掉落图片路径
     * - `itemType`：物品类型
     * - `effectList`：拾取后执行的效果列表
     */
    public getItemRuntime(itemId: number) {
        this.ensureReady();

        /** 安全物品编号 */
        const safeItemId = itemId | 0;
        /** 目标物品运行时数据 */
        const itemRuntime = this._itemRuntimeMap.get(safeItemId);
        if (!itemRuntime) {
            throw new Error(`[ItemRuntimeData] 物品运行时数据不存在: itemId=${safeItemId}`);
        }
        return itemRuntime;
    }

    /**
     * 获取掉落池运行时数据
     * @param dropPoolId 掉落池编号，对应 dropPoolItemData 顶层键
     * @returns DropPoolRuntime 掉落池运行时结构
     * - `dropPoolId`：掉落池编号
     * - `entryList`：掉落条目列表，每项包含 `itemId`、`weight`、`count`、`itemRuntime`
     */
    public getDropPoolRuntime(dropPoolId: number) {
        this.ensureReady();

        /** 安全掉落池编号 */
        const safeDropPoolId = dropPoolId | 0;
        /** 目标掉落池运行时数据 */
        const dropPoolRuntime = this._dropPoolRuntimeMap.get(safeDropPoolId);
        if (!dropPoolRuntime) {
            throw new Error(`[ItemRuntimeData] 掉落池运行时数据不存在: dropPoolId=${safeDropPoolId}`);
        }
        return dropPoolRuntime;
    }

    /**
     * 获取指定物品类型的全部物品编号
     * @param itemType 物品类型字符串，对应 dropItemData 表中的 itemType
     * @returns number[] 当前类型下的全部物品编号列表
     */
    public getItemIdListByType(itemType: string) {
        this.ensureReady();

        /** 安全物品类型 */
        const safeItemType = String(itemType).trim();
        /** 目标物品编号列表 */
        const itemIdList = this._itemIdListByTypeMap.get(safeItemType);
        if (!itemIdList) {
            throw new Error(`[ItemRuntimeData] 物品类型不存在: itemType=${safeItemType}`);
        }
        return itemIdList;
    }

    /**
     * 获取全部物品运行时索引
     * @returns Map<number, ItemRuntime>
     * - key：物品编号 itemId
     * - value：ItemRuntime 物品运行时结构
     */
    public get itemRuntimeMap() {
        this.ensureReady();
        return this._itemRuntimeMap;
    }

    /**
     * 获取全部掉落池运行时索引
     * @returns Map<number, DropPoolRuntime>
     * - key：掉落池编号 dropPoolId
     * - value：DropPoolRuntime 掉落池运行时结构
     */
    public get dropPoolRuntimeMap() {
        this.ensureReady();
        return this._dropPoolRuntimeMap;
    }

    /** 构建完整运行时缓存 */
    private async buildRuntimeData(onProgress?: ItemRuntimeLoadProgressHandler) {
        /** 物品原始配置表 */
        const itemTable = { ...this._dataConfig.getTable<Record<string, ItemRow>>('dropItemData') };
        /** 角色碎片迁入消耗品表，仍参与现有碎片掉落与发奖流程 */
        const consumableTable = this._dataConfig.getTable<Record<string, ItemRow>>('consumableData');
        for (const key of Object.keys(consumableTable)) {
            if (consumableTable[key].itemType !== 'test') itemTable[key] = consumableTable[key];
        }
        /** 按掉落池编号索引的掉落池原始配置表 */
        const dropPoolItemTable = this._dataConfig.getTable<Record<string, DropPoolItemRow>>('dropPoolItemData');
        /** 效果运行时索引 */
        const effectRuntimeMap = this._effectRuntimeData.effectRuntimeMap;

        this._itemRuntimeMap = this.buildItemRuntimeMap(itemTable, effectRuntimeMap);
        await this.preloadItemSpriteFrameMap(this._itemRuntimeMap, onProgress);
        this._dropPoolRuntimeMap = this.buildDropPoolRuntimeMap(dropPoolItemTable, this._itemRuntimeMap);
        this._itemIdListByTypeMap = this.buildItemIdListByTypeMap(this._itemRuntimeMap);
    }

    /** 构建物品运行时索引 */
    private buildItemRuntimeMap(
        itemTable: Record<string, ItemRow>,
        effectRuntimeMap: Map<number, EffectRuntime>,
    ) {
        /** 物品运行时索引 */
        const itemRuntimeMap: Map<number, ItemRuntime> = new Map();
        /** 物品配置键列表 */
        const itemRowKeyList = Object.keys(itemTable);
        for (let i = 0; i < itemRowKeyList.length; i++) {
            /** 物品配置键 */
            const itemRowKey = itemRowKeyList[i];
            /** 物品配置 */
            const itemRow = itemTable[itemRowKey];
            /** 物品编号 */
            const itemId = this.parseConfigKeyId('dropItemData', itemRowKey, 'itemId');
            /** 宝箱由宝箱系统负责外观与奖励，不使用普通拾取效果 */
            const isBox = itemRow.itemType === 'box';
            /** 碎片直接入角色存档，不执行战斗属性效果 */
            const hasNoPickupEffects = isBox || ['fragment', 'randomFragment', 'enhanceMat', 'reviveCoin', 'treasureMap', 'battleBuff', 'teleport'].includes(itemRow.itemType);
            /** 特殊掉落预制体配置 */
            const specialDropConfig = this.readSpecialDropConfig(itemRow, itemRowKey);
            /** 效果编号列表 */
            const effectIdList = hasNoPickupEffects ? [] : this.readRequiredEffectIdListField(itemRow, 'effectId', 'dropItemData', itemRowKey);
            /** 效果数值列表 */
            const effectValueList = hasNoPickupEffects ? [] : this.readRequiredNumberListField(itemRow, 'effectValue', 'dropItemData', itemRowKey, false);
            /** 效果持续时间列表 */
            const effectDurationList = hasNoPickupEffects ? [] : this.readRequiredNumberListField(itemRow, 'effectDuration', 'dropItemData', itemRowKey, false);
            /** 掉落物持续时间 */
            const dropDuration = this.readDropDuration(itemRow, itemRowKey);
            this.ensureListLengthMatch(itemRowKey, 'effectId', effectIdList.length, 'effectValue', effectValueList.length);
            this.ensureListLengthMatch(itemRowKey, 'effectId', effectIdList.length, 'effectDuration', effectDurationList.length);
            /** 目标效果列表 */
            const effectRuntimeList: EffectRuntime[] = [];
            for (let j = 0; j < effectIdList.length; j++) {
                /** 当前效果编号 */
                const effectId = effectIdList[j];
                /** 当前效果数值 */
                const effectValue = effectValueList[j];
                /** 当前效果持续时间 */
                const effectDuration = effectDurationList[j];
                /** 当前效果运行时数据 */
                const effectRuntime = effectRuntimeMap.get(effectId);
                if (!effectRuntime) {
                    throw new Error(`[ItemRuntimeData] 物品效果不存在: table=dropItemData, row=${itemRowKey}, effectId=${effectId}`);
                }
                effectRuntimeList.push({
                    effectId: effectRuntime.effectId,
                    name: effectRuntime.name,
                    effectKey: effectRuntime.effectKey,
                    value: effectValue,
                    duration: effectDuration,
                });
            }

            itemRuntimeMap.set(itemId, {
                itemId: itemId,
                key: String(itemRow.key),
                name: String(itemRow.name),
                icon: isBox ? '' : String(itemRow.itemPath),
                itemPath: isBox ? '' : String(itemRow.itemPath),
                isSpecialDrop: specialDropConfig.isSpecialDrop,
                specialBundle: specialDropConfig.specialBundle,
                specialPath: specialDropConfig.specialPath,
                itemType: String(itemRow.itemType),
                effectIdList: effectIdList,
                effectValueList: effectValueList,
                effectDurationList: effectDurationList,
                dropDuration: dropDuration,
                effectList: effectRuntimeList,
                spriteFrame: null,
            });
        }
        return itemRuntimeMap;
    }

    /** 读取并校验可选掉落物持续时间 */
    private readDropDuration(itemRow: ItemRow, itemRowKey: string) {
        if (!Object.prototype.hasOwnProperty.call(itemRow, 'dropDuration')) {
            return 0;
        }
        /** 掉落物持续时间 */
        const dropDuration = Number(itemRow.dropDuration);
        if (!Number.isFinite(dropDuration) || (dropDuration < 0 && dropDuration !== -1)) {
            throw new Error(`[ItemRuntimeData] 掉落物持续时间非法: table=dropItemData, row=${itemRowKey}, field=dropDuration, value=${itemRow.dropDuration}`);
        }
        return dropDuration;
    }

    /** 读取并校验特殊掉落预制体配置 */
    private readSpecialDropConfig(itemRow: ItemRow, itemRowKey: string) {
        /** 是否配置特殊分包字段 */
        const hasSpecialBundle = Object.prototype.hasOwnProperty.call(itemRow, 'specialBundle');
        /** 是否配置特殊路径字段 */
        const hasSpecialPath = Object.prototype.hasOwnProperty.call(itemRow, 'specialPath');
        if (hasSpecialBundle !== hasSpecialPath) {
            throw new Error(`[ItemRuntimeData] 特殊掉落预制体配置不完整: table=dropItemData, row=${itemRowKey}`);
        }
        if (!hasSpecialBundle) {
            return {
                isSpecialDrop: false,
                specialBundle: null,
                specialPath: null,
            };
        }

        /** 特殊掉落预制体分包 */
        const specialBundle = itemRow.specialBundle;
        /** 特殊掉落预制体路径 */
        const specialPath = itemRow.specialPath;
        if (typeof specialBundle !== 'string' || specialBundle.trim().length <= 0) {
            throw new Error(`[ItemRuntimeData] 特殊掉落预制体分包非法: table=dropItemData, row=${itemRowKey}`);
        }
        if (typeof specialPath !== 'string' || specialPath.trim().length <= 0) {
            throw new Error(`[ItemRuntimeData] 特殊掉落预制体路径非法: table=dropItemData, row=${itemRowKey}`);
        }
        return {
            isSpecialDrop: true,
            specialBundle: specialBundle.trim(),
            specialPath: specialPath.trim(),
        };
    }

    /** 预加载全部物品图片资源 */
    private async preloadItemSpriteFrameMap(itemRuntimeMap: Map<number, ItemRuntime>, onProgress?: ItemRuntimeLoadProgressHandler) {
        /** 全部物品运行时列表 */
        const itemRuntimeList = Array.from(itemRuntimeMap.values()).filter(item => item.itemType !== 'box');
        /** 物品图片总数量 */
        const totalCount = itemRuntimeList.length;
        /** 已完成物品图片数量 */
        let completedCount = 0;
        /** 预加载任务列表 */
        const preloadTaskList: Promise<void>[] = [];
        for (let i = 0; i < itemRuntimeList.length; i++) {
            /** 当前物品运行时数据 */
            const itemRuntime = itemRuntimeList[i];
            preloadTaskList.push(this.preloadSingleItemSpriteFrame(itemRuntime).then(() => {
                completedCount++;
                if (onProgress) {
                    onProgress(completedCount, totalCount);
                }
            }));
        }
        await Promise.all(preloadTaskList);
    }

    /** 预加载单个物品图片资源 */
    private async preloadSingleItemSpriteFrame(itemRuntime: ItemRuntime) {
        /** 当前物品图片资源路径 */
        const spriteFramePath = `${itemRuntime.itemPath}/spriteFrame`;
        itemRuntime.spriteFrame = await this._loadResMgr.loadAsset<SpriteFrame>(
            spriteFramePath,
            SpriteFrame,
            'common',
        );
    }

    /** 构建掉落池运行时索引 */
    private buildDropPoolRuntimeMap(
        dropPoolItemTable: Record<string, DropPoolItemRow>,
        itemRuntimeMap: Map<number, ItemRuntime>,
    ) {
        /** 掉落池运行时索引 */
        const dropPoolRuntimeMap: Map<number, DropPoolRuntime> = new Map();
        /** 掉落池配置键列表 */
        const dropPoolRowKeyList = Object.keys(dropPoolItemTable);
        for (let i = 0; i < dropPoolRowKeyList.length; i++) {
            /** 掉落池配置键 */
            const dropPoolRowKey = dropPoolRowKeyList[i];
            /** 掉落池配置 */
            const dropPoolRow = dropPoolItemTable[dropPoolRowKey];
            /** 掉落池编号 */
            const dropPoolId = this.parseConfigKeyId('dropPoolItemData', dropPoolRowKey, 'dropPoolId');
            /** 物品编号列表 */
            const itemIdList = this.readRequiredNumberListField(dropPoolRow, 'itemId', 'dropPoolItemData', dropPoolRowKey, true, true, true);
            /** 各条目独立掉落概率列表 */
            const weightList = this.readRequiredNumberListField(dropPoolRow, 'weight', 'dropPoolItemData', dropPoolRowKey, false, true, true);
            /** 固定掉落数量列表 */
            const countList = this.readRequiredNumberListField(dropPoolRow, 'count', 'dropPoolItemData', dropPoolRowKey, true, true, true);
            this.ensureListLengthMatch(dropPoolRowKey, 'itemId', itemIdList.length, 'weight', weightList.length, 'dropPoolItemData');
            this.ensureListLengthMatch(dropPoolRowKey, 'itemId', itemIdList.length, 'count', countList.length, 'dropPoolItemData');

            /** 掉落条目列表 */
            const entryList: DropEntryRuntime[] = [];
            for (let j = 0; j < itemIdList.length; j++) {
                /** 当前物品编号 */
                const itemId = itemIdList[j];
                /** 当前物品运行时数据 */
                const itemRuntime = itemRuntimeMap.get(itemId);
                if (!itemRuntime) {
                    throw new Error(`[ItemRuntimeData] 掉落池引用了不存在的物品: table=dropPoolItemData, row=${dropPoolRowKey}, itemId=${itemId}`);
                }
                /** 当前条目独立掉落概率 */
                const weight = weightList[j];
                if (weight < 0 || weight > 100) {
                    throw new Error(`[ItemRuntimeData] 掉落概率必须在0到100之间: table=dropPoolItemData, row=${dropPoolRowKey}, index=${j}, weight=${weight}`);
                }
                /** 当前固定掉落数量 */
                const count = countList[j];
                entryList.push({
                    itemId: itemId,
                    weight: weight,
                    count: count,
                    itemRuntime: itemRuntime,
                });
            }
            dropPoolRuntimeMap.set(dropPoolId, {
                dropPoolId: dropPoolId,
                entryList: entryList,
            });
        }
        return dropPoolRuntimeMap;
    }

    /** 构建按类型分组的物品编号列表 */
    private buildItemIdListByTypeMap(itemRuntimeMap: Map<number, ItemRuntime>) {
        /** 按类型分组的物品编号列表 */
        const itemIdListByTypeMap: Map<string, number[]> = new Map();
        /** 物品运行时列表 */
        const itemRuntimeList = Array.from(itemRuntimeMap.values());
        for (let i = 0; i < itemRuntimeList.length; i++) {
            /** 当前物品运行时数据 */
            const itemRuntime = itemRuntimeList[i];
            /** 当前物品类型 */
            const itemType = itemRuntime.itemType;

            let itemIdList = itemIdListByTypeMap.get(itemType);
            if (!itemIdList) {
                itemIdList = [];
                itemIdListByTypeMap.set(itemType, itemIdList);
            }

            itemIdList.push(itemRuntime.itemId);
        }
        return itemIdListByTypeMap;
    }

    /** 解析必填数字字段 */
    private parseRequiredNumber(
        rawValue: unknown,
        tableName: string,
        rowKey: string,
        mustBePositive: boolean,
        fieldName: string = 'id',
        mustBeInteger: boolean = false,
    ) {
        /** 数值结果 */
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[ItemRuntimeData] 配置字段不是数字: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        if (mustBeInteger && !Number.isSafeInteger(numberValue)) {
            throw new Error(`[ItemRuntimeData] 配置字段必须为整数: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${numberValue}`);
        }
        if (mustBePositive) {
            if (numberValue <= 0) {
                throw new Error(`[ItemRuntimeData] 配置字段必须大于0: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${numberValue}`);
            }
        }
        return numberValue | 0;
    }

    /** 从对象型配置表键读取业务主键。 */
    private parseConfigKeyId(tableName: string, rowKey: string, fieldName: string) {
        /** 配置键数值 */
        const keyId = Number(rowKey);
        if (!Number.isSafeInteger(keyId) || keyId <= 0) {
            throw new Error(`[ItemRuntimeData] 配置键必须为正整数: table=${tableName}, row=${rowKey}, field=${fieldName}`);
        }
        return keyId;
    }

    /** 读取允许存在尾部空格的必填效果编号字段 */
    private readRequiredEffectIdListField(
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
            /** 原始效果字段 */
            const rawValue = rowRecord[fieldKey];
            if (Array.isArray(rawValue)) {
                if (rawValue.length <= 0) {
                    throw new Error(`[ItemRuntimeData] 配置数组不能为空: table=${tableName}, row=${rowKey}, field=${fieldName}`);
                }

                /** 效果编号列表 */
                const effectIdList: number[] = [];
                for (let j = 0; j < rawValue.length; j++) {
                    /** 当前数组项 */
                    const currentValue = rawValue[j];
                    effectIdList.push(this.parseRequiredNumber(currentValue, tableName, rowKey, true, `${fieldName}[${j}]`));
                }
                return effectIdList;
            }

            return [this.parseRequiredNumber(rawValue, tableName, rowKey, true, fieldName)];
        }
        throw new Error(`[ItemRuntimeData] 配置缺少字段: table=${tableName}, row=${rowKey}, field=${fieldName}`);
    }

    /** 读取允许存在尾部空格的必填数字列表字段 */
    private readRequiredNumberListField(
        row: object,
        fieldName: string,
        tableName: string,
        rowKey: string,
        mustBePositive: boolean,
        mustBeArray: boolean = false,
        mustBeInteger: boolean = false,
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
            /** 原始数字字段 */
            const rawValue = rowRecord[fieldKey];
            if (Array.isArray(rawValue)) {
                if (rawValue.length <= 0) {
                    throw new Error(`[ItemRuntimeData] 配置数组不能为空: table=${tableName}, row=${rowKey}, field=${fieldName}`);
                }

                /** 数字列表 */
                const numberList: number[] = [];
                for (let j = 0; j < rawValue.length; j++) {
                    /** 当前数组项 */
                    const currentValue = rawValue[j];
                    numberList.push(this.parseRequiredNumber(currentValue, tableName, rowKey, mustBePositive, `${fieldName}[${j}]`, mustBeInteger));
                }
                return numberList;
            }

            if (mustBeArray) {
                throw new Error(`[ItemRuntimeData] 配置字段必须为数组: table=${tableName}, row=${rowKey}, field=${fieldName}`);
            }
            return [this.parseRequiredNumber(rawValue, tableName, rowKey, mustBePositive, fieldName, mustBeInteger)];
        }
        throw new Error(`[ItemRuntimeData] 配置缺少字段: table=${tableName}, row=${rowKey}, field=${fieldName}`);
    }

    /** 校验两个并行配置列表长度一致 */
    private ensureListLengthMatch(
        rowKey: string,
        leftFieldName: string,
        leftLength: number,
        rightFieldName: string,
        rightLength: number,
        tableName: string = 'dropItemData',
    ) {
        if (leftLength === rightLength) {
            return;
        }

        throw new Error(
            `[ItemRuntimeData] 并行配置长度不一致: table=${tableName}, row=${rowKey}, ${leftFieldName}.length=${leftLength}, ${rightFieldName}.length=${rightLength}`,
        );
    }

    /** 确保当前实例已完成整理 */
    private ensureReady() {
        if (!this._isReady) {
            throw new Error('[ItemRuntimeData] 运行时数据尚未初始化，请先调用 ensureInitialized()');
        }
    }
}

